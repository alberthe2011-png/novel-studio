import { project, save, bus, llm, safeJSON, REFUSAL, download } from './core.js';
import { maskText, unmaskText, dict, LEGEND } from './mask.js';


export const id = 'inject2';
export const title = 'I2·多点注入（打标+总纲+方案+逐点织入）';

/* 【多原子改造版】相对原版共5处改动(均带【多原子】标注):
 * ① normalizePlanEntry: 原子字段兼容 原子s数组/原子数组/旧字符串 → 统一存 原子s
 * ② genPlan 输出格式: 允许AI为每点填多个原子名
 * ③ 新增 atomNamesOf/enrichAtoms: 逐点生成时把绑定原子的完整细节并入方案JSON(旧版只传名字, 模型看不到步骤)
 * ④ savePlan: 原子校验兼容数组
 * ⑤ 点表显示: 展示多原子名 */

/* ================= 调参区 ================= */
const MAX_TAGS_HARD = 20;
const MAX_TAGS_SOFT = 8;
const RETRY_RATIO = 0.5;      // 输出低于目标此比例 → 过短, 同档反馈重试一次
const DUP_NGRAM = 10;         // 复述检测 n-gram 长度
const DUP_THRESHOLD = 0.2;    // 复述判定阈值(重合率)
const MAX_SURPRISE = 2;       // 意外元素整跑上限(超限仅警告)
const POOL_ATOM_TOP = 30;     // 原子库摘要截断数(按张力取前N)
const ATOM_DETAIL_CAP = 5000; // 【多原子】逐点原子细节并入方案JSON的字数上限(超过降级为紧凑版)
const FUNC_W = { '铺垫': 0.8, '升级': 1, '顶点': 1.3, '回退': 0.6, '喘息': 0.7, '意外': 0.7, '翻转': 0.9 };
const FUNC_I = { '铺垫': [1, 3], '升级': [4, 6], '顶点': [7, 9], '回退': [3, 4], '喘息': [2, 4], '意外': [4, 7], '翻转': [5, 8] };
const ARC_TEMPLATES = ['波浪', '双峰', '悬停', '拉锯', '意外中断', '骤冷骤热'];

/* 内置词表: 只是候选池的默认预填内容, 用户可在面板自由增删改 */
const ELEMS = {
    light: ['舌吻/深吻', '耳后舔舐', '隔布抚摸', '大腿内侧游走', '指尖逗弄', '颈侧吮吻', '失神翻白', '弓身绷直', '腿软发颤'],
    mid: ['手交', '指奸', '足交', '腿交', '浅口交', '乳交', '隔布到探入的渐进爱抚'],
    heavy: ['深喉口交', '后入', '骑乘', '正常位结合', '肛交/臀位', '边缘控制', '道具使用', '双穴同用'],
    verbal: ['命令式淫语', '羞耻撩拨', '哄诱低语', '耳边脏话', '喘到断句的呻吟', '称呼突变'],
    mem: ['由当下触感勾起的闪回(1~3句)', '镜中看到自己的样子', '突然的声响/电话', '物件滑落', '姿势调整的狼狈瞬间'],
    surprise: ['险些被听到的惊险', '电话/敲门打断', '姿势滑脱重来', '意外敏感点被发现', '羞耻感回涌', '突然的温柔/粗暴翻转']
};
const DEFAULT_POOL_TEXT = [
    ...ELEMS.light.map(x => x + '|轻'),
    ...ELEMS.mid.map(x => x + '|中'),
    ...ELEMS.heavy.map(x => x + '|重'),
    ...ELEMS.verbal.map(x => x + '|语言'),
    ...ELEMS.mem.map(x => x + '|回忆'),
    ...ELEMS.surprise.map(x => x + '|意外')
].join('\n');

let running2 = false;
let aborted2 = false;
let MROOT = null;
const RUNNING = new Set();
const BUSY_BTNS = ['#i2_aioutline', '#i2_plan', '#i2_go', '#i2_redoall'];

function cfg() {
    const p = project();
    const c = p.artifacts.inject2 ??= {
        sourceText: '', tags: [], masterOutline: '',
        planMeta: null, plan: null, candidates: [],
        settings: {},
        results: {}, assembled: '', lastParse: ''
    };
    c.settings ??= {};
    c.settings.anchorN ??= 150;
    c.settings.genMode ??= 'masked';
    c.settings.pointWords ??= 400;
    c.settings.syncMode ??= 'parallel';
    c.settings.concurrency ??= 3;
    c.settings.arcTpl ??= 'auto';
    c.settings.elemPoolText ??= DEFAULT_POOL_TEXT;
    c.candidates ??= [];
    return c;
}

function getPool() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
function charList() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }
function stateTextOf(name) { let o = ''; bus.emit('characters:stateText', { name, set: v => { o = v; } }); return o; }
function speechOf(name) { let o = ''; bus.emit('characters:speech', { name, set: v => { o = v; } }); return o; }
function getIR() { let o = {}; bus.emit('extract:ir', { set: v => { o = v || {}; } }); return o; }
function chapters() { return project().artifacts.s5_chapters || []; }

const isRefusal = (raw) => !!raw && REFUSAL.test(raw) && !/[{\[]/.test(raw);
const shuffle = a => a.slice().sort(() => Math.random() - 0.5);

/* ---- 反馈: 状态行 + 按钮旁的曲线行双写, busy 时按钮变字禁用 ---- */
function stat(root, m) { root.querySelector('#i2_stat').textContent = m; }
function report(root, m) {
    stat(root, m);
    const cv = root.querySelector('#i2_curve');
    if (cv) cv.textContent = m;
}
function setBusy(root, busy, label) {
    BUSY_BTNS.forEach(s => {
        const b = root.querySelector(s);
        if (!b) return;
        if (busy) {
            if (!b.dataset.txt) b.dataset.txt = b.textContent;
            b.disabled = true;
            b.textContent = label || '⏳ 生成中…';
        } else {
            b.disabled = false;
            if (b.dataset.txt) { b.textContent = b.dataset.txt; delete b.dataset.txt; }
        }
    });
}
function setBar(root, ratio) { root.querySelector('#i2_bar').style.width = Math.round(Math.min(1, Math.max(0, ratio)) * 100) + '%'; }

/* ================= 标签解析与校验 ================= */
const TAG_RE = /(?:<<|《《|\[\[|【|〔|〖)\s*注入\s*(\d{1,3})\s*(?:[|｜:：]([^>\]】》〕〗\n]*))?\s*(?:>>|》》|\]\]|】|〕|〗)/g;
const QUOTE_PAIRS = [['「', '」'], ['『', '』'], ['“', '”'], ['‘', '’']];

function parseTags(text) {
    const raw = [];
    TAG_RE.lastIndex = 0;
    let m;
    while ((m = TAG_RE.exec(text || '')) !== null)
        raw.push({ pos: m.index, len: m[0].length, num: Number(m[1]), note: (m[2] || '').trim() });
    return raw.map((t, i) => ({ seq: i + 1, pos: t.pos, len: t.len, note: t.note, textNum: t.num }));
}

function normalizeTags(text) {
    const tags = parseTags(text);
    let out = text;
    for (let i = tags.length - 1; i >= 0; i--) {
        const t = tags[i];
        out = out.slice(0, t.pos) + `<<注入${t.seq}${t.note ? '|' + t.note : ''}>>` + out.slice(t.pos + t.len);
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
    if (!tags.length) hard.push('未找到任何标签: 用「➕ 光标处插入标签」打标, 或手写 <<注入1>>');
    if (tags.length > MAX_TAGS_HARD) hard.push(`标签数${tags.length}超过上限${MAX_TAGS_HARD}, 请拆分处理`);
    tags.forEach((t, i) => {
        if (t.note.length > 40) warns.push({ seq: t.seq, msg: '内联备注过长, 建议移入方案表' });
        if (inDialogue(text, t.pos)) warns.push({ seq: t.seq, msg: '疑似位于对话引号内, 可能撕裂台词' });
        if (t.pos < 10 || t.pos > text.length - 10) warns.push({ seq: t.seq, msg: '距文首/文尾过近, 上下文锚不足' });
        const prev = tags[i - 1];
        if (prev && t.pos - (prev.pos + prev.len) < 50) warns.push({ seq: t.seq, msg: '与上一标签相距不足50字, 建议拉开或合并' });
    });
    if (tags.length > MAX_TAGS_SOFT) warns.push({ seq: 0, msg: `标签数${tags.length}超过建议值${MAX_TAGS_SOFT}, 点多会稀释连贯性` });
    return { hard, warns };
}

function tailSentences(text) {
    const m = String(text || '').match(/[^。！？…]+[。！？…]/g) || [];
    return (m.slice(-2).join('') || String(text || '').slice(-160)).trim();
}

/* ---- 复述检测 ---- */
function shingleSet(t, n) {
    const s = new Set();
    t = t || '';
    for (let i = 0; i + n <= t.length; i++) s.add(t.slice(i, i + n));
    return s;
}
function dupRatio(text, ref) {
    const rs = shingleSet(ref, DUP_NGRAM);
    if (!rs.size) return 0;
    const t = text || '';
    let hit = 0, tot = 0;
    for (let i = 0; i + DUP_NGRAM <= t.length; i++) { tot++; if (rs.has(t.slice(i, i + DUP_NGRAM))) hit++; }
    return tot ? hit / tot : 0;
}

/* ================= 弧线模板: 功能序列 ================= */
function fnSeq(tpl, n) {
    if (n <= 0) return [];
    if (n === 1) return ['顶点'];
    const seq = new Array(n).fill('升级');
    seq[0] = '铺垫'; seq[n - 1] = '顶点';
    const mid = [];
    for (let i = 1; i <= n - 2; i++) mid.push(i);
    if (tpl === '双峰') {
        const p1 = Math.max(1, Math.floor((n - 1) / 2));
        mid.forEach(i => { seq[i] = i === p1 ? '顶点' : (i === p1 + 1 && i < n - 1 ? '喘息' : '升级'); });
    } else if (tpl === '悬停') {
        mid.forEach((i, j) => { seq[i] = j % 2 === 0 ? '升级' : '回退'; });
    } else if (tpl === '拉锯') {
        const flip = Math.max(1, Math.min(n - 2, Math.round(1 + (n - 2) * 0.6)));
        mid.forEach(i => { seq[i] = i === flip ? '翻转' : ['升级', '顶点'][(i - 1) % 2]; });
    } else if (tpl === '意外中断') {
        const mi = Math.max(1, Math.floor(n / 2));
        mid.forEach(i => { seq[i] = i === mi ? '意外' : '升级'; });
    } else if (tpl === '骤冷骤热') {
        mid.forEach((i, j) => { seq[i] = j % 2 === 0 ? '顶点' : '回退'; });
    } else {
        mid.forEach((i, j) => { seq[i] = ['升级', '顶点', '回退'][j % 3]; });
    }
    return seq;
}

/* ================= 候选池解析与掷骰 ================= */
function parsePool(text) {
    const main = [], verbal = [], mem = [], sur = [];
    (text || '').split('\n').map(s => s.trim()).filter(Boolean).forEach(line => {
        const idx = line.lastIndexOf('|');
        let name = line, tag = '';
        if (idx > 0) { name = line.slice(0, idx).trim(); tag = line.slice(idx + 1).trim(); }
        if (!name) return;
        if (tag === '语言') verbal.push(name);
        else if (tag === '回忆' || tag === '事件') mem.push(name);
        else if (tag === '意外') sur.push(name);
        else main.push({ name, tier: tag === '轻' ? 'light' : tag === '重' ? 'heavy' : 'mid' });
    });
    return { main, verbal, mem, sur };
}
function atomTier(a) {
    const t = Number(a.tension ?? a.张力值 ?? 5);
    return t <= 3 ? 'light' : (t >= 7 ? 'heavy' : 'mid');
}
function pickEx(arr, usedSet) {
    const a = arr.filter(x => x && !usedSet.has(x));
    if (!a.length) return '';
    const v = a[Math.floor(Math.random() * a.length)];
    usedSet.add(v);
    return v;
}
function sampleCandidates(P, seq, n) {
    const pool = getPool();
    const tiers = { light: [], mid: [], heavy: [] };
    P.main.forEach(e => tiers[e.tier].push(e.name));
    pool.forEach(a => tiers[atomTier(a)].push(a.name));
    const usedNow = new Set();
    const cand = [];
    for (let i = 0; i < n; i++) {
        const fn = seq ? seq[i] : '升级';
        const tier = (fn === '顶点' || fn === '翻转') ? 'heavy' : (['铺垫', '喘息', '回退'].includes(fn) ? 'light' : 'mid');
        const main = [pickEx(tiers[tier], usedNow), pickEx(tiers[tier], usedNow), pickEx(tiers[tier], usedNow)].filter(Boolean);
        const verbal = P.verbal.length ? [pickEx(P.verbal, usedNow), pickEx(P.verbal, usedNow)].filter(Boolean) : [];
        const mem = (P.mem.length && Math.random() < 0.45) ? pickEx(P.mem, usedNow) : '';
        const sur = (P.sur.length && (fn === '意外' || fn === '翻转')) ? pickEx(P.sur, usedNow) : '';
        cand.push({ fn, main, verbal, mem, sur });
    }
    return cand;
}

/* ================= 方案条目 ================= */
function normalizePlanEntry(e, i, c, opts = {}) {
    e = e || {};
    const meta = c.planMeta || {};
    const fixedSeq = Array.isArray(meta.功能序列) ? meta.功能序列 : null;
    let fn = opts.forceFn && fixedSeq ? (FUNC_W[fixedSeq[i]] ? fixedSeq[i] : '') : '';
    if (!fn) fn = FUNC_W[e.功能] ? e.功能 : '';
    const w = fn ? FUNC_W[fn] : 1;
    const base = c.settings.pointWords || 400;
    let words = Number(e.字数);
    if (!opts.respectWords || !words || words < 100 || words > 3000)
        words = Math.min(3000, Math.max(100, Math.round(base * w / 10) * 10));
    const I = fn ? FUNC_I[fn] : [4, 6];
    let sv = Number(e.强度值);
    if (!sv || sv < I[0] || sv > I[1]) sv = Math.round((I[0] + I[1]) / 2);
    const cd = c.candidates[i] || {};
    const sc = e.状态变化 || {};
    const zs = e.起止状态 || {};
    /* 【多原子】原子字段兼容三种形态: 原子s数组 / 原子数组 / 原子字符串(旧方案), 统一存 原子s */
    const atomsArr = Array.isArray(e.原子s) ? e.原子s.map(x => String(x).trim()).filter(Boolean)
        : Array.isArray(e.原子) ? e.原子.map(x => String(x).trim()).filter(Boolean)
        : (String(e.原子 || '').trim() ? [String(e.原子).trim()] : []);
    return {
        tag: i + 1,
        功能: fn,
        主题: String(e.主题 || ''),
        原子: atomsArr[0] || '',
        原子s: atomsArr,
        主元素: String(e.主元素 || (cd.main && cd.main[0]) || ''),
        辅元素: String(e.辅元素 || ''),
        语言元素: String(e.语言元素 || (cd.verbal && cd.verbal[0]) || ''),
        回忆事件: String(e.回忆事件 || cd.mem || ''),
        意外: String(e.意外 || cd.sur || ''),
        谁主动: String(e.谁主动 || ''),
        字数: words,
        强度值: sv,
        含台词: e.含台词 !== false,
        状态变化: { 温度: Number(sc.温度) || 0, 衣物状态: String(sc.衣物状态 || ''), 筹码: String(sc.筹码 || '') },
        既有节点: Array.isArray(e.既有节点) ? e.既有节点.map(String).slice(0, 6) : [],
        起止状态: { 始: String(zs.始 || ''), 止: String(zs.止 || '') },
        承上: String(e.承上 || ''),
        启下: String(e.启下 || ''),
        备注: String(e.备注 || '')
    };
}

/* ================= 渲染 ================= */
function renderChapters(root) {
    const sel = (root || MROOT);
    const el = sel && sel.querySelector ? sel.querySelector('#i2_chsel') : null;
    if (!el) return;
    const chs = chapters();
    el.innerHTML = chs.length ? chs.map((ch, i) => `<option value="${i}">第${ch.no}章·${ch.标题 || ''}</option>`).join('') : '<option value="">（无章节卡）</option>';
}

function renderTagTable(root, v) {
    const c = cfg();
    const el = root.querySelector('#i2_tags');
    if (!c.tags.length) { el.textContent = '（未解析）'; return; }
    const warnMap = {};
    ((v && v.warns) || []).forEach(w => { (warnMap[w.seq] ??= []).push(w.msg); });
    const rows = c.tags.map(t => {
        const snip = c.sourceText.slice(Math.max(0, t.pos - 15), t.pos + t.len + 15).replace(/\n+/g, ' ');
        const w = (warnMap[t.seq] || []).join('；');
        return `<div>第${t.seq}点｜位置${t.pos}｜${w ? '⚠ ' + w : '✅'}｜…${snip}…${t.note ? '｜备注:' + t.note : ''}</div>`;
    }).join('');
    const softLine = warnMap[0] ? `<div style="color:#e2a35f">⚠ ${warnMap[0].join('；')}</div>` : '';
    const hardLine = v && v.hard.length ? `<div style="color:#e77">❌ ${v.hard.join('；')}</div>` : '';
    el.innerHTML = rows + softLine + hardLine;
}

function renderCurve(root) {
    const c = cfg();
    const el = root.querySelector('#i2_curve');
    if (!c.plan || !c.plan.length) { el.textContent = ''; return; }
    const sum = c.plan.reduce((s, x) => s + x.字数, 0);
    el.textContent = `模板: ${(c.planMeta || {}).弧线模板 || 'auto'} ｜ 功能: ${c.plan.map(x => x.功能 || '·').join('·')} ｜ 强度: ${c.plan.map(x => x.强度值).join('/')} ｜ 字数: ${c.plan.map(x => x.字数).join('/')}（合计${sum}）`;
}

function renderPoints(root) {
    const c = cfg();
    const el = root.querySelector('#i2_points');
    if (!c.plan || !c.plan.length) { el.textContent = ''; return; }
    el.innerHTML = c.plan.map((e, i) => {
        const k = i + 1;
        const r = c.results[k];
        const s = RUNNING.has(k) ? '🔄 生成中…' : !r ? '⏳ 未生成' : r.status === 'ok'
            ? `✅ ${r.attempt} ${r.text.length}字${r.note ? ' ' + r.note : ''}`
            : `❌ ${r.note}`;
        /* 【多原子】点表展示该点绑定的全部原子名 */
        const atomsShow = (Array.isArray(e.原子s) && e.原子s.length) ? e.原子s.join('/') : (e.原子 || '');
        return `<div class="ns-row"><span style="flex:4;min-width:220px">第${k}点(${e.功能 || '自由'})｜强度${e.强度值}·约${e.字数}字｜${atomsShow || e.主元素 || '总纲驱动'}｜${e.主题 || ''}<br>${s}</span><button class="menu_button" data-rk="${k}" style="flex:0 0 96px">🔄 重生成</button></div>`;
    }).join('');
    el.querySelectorAll('button[data-rk]').forEach(b => b.addEventListener('click', async () => {
        if (running2) { stat(root, '⏳ 已有任务运行中, 请等待完成'); return; }
        const k = Number(b.dataset.rk);
        running2 = true; aborted2 = false;
        setBusy(root, true, '⏳ 重生成中…');
        const r = await runPoint(root, k, false);
        running2 = false; setBusy(root, false);
        if (r && r.status === 'ok') {
            const cc = cfg();
            const hasDown = cc.plan.some((_, i) => i + 1 > k && cc.results[i + 1] && cc.results[i + 1].status === 'ok');
            if (hasDown && (cc.settings.syncMode === 'chain') && confirm(`第${k}点已更新。后续点基于旧前情生成, 是否连锁重生成第${k + 1}…${cc.plan.length}点?`)) {
                running2 = true; aborted2 = false;
                setBusy(root, true, '⏳ 连锁重生成中…');
                for (let j = k + 1; j <= cc.plan.length; j++) {
                    if (aborted2) break;
                    await runPoint(root, j, false);
                    setBar(root, j / cc.plan.length);
                }
                running2 = false; setBusy(root, false);
            }
        }
    }));
}

/* ================= 拼装 ================= */
function buildFull() {
    const c = cfg();
    let t = c.sourceText;
    for (let i = c.tags.length - 1; i >= 0; i--) {
        const tg = c.tags[i];
        const r = c.results[tg.seq];
        t = t.slice(0, tg.pos) + (r && r.status === 'ok' ? r.text : `<<注入${tg.seq}>>`) + t.slice(t.pos + tg.len);
    }
    return t;
}

function allCodes() {
    const d = dict();
    return [...d.T1.map(x => x[0]), ...d.T2.map(x => x[0]), ...(d.RS || []).map(x => x[0]), ...(d.US || []).map(x => x[0])];
}

function assemble(root) {
    const c = cfg();
    if (!c.sourceText || !c.tags.length) return;
    const view = root.querySelector('#i2_view').value;
    let out = '';
    if (view === 'full') {
        out = buildFull();
        c.assembled = out;
        const codes = allCodes();
        const found = (out.match(/\[[A-Za-z][A-Za-z-]*\]/g) || []).filter(x => codes.includes(x));
        if (found.length) stat(root, `⚠ 拼装稿有${found.length}处未还原代号: ${[...new Set(found)].slice(0, 6).join(' ')}`);
        save();
    } else if (view === 'marked') {
        let t = c.sourceText;
        for (let i = c.tags.length - 1; i >= 0; i--) {
            const tg = c.tags[i];
            t = t.slice(0, tg.pos) + `【注入${tg.seq}】` + t.slice(t.pos + tg.len);
        }
        out = t;
    } else {
        out = c.tags.map(tg => {
            const r = c.results[tg.seq];
            const pre = c.sourceText.slice(Math.max(0, tg.pos - 30), tg.pos).replace(/\n+/g, ' ');
            const post = c.sourceText.slice(tg.pos + tg.len, tg.pos + tg.len + 30).replace(/\n+/g, ' ');
            return `【注入${tg.seq}】(上文: …${pre})\n${r && r.status === 'ok' ? r.text : '(未生成)'}\n(下文: ${post}…)`;
        }).join('\n\n————\n\n');
    }
    root.querySelector('#i2_out').value = out;
}

/* ================= 步骤逻辑 ================= */
function doParse(root) {
    const c = cfg();
    c.sourceText = root.querySelector('#i2_src').value;
    const tags = parseTags(c.sourceText);
    const v = validateTags(c.sourceText, tags);
    if (v.hard.length) { renderTagTable(root, v); stat(root, '❌ ' + v.hard.join('；')); return; }
    const prevCount = c.tags.length;
    c.tags = tags;
    c.lastParse = c.sourceText;
    if (prevCount && prevCount !== tags.length) {
        c.plan = null; c.candidates = [];
        c.results = {};
        c.assembled = '';
        stat(root, `点数${prevCount}→${tags.length}, 旧方案/结果已作废`);
    }
    save();
    renderTagTable(root, v);
    renderCurve(root);
    renderPoints(root);
    if (tags.length) stat(root, `✅ 解析到${tags.length}个注入点${v.warns.length ? `｜⚠ ${v.warns.length}条警告见点表` : ''}。下一步: 写总纲 → 生成方案`);
    assemble(root);
}

async function genOutline(root) {
    const c = cfg();
    const p = project();
    const text = c.sourceText;
    let excerpt = text.slice(0, 300);
    c.tags.forEach(t => {
        excerpt += `\n…${text.slice(Math.max(0, t.pos - 150), t.pos)}<<注入${t.seq}>>${text.slice(t.pos + t.len, t.pos + t.len + 150)}…\n`;
    });
    const m = maskText(excerpt, p.mask.level === 'off' ? 'soft' : p.mask.level, p.mask.customWords);
    report(root, '📨 拟纲请求已发出, 等待模型首字节…');
    const raw = await llm(`你是NSFW小说注入策划。用户在原文中打了${c.tags.length}个注入点, 请写一份「注入总纲」供后续逐点编排使用。
总纲需包含: ①本段推进目标与关系弧线 ②节奏安排(要有起伏/波折/意外/回退, 不许一条直线) ③各点分工暗示 ④玩法元素方向(不限任何库, 你自由发挥) ⑤笔调与禁忌。
只输出总纲正文(200字以内, 分行书写), 不解释。
【原文速览】(敏感词已代号化)
${m.text}
${p.requirements ? '【用户需求·最高优先级】\n' + p.requirements : ''}`, { label: 'AI拟纲' });
    if (isRefusal(raw)) { report(root, '❌ 拟纲被拦截, 请手写总纲或调整措辞后重试'); return; }
    c.masterOutline = (raw || '').trim();
    root.querySelector('#i2_outline').value = c.masterOutline;
    save();
    report(root, '✅ 总纲已生成, 可自由编辑(总纲是本面板的最高创作依据)');
}

async function genPlan(root) {
    const c = cfg();
    const p = project();
    if (c.sourceText !== c.lastParse) { report(root, '❌ 源文本已变更, 请先重新「解析标签」'); return; }
    if (!c.tags.length) { report(root, '❌ 没有标签, 请先打标并解析'); return; }
    c.masterOutline = root.querySelector('#i2_outline').value.trim();
    save();
    const tpl = root.querySelector('#i2_arc').value;
    c.settings.arcTpl = tpl; save();
    const fixed = tpl !== 'auto' && ARC_TEMPLATES.includes(tpl);
    const seq = fixed ? fnSeq(tpl, c.tags.length) : null;
    const P = parsePool(c.settings.elemPoolText ?? DEFAULT_POOL_TEXT);
    const useDice = P.main.length > 0;
    const cand = useDice
        ? sampleCandidates(P, seq, c.tags.length)
        : c.tags.map((t, i) => ({ fn: seq ? seq[i] : '升级', main: [], verbal: [], mem: '', sur: '' }));
    c.candidates = cand;
    report(root, useDice ? `🎲 元素掷骰完成(候选池${P.main.length}项)→编排中…` : '📝 纯总纲驱动模式(候选池为空)→编排中…');
    const text = c.sourceText;
    const hood = c.tags.map(t => {
        const pre = text.slice(Math.max(0, t.pos - 150), t.pos).replace(/\n+/g, ' ');
        const post = text.slice(t.pos + t.len, t.pos + t.len + 150).replace(/\n+/g, ' ');
        return `<<注入${t.seq}>>${t.note ? '(备注:' + t.note + ')' : ''}\n  前: …${pre}\n  后: ${post}…`;
    }).join('\n');
    const pool = getPool();
    const poolTop = [...pool].sort((a, b) => (Number(b.tension ?? b.张力值 ?? 0)) - (Number(a.tension ?? a.张力值 ?? 0))).slice(0, POOL_ATOM_TOP);
    const poolLines = poolTop.map(a => `${a.name}｜动作:${(a.six && a.six.动作) || ''}｜姿态:${(a.six && a.six.姿态) || ''}｜张力:${a.tension ?? a.张力值 ?? ''}`).join('\n') || '（空）';
    const candLines = useDice ? cand.map((cd, i) => {
        const fn = seq ? seq[i] : '(节奏自定)';
        return `第${i + 1}点(功能:${fn}) 主元素候选:[${cd.main.join('/') || '无'}]${cd.verbal.length ? ` ｜ 语言:[${cd.verbal.join('/')}]` : ''}${cd.mem ? ` ｜ 回忆/事件:${cd.mem}` : ''}${cd.sur ? ` ｜ 意外:${cd.sur}` : ''}`;
    }).join('\n') : '';
    const chars = charList();
    const N = c.tags.length;
    const tplLine = fixed
        ? `④弧线模板: ${tpl}(你已显式固定)。功能序列必须照用: ${seq.map((f, i) => `${i + 1}:${f}`).join(', ')}`
        : `④弧线模板: 未固定。节奏完全以总纲为准; 总纲未提节奏时, 你可自行设计起伏(要有波折/意外/回退, 不许一条直线到底); 每点"功能"按你的节奏分配, 不确定可留空""。`;
    const blob = [c.masterOutline || '（无）', hood, candLines, poolLines, p.requirements || ''].join('\u0000');
    const m = maskText(blob, p.mask.level === 'off' ? 'soft' : p.mask.level, p.mask.customWords);
    const parts = m.text.split('\u0000');
    report(root, '📨 编排请求已发出, 等待模型首字节…');
    const prompt = `你是多点注入编排器(并行契约模式)。为${N}个注入点设计注入方案。素材敏感词已代号化, 你输出时沿用代号原样书写, 程序会本地还原。
【优先级·最高指令】①【总纲】是唯一最高创作依据, 任何与其冲突的设定一律让位; ②【用户需求】次之; ③【注入点邻域】的原文暗示再次; ④弧线模板仅在显式固定时约束功能序列; ⑤【候选元素】只是总纲没说清时的灵感保底, 可以完全弃用, 严禁让候选或模板覆盖总纲。
${tplLine}
【总纲·代号】
${parts[0] || '（无, 按邻域自由补全, 此时按模板或你的节奏设计）'}
${parts[4] ? `【用户需求·代号】\n${parts[4]}\n` : ''}${parts[2] ? `【每点候选元素·代号】(灵感保底, 可弃用; 主元素尽量不重复)\n${parts[2]}\n` : ''}【可用玩法原子·代号】(可选, 优先于候选元素; 已按张力截断)
${parts[3] || '（空）'}
【角色】${chars.map(x => x.name).join('/') || '（无）'}
【注入点邻域·代号】(为每点摘出"既有节点": 前后锚中已发生的关键事件, 注入不得覆盖)
${parts[1] || '（无）'}
只输出JSON(不带markdown, 不带解释):
{"弧线模板":"${fixed ? tpl : 'auto或所选名'}","弧线":"整段弧线一句话","points":[{"tag":1,"功能":"铺垫|升级|顶点|回退|喘息|意外|翻转|可空","主题":"具体画面, 不写抽象词","原子s":["可空·可多个原子名"],"主元素":"可空","辅元素":"可空","语言元素":"可空","回忆事件":"可空","意外":"可空","谁主动":"可空","强度值":5,"含台词":true,"状态变化":{"温度":0,"衣物状态":"","筹码":""},"既有节点":["关键事件"],"起止状态":{"始":"本点开始时衣物/姿势/位置","止":"本点结束时状态"},"承上":"可空","启下":"可空","备注":"可空"}]}
规则: points恰${N}个且tag=1..${N}; 一切以总纲为最高依据, 总纲已明确的玩法/画面/节奏直接采用; 强度值在功能档内(铺垫1-3/升级4-6/顶点7-9/回退3-4/喘息2-4/意外4-7/翻转5-8, 功能为空用4-6); 字数不用输出(程序按功能定权, 功能为空用基础字数); 意外最多${MAX_SURPRISE}处且不落顶点; 各点"起止状态"首尾相接成时间线; 原子s可填多个原子名(从【可用玩法原子·代号】里选, 名字原样照抄), 程序会在逐点生成时自动带上这些原子的完整步骤细节。`;
    let raw = await llm(prompt, { label: '注入方案' });
    report(root, '🧩 解析返回中…');
    let j = null;
    const tryParse = (r) => { const u = unmaskText(r || '', m.map); return safeJSON(u); };
    j = tryParse(raw);
    if (!j) {
        report(root, '⚠ 方案JSON解析失败, 紧凑重试…');
        raw = await llm(prompt + '\n【重试要求】上次输出不是合法JSON。重新输出: 每点字段精简为 功能/主题/主元素/强度值/既有节点/起止状态/承上/启下, 总输出≤1500字, 只输出JSON本体, 敏感名称沿用代号。', { label: '注入方案重试' });
        j = tryParse(raw);
    }
    if (!j) { report(root, '❌ 方案解析失败(两轮)。可再点一次重试, 或手写方案JSON后保存; 若持续失败按F12看控制台'); return; }
    const pts = Array.isArray(j) ? j : (Array.isArray(j.points) ? j.points : []);
    if (!pts.length) { report(root, '❌ 方案为空'); return; }
    c.planMeta = {
        弧线模板: fixed ? tpl : (ARC_TEMPLATES.includes(j.弧线模板) ? j.弧线模板 : 'auto'),
        固定序列: fixed,
        功能序列: fixed ? seq : null,
        弧线: String(j.弧线 || ''),
        意外预算: MAX_SURPRISE,
        总字数: 0
    };
    c.plan = c.tags.map((t, i) => normalizePlanEntry(pts[i] || {}, i, c, { forceFn: fixed, respectWords: false }));
    c.planMeta.总字数 = c.plan.reduce((s, x) => s + x.字数, 0);
    save();
    root.querySelector('#i2_plantext').value = JSON.stringify({ 弧线模板: c.planMeta.弧线模板, 弧线: c.planMeta.弧线, points: c.plan }, null, 2);
    renderCurve(root);
    renderPoints(root);
    stat(root, `✅ 方案已生成（${c.plan.length}点, 模板:${c.planMeta.弧线模板}）, 请人审编辑后点「💾 保存方案」。配方字段均为参考, 可清空`);
}

function savePlan(root) {
    const c = cfg();
    try {
        const d = JSON.parse(root.querySelector('#i2_plantext').value);
        const pts = Array.isArray(d) ? d : d.points;
        if (!Array.isArray(pts)) throw new Error('缺少 points 数组');
        if (pts.length !== c.tags.length) throw new Error(`points数量(${pts.length})与标签数(${c.tags.length})不一致`);
        const warns = [];
        const names = new Set(getPool().map(a => a.name));
        /* 【多原子】原子校验兼容 原子s数组 与 旧字符串 */
        const atomNamesOf = x => (Array.isArray(x && x.原子s) && x.原子s.length) ? x.原子s.map(String) : (x && x.原子 ? [String(x.原子)] : []);
        [...new Set(pts.flatMap(atomNamesOf).filter(Boolean))].filter(nm => !names.has(nm))
            .forEach(nm => warns.push(`原子"${nm}"不在联合池(将按名字自由发挥)`));
        const meta = c.planMeta ??= { 意外预算: MAX_SURPRISE };
        if (!Array.isArray(d)) {
            meta.弧线模板 = String(d.弧线模板 || meta.弧线模板 || 'auto');
            meta.弧线 = String(d.弧线 || '');
        }
        if (meta.固定序列 && Array.isArray(meta.功能序列)) {
            const bad = pts.map((x, i) => (x && x.功能) !== meta.功能序列[i] ? i + 1 : 0).filter(Boolean);
            if (bad.length) throw new Error(`模板${meta.弧线模板}的功能序列已固定, 第${bad.join(',')}点功能不符(应为:${meta.功能序列.join('/')})`);
        }
        const surCount = pts.filter(x => x && x.意外).length;
        if (surCount > MAX_SURPRISE) warns.push(`意外元素${surCount}处超过建议上限${MAX_SURPRISE}`);
        pts.filter(x => x && x.意外 && x.功能 === '顶点').forEach(() => warns.push('意外落在顶点功能点(建议挪走)'));
        c.plan = pts.map((x, i) => normalizePlanEntry(x, i, c, { forceFn: false, respectWords: true }));
        c.planMeta.总字数 = c.plan.reduce((s, x) => s + x.字数, 0);
        const mains = c.plan.map(x => x.主元素 || (x.原子s && x.原子s[0]) || x.原子 || '').filter(Boolean);
        const dupm = [...new Set(mains.filter((v, i) => mains.indexOf(v) !== i))];
        if (dupm.length) warns.push(`主元素重复: ${dupm.join('、')}`);
        save(); renderCurve(root); renderPoints(root);
        stat(root, '✅ 方案已保存, 可开始逐点生成' + (warns.length ? ` ｜ ⚠ ${warns.join('；')}` : ''));
    } catch (e) { report(root, '❌ ' + e.message); }
}

/* ================= 逐点生成 ================= */
/* 【多原子】取某点绑定的全部原子名(兼容 原子s数组 与 旧字符串) */
function atomNamesOf(entry) {
    return (Array.isArray(entry && entry.原子s) && entry.原子s.length)
        ? entry.原子s.map(x => String(x).trim()).filter(Boolean)
        : (entry && entry.原子 ? [String(entry.原子).trim()] : []).filter(Boolean);
}
/* 【多原子】把该点绑定原子的完整细节并入方案JSON——旧版只传名字, 模型看不到步骤级内容(固化主因);
 * 只改本地副本(PJ), 不写回 c.plan; 超预算时降级为紧凑版(六维+步骤行) */
function enrichAtoms(entry) {
    const nms = atomNamesOf(entry);
    if (!nms.length) return entry;
    const pool = getPool();
    const dets = nms.map(nm => pool.find(a => a.name === nm)).filter(Boolean);
    if (!dets.length) return entry;
    let dets2 = dets;
    if (JSON.stringify(dets).length > ATOM_DETAIL_CAP)
        dets2 = dets.map(a => ({ name: a.name, tension: a.tension ?? a.张力值, six: a.six, steps: a.steps || (a.beats || []).map(b => (b.title ? b.title + '：' : '') + (b.detail || b)) }));
    return { ...entry, 原子细节: dets2 };
}

function contractText(k) {
    const c = cfg();
    const prev = (c.plan || [])[k - 2];
    const next = (c.plan || [])[k];
    const lines = [];
    if (prev) lines.push(`前邻注入点(第${k - 1}点${prev.功能 ? '·' + prev.功能 : ''}): 主题「${prev.主题 || '见其方案'}」, 它结束时: ${prev.起止状态.止 || prev.启下 || '见其方案启下'}`);
    if (next) lines.push(`后邻注入点(第${k + 1}点${next.功能 ? '·' + next.功能 : ''}): 主题「${next.主题 || '见其方案'}」, 它开头将承接: ${next.承上 || '本点结束状态'}`);
    if (!lines.length) return '';
    return `【邻点契约】(并行生成, 以方案互为契约: 开头按"承上"接住前邻结束状态, 结尾停在"止"状态供后邻承接)\n${lines.join('\n')}`;
}

async function runPoint(root, k, quiet) {
    const c = cfg();
    const p = project();
    const t = c.tags[k - 1];
    const entry = (c.plan || [])[k - 1];
    if (!t || !entry) {
        c.results[k] = { text: '', attempt: '', status: 'failed', note: '缺少标签或方案', ts: Date.now() };
        save(); renderPoints(root);
        return c.results[k];
    }
    RUNNING.add(k); renderPoints(root);
    try {
        const text = c.sourceText;
        const anchorN = Math.min(500, Math.max(80, Number(root.querySelector('#i2_anch').value) || c.settings.anchorN || 150));
        const preA = text.slice(Math.max(0, t.pos - anchorN), t.pos);
        const postA = text.slice(t.pos + t.len, t.pos + t.len + anchorN);
        const mode = c.settings.syncMode || 'parallel';
        let prevTail = '';
        if (mode === 'chain') {
            for (let j = k - 1; j >= 1; j--) {
                if (c.results[j] && c.results[j].status === 'ok') { prevTail = tailSentences(c.results[j].text); break; }
            }
        }
        const hero = (charList()[0] || {}).name || '女主';
        const SS0 = stateTextOf(hero) || '（无）';
        const IR = getIR();
        const L1 = IR.L1 || {};
        const SP0 = speechOf(hero) || '（无）';
        const SA0 = ((L1.samples || []).map(s => '- ' + s).join('\n')) || '（无）';
        const PJ0 = JSON.stringify(enrichAtoms(entry), null, 1);
        const OL0 = c.masterOutline || '（无）';
        const AR0 = `${(c.planMeta || {}).弧线模板 || ''}｜弧线:${(c.planMeta || {}).弧线 || ''}｜本点:${entry.功能 || '按总纲'}${(c.plan || [])[k - 2] ? `｜前邻:${c.plan[k - 2].功能 || '自由'}` : ''}${(c.plan || [])[k] ? `｜后邻:${c.plan[k].功能 || '自由'}` : ''}｜(第${k}/${c.plan.length}点)`;
        const CT0 = contractText(k);
        const genMode = root.querySelector('#i2_gen').value;
        const attempts = genMode === 'plain'
            ? [['plain', '明文'], ['masked-soft', '掩码soft'], ['masked-hard', '掩码hard']]
            : [['masked-soft', '掩码soft'], ['masked-hard', '掩码hard'], ['plain', '明文']];
        const target = entry.字数 || 400;
        /* 【多原子】参考元素里带上全部原子名 */
        const an0 = atomNamesOf(entry);
        const refElems = [an0.length ? '原子:' + an0.join('/') : '', entry.主元素 && '主:' + entry.主元素, entry.辅元素 && '辅:' + entry.辅元素, entry.语言元素 && '语言:' + entry.语言元素, entry.回忆事件 && '回忆/事件:' + entry.回忆事件, entry.意外 && '意外:' + entry.意外].filter(Boolean).join('；');
        let lastRaw = '';
        for (const [attempt, label] of attempts) {
            let feedback = '';
            for (let t2 = 0; t2 < 2; t2++) {
                if (!quiet) stat(root, `第${k}/${c.plan.length}点 生成中（${label}${t2 ? '·反馈重试' : ''}）…`);
                let PA = preA, PO = postA, PT = prevTail, PJ = PJ0, OL = OL0, SP = SP0, SA = SA0, SS = SS0, AR = AR0, CT = CT0;
                const masked = attempt !== 'plain';
                let map = null;
                if (masked) {
                    const level = attempt === 'masked-hard' ? 'hard' : 'soft';
                    const blob = [PA, PO, PT, PJ, OL, SP, SA, SS, AR, CT].join('\u0000');
                    const m = maskText(blob, level, p.mask.customWords);
                    const parts = m.text.split('\u0000');
                    PA = parts[0] || ''; PO = parts[1] || ''; PT = parts[2] || ''; PJ = parts[3] || '';
                    OL = parts[4] || ''; SP = parts[5] || ''; SA = parts[6] || ''; SS = parts[7] || '';
                    AR = parts[8] || ''; CT = parts[9] || '';
                    map = m.map;
                }
                const codeRule = masked
                    ? `【代号对照】${LEGEND}\n【代号书写铁律】正文中的敏感部位与行为一律沿用【代号对照】中的代号原样书写(如[P][V][SX]), 禁止替换成任何露骨词汇, 禁止翻译/改写/增删代号——程序会在本地自动还原。代号书写不得降低细节密度。除此之外的正文完全正常书写。\n\n`
                    : '';
                const prompt = `【任务】在【前文锚】与【后文锚】的接缝处, 织入一段全新的NSFW正文。只输出注入内容本身。
【硬规则】(违反即废)
- 只输出注入正文: 不输出原文、不输出标签、不输出解释、不输出状态行
- 镜头直切: 第一句必须是新动作或新感官细节, 以动词或身体感觉开头; 禁止"随后/接着/然后/伴随着"等承接式开头; 假设读者刚读完前文锚, 不交代上文, 不复述前后锚中的任何句子
- 新镜头原则: 注入是切入的新镜头, 不是对原文的扩写
- 节点保全: 【本点方案·既有节点】一个都不能移动/提前/覆盖; 不得提前发生【后文锚】中已有的事件
- 状态锁死: 衣物/姿势/位置以【本点方案·起止状态】为准, 禁止自行发明状态; 结尾必须停在"止"状态
- 文风逐句对齐【文风锚】例句; 对白严格符合【语感库】
【总纲·最高创作依据】本点的玩法/画面/强度/节奏, 总纲说了算; 方案与候选只是整理, 与总纲冲突时以总纲为准。
【弧线速览】${AR}
【总纲】
${OL}
【本点方案】
${PJ}
${CT ? CT + '\n' : ''}${PT ? '【前情】上一注入结尾:\n' + PT + '\n' : ''}【前文锚·状态参考, 非续写对象】
${PA || '（无, 文首）'}
【后文锚·状态参考, 非续写对象】
${PO || '（无, 文尾）'}
【状态卡·基准】
${SS}
【语感库】
${SP}
【文风锚】
POV: ${(L1.pov) || '第三人称'}｜标签: ${(L1.tags || []).join('/')}
例句:
${SA}
【输出要求】
约${target}字; 强度值${entry.强度值}/10${entry.功能 ? `(功能:${entry.功能})` : ''}; ${entry.含台词 ? '包含角色对白' : '纯叙述, 不含对白'};
${refElems ? `参考元素(可用可不用, 总纲优先): ${refElems}; ` : ''}质量指引(尽力): 点内小起伏; 具体感官细节与完整反应链; 台词贴合语感库; 禁止流水账与模板句。
${feedback ? `【上次问题反馈·必须修正】${feedback}\n` : ''}${codeRule}`;
                try {
                    if (t2 === 0 && !quiet) stat(root, `📨 第${k}点请求已发出(${label}), 等待首字节…`);
                    const raw = await llm(prompt, { label: `注入点${k}·${label}` });
                    lastRaw = raw || '';
                    if (isRefusal(raw)) { if (!quiet) stat(root, `第${k}点${label}被拦截, 换下一档…`); break; }
                    let final = (raw || '').trim();
                    let leftover = [];
                    if (masked && final) {
                        final = unmaskText(final, map);
                        leftover = (final.match(/\[[A-Za-z][A-Za-z-]*\]/g) || []).filter(cd => map && map[cd]);
                    }
                    if (!final || final.includes('<<注入')) { if (!quiet) stat(root, `第${k}点${label}输出无效, 换下一档…`); break; }
                    const dup = dupRatio(final, preA + '\n' + postA);
                    if (final.length < target * RETRY_RATIO && t2 === 0) {
                        feedback = `上次输出仅${final.length}字(目标约${target}字), 过短。按目标字数与质量指引重写, 不得缩水。`;
                        continue;
                    }
                    if (dup > DUP_THRESHOLD && t2 === 0) {
                        feedback = `上次输出复述了原文(重合约${Math.round(dup * 100)}%)。只写新镜头: 禁止复述前后锚任何句子, 第一句以新动作或新感官开头。`;
                        continue;
                    }
                    const notes = [];
                    if (leftover.length) notes.push(`⚠ ${leftover.length}处代号未还原: ${leftover.slice(0, 5).join(' ')}`);
                    if (dup > DUP_THRESHOLD) notes.push(`⚠ 仍有复述嫌疑(${Math.round(dup * 100)}%)`);
                    if (final.length < target * RETRY_RATIO) notes.push(`⚠ 偏短(${final.length}/${target})`);
                    const note = notes.join(' ');
                    c.results[k] = { text: final, attempt: label, status: 'ok', note, ts: Date.now() };
                    try { (p.artifacts.used ??= []).push(`${entry.主元素 || entry.原子 || '自由描述'}|{"src":"inject2","tag":${k}}`); } catch {}
                    save(); renderPoints(root); assemble(root);
                    if (!quiet) stat(root, `✅ 第${k}点完成（${label}, ${final.length}字）${note}`);
                    return c.results[k];
                } catch (e) {
                    if (!quiet) stat(root, `第${k}点${label}调用失败: ${e.message}, 换下一档…`);
                    break;
                }
            }
        }
        c.results[k] = { text: '', attempt: '', status: 'failed', note: `全部档位被拦截或失败。最后返回: ${String(lastRaw).slice(0, 120)}`, ts: Date.now() };
        save(); renderPoints(root);
        return c.results[k];
    } finally {
        RUNNING.delete(k);
        renderPoints(root);
    }
}

async function runAll(root, force) {
    const c = cfg();
    if (running2) { stat(root, '⏳ 已有任务运行中, 请等待完成'); return; }
    if (c.sourceText !== c.lastParse) { report(root, '❌ 源文本已变更, 请先重新「解析标签」'); return; }
    if (!c.plan || !c.plan.length) { report(root, '❌ 请先生成并保存注入方案'); return; }
    c.masterOutline = root.querySelector('#i2_outline').value.trim() || c.masterOutline;
    save();
    const N = c.plan.length;
    const todo = [];
    for (let k = 1; k <= N; k++) if (force || !(c.results[k] && c.results[k].status === 'ok')) todo.push(k);
    if (!todo.length) { report(root, '所有点均已生成, 如需重来请点「🔄 全部重来」'); return; }
    const mode = c.settings.syncMode || 'parallel';
    running2 = true; aborted2 = false;
    setBusy(root, true, '⏳ 生成中…');
    root.querySelector('#i2_abort').disabled = false;
    let ok = 0, bad = 0, stopped = false;
    if (mode === 'chain') {
        for (const k of todo) {
            if (aborted2) { stopped = true; break; }
            const r = await runPoint(root, k, false);
            if (r.status === 'ok') ok++; else bad++;
            setBar(root, (ok + bad) / todo.length);
        }
    } else {
        const limit = Math.min(6, Math.max(1, Number(c.settings.concurrency) || 3));
        let idx = 0, done = 0;
        const workers = Array.from({ length: Math.min(limit, todo.length) }, async () => {
            while (true) {
                if (aborted2) return;
                const my = idx++;
                if (my >= todo.length) return;
                const r = await runPoint(root, todo[my], true);
                done++;
                if (r.status === 'ok') ok++; else bad++;
                setBar(root, done / todo.length);
                report(root, `并行生成中(并发≤${limit}): 完成${done}/${todo.length}｜成功${ok} 失败${bad}`);
            }
        });
        await Promise.all(workers);
        stopped = aborted2;
    }
    running2 = false; aborted2 = false;
    setBusy(root, false);
    root.querySelector('#i2_abort').disabled = true;
    assemble(root);
    report(root, `生成结束(${mode === 'chain' ? '顺序·前情链' : '并行·方案B'}): 成功${ok} 失败${bad}${stopped ? '（已中止）' : ''}。失败点可在点表单点重试; 结果见下方拼装。`);
}

/* ================= UI ================= */
export function html() {
    return `
    <div class="ne-status">做什么: 在原文多个位置插标签(<<注入1>>), 写总纲(最高创作依据), 程序按需掷骰+AI编排方案(人审), 再按节奏逐点织入并拼回原文——原文一字不动, 只替换标签位置。总纲说了算, 候选池只是灵感保底。</div>
    <label>① 载入原文并打标（全文/关键词截取/直接粘贴；点文本框定位光标后插标签）</label>
    <div class="ns-row">
        <span>关键词(留空=全文)<input id="i2_kw" type="text"></span>
        <span>向前取<input id="i2_pre" type="number" value="600"></span>
        <span>向后取<input id="i2_post" type="number" value="1200"></span>
    </div>
    <div class="ne-buttons">
        <button id="i2_load" class="menu_button">📄 从S1全文载入</button>
        <button id="i2_ins" class="menu_button">➕ 光标处插入标签</button>
        <button id="i2_norm" class="menu_button">🧽 规范化标签</button>
    </div>
    <textarea id="i2_src" class="text_pole textarea_compact" rows="12" placeholder="粘贴或载入原文, 在需要的位置插入 <<注入1>> <<注入2>> …"></textarea>
    <label>② 解析标签</label>
    <div class="ne-buttons"><button id="i2_parse" class="menu_button">🔍 解析标签</button></div>
    <div id="i2_tags" class="ne-status">（未解析）</div>
    <label>③ 总纲（最高创作依据: 推进目标/弧线/节奏起伏/玩法方向/禁忌; 写得越具体, 库介入越少）</label>
    <div class="ne-buttons">
        <select id="i2_chsel" style="flex:2"></select>
        <button id="i2_fromch" class="menu_button">📥 章节卡导入</button>
        <button id="i2_aioutline" class="menu_button">✨ AI拟纲</button>
    </div>
    <textarea id="i2_outline" class="text_pole textarea_compact" rows="4" placeholder="例: 本段完成女主从抗拒到失控; 节奏要有起伏波折, 中段来一次被打断的意外, 结尾前回退一次再冲顶; 玩法以口/手为主, 后段换位; 禁止道具"></textarea>
    <label>④ 参数</label>
    <div class="ns-row">
        <span>锚字数(建议150)<input id="i2_anch" type="number" value="150"></span>
        <span>基础单点字数<input id="i2_pw" type="number" value="400"></span>
        <span>生成模式<select id="i2_gen"><option value="masked">掩码直写</option><option value="plain">明文直写</option></select></span>
    </div>
    <div class="ns-row">
        <span>同步方式<select id="i2_sync"><option value="parallel">并行·方案B(邻点契约)</option><option value="chain">顺序·前情链</option></select></span>
        <span>并发数<select id="i2_conc"><option>1</option><option>2</option><option selected>3</option><option>4</option><option>5</option><option>6</option></select></span>
    </div>
    <label>⑤ 元素候选池（可选灵感保底, 非约束; 每行: 元素 或 元素|类别; 类别: 轻/中/重/语言/回忆/意外; 清空=纯总纲驱动不掷骰）</label>
    <textarea id="i2_pool" class="text_pole textarea_compact" rows="6"></textarea>
    <label>⑥ 注入方案（按需掷骰→AI编排→人审→保存）</label>
    <div class="ns-row">
        <span>弧线模板(仅显式选择才固定节奏)<select id="i2_arc"><option value="auto">自动(总纲优先,AI自定节奏)</option><option>波浪</option><option>双峰</option><option>悬停</option><option>拉锯</option><option>意外中断</option><option>骤冷骤热</option></select></span>
    </div>
    <div class="ne-buttons"><button id="i2_plan" class="menu_button">🧠 生成注入方案</button></div>
    <div id="i2_curve" class="ne-status"></div>
    <textarea id="i2_plantext" class="text_pole textarea_compact" rows="12" placeholder='方案JSON: {"弧线模板":"…","弧线":"…","points":[…]}'></textarea>
    <div class="ne-buttons"><button id="i2_saveplan" class="menu_button">💾 保存方案</button></div>
    <label>⑦ 逐点生成</label>
    <div class="ne-buttons">
        <button id="i2_go" class="menu_button">▶ 生成全部未完成点</button>
        <button id="i2_redoall" class="menu_button">🔄 全部重来</button>
        <button id="i2_abort" class="menu_button" disabled>⏹ 中止</button>
    </div>
    <div class="ne-progress"><div id="i2_bar" class="ne-progress-bar"></div></div>
    <div id="i2_stat" class="ne-status">就绪</div>
    <div id="i2_points" class="ne-status"></div>
    <label>⑧ 拼装结果</label>
    <div class="ne-buttons">
        <select id="i2_view"><option value="full">完整拼装稿</option><option value="only">只看注入</option><option value="marked">原文+标记</option></select>
        <button id="i2_asm" class="menu_button">🧩 重新拼装</button>
    </div>
    <textarea id="i2_out" class="text_pole textarea_compact" rows="14"></textarea>
    <div class="ne-buttons">
        <button id="i2_copy" class="menu_button">📋 复制</button>
        <button id="i2_dl" class="menu_button">⬇ 下载</button>
        <button id="i2_clear" class="menu_button" style="border-color:#a33;color:#e77;">🧹 清空本面板</button>
    </div>`;
}

export function mount(root) {
    MROOT = root;
    const c0 = cfg();
    root.querySelector('#i2_src').value = c0.sourceText || '';
    root.querySelector('#i2_outline').value = c0.masterOutline || '';
    root.querySelector('#i2_anch').value = c0.settings.anchorN ?? 150;
    root.querySelector('#i2_pw').value = c0.settings.pointWords ?? 400;
    root.querySelector('#i2_gen').value = c0.settings.genMode || 'masked';
    root.querySelector('#i2_sync').value = c0.settings.syncMode || 'parallel';
    root.querySelector('#i2_conc').value = String(c0.settings.concurrency || 3);
    root.querySelector('#i2_arc').value = c0.settings.arcTpl || 'auto';
    root.querySelector('#i2_pool').value = c0.settings.elemPoolText ?? DEFAULT_POOL_TEXT;
    if (c0.plan) root.querySelector('#i2_plantext').value = JSON.stringify({ 弧线模板: (c0.planMeta || {}).弧线模板 || '', 弧线: (c0.planMeta || {}).弧线 || '', points: c0.plan }, null, 2);
    if (c0.assembled) root.querySelector('#i2_out').value = c0.assembled;
    renderChapters(root);
    if (c0.tags.length) renderTagTable(root, validateTags(c0.sourceText, c0.tags));
    renderCurve(root);
    renderPoints(root);

    root.querySelector('#i2_load').addEventListener('click', () => {
        const c = cfg();
        const p = project();
        const t = p.artifacts.s1_text || '';
        if (!t) { stat(root, '❌ S1全文未载入: 先到 A·解析 面板导入文件, 或直接粘贴到下方文本框'); return; }
        const kw = root.querySelector('#i2_kw').value.trim();
        if (!kw) {
            c.sourceText = t;
        } else {
            const pos = t.indexOf(kw);
            if (pos < 0) { stat(root, `❌ 全文中未找到"${kw}"`); return; }
            const pre = Math.max(0, Number(root.querySelector('#i2_pre').value) || 600);
            const post = Math.max(0, Number(root.querySelector('#i2_post').value) || 1200);
            c.sourceText = t.slice(Math.max(0, pos - pre), Math.min(t.length, pos + kw.length + post));
        }
        c.tags = []; c.plan = null; c.candidates = []; c.results = {}; c.assembled = ''; c.lastParse = '';
        save();
        root.querySelector('#i2_src').value = c.sourceText;
        root.querySelector('#i2_plantext').value = '';
        root.querySelector('#i2_out').value = '';
        renderTagTable(root, null); renderCurve(root); renderPoints(root);
        stat(root, `✅ 已载入${c.sourceText.length}字。请在文中插入标签后「解析标签」。`);
    });

    root.querySelector('#i2_ins').addEventListener('click', () => {
        const c = cfg();
        const ta = root.querySelector('#i2_src');
        c.sourceText = ta.value;
        const n = parseTags(c.sourceText).length + 1;
        const pos = ta.selectionStart ?? c.sourceText.length;
        const end = ta.selectionEnd ?? pos;
        const tag = `<<注入${n}>>`;
        c.sourceText = c.sourceText.slice(0, pos) + tag + c.sourceText.slice(end);
        ta.value = c.sourceText;
        save();
        const np = pos + tag.length;
        ta.focus(); ta.setSelectionRange(np, np);
        stat(root, `✅ 已插入 ${tag}（当前${n}个点, 记得「解析标签」）`);
    });

    root.querySelector('#i2_norm').addEventListener('click', () => {
        const c = cfg();
        c.sourceText = root.querySelector('#i2_src').value;
        const tags = parseTags(c.sourceText);
        if (!tags.length) { stat(root, '❌ 未发现可识别的标签'); return; }
        c.sourceText = normalizeTags(c.sourceText);
        root.querySelector('#i2_src').value = c.sourceText;
        save();
        stat(root, `✅ 已规范化${tags.length}个标签并按出现顺序重编号（可再「解析标签」确认）`);
    });

    root.querySelector('#i2_parse').addEventListener('click', () => doParse(root));

    root.querySelector('#i2_fromch').addEventListener('click', () => {
        const c = cfg();
        const chs = chapters();
        const ch = chs[Number(root.querySelector('#i2_chsel').value) || 0];
        if (!ch) { stat(root, '❌ 没有章节卡: 先完成 E·章节规划'); return; }
        const g = ch.状态目标 || {};
        c.masterOutline = `【章节卡·第${ch.no}章】${ch.标题 || ''}
场景: ${ch.场景 || ''}｜玩法: ${(ch.玩法原子 || []).join('、') || '自选'}
状态目标: 阶段${g.阶段 ?? 0} 温度${g.温度 ?? 0}
NSFW要点: ${ch.NSFW要点 || ''}
衔接: ${ch.衔接 || ''}
(来自章节卡, 可自由修改; 本总纲是最高创作依据)`;
        root.querySelector('#i2_outline').value = c.masterOutline;
        save();
        stat(root, '✅ 已从章节卡导入总纲初稿');
    });

    root.querySelector('#i2_aioutline').addEventListener('click', async () => {
        if (running2) { stat(root, '⏳ 已有任务运行中, 请等待完成'); return; }
        const c = cfg();
        c.sourceText = root.querySelector('#i2_src').value;
        if (c.sourceText !== c.lastParse) doParse(root);
        if (!cfg().tags.length) { stat(root, '❌ 请先插入至少一个标签并解析'); return; }
        running2 = true; setBusy(root, true, '⏳ 拟纲中…');
        try { await genOutline(root); } catch (e) { console.error('[inject2]', e); report(root, '❌ 拟纲失败: ' + e.message + '（详情见F12控制台）'); }
        running2 = false; setBusy(root, false);
    });

    root.querySelector('#i2_outline').addEventListener('change', () => { cfg().masterOutline = root.querySelector('#i2_outline').value; save(); });
    root.querySelector('#i2_pool').addEventListener('change', () => { cfg().settings.elemPoolText = root.querySelector('#i2_pool').value; save(); });

    [['#i2_anch', 'anchorN', 150], ['#i2_pw', 'pointWords', 400]].forEach(([sel, key, dft]) => {
        root.querySelector(sel).addEventListener('change', (ev) => { cfg().settings[key] = Number(ev.target.value) || dft; save(); });
    });
    root.querySelector('#i2_gen').addEventListener('change', () => { cfg().settings.genMode = root.querySelector('#i2_gen').value; save(); });
    root.querySelector('#i2_sync').addEventListener('change', () => { cfg().settings.syncMode = root.querySelector('#i2_sync').value; save(); });
    root.querySelector('#i2_conc').addEventListener('change', () => { cfg().settings.concurrency = Number(root.querySelector('#i2_conc').value) || 3; save(); });
    root.querySelector('#i2_arc').addEventListener('change', () => { cfg().settings.arcTpl = root.querySelector('#i2_arc').value; save(); });

    root.querySelector('#i2_plan').addEventListener('click', async () => {
        if (running2) { stat(root, '⏳ 已有任务运行中, 请等待完成'); return; }
        running2 = true; setBusy(root, true, '⏳ 编排中…');
        try { await genPlan(root); } catch (e) { console.error('[inject2]', e); report(root, '❌ 编排失败: ' + e.message + '（详情见F12控制台）'); }
        running2 = false; setBusy(root, false);
    });
    root.querySelector('#i2_saveplan').addEventListener('click', () => savePlan(root));

    root.querySelector('#i2_go').addEventListener('click', () => runAll(root, false));
    root.querySelector('#i2_redoall').addEventListener('click', () => {
        if (running2) { stat(root, '⏳ 已有任务运行中, 请等待完成'); return; }
        if (!confirm('清空已有生成结果并全部重生成?')) return;
        cfg().results = {}; save(); renderPoints(root);
        runAll(root, true);
    });
    root.querySelector('#i2_abort').addEventListener('click', () => { aborted2 = true; stat(root, '⏹ 将在当前批次结束后中止'); });

    root.querySelector('#i2_view').addEventListener('change', () => assemble(root));
    root.querySelector('#i2_asm').addEventListener('click', () => {
        if (!cfg().tags.length) { stat(root, '❌ 请先解析标签'); return; }
        assemble(root);
    });
    root.querySelector('#i2_copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(root.querySelector('#i2_out').value);
        stat(root, '✅ 已复制');
    });
    root.querySelector('#i2_dl').addEventListener('click', () => {
        const c = cfg();
        download(`${project().meta.name}_多点注入.txt`, c.tags.length ? buildFull() : (root.querySelector('#i2_out').value || ''), 'text/plain');
    });
    root.querySelector('#i2_clear').addEventListener('click', () => {
        if (running2) { stat(root, '⏳ 生成进行中, 请先等待完成或点中止'); return; }
        if (!confirm('清空多点注入面板的全部内容?（不影响工程其他数据）')) return;
        delete project().artifacts.inject2;
        save();
        const c = cfg();
        ['#i2_src', '#i2_outline', '#i2_plantext', '#i2_out'].forEach(s => { root.querySelector(s).value = ''; });
        root.querySelector('#i2_kw').value = '';
        root.querySelector('#i2_anch').value = 150;
        root.querySelector('#i2_pw').value = 400;
        root.querySelector('#i2_gen').value = 'masked';
        root.querySelector('#i2_sync').value = 'parallel';
        root.querySelector('#i2_conc').value = '3';
        root.querySelector('#i2_arc').value = 'auto';
        root.querySelector('#i2_pool').value = c.settings.elemPoolText ?? DEFAULT_POOL_TEXT;
        root.querySelector('#i2_tags').textContent = '（未解析）';
        root.querySelector('#i2_points').textContent = '';
        root.querySelector('#i2_curve').textContent = '';
        setBar(root, 0);
        stat(root, '🧹 已清空, 可以开始新一轮多点注入');
    });
}

bus.on('planner:done', () => renderChapters(MROOT));
bus.on('llm:progress', (d) => {
    if (!running2) return;
    const el = document.querySelector('#i2_stat');
    if (el) el.textContent = d.text;
});
