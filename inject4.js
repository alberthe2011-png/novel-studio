/* I4·方案工作台·主程序(框架)
 * 职责: 三方案槽数据唯一持有者 / 五通道实现 / 模块装载器 / 翻页 / 自动保存 / 活动栏
 * 子模块: i4m_source / i4m_tagger / i4m_parse / i4m_map / i4m_editor / i4m_write / i4m_draft / i4m_result
 * 批次1: 通道状态行(H8) / 错误区时间戳与清空(#25) / 计划作废(#14)
 * 校验锚点: 本文件最后一行是 bus.on('llm:progress', ...) 块的收尾 "});"
 */
import { project, save, bus, channelInfo } from './core.js';
import { dict } from './mask.js';

export const id = 'inject4';
export const title = 'I4·方案工作台（三方案·密度打标·范围分批·版本管理）';

const WORD_MAX = 5000;
const WORD_MIN = 50;
const OUT_BUDGET = 6500;
const WIN_MAX = 5000;
const ECHO_THRESHOLD = 0.35;
const ADJ_GAP = 10;
const MAX_TAGS_HARD = 200;
const MAX_TAGS_SOFT = 120;
const POINTS_RENDER_MAX = 120;

const CSS4 = `
.i4-strip{display:flex;gap:6px;flex-wrap:wrap;font-size:12px;margin:4px 0}
.i4-strip-item{border:1px solid var(--SmartThemeBorderColor,#666);border-radius:6px;padding:2px 6px}
.i4-strip-item.run{border-color:#c8a24a;color:#e7c877}
.i4-strip-item.err{border-color:#a33;color:#e77}
.i4-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0}
.i4-btn{white-space:nowrap}
.i4-btn.primary{background:#7c3aed;border-color:#7c3aed;color:#fff}
.i4-num{width:70px}
.i4-sel{max-width:180px}
.i4-pagetitle{font-weight:700;padding:0 8px}
.i4-sec{border:1px solid var(--SmartThemeBorderColor,#666);border-radius:8px;padding:6px 8px;margin:8px 0}
.i4-sec summary{cursor:pointer;font-weight:600}
.i4-boxed{border:1px dashed var(--SmartThemeBorderColor,#666);border-radius:8px;padding:6px 8px;margin:8px 0}
.i4-boxed textarea{width:100%}
.i4-map{line-height:1.9;font-size:13px;max-height:320px;overflow:auto;white-space:pre-wrap;border:1px solid var(--grey30,#444);border-radius:6px;padding:6px}
.i4-chip{display:inline-block;border:1px solid var(--SmartThemeBorderColor,#666);border-radius:10px;padding:1px 8px;margin:2px;cursor:pointer;font-size:12px}
.i4-chip.empty{opacity:.55;border-style:dashed}
.i4-chip.on{background:#7c3aed;border-color:#7c3aed;color:#fff}
.i4-chip.delsel{background:#a33;border-color:#a33;color:#fff}
.i4-delbar{background:#3a2020;border:1px solid #a33;border-radius:6px;padding:4px 8px;margin-bottom:4px}
.i4-edhead{display:flex;justify-content:space-between;align-items:center}
`;

let MROOT = null;
let MODE = 'txt';
const RUNSTATE = { running: new Set(), waiting: [], curbatch: {}, abort: new Set() };
const renderers = {};
const subs = {};
const MODS = [
    { name: '源文本', file: './i4m_source.js' },
    { name: '打标器', file: './i4m_tagger.js' },
    { name: '解析', file: './i4m_parse.js' },
    { name: '点图', file: './i4m_map.js' },
    { name: '编辑面板', file: './i4m_editor.js' },
    { name: '写入引擎', file: './i4m_write.js' },
    { name: '成稿', file: './i4m_draft.js' },
    { name: '结果', file: './i4m_result.js' }
];
const modState = {};

function mkSlot(idx) {
    return {
        name: '方案' + (idx + 1),
        sourceText: '', tags: [], lastParse: '',
        req: '', rangeNote: '',
        range: { from: 1, to: 0 },
        params: { batch: 3, ctx: 250, defWords: 300, genMode: 'masked', atomsRef: false, skipDone: true },
        tagger: { strategy: 'uniform', count: 10, spacing: 100, window: 500, bonus: 0 },
        results: {},
        versions: [null, null, null],
        viewV: -1,
        lastPlan: null,
        runlog: [],
        assembled: ''
    };
}

function cfg() {
    const p = project();
    const c = p.artifacts.inject4 ??= { cur: 0, slots: [mkSlot(0), mkSlot(1), mkSlot(2)], settings: {} };
    if (!Array.isArray(c.slots) || c.slots.length !== 3) c.slots = [mkSlot(0), mkSlot(1), mkSlot(2)];
    c.slots.forEach((s, i) => {
        const base = mkSlot(i);
        Object.keys(base).forEach(k => { if (s[k] === undefined) s[k] = base[k]; });
        s.params = { ...base.params, ...(s.params || {}) };
        s.tagger = { ...base.tagger, ...(s.tagger || {}) };
        s.range = s.range || { from: 1, to: 0 };
        s.results ??= {}; s.runlog ??= [];
        if (!Array.isArray(s.versions) || s.versions.length !== 3) s.versions = [null, null, null];
    });
    c.settings ??= { maxConc: 0 };
    return c;
}
function curSlot() { const c = cfg(); return c.slots[c.cur]; }
function 取槽(idx) {
    const c = cfg();
    return c.slots[Math.max(0, Math.min(c.slots.length - 1, Number(idx) || 0))];
}

function esc(x) { return String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/* ---- 共享纯函数(框架持有, 子模块经通道使用) ---- */
const TAG_RE = /(?:<<|《《|\[\[|【|〔|〖)\s*注入\s*(\d{1,3})\s*(?:[|｜:：]([^>\]】》〕〗\n]*))?\s*(?:>>|》》|\]\]|】|〕|〗)/g;
const QUOTE_PAIRS = [['「', '」'], ['『', '』'], ['“', '”'], ['‘', '’']];

function parseTags(text) {
    const raw = [];
    TAG_RE.lastIndex = 0;
    let m;
    while ((m = TAG_RE.exec(text || '')) !== null)
        raw.push({ pos: m.index, len: m[0].length, num: Number(m[1]), note: (m[2] || '').trim() });
    return raw.map((t, i) => {
        const wm = t.note.match(/扩\s*(\d{1,4})\s*字/);
        const words = wm ? Math.min(WORD_MAX, Math.max(WORD_MIN, Number(wm[1]))) : 0;
        return { seq: i + 1, pos: t.pos, len: t.len, note: t.note, textNum: t.num, words };
    });
}
function tagString(t) { return `<<注入${t.seq}${t.note ? '|' + t.note : ''}>>`; }
function tagWords(t, def) { return t.words || def; }
function noteText(t) { return String(t.note || '').replace(/^扩\s*\d+\s*字\s*[;；]?\s*/, ''); }
function normalizeTags(text) {
    const tags = parseTags(text);
    let out = text;
    for (let i = tags.length - 1; i >= 0; i--) {
        const t = tags[i];
        out = out.slice(0, t.pos) + tagString(t) + out.slice(t.pos + t.len);
    }
    return out;
}
function inDialogue(text, pos) {
    for (const [o, c] of QUOTE_PAIRS) {
        if (text.lastIndexOf(o, pos) > text.lastIndexOf(c, pos)) return true;
    }
    return (text.slice(0, pos).match(/"/g) || []).length % 2 === 1;
}
function validateTags(text, tags) {
    const hard = [], warns = [];
    if (!tags.length) hard.push('未找到任何标签: 用「➕插标」「智能打标」或手写 <<注入1>>');
    if (tags.length > MAX_TAGS_HARD) hard.push(`标签数${tags.length}超过上限${MAX_TAGS_HARD}`);
    tags.forEach((t, i) => {
        if (t.note.length > 80) warns.push({ seq: t.seq, msg: '内联备注过长' });
        if (inDialogue(text, t.pos)) warns.push({ seq: t.seq, msg: '疑似位于对话引号内' });
        if (t.pos < 10 || t.pos > text.length - 10) warns.push({ seq: t.seq, msg: '距文首/文尾过近' });
        const nxt = tags[i + 1];
        if (nxt && nxt.pos - (t.pos + t.len) < ADJ_GAP) warns.push({ seq: t.seq, msg: `与注入${nxt.seq}相邻, 两点扩写将合并为一段` });
    });
    if (tags.length > MAX_TAGS_SOFT) warns.push({ seq: 0, msg: `标签数${tags.length}, 建议分范围跑` });
    return { hard, warns };
}
function tailSentences(text) {
    const m = String(text || '').match(/[^。！？…]+[。！？…]/g) || [];
    return (m.slice(-2).join('') || String(text || '').slice(-160)).trim();
}
function shingleSet(t, n) {
    const s = new Set(); t = t || '';
    for (let i = 0; i + n <= t.length; i++) s.add(t.slice(i, i + n));
    return s;
}
function dupRatio(text, ref) {
    const rs = shingleSet(ref, 10);
    if (!rs.size) return 0;
    const t = text || ''; let hit = 0, tot = 0;
    for (let i = 0; i + 10 <= t.length; i++) { tot++; if (rs.has(t.slice(i, i + 10))) hit++; }
    return tot ? hit / tot : 0;
}
function findSeg(out, seg, from) {
    let pos = out.indexOf(seg, from);
    if (pos >= 0) return [pos, pos + seg.length];
    if (seg.length > 40) {
        const head = seg.slice(0, 15), tailQ = seg.slice(-15);
        const p1 = out.indexOf(head, from);
        if (p1 >= 0) {
            const p2 = out.indexOf(tailQ, p1 + head.length);
            if (p2 >= 0 && p2 - p1 < seg.length + 400) return [p1, p2 + tailQ.length];
        }
    }
    return null;
}
function verifyExtract(out, segs) {
    const exps = [], missing = [];
    let cursor = 0;
    for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (!seg) { exps.push(''); continue; }
        const found = findSeg(out, seg, cursor);
        if (!found) { missing.push(i); exps.push(null); }
        else { exps.push(out.slice(cursor, found[0])); cursor = found[1]; }
    }
    return { exps, missing, tail: out.slice(cursor) };
}
function rebuildAssembled(s) {
    let out = ''; let last = 0;
    for (const t of s.tags) {
        out += s.sourceText.slice(last, t.pos);
        const r = s.results[t.seq];
        out += (r && r.status === 'ok') ? r.text : tagString(t);
        last = t.pos + t.len;
    }
    out += s.sourceText.slice(last);
    s.assembled = out;
}
function isDone(s, seq) {
    const r = s.results[seq];
    return !!(r && r.status === 'ok' && (r.text.length > 0 || r.merged));
}
function okCount(s) { let n = 0; s.tags.forEach(t => { if (isDone(s, t.seq)) n++; }); return n; }

/* ---- 五通道实现 ---- */
function 反馈(text) {
    const inl = document.querySelector('#i4_inline');
    if (inl) inl.textContent = text;
    const st = document.querySelector('#i4_stat');
    if (st) st.textContent = text;
}
const errLog = [];
function 报错(模块名, 动作, 异常) {
    const msg = `[${模块名}·${动作}] ${String((异常 && 异常.message) || 异常)}`;
    const stamped = `${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${msg}`;
    const inl = document.querySelector('#i4_inline');
    if (inl) inl.textContent = '❌ ' + msg;
    const rp = document.querySelector('#i4_report');
    if (rp) rp.textContent = msg;
    errLog.push(stamped); if (errLog.length > 8) errLog.shift();
    const ez = document.querySelector('#i4_errors');
    if (ez) ez.textContent = errLog.join('\n');
    console.error('[I4]', msg, 异常 || '');
}
function 进度条(ratio) {
    const el = document.querySelector('#i4_bar');
    if (el) el.style.width = Math.round(Math.min(1, Math.max(0, ratio)) * 100) + '%';
}
function 写槽(提交, 目标) {
    try {
        const c = cfg();
        const i = (Number.isInteger(目标) && 目标 >= 0 && 目标 < c.slots.length) ? 目标 : c.cur;
        const old = c.slots[i];
        const bad = [];
        if (提交.sourceText !== undefined && typeof 提交.sourceText !== 'string') bad.push('sourceText应为字符串');
        if (提交.tags !== undefined && !Array.isArray(提交.tags)) bad.push('tags应为数组');
        if (提交.results !== undefined && (typeof 提交.results !== 'object' || 提交.results === null)) bad.push('results应为对象');
        if (bad.length) throw new Error(bad.join('；'));
        const ns = {};
        Object.keys(old).forEach(k => { ns[k] = 提交[k] !== undefined ? 提交[k] : old[k]; });
        /* 【批1·#14】标签数量变化(增删点/重解析/撤销)即作废旧批次计划, 防止"重试本批"跑在错位的旧定义上 */
        if (提交.lastPlan === undefined && 提交.tags !== undefined && ns.tags.length !== old.tags.length) {
            ns.lastPlan = null;
        }
        if (提交.params) ns.params = { ...old.params, ...提交.params };
        if (提交.tagger) ns.tagger = { ...old.tagger, ...提交.tagger };
        rebuildAssembled(ns);
        c.slots[i] = ns;
        save();
        const sv = document.querySelector('#i4_saved');
        if (sv) sv.textContent = '💾 已自动保存 ' + new Date().toLocaleTimeString();
        发布('槽已变更', { fields: Object.keys(提交), idx: i });
        刷新('全部');
        return { ok: true };
    } catch (e) {
        报错('框架·写槽', '校验', e);
        return { ok: false, error: String((e && e.message) || e) };
    }
}
function 刷新(区域) {
    const areas = 区域 === '全部' ? Object.keys(renderers) : [区域];
    const errs = [];
    areas.forEach(a => {
        try { if (renderers[a]) renderers[a](MROOT); }
        catch (e) { errs.push(`${a}: ${String((e && e.message) || e)}`); }
    });
    renderStrip();
    if (errs.length) 报错('框架·刷新', 区域, new Error(errs.join('；')));
}
function 订阅(事件, fn) { (subs[事件] ??= []).push(fn); }
function 发布(事件, 数据) {
    (subs[事件] || []).forEach(fn => {
        try { fn(数据); } catch (e) { 报错('事件·' + 事件, '订阅者', e); }
    });
}
function 请求(事件, 数据) {
    const hs = subs[事件] || [];
    if (!hs.length) return { ok: false, error: '无订阅者' };
    try { return { ok: true, result: hs[0](数据) }; }
    catch (e) { 报错('事件·' + 事件, '请求', e); return { ok: false, error: String((e && e.message) || e) }; }
}
function 注册渲染(区域, fn) { renderers[区域] = fn; }

let autoSaveTimer = null;
function autoSave() {
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
        save();
        const sv = document.querySelector('#i4_saved');
        if (sv) sv.textContent = '💾 已自动保存 ' + new Date().toLocaleTimeString();
    }, 400);
}

/* ---- 通道(子模块唯一可见对象) ---- */
const 通道 = {
    读槽: () => curSlot(),
    取槽,
    写槽, 刷新, 反馈, 报错, 进度条, 发布, 请求, 订阅, 注册渲染,
    取根: () => MROOT,
    取S1文本: () => project().artifacts.s1_text || '',
    取工程名: () => project().meta.name,
    运行状态: RUNSTATE,
    cfg,
    esc, parseTags, tagString, tagWords, noteText, normalizeTags, inDialogue,
    validateTags, tailSentences, shingleSet, dupRatio, findSeg, verifyExtract,
    rebuildAssembled, isDone, okCount,
    常量: { WORD_MIN, WORD_MAX, OUT_BUDGET, WIN_MAX, ECHO_THRESHOLD, ADJ_GAP, MAX_TAGS_HARD, MAX_TAGS_SOFT, POINTS_RENDER_MAX }
};

/* ---- 主程序渲染 ---- */
function renderStrip() {
    const env = document.querySelector('#i4_env');
    if (env) {
        const ch = channelInfo();
        env.textContent = ch.mode === 'st'
            ? `⚠ 通道:主API(与酒馆对话共用连接, 生成期间请勿同时聊天)｜签名:${ch.style === 'object' ? '新版(已适配)' : ch.style === 'positional' ? '旧版' : '未知'}`
            : `通道:独立API${ch.model ? '｜模型:' + ch.model : ''}`;
    }
    const c = cfg();
    const el = document.querySelector('#i4_strip');
    if (!el) return;
    const mods = MODS.map(m => {
        const st = modState[m.name] || {};
        return st.err ? `<span class="i4-strip-item err" title="${esc(st.err)}">❌${m.name}</span>` : `<span class="i4-strip-item">${m.name}✅</span>`;
    }).join('');
    const slots = c.slots.map((s, i) => {
        let st;
        if (RUNSTATE.running.has(i)) st = `⏳ ${RUNSTATE.curbatch[i] || '运行中'}`;
        else if (RUNSTATE.waiting.some(w => w.idx === i)) st = '⏸ 排队';
        else st = s.tags.length ? `✅ ${okCount(s)}/${s.tags.length}点` : '○ 空闲';
        const failN = Object.values(s.results).filter(r => r.status === 'failed').length;
        return `<span class="i4-strip-item${RUNSTATE.running.has(i) ? ' run' : ''}">${esc(s.name)}: ${st}${failN ? `(败${failN})` : ''}</span>`;
    }).join('');
    el.innerHTML = mods + slots;
    const go = document.querySelector('#i4_go');
    if (go) {
        const run = RUNSTATE.running.has(c.cur);
        go.disabled = run;
        if (run) { if (!go.dataset.txt) go.dataset.txt = go.textContent; go.textContent = '⏳ 成稿中…'; }
        else if (go.dataset.txt) { go.textContent = go.dataset.txt; delete go.dataset.txt; }
    }
    const ab = document.querySelector('#i4_abort');
    if (ab) ab.disabled = !RUNSTATE.running.has(c.cur);
}

function renderAll(root) {
    const c = cfg(); const s = curSlot();
    root.querySelector('#i4_page').textContent = `方案 ${c.cur + 1}/3 · ${s.name}`;
    root.querySelector('#i4_src').value = s.sourceText || '';
    root.querySelector('#i4_req').value = s.req || '';
    root.querySelector('#i4_rn').value = s.rangeNote || '';
    root.querySelector('#i4_strategy').value = s.tagger.strategy;
    root.querySelector('#i4_count').value = s.tagger.count;
    root.querySelector('#i4_spacing').value = String(s.tagger.spacing);
    const bsel = root.querySelector('#i4_bonus');
    if ([0, 50, 100, 200].includes(Number(s.tagger.bonus))) { bsel.value = String(s.tagger.bonus); root.querySelector('#i4_bonus_c').style.display = 'none'; }
    else { bsel.value = 'custom'; const bc = root.querySelector('#i4_bonus_c'); bc.style.display = ''; bc.value = s.tagger.bonus; }
    const wsel = root.querySelector('#i4_window');
    if ([250, 500, 1000, 2000, 5000].includes(Number(s.tagger.window))) { wsel.value = String(s.tagger.window); root.querySelector('#i4_window_c').style.display = 'none'; }
    else { wsel.value = 'custom'; const wc = root.querySelector('#i4_window_c'); wc.style.display = ''; wc.value = s.tagger.window; }
    const psel = root.querySelector('#i4_pw');
    if ([300, 600, 1000].includes(Number(s.params.defWords))) { psel.value = String(s.params.defWords); root.querySelector('#i4_pw_c').style.display = 'none'; }
    else { psel.value = 'custom'; const pc = root.querySelector('#i4_pw_c'); pc.style.display = ''; pc.value = s.params.defWords; }
    root.querySelector('#i4_gen').value = s.params.genMode || 'masked';
    root.querySelector('#i4_atoms').checked = !!s.params.atomsRef;
    root.querySelector('#i4_batch').value = String(s.params.batch);
    root.querySelector('#i4_from').value = s.range.from || 1;
    root.querySelector('#i4_to').value = s.range.to || s.tags.length;
    root.querySelector('#i4_skip').checked = s.params.skipDone !== false;
    root.querySelector('#i4_src').style.display = MODE === 'txt' ? '' : 'none';
    root.querySelector('#i4_map').style.display = MODE === 'map' ? '' : 'none';
    刷新('全部');
    renderStrip();
}

/* ================= 面板 ================= */
export function html() {
    return `
  <div id="i4_strip" class="i4-strip"></div>
  <div class="i4-row">
    <button id="i4_prev" class="menu_button i4-btn">◀</button>
    <div id="i4_page" class="i4-pagetitle" title="点击重命名方案">方案 1/3</div>
    <button id="i4_next" class="menu_button i4-btn">▶</button>
    <span style="flex:1"></span>
    <span style="font-size:11px;opacity:.8">同时运行</span>
    <select id="i4_conc" class="i4-sel"><option value="0">不限</option><option value="1">1</option><option value="2">2</option><option value="3">3</option></select>
  </div>
  <div id="i4_saved" style="font-size:11px;opacity:.7;text-align:right"></div>
  <div id="i4_env" class="ne-status" style="margin:2px 0 0 0"></div>
  <div id="i4_inline" class="ne-status" style="color:#e7c877"></div>
  <div class="ne-status">主程序=框架+数据+通道; 功能全部是可独立替换的子模块; 任何异常都会显示在错误区, 不再静默。点图: 单击编辑·长按删除; 文本: 点标签内也可编辑。</div>

  <details class="i4-sec" open>
    <summary>① 源文本与标签</summary>
    <div class="i4-row">
      <button id="i4_load" class="menu_button i4-btn">📄S1</button>
      <label class="menu_button i4-btn" style="cursor:pointer">📂文件<input id="i4_file" type="file" accept=".txt,.md" style="display:none"></label>
      <button id="i4_ins" class="menu_button i4-btn">➕插标</button>
      <button id="i4_delcaret" class="menu_button i4-btn">🗑删标</button>
      <button id="i4_norm" class="menu_button i4-btn">🧽规范</button>
      <button id="i4_undo" class="menu_button i4-btn">↩撤销</button>
    </div>
    <div class="i4-row">
      <button id="i4_m_txt" class="menu_button i4-btn">✏文本</button>
      <button id="i4_m_map" class="menu_button i4-btn">🎯点图</button>
      <span style="font-size:11px;opacity:.7">文本模式: 点标签内也可唤起编辑面板</span>
    </div>
    <textarea id="i4_src" class="text_pole textarea_compact" rows="10" placeholder="粘贴或载入原文, 在想加密的位置放 <<注入1>> <<注入2>> …"></textarea>
    <div id="i4_map" class="i4-map" style="display:none"></div>
    <div id="i4_edpanel" style="display:none"></div>
  </details>

  <details class="i4-sec">
    <summary>② 智能打标器（密度检测零token; 打标覆盖现有标签与结果）</summary>
    <div class="i4-row">
      <span>策略</span><select id="i4_strategy" class="i4-sel"><option value="uniform">均匀</option><option value="follow">跟随原文密度</option><option value="fill">填充密度(低密区写新剧情)</option><option value="random">随机</option></select>
      <span>数量</span><input id="i4_count" type="number" class="i4-num" value="10" min="1" max="200">
      <span>间距</span><select id="i4_spacing" class="i4-sel"><option>0</option><option>20</option><option>50</option><option selected>100</option><option>300</option></select>
    </div>
    <div class="i4-row">
      <span>填充加成</span><select id="i4_bonus" class="i4-sel"><option value="0">不加成</option><option value="50">+50%</option><option value="100">+100%</option><option value="200">+200%</option><option value="custom">自定义</option></select><input id="i4_bonus_c" type="number" class="i4-num" value="150" min="0" max="500" style="display:none" placeholder="0~500">%
      <span>密度窗口</span><select id="i4_window" class="i4-sel"><option>250</option><option selected>500</option><option>1000</option><option>2000</option><option>5000</option><option value="custom">自定义</option></select><input id="i4_window_c" type="number" class="i4-num" value="800" min="100" max="5000" style="display:none" placeholder="100~5000">字
    </div>
    <div class="i4-row">
      <span>每点字数</span><select id="i4_pw" class="i4-sel"><option>300</option><option>600</option><option>1000</option><option value="custom">自定义</option></select><input id="i4_pw_c" type="number" class="i4-num" min="50" max="5000" style="display:none">
      <button id="i4_tag" class="menu_button i4-btn">🎲 智能打标</button>
    </div>
    <div id="i4_density" class="ne-status"></div>
  </details>

  <details class="i4-sec" open>
    <summary>③ 解析与点表（行点击编辑·✕删点·结果平移保留）</summary>
    <div class="i4-row">
      <button id="i4_parse" class="menu_button i4-btn">🔍解析标签</button>
      <span>过滤</span><select id="i4_filter" class="i4-sel"><option value="all">全部</option><option value="nonote">未写说明</option><option value="undone">未生成</option><option value="done">已生成</option><option value="warn">有警告</option></select>
      <span>跳到</span><input id="i4_jump" type="number" class="i4-num" value="1" min="1">
    </div>
    <div id="i4_points" class="ne-status">（未解析）</div>
  </details>

  <div class="i4-boxed">
    <div style="font-weight:700">④ 总要求（全局剧情/弧线/癖好/禁忌）与区间状态补充</div>
    <textarea id="i4_req" class="text_pole textarea_compact" rows="4" placeholder="例: 本段剧情女主从被动到主动; 行为加入舌吻与手的渐进; 癖好偏好: 羞耻感、耳语; 禁止道具"></textarea>
    <textarea id="i4_rn" class="text_pole textarea_compact" rows="2" placeholder="区间状态补充(可选, 随每批注入): 例: 本区间衣物已褪至腰间, 两人移至沙发"></textarea>
  </div>

  <div class="i4-boxed">
    <div style="font-weight:700">⑤ 范围与批次</div>
    <div class="i4-row">
      <span>起</span><input id="i4_from" type="number" class="i4-num" min="1" value="1">
      <span>止</span><input id="i4_to" type="number" class="i4-num" min="1">
      <span>批</span><select id="i4_batch" class="i4-sel"><option>1</option><option selected>3</option><option>5</option><option>10</option><option value="0">全部一次</option></select>
      <span>模式</span><select id="i4_gen" class="i4-sel"><option value="masked">掩码直写</option><option value="plain">明文直写</option></select>
    </div>
    <div class="i4-row">
      <label style="font-size:12px;display:flex;gap:4px;align-items:center">跳过已完成<input id="i4_skip" type="checkbox" checked></label>
      <label style="font-size:12px;display:flex;gap:4px;align-items:center">原子参考<input id="i4_atoms" type="checkbox"></label>
      <button id="i4_all" class="menu_button i4-btn">全部</button>
      <button id="i4_undone" class="menu_button i4-btn">仅未完成</button>
    </div>
    <div id="i4_preview" class="ne-status"></div>
    <div class="i4-row">
      <button id="i4_go" class="menu_button i4-btn primary">🚀 成稿（仅本方案）</button>
      <button id="i4_abort" class="menu_button i4-btn" disabled>⏹中止</button>
    </div>
    <div class="ne-progress"><div id="i4_bar" class="ne-progress-bar"></div></div>
    <div id="i4_stat" class="ne-status">就绪</div>
    <div id="i4_report" class="ne-status"></div>
    <div class="i4-row"><span style="font-size:11px;opacity:.7">错误区(最近8条·含时间)</span><button id="i4_errclear" class="menu_button i4-btn" style="flex:0 0 110px">🧹 清空错误</button></div>
    <div id="i4_errors" class="ne-status" style="color:#e77"></div>
  </div>

  <details class="i4-sec">
    <summary>⑥ 批次状态（失败批可单独重试; 👁可查该批每次尝试的返回原文）</summary>
    <div id="i4_batches" class="ne-status">（未运行）</div>
  </details>

  <div class="i4-boxed">
    <div style="font-weight:700">⑦ 结果版本槽（每次成稿自动存一版, 📌锁定防覆盖）</div>
    <div id="i4_vtabs" class="ne-status"></div>
    <div id="i4_vinfo" class="ne-status"></div>
    <div class="i4-row">
      <span>视图</span><select id="i4_view" class="i4-sel"><option value="full">完整全文</option><option value="only">只看扩写(按上方范围)</option><option value="marked">原文+标记</option></select>
    </div>
    <textarea id="i4_out" class="text_pole textarea_compact" rows="12"></textarea>
    <div class="i4-row">
      <button id="i4_copy" class="menu_button i4-btn">📋复制</button>
      <button id="i4_dl_txt" class="menu_button i4-btn">⬇成稿</button>
      <button id="i4_dl_exps" class="menu_button i4-btn">⬇扩写</button>
      <button id="i4_dl_json" class="menu_button i4-btn">⬇档案</button>
      <button id="i4_clear" class="menu_button i4-btn" style="border-color:#a33;color:#e77">🧹清空</button>
    </div>
  </div>`;
}

/* ================= 装载 ================= */
export function mount(root) {
    MROOT = root;
    document.head.insertAdjacentHTML('beforeend', `<style>${CSS4}</style>`);
    const c = cfg();
    root.querySelector('#i4_conc').value = String(c.settings.maxConc || 0);
    wireShell(root);
    renderAll(root);
    loadSubs();
}

async function loadSubs() {
    for (const m of MODS) {
        try {
            const mod = await import(m.file);
            mod.init(通道);
            modState[m.name] = { ok: true };
        } catch (e) {
            modState[m.name] = { ok: false, err: String((e && e.message) || e) };
            console.error('[I4] ' + m.file + ' 加载失败', e);
        }
        renderStrip();
    }
    renderAll(MROOT);
    const bad = MODS.filter(m => modState[m.name] && modState[m.name].err);
    反馈(bad.length ? `⚠ ${bad.length}个子模块加载失败: ${bad.map(m => m.name).join('、')}（详情见错误区, 其余功能不受影响）` : '✅ 全部子模块加载完成');
}

/* ================= 接线(全部按钮, 与html()逐一对账) ================= */
function wireShell(root) {
    /* 顶栏 */
    root.querySelector('#i4_conc').addEventListener('change', (ev) => { cfg().settings.maxConc = Number(ev.target.value) || 0; save(); });
    root.querySelector('#i4_prev').addEventListener('click', () => { cfg().cur = (cfg().cur + 2) % 3; renderAll(root); });
    root.querySelector('#i4_next').addEventListener('click', () => { cfg().cur = (cfg().cur + 1) % 3; renderAll(root); });
    root.querySelector('#i4_page').addEventListener('click', () => {
        const s = curSlot();
        const n = prompt('方案名称:', s.name);
        if (n) { s.name = n.trim() || s.name; save(); renderAll(root); renderStrip(); }
    });
    /* ① 源文本与标签 */
    root.querySelector('#i4_load').addEventListener('click', () => 发布('载入请求', { kind: 's1' }));
    root.querySelector('#i4_file').addEventListener('change', (ev) => {
        const f = ev.target.files[0];
        if (f) 发布('载入请求', { kind: 'file', file: f });
        ev.target.value = '';
    });
    root.querySelector('#i4_ins').addEventListener('click', () => {
        if (MODE !== 'txt') { 反馈('⚠ 切到文本模式后插入'); return; }
        const s = curSlot();
        const ta = root.querySelector('#i4_src');
        const insertPos = ta.selectionStart ?? s.sourceText.length;
        const end = ta.selectionEnd ?? insertPos;
        const nr = {};
        s.tags.forEach(t => { const r = s.results[t.seq]; if (!r) return; nr[t.pos < insertPos ? t.seq : t.seq + 1] = r; });
        const n = s.tags.filter(t => t.pos < insertPos).length + 1;
        const tag = `<<注入${n}>>`;
        const sourceText = s.sourceText.slice(0, insertPos) + tag + s.sourceText.slice(Math.max(insertPos, end));
        写槽({ sourceText, tags: parseTags(sourceText), lastParse: sourceText, results: nr });
        ta.value = sourceText; ta.focus(); ta.setSelectionRange(insertPos + tag.length, insertPos + tag.length);
        反馈(`✅ 已插入 ${tag}（当前${s.tags.length + 1}点; 后续点编号+1, 结果已平移）`);
    });
    root.querySelector('#i4_delcaret').addEventListener('click', () => {
        if (MODE !== 'txt') { 反馈('⚠ 切到文本模式后删标'); return; }
        const s = curSlot();
        const ta = root.querySelector('#i4_src');
        const pos = ta.selectionStart ?? -1;
        const t = s.tags.find(x => pos >= x.pos && pos <= x.pos + x.len);
        if (!t) { 反馈('❌ 光标不在任何标签内(把光标点进 <<注入N>> 里再删)'); return; }
        发布('删除请求', { seqs: [t.seq] });
    });
    root.querySelector('#i4_norm').addEventListener('click', () => 发布('规范化请求', {}));
    root.querySelector('#i4_undo').addEventListener('click', () => 发布('撤销请求', {}));
    root.querySelector('#i4_m_txt').addEventListener('click', () => { MODE = 'txt'; renderAll(root); });
    root.querySelector('#i4_m_map').addEventListener('click', () => {
        const s = curSlot();
        if (s.sourceText !== s.lastParse) 反馈('⚠ 文本有改动未解析, 点图按上次解析显示; 建议先「🔍解析标签」');
        MODE = 'map'; renderAll(root);
    });
    let srcTimer = null;
    root.querySelector('#i4_src').addEventListener('input', () => {
        if (srcTimer) clearTimeout(srcTimer);
        srcTimer = setTimeout(() => 写槽({ sourceText: root.querySelector('#i4_src').value }), 500);
    });
    root.querySelector('#i4_src').addEventListener('click', () => {
        if (MODE !== 'txt') return;
        const s = curSlot(); if (!s.tags.length) return;
        const ta = root.querySelector('#i4_src');
        const pos = ta.selectionStart ?? -1;
        if (pos < 0) return;
        const t = s.tags.find(x => pos >= x.pos - 3 && pos <= x.pos + x.len + 3);
        if (t) 发布('编辑请求', { seq: t.seq });
    });
    /* ② 打标器 */
    root.querySelector('#i4_strategy').addEventListener('change', (ev) => { curSlot().tagger.strategy = ev.target.value; save(); });
    root.querySelector('#i4_count').addEventListener('change', (ev) => { curSlot().tagger.count = Math.max(1, Math.min(200, Number(ev.target.value) || 10)); save(); });
    root.querySelector('#i4_spacing').addEventListener('change', (ev) => { curSlot().tagger.spacing = Number(ev.target.value) || 0; save(); });
    root.querySelector('#i4_bonus').addEventListener('change', (ev) => {
        const v = ev.target.value; const bc = root.querySelector('#i4_bonus_c');
        const s = curSlot();
        if (v === 'custom') { bc.style.display = ''; s.tagger.bonus = Math.min(500, Math.max(0, Number(bc.value) || 0)); }
        else { bc.style.display = 'none'; s.tagger.bonus = Number(v) || 0; }
        save();
    });
    root.querySelector('#i4_bonus_c').addEventListener('change', (ev) => { curSlot().tagger.bonus = Math.min(500, Math.max(0, Number(ev.target.value) || 0)); save(); });
    root.querySelector('#i4_window').addEventListener('change', (ev) => {
        const v = ev.target.value; const wc = root.querySelector('#i4_window_c');
        const s = curSlot();
        if (v === 'custom') { wc.style.display = ''; s.tagger.window = Math.min(5000, Math.max(100, Number(wc.value) || 500)); }
        else { wc.style.display = 'none'; s.tagger.window = Number(v) || 500; }
        save(); 刷新('密度');
    });
    root.querySelector('#i4_window_c').addEventListener('change', (ev) => { curSlot().tagger.window = Math.min(5000, Math.max(100, Number(ev.target.value) || 500)); save(); 刷新('密度'); });
    root.querySelector('#i4_pw').addEventListener('change', (ev) => {
        const v = ev.target.value; const pc = root.querySelector('#i4_pw_c');
        const s = curSlot();
        if (v === 'custom') { pc.style.display = ''; s.params.defWords = Math.min(5000, Math.max(50, Number(pc.value) || 300)); }
        else { pc.style.display = 'none'; s.params.defWords = Number(v) || 300; }
        save(); 刷新('点表'); 刷新('预览');
    });
    root.querySelector('#i4_pw_c').addEventListener('change', (ev) => { curSlot().params.defWords = Math.min(5000, Math.max(50, Number(ev.target.value) || 300)); save(); 刷新('点表'); 刷新('预览'); });
    root.querySelector('#i4_tag').addEventListener('click', () => 发布('打标请求', {}));
    /* ③ 解析与点表 */
    root.querySelector('#i4_parse').addEventListener('click', () => 发布('解析请求', {}));
    root.querySelector('#i4_filter').addEventListener('change', () => 刷新('点表'));
    root.querySelector('#i4_jump').addEventListener('change', () => 刷新('点表'));
    /* ④ 总要求 */
    root.querySelector('#i4_req').addEventListener('input', () => { curSlot().req = root.querySelector('#i4_req').value; autoSave(); });
    root.querySelector('#i4_rn').addEventListener('input', () => { curSlot().rangeNote = root.querySelector('#i4_rn').value; autoSave(); });
    /* ⑤ 范围与批次 */
    root.querySelector('#i4_from').addEventListener('change', (ev) => { curSlot().range.from = Math.max(1, Number(ev.target.value) || 1); save(); 刷新('预览'); });
    root.querySelector('#i4_to').addEventListener('change', (ev) => { curSlot().range.to = Number(ev.target.value) || curSlot().tags.length; save(); 刷新('预览'); 刷新('全文'); });
    root.querySelector('#i4_skip').addEventListener('change', (ev) => { curSlot().params.skipDone = ev.target.checked; save(); 刷新('预览'); });
    root.querySelector('#i4_batch').addEventListener('change', (ev) => { curSlot().params.batch = Number(ev.target.value); save(); 刷新('预览'); });
    root.querySelector('#i4_gen').addEventListener('change', (ev) => { curSlot().params.genMode = ev.target.value; save(); });
    root.querySelector('#i4_atoms').addEventListener('change', (ev) => { curSlot().params.atomsRef = ev.target.checked; save(); });
    root.querySelector('#i4_all').addEventListener('click', () => {
        const s = curSlot();
        root.querySelector('#i4_from').value = 1; root.querySelector('#i4_to').value = s.tags.length;
        写槽({ range: { from: 1, to: s.tags.length } });
    });
    root.querySelector('#i4_undone').addEventListener('click', () => {
        const s = curSlot();
        root.querySelector('#i4_from').value = 1; root.querySelector('#i4_to').value = s.tags.length;
        root.querySelector('#i4_skip').checked = true;
        写槽({ range: { from: 1, to: s.tags.length }, params: { skipDone: true } });
        反馈('✅ 已设为全部范围+跳过已完成');
    });
    /* 成稿 */
    root.querySelector('#i4_go').addEventListener('click', () => {
        const r = 请求('成稿请求', {});
        if (!r.ok && r.error) 反馈('❌ 成稿: ' + r.error);
    });
    root.querySelector('#i4_abort').addEventListener('click', () => 发布('中止请求', {}));
    root.querySelector('#i4_errclear').addEventListener('click', () => {
        errLog.length = 0;
        const ez = root.querySelector('#i4_errors');
        if (ez) ez.textContent = '（已清空）';
        反馈('✅ 错误区已清空');
    });
    /* ⑦ 结果 */
    root.querySelector('#i4_view').addEventListener('change', () => 刷新('全文'));
    root.querySelector('#i4_copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(root.querySelector('#i4_out').value);
        反馈('✅ 已复制');
    });
    root.querySelector('#i4_dl_txt').addEventListener('click', () => 发布('导出请求', { kind: 'txt' }));
    root.querySelector('#i4_dl_exps').addEventListener('click', () => 发布('导出请求', { kind: 'exps' }));
    root.querySelector('#i4_dl_json').addEventListener('click', () => 发布('导出请求', { kind: 'json' }));
    root.querySelector('#i4_clear').addEventListener('click', () => {
        if (RUNSTATE.running.has(cfg().cur)) { 反馈('⏳ 本方案运行中, 请先中止'); return; }
        if (!confirm(`清空方案「${curSlot().name}」的全部内容?（版本槽一并清空, 可先导出备份）`)) return;
        cfg().slots[cfg().cur] = mkSlot(cfg().cur);
        renderAll(root);
        反馈('🧹 已清空本方案');
    });
}

bus.on('llm:progress', (d) => { 反馈(d.text); });
