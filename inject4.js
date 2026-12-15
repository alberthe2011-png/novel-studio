/* I4·方案工作台·一级壳
 * 职责: 三方案槽数据/页面框架/翻页/自动保存/撤销/子模块动态加载与容错
 * 二级子程序: i4_edit.js(编辑侧) i4_gen.js(生成侧), 与本文件同目录, 由壳动态加载
 * 校验锚点: 本文件最后一行是 bus.on('llm:progress', ...) 块的收尾 "});"
 */
import { project, save, bus } from './core.js';
import { dict } from './mask.js';


export const id = 'inject4';
export const title = 'I4·方案工作台（三方案·密度打标·范围分批·版本管理）';

const MAX_TAGS_HARD = 200;
const MAX_TAGS_SOFT = 120;
const WORD_MAX = 5000;
const WORD_MIN = 50;
const OUT_BUDGET = 6500;
const WIN_MAX = 5000;
const ECHO_THRESHOLD = 0.35;
const ADJ_GAP = 10;
const UNDO_MAX = 10;

let MROOT = null;
let MODE = 'txt';
let saveTimer = null;
let edApi = null, genApi = null;
const subErr = { '编辑': '', '生成': '' };
const RUNSTATE = { running: new Set(), waiting: [], curbatch: {}, abort: new Set() };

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

function esc(x) { return String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function autoSave(root) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        save();
        const el = document.querySelector('#i4_saved');
        if (el) el.textContent = '💾 已自动保存 ' + new Date().toLocaleTimeString();
    }, 500);
}

/* ---- 共享纯函数(壳持有, 子模块经 ctx 使用) ---- */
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
function allCodes() {
    const d = dict();
    return [...d.T1.map(x => x[0]), ...d.T2.map(x => x[0]), ...(d.RS || []).map(x => x[0]), ...(d.US || []).map(x => x[0])];
}

/* ---- UI helpers ---- */
function stat(root, m) { root.querySelector('#i4_stat').textContent = m; }
function setBar(root, ratio) { root.querySelector('#i4_bar').style.width = Math.round(Math.min(1, Math.max(0, ratio)) * 100) + '%'; }
function report(root, m) { stat(root, m); const el = root.querySelector('#i4_report'); if (el) el.textContent = m; }
function pushUndo(root) {
    const c = cfg(); const s = c.slots[c.cur];
    UNDO[c.cur].push({
        sourceText: s.sourceText, tags: s.tags, lastParse: s.lastParse,
        results: { ...s.results }, assembled: s.assembled
    });
    if (UNDO[c.cur].length > UNDO_MAX) UNDO[c.cur].shift();
}
function undoSlot(root) {
    const c = cfg(); const idx = c.cur; const s = c.slots[idx];
    const snap = UNDO[idx].pop();
    if (!snap) { stat(root, '↩ 没有可撤销的操作'); return; }
    Object.assign(s, snap);
    save(); renderAll(root);
    stat(root, '↩ 已撤销一步');
}
function renderStrip() {
    const c = cfg();
    const el = document.querySelector('#i4_strip');
    if (!el) return;
    const subs = [];
    subs.push(subErr['编辑'] ? `<span class="i4-strip-item err">❌编辑: ${esc(subErr['编辑']).slice(0, 50)}</span>` : `<span class="i4-strip-item">编辑✅</span>`);
    subs.push(subErr['生成'] ? `<span class="i4-strip-item err">❌生成: ${esc(subErr['生成']).slice(0, 50)}</span>` : `<span class="i4-strip-item">生成✅</span>`);
    const slots = c.slots.map((s, i) => {
        let st;
        if (RUNSTATE.running.has(i)) st = `⏳ ${RUNSTATE.curbatch[i] || '运行中'}`;
        else if (RUNSTATE.waiting.some(w => w.idx === i)) st = '⏸ 排队';
        else st = s.tags.length ? `✅ ${okCount(s)}/${s.tags.length}点` : '○ 空闲';
        const failN = Object.values(s.results).filter(r => r.status === 'failed').length;
        return `<span class="i4-strip-item${RUNSTATE.running.has(i) ? ' run' : ''}">${esc(s.name)}: ${st}${failN ? `(败${failN})` : ''}</span>`;
    }).join('');
    el.innerHTML = subs.join('') + slots;
    const go = document.querySelector('#i4_go');
    if (go) {
        const run = RUNSTATE.running.has(c.cur);
        go.disabled = run || !genApi;
        if (run) { if (!go.dataset.txt) go.dataset.txt = go.textContent; go.textContent = '⏳ 成稿中…'; }
        else if (go.dataset.txt) { go.textContent = go.dataset.txt; delete go.dataset.txt; }
    }
    const ab = document.querySelector('#i4_abort');
    if (ab) ab.disabled = !RUNSTATE.running.has(c.cur);
}

/* ---- 子模块共享上下文 ---- */
const ctx = {
    project, save, bus, cfg, curSlot,
    esc, parseTags, tagString, tagWords, noteText, normalizeTags, inDialogue,
    validateTags, tailSentences, shingleSet, dupRatio, findSeg, verifyExtract,
    rebuildAssembled, isDone, okCount, allCodes, dict,
    stat, setBar, report, autoSave, pushUndo, undoSlot, renderAll, renderStrip,
    getMode: () => MODE, mkSlot, RUNSTATE,
    C: { WORD_MIN, WORD_MAX, OUT_BUDGET, WIN_MAX, ECHO_THRESHOLD, ADJ_GAP }
};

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
    const safe = (f) => { try { f(root); } catch (e) { console.error('[I4 render]', e); } };
    if (edApi) { safe(() => edApi.renderMap(root)); safe(() => edApi.renderPoints(root)); safe(() => edApi.renderDensity(root)); safe(() => edApi.rerenderEditorPanel(root)); }
    if (genApi) { safe(() => genApi.renderPreview(root)); safe(() => genApi.renderBatches(root)); safe(() => genApi.renderVersions(root)); safe(() => genApi.renderOut(root)); }
    renderStrip();
}

function doParse(root) {
    const s = curSlot();
    s.sourceText = root.querySelector('#i4_src').value;
    const tags = parseTags(s.sourceText);
    const v = validateTags(s.sourceText, tags);
    if (v.hard.length) { save(); renderAll(root); stat(root, '❌ ' + v.hard.join('；')); return; }
    const prevCount = s.tags.length;
    s.tags = tags; s.lastParse = s.sourceText;
    if (prevCount && prevCount !== tags.length) { s.results = {}; s.assembled = ''; }
    s.range = { from: 1, to: tags.length };
    save(); renderAll(root);
    stat(root, `✅ 解析到${tags.length}个注入点${v.warns.length ? '｜⚠ 警告见点表' : ''}。写总要求 → 选范围 → 成稿`);
}

/* ================= CSS ================= */
const CSS4 = `.i4-strip{display:flex;gap:4px;flex-wrap:wrap;font-size:11px;margin-bottom:4px}
.i4-strip-item{border:1px solid var(--SmartThemeBorderColor,#444);border-radius:6px;padding:1px 6px}
.i4-strip-item.run{border-color:#c8a24a;color:#e7c877}
.i4-strip-item.err{border-color:#a33;color:#e77}
.i4-row{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:6px 0}
.i4-row>*{flex:0 0 auto}
.i4-num{width:64px}
.i4-sel{max-width:180px}
.i4-btn{padding:5px 10px}
.i4-btn.primary{flex:1 1 auto;text-align:center}
.i4-pagetitle{font-weight:700;cursor:pointer;min-width:120px}
.i4-chip{display:inline-block;background:#3b2f63;color:#dcd6ff;border:1px solid #6b5ba8;border-radius:10px;padding:0 8px;margin:1px 2px;cursor:pointer;font-size:12px;user-select:none;-webkit-user-select:none}
.i4-chip.empty{background:#2a2d33;color:#9aa0a8;border-color:#3a3f47}
.i4-chip.on{background:#5b4bb0;color:#fff}
.i4-chip.delsel{background:#8a2b2b;color:#ffd6d6;border-color:#c76a6a}
.i4-map{max-height:320px;overflow:auto;border:1px solid #2c2e34;border-radius:6px;padding:8px;line-height:2;font-size:13px}
.i4-delbar{background:#4a1f1f;border:1px solid #a33;border-radius:6px;padding:4px 8px;margin-bottom:6px;font-size:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.i4-edpanel{border:1px solid #6b5ba8;border-radius:8px;padding:10px;margin-top:8px;background:#1d1a2b}
.i4-edpanel label{display:block;margin-top:6px;font-weight:600;font-size:12px}
.i4-edhead{display:flex;justify-content:space-between;align-items:center;font-weight:700}
details.i4-sec{border:1px solid #2c2e34;border-radius:8px;padding:6px 10px;margin-top:8px}
details.i4-sec summary{cursor:pointer;font-weight:700}
.i4-boxed{border:1px solid #2c2e34;border-radius:8px;padding:6px 10px;margin-top:8px}`;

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
  <div class="ne-status">每页一个独立方案, 三页可同时运行; 点说明=该点最高指令(与总要求同级)。全部输入自动保存。点图: 单击编辑·长按删除; 文本: 点标签内也可编辑。</div>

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

  <details class="i4-sec">
    <summary>③ 点表（✕删点·结果平移保留）</summary>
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
  </div>

  <details class="i4-sec">
    <summary>⑥ 批次状态（失败批可单独重试）</summary>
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
    wireEdit(root);
    wireGen(root);
    renderAll(root);
    loadSubs(root);
}

async function loadSubs(root) {
    try {
        const m = await import('./i4_edit.js');
        edApi = m.init(ctx);
        subErr['编辑'] = '';
    } catch (e) { subErr['编辑'] = String((e && e.message) || e); console.error('[I4] i4_edit.js 加载失败', e); }
    renderStrip();
    try {
        const m = await import('./i4_gen.js');
        genApi = m.init(ctx);
        subErr['生成'] = '';
    } catch (e) { subErr['生成'] = String((e && e.message) || e); console.error('[I4] i4_gen.js 加载失败', e); }
    renderStrip();
    renderAll(root);
}

function wireShell(root) {
    root.querySelector('#i4_conc').addEventListener('change', (ev) => { cfg().settings.maxConc = Number(ev.target.value) || 0; save(); });
    root.querySelector('#i4_prev').addEventListener('click', () => { cfg().cur = (cfg().cur + 2) % 3; renderAll(root); });
    root.querySelector('#i4_next').addEventListener('click', () => { cfg().cur = (cfg().cur + 1) % 3; renderAll(root); });
    root.querySelector('#i4_page').addEventListener('click', () => {
        const s = curSlot();
        const n = prompt('方案名称:', s.name);
        if (n) { s.name = n.trim() || s.name; save(); renderAll(root); renderStrip(); }
    });
    root.querySelector('#i4_src').addEventListener('input', () => { curSlot().sourceText = root.querySelector('#i4_src').value; autoSave(root); });
    root.querySelector('#i4_src').addEventListener('click', () => {
        if (MODE !== 'txt' || !edApi) return;
        const s = curSlot(); if (!s.tags.length) return;
        const ta = root.querySelector('#i4_src');
        const pos = ta.selectionStart ?? -1;
        if (pos < 0) return;
        const t = s.tags.find(x => pos >= x.pos - 3 && pos <= x.pos + x.len + 3);
        if (t) edApi.openEditor(root, t.seq);
    });
    root.querySelector('#i4_req').addEventListener('input', () => { curSlot().req = root.querySelector('#i4_req').value; autoSave(root); });
    root.querySelector('#i4_rn').addEventListener('input', () => { curSlot().rangeNote = root.querySelector('#i4_rn').value; autoSave(root); });
    root.querySelector('#i4_from').addEventListener('change', (ev) => { curSlot().range.from = Math.max(1, Number(ev.target.value) || 1); save(); if (genApi) genApi.renderPreview(root); });
    root.querySelector('#i4_to').addEventListener('change', (ev) => { curSlot().range.to = Number(ev.target.value) || curSlot().tags.length; save(); if (genApi) genApi.renderPreview(root); });
    root.querySelector('#i4_skip').addEventListener('change', (ev) => { curSlot().params.skipDone = ev.target.checked; save(); if (genApi) genApi.renderPreview(root); });
    root.querySelector('#i4_batch').addEventListener('change', (ev) => { curSlot().params.batch = Number(ev.target.value); save(); if (genApi) genApi.renderPreview(root); });
    root.querySelector('#i4_gen').addEventListener('change', (ev) => { curSlot().params.genMode = ev.target.value; save(); });
    root.querySelector('#i4_atoms').addEventListener('change', (ev) => { curSlot().params.atomsRef = ev.target.checked; save(); });
    root.querySelector('#i4_all').addEventListener('click', () => {
        const s = curSlot();
        root.querySelector('#i4_from').value = 1; root.querySelector('#i4_to').value = s.tags.length;
        s.range = { from: 1, to: s.tags.length }; save(); if (genApi) genApi.renderPreview(root);
    });
    root.querySelector('#i4_undone').addEventListener('click', () => {
        const s = curSlot();
        root.querySelector('#i4_from').value = 1; root.querySelector('#i4_to').value = s.tags.length;
        root.querySelector('#i4_skip').checked = true; s.params.skipDone = true;
        s.range = { from: 1, to: s.tags.length }; save(); if (genApi) genApi.renderPreview(root);
        stat(root, '✅ 已设为全部范围+跳过已完成');
    });
    root.querySelector('#i4_parse').addEventListener('click', () => doParse(root));
    root.querySelector('#i4_undo').addEventListener('click', () => undoSlot(root));
}

function wireEdit(root) {
    const E = () => edApi;
    root.querySelector('#i4_load').addEventListener('click', () => { if (E()) E().loadS1(root); });
    root.querySelector('#i4_file').addEventListener('change', (ev) => { if (E()) E().loadFile(root, ev); });
    root.querySelector('#i4_ins').addEventListener('click', () => { if (E()) E().insertTag(root); });
    root.querySelector('#i4_delcaret').addEventListener('click', () => { if (E()) E().deleteTagCaret(root); });
    root.querySelector('#i4_norm').addEventListener('click', () => { if (E()) E().normalizeRun(root); });
    root.querySelector('#i4_m_txt').addEventListener('click', () => { MODE = 'txt'; renderAll(root); });
    root.querySelector('#i4_m_map').addEventListener('click', () => {
        const s = curSlot();
        if (s.sourceText !== s.lastParse) stat(root, '⚠ 文本有改动未解析, 点图按上次解析显示; 建议先「解析标签」');
        MODE = 'map'; renderAll(root);
    });
    root.querySelector('#i4_strategy').addEventListener('change', (ev) => { curSlot().tagger.strategy = ev.target.value; save(); });
    root.querySelector('#i4_count').addEventListener('change', (ev) => { curSlot().tagger.count = Math.max(1, Math.min(200, Number(ev.target.value) || 10)); save(); });
    root.querySelector('#i4_spacing').addEventListener('change', (ev) => { curSlot().tagger.spacing = Number(ev.target.value) || 0; save(); });
    root.querySelector('#i4_bonus').addEventListener('change', (ev) => {
        const v = ev.target.value; const bc = root.querySelector('#i4_bonus_c');
        if (v === 'custom') { bc.style.display = ''; curSlot().tagger.bonus = Math.min(500, Math.max(0, Number(bc.value) || 0)); }
        else { bc.style.display = 'none'; curSlot().tagger.bonus = Number(v) || 0; }
        save();
    });
    root.querySelector('#i4_bonus_c').addEventListener('change', (ev) => { curSlot().tagger.bonus = Math.min(500, Math.max(0, Number(ev.target.value) || 0)); save(); });
    root.querySelector('#i4_window').addEventListener('change', (ev) => {
        const v = ev.target.value; const wc = root.querySelector('#i4_window_c');
        if (v === 'custom') { wc.style.display = ''; curSlot().tagger.window = Math.min(5000, Math.max(100, Number(wc.value) || 500)); }
        else { wc.style.display = 'none'; curSlot().tagger.window = Number(v) || 500; }
        save(); if (E()) E().renderDensity(root);
    });
    root.querySelector('#i4_window_c').addEventListener('change', (ev) => { curSlot().tagger.window = Math.min(5000, Math.max(100, Number(ev.target.value) || 500)); save(); if (E()) E().renderDensity(root); });
    root.querySelector('#i4_pw').addEventListener('change', (ev) => {
        const v = ev.target.value; const pc = root.querySelector('#i4_pw_c');
        if (v === 'custom') { pc.style.display = ''; curSlot().params.defWords = Math.min(5000, Math.max(50, Number(pc.value) || 300)); }
        else { pc.style.display = 'none'; curSlot().params.defWords = Number(v) || 300; }
        save(); if (E()) E().renderPoints(root); if (genApi) genApi.renderPreview(root);
    });
    root.querySelector('#i4_pw_c').addEventListener('change', (ev) => { curSlot().params.defWords = Math.min(5000, Math.max(50, Number(ev.target.value) || 300)); save(); if (E()) E().renderPoints(root); if (genApi) genApi.renderPreview(root); });
    root.querySelector('#i4_tag').addEventListener('click', () => { if (E()) E().autoTagRun(root); });
    root.querySelector('#i4_filter').addEventListener('change', () => { if (E()) E().renderPoints(root); });
    root.querySelector('#i4_jump').addEventListener('change', () => { if (E()) E().renderPoints(root); });
}

function wireGen(root) {
    const G = () => genApi;
    root.querySelector('#i4_go').addEventListener('click', () => {
        if (!G()) { stat(root, '❌ 生成子模块未加载: ' + (subErr['生成'] || '未知错误')); return; }
        G().submitCurrent(root);
    });
    root.querySelector('#i4_abort').addEventListener('click', () => { if (G()) G().abort(root); });
    root.querySelector('#i4_view').addEventListener('change', () => { if (G()) G().renderOut(root); });
    root.querySelector('#i4_copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(root.querySelector('#i4_out').value);
        stat(root, '✅ 已复制');
    });
    root.querySelector('#i4_dl_txt').addEventListener('click', () => { if (G()) G().exportTxt(root); });
    root.querySelector('#i4_dl_exps').addEventListener('click', () => { if (G()) G().exportExps(root); });
    root.querySelector('#i4_dl_json').addEventListener('click', () => { if (G()) G().exportJSON(root); });
    root.querySelector('#i4_clear').addEventListener('click', () => { if (G()) G().clearSlot(root); });
}

bus.on('llm:progress', (d) => {
    const c = cfg();
    RUNSTATE.running.forEach(idx => {
        if (c.cur !== idx) return;
        const el = document.querySelector('#i4_stat');
        if (el) el.textContent = d.text;
    });
});
