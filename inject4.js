import { project, save, bus, llm, REFUSAL, readSmart, download, downloadJSON } from './core.js';
import { maskText, unmaskText, dict, LEGEND } from './mask.js';

export const id = 'inject4';
export const title = 'I4·方案工作台（三方案·密度打标·范围分批·版本管理）';

/* ================= 调参区 ================= */
const MAX_TAGS_HARD = 200;
const MAX_TAGS_SOFT = 120;
const OUT_BUDGET = 6500;
const WORD_MAX = 5000;
const WORD_MIN = 50;
const WIN_MAX = 5000;
const ECHO_THRESHOLD = 0.35;
const DENS_MIN = 100, DENS_MAX = 5000;
const BONUS_MAX = 500;
const POINTS_RENDER_MAX = 120;
const ADJ_GAP = 10;
const UNDO_MAX = 10;

const ELEMS = {
    light: ['舌吻/深吻', '耳后舔舐', '隔布抚摸', '大腿内侧游走', '指尖逗弄', '颈侧吮吻'],
    mid: ['手交', '指奸', '足交', '腿交', '浅口交', '乳交'],
    heavy: ['深喉口交', '后入', '骑乘', '正常位结合', '肛交/臀位', '边缘控制', '道具使用'],
    verbal: ['命令式淫语', '羞耻撩拨', '哄诱低语', '喘到断句的呻吟'],
    mem: ['回忆闪回', '镜面', '突然的声响', '物件滑落'],
    surprise: ['险些被发现', '电话/敲门打断', '姿势滑脱', '意外敏感点', '羞耻感回涌']
};

let MROOT = null;
const RUNNING = new Set();
const WAITING = [];
const ABORT = new Set();
const CURBATCH = {};
const UNDO = [[], [], []];
const DELMODE = { active: false, sel: new Set() };
let MODE = 'txt';
let editSeq = -1;
let saveTimer = null;
let suppressClickUntil = 0;

/* ================= 状态 ================= */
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

function getPool() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
function charList() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }
function stateTextOf(name) { let o = ''; bus.emit('characters:stateText', { name, set: v => { o = v; } }); return o; }
function speechOf(name) { let o = ''; bus.emit('characters:speech', { name, set: v => { o = v; } }); return o; }
function getIR() { let o = {}; bus.emit('extract:ir', { set: v => { o = v || {}; } }); return o; }

const isRefusal = (raw) => !!raw && REFUSAL.test(raw) && !/[{\[]/.test(raw);
const shuffle = a => a.slice().sort(() => Math.random() - 0.5);
function esc(x) { return String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function stat(root, m) { root.querySelector('#i4_stat').textContent = m; }
function setBar(root, ratio) { root.querySelector('#i4_bar').style.width = Math.round(Math.min(1, Math.max(0, ratio)) * 100) + '%'; }
function autoSave(root) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        save();
        const el = document.querySelector('#i4_saved');
        if (el) el.textContent = '💾 已自动保存 ' + new Date().toLocaleTimeString();
    }, 500);
}

/* ================= 撤销栈 ================= */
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

/* ================= 标签解析 ================= */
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

/* ================= 密度打标器 ================= */
function dictWords() {
    const d = dict(); const arr = [];
    ['T1', 'T2'].forEach(k => (d[k] || []).forEach(([, ws]) => ws.forEach(w => arr.push(w))));
    (d.RS || []).forEach(([, ws]) => ws.forEach(w => arr.push(w)));
    (d.US || []).forEach(([, ws]) => ws.forEach(w => arr.push(w)));
    return arr;
}
function densityCurve(text, win) {
    const words = dictWords();
    const n = Math.max(1, Math.ceil(text.length / win));
    const cur = [];
    for (let i = 0; i < n; i++) {
        const s = i * win, e = Math.min(text.length, s + win);
        const seg = text.slice(s, e);
        let hits = 0;
        for (const w of words) { let idx = seg.indexOf(w); while (idx >= 0) { hits++; idx = seg.indexOf(w, idx + w.length); } }
        cur.push({ start: s, end: e, hits, score: hits / Math.max(1, e - s) * 1000 });
    }
    return cur;
}
function boundaries(text) {
    const b = [0];
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') b.push(i + 1);
    b.push(text.length);
    return b;
}
function pickPos(text, ws, we, placed, spacing) {
    const cands = boundaries(text).filter(b => b >= ws && b <= we);
    const mid = Math.floor((ws + we) / 2);
    cands.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
    for (const b of cands) {
        if (inDialogue(text, b)) continue;
        if (placed.some(p => Math.abs(p - b) < spacing)) continue;
        return b;
    }
    const mid2 = Math.max(0, Math.min(text.length, mid));
    if (!inDialogue(text, mid2) && !placed.some(p => Math.abs(p - mid2) < spacing)) return mid2;
    return -1;
}
function nearestWindow(curve, pos) {
    let best = 0, bd = Infinity;
    curve.forEach((c, i) => { const d = Math.abs((c.start + c.end) / 2 - pos); if (d < bd) { bd = d; best = i; } });
    return best;
}
const STRAT_NAME = { uniform: '均匀', follow: '跟随原文密度', fill: '填充密度', random: '随机' };

function autoTagRun(root) {
    const s = curSlot();
    const tg = s.tagger;
    const text = s.sourceText;
    if (!text) { stat(root, '❌ 先载入源文本'); return; }
    pushUndo(root);
    const N = Math.max(1, Math.min(200, Number(tg.count) || 10));
    const spacing = Number(tg.spacing) || 0;
    const win = Math.min(DENS_MAX, Math.max(DENS_MIN, Number(tg.window) || 500));
    const curve = densityCurve(text, win);
    let chosen = [];
    if (tg.strategy === 'follow') chosen = curve.map((c, i) => i).sort((a, b) => curve[b].score - curve[a].score).slice(0, N);
    else if (tg.strategy === 'fill') chosen = curve.map((c, i) => i).sort((a, b) => curve[a].score - curve[b].score).slice(0, N);
    else if (tg.strategy === 'random') chosen = shuffle(curve.map((c, i) => i)).slice(0, N);
    else {
        const step = text.length / N;
        for (let i = 0; i < N; i++) {
            const ws = Math.floor(i * step), we = Math.min(text.length, Math.floor((i + 1) * step));
            chosen.push(nearestWindow(curve, Math.floor((ws + we) / 2)));
        }
    }
    const placed = [];
    for (const wi of chosen) {
        const c = curve[wi];
        const pos = pickPos(text, c.start, c.end, placed, spacing);
        if (pos >= 0) placed.push(pos);
        if (placed.length >= N) break;
    }
    if (!placed.length) { stat(root, '❌ 未能找到合适的铺点位置(间距过大或文本过短)'); return; }
    placed.sort((a, b) => a - b);
    let out = text;
    for (let i = placed.length - 1; i >= 0; i--) out = out.slice(0, placed[i]) + `<<注入${i + 1}>>` + out.slice(placed[i]);
    s.sourceText = out;
    s.tags = parseTags(out);
    s.lastParse = out;
    if (tg.strategy === 'fill' && tg.bonus > 0) {
        s.tags.forEach(t => {
            const w = Math.min(WORD_MAX, Math.max(WORD_MIN, Math.round(s.params.defWords * (1 + tg.bonus / 100))));
            t.note = `扩${w}字` + (t.note ? ';' + t.note : '');
            t.words = w;
        });
        let t2 = s.sourceText;
        for (let i = s.tags.length - 1; i >= 0; i--) { const t = s.tags[i]; t2 = t2.slice(0, t.pos) + tagString(t) + t2.slice(t.pos + t.len); }
        s.sourceText = t2; s.tags = parseTags(t2); s.lastParse = t2;
    }
    s.results = {}; s.assembled = ''; s.range = { from: 1, to: s.tags.length };
    save();
    renderAll(root);
    stat(root, `✅ ${STRAT_NAME[tg.strategy]}打标完成: 铺了${s.tags.length}个点(请求${N}个)${tg.strategy === 'fill' && tg.bonus > 0 ? `；填充点字数+${tg.bonus}%` : ''}。建议进点图模式逐点写说明`);
}

function renderDensity(root) {
    const s = curSlot();
    const el = root.querySelector('#i4_density');
    if (!s.sourceText) { el.textContent = ''; return; }
    const win = Math.min(DENS_MAX, Math.max(DENS_MIN, Number(s.tagger.window) || 500));
    const curve = densityCurve(s.sourceText, win);
    const blocks = Math.min(curve.length, 40);
    const per = Math.ceil(curve.length / blocks);
    const scores = [];
    for (let b = 0; b < blocks; b++) {
        const seg = curve.slice(b * per, (b + 1) * per);
        scores.push(seg.reduce((t, c) => t + c.score, 0) / Math.max(1, seg.length));
    }
    const max = Math.max(...scores, 0.0001);
    const bars = scores.map(v => '▁▂▄▆█'[Math.min(4, Math.floor(v / max * 4.999))]).join('');
    const marks = scores.map((_, b) => {
        const s0 = b * per * win, s1 = Math.min(s.sourceText.length, (b + 1) * per * win);
        return s.tags.some(t => t.pos >= s0 && t.pos < s1) ? '▼' : '　';
    }).join('');
    el.textContent = `密度: ${bars}\n打标: ${marks}\n(窗口${win}字×${curve.length}段, 分块显示; ▼=标签位置)`;
}

/* ================= 批次计算 ================= */
function computeBatches(s, seqs) {
    const tags = s.tags;
    const srcLen = s.sourceText.length;
    const ctx0 = Math.min(600, Math.max(80, Number(s.params.ctx) || 250));
    const maxPts = Number(s.params.batch) === 0 ? 9999 : Number(s.params.batch);
    const prevEndOf = seq => seq > 1 ? (tags[seq - 2].pos + tags[seq - 2].len) : 0;
    const nextStartOf = seq => seq < tags.length ? tags[seq].pos : srcLen;
    const wOf = seq => tagWords(tags[seq - 1], s.params.defWords);
    const batches = [];
    let cur = null;
    const newBatch = seq => {
        const span = nextStartOf(seq) - prevEndOf(seq);
        const w = wOf(seq);
        let c = ctx0;
        let output = span + 2 * c + w;
        if (output > OUT_BUDGET) { c = Math.max(80, Math.floor((OUT_BUDGET - span - w) / 2)); output = span + 2 * c + w; }
        cur = { seqs: [seq], words: w, span, ctx: c, output, risk: output > OUT_BUDGET };
    };
    for (const seq of seqs) {
        if (!cur) { newBatch(seq); continue; }
        const span2 = nextStartOf(seq) - prevEndOf(cur.seqs[0]);
        const words2 = cur.words + wOf(seq);
        const output2 = span2 + 2 * cur.ctx + words2;
        if (cur.seqs.length + 1 > maxPts || span2 > WIN_MAX || output2 > OUT_BUDGET) {
            batches.push(cur);
            newBatch(seq);
        } else {
            cur.seqs.push(seq); cur.words = words2; cur.span = span2; cur.output = output2;
        }
    }
    if (cur) batches.push(cur);
    batches.forEach(b => { b.from = b.seqs[0]; b.to = b.seqs[b.seqs.length - 1]; b.status = 'pending'; });
    return batches;
}
function rangeTodo(s, range) {
    const todo = [];
    for (let q = range.from; q <= Math.min(range.to, s.tags.length); q++) {
        if (s.params.skipDone && isDone(s, q)) continue;
        todo.push(q);
    }
    return todo;
}
function readRange(root, s) {
    const N = s.tags.length;
    const from = Math.max(1, Math.min(N, Number(root.querySelector('#i4_from').value) || 1));
    const to = Math.max(from, Math.min(N, Number(root.querySelector('#i4_to').value) || N));
    return { from, to };
}

/* ================= 渲染 ================= */
function renderStrip() {
    const c = cfg();
    const el = document.querySelector('#i4_strip');
    if (!el) return;
    el.innerHTML = c.slots.map((s, i) => {
        let st;
        if (RUNNING.has(i)) st = `⏳ ${CURBATCH[i] || '运行中'}`;
        else if (WAITING.some(w => w.idx === i)) st = '⏸ 排队';
        else st = s.tags.length ? `✅ ${okCount(s)}/${s.tags.length}点` : '○ 空闲';
        const failN = Object.values(s.results).filter(r => r.status === 'failed').length;
        return `<span class="i4-strip-item${RUNNING.has(i) ? ' run' : ''}">${esc(s.name)}: ${st}${failN ? `(败${failN})` : ''}</span>`;
    }).join('');
    const go = document.querySelector('#i4_go');
    if (go) {
        const run = RUNNING.has(c.cur);
        go.disabled = run;
        if (run) { if (!go.dataset.txt) go.dataset.txt = go.textContent; go.textContent = '⏳ 成稿中…'; }
        else if (go.dataset.txt) { go.textContent = go.dataset.txt; delete go.dataset.txt; }
    }
    const ab = document.querySelector('#i4_abort');
    if (ab) ab.disabled = !RUNNING.has(c.cur);
}

function renderMap(root) {
    const s = curSlot();
    const el = root.querySelector('#i4_map');
    const parts = [];
    if (DELMODE.active) {
        parts.push(`<div class="i4-delbar"><b>🗑 删除模式</b> 已选${DELMODE.sel.size}个 <button class="menu_button i4-btn" id="i4_delok">🗑 删除所选</button> <button class="menu_button i4-btn" id="i4_delexit">完成</button></div>`);
    }
    let last = 0;
    for (const t of s.tags) {
        parts.push(esc(s.sourceText.slice(last, t.pos)));
        const nt = noteText(t);
        const selCls = DELMODE.active && DELMODE.sel.has(t.seq) ? ' delsel' : '';
        const label = `«注入${t.seq} · ${nt ? (nt.length > 14 ? nt.slice(0, 14) + '…' : nt) + ' · ' : ''}${tagWords(t, s.params.defWords)}字»`;
        parts.push(`<span class="i4-chip${nt ? '' : ' empty'}${selCls}" data-seq="${t.seq}">${esc(label)}</span>`);
        last = t.pos + t.len;
    }
    parts.push(esc(s.sourceText.slice(last)));
    el.innerHTML = parts.join('') || '（空）';
    el.querySelectorAll('.i4-chip').forEach(ch => {
        const seq = Number(ch.dataset.seq);
        let lp = null, fired = false;
        ch.addEventListener('touchstart', () => { fired = false; lp = setTimeout(() => { fired = true; enterDeleteMode(root, seq); }, 500); }, { passive: true });
        ch.addEventListener('touchmove', () => { if (lp) clearTimeout(lp); }, { passive: true });
        ch.addEventListener('touchend', () => { if (lp) clearTimeout(lp); });
        ch.addEventListener('touchcancel', () => { if (lp) clearTimeout(lp); });
        ch.addEventListener('contextmenu', (ev) => { ev.preventDefault(); enterDeleteMode(root, seq); });
        ch.addEventListener('click', (ev) => {
            if (fired) { fired = false; ev.preventDefault(); return; }
            if (Date.now() < suppressClickUntil) return;
            if (DELMODE.active) { toggleDelSel(root, seq); return; }
            openEditor(root, seq);
        });
    });
    const okb = el.querySelector('#i4_delok');
    if (okb) okb.addEventListener('click', () => commitDelete(root));
    const exb = el.querySelector('#i4_delexit');
    if (exb) exb.addEventListener('click', () => exitDeleteMode(root));
}
function enterDeleteMode(root, seq) {
    DELMODE.active = true;
    DELMODE.sel = new Set([seq]);
    suppressClickUntil = Date.now() + 700;
    renderMap(root);
}
function toggleDelSel(root, seq) {
    if (DELMODE.sel.has(seq)) DELMODE.sel.delete(seq); else DELMODE.sel.add(seq);
    renderMap(root);
}
function exitDeleteMode(root) {
    DELMODE.active = false;
    DELMODE.sel = new Set();
    renderMap(root);
}
function deletePoints(root, seqSet) {
    const c = cfg(); const s = c.slots[c.cur];
    pushUndo(root);
    let out = ''; let last = 0; let newSeq = 0;
    const map = {};
    s.tags.forEach(t => {
        out += s.sourceText.slice(last, t.pos);
        if (!seqSet.has(t.seq)) { newSeq++; map[t.seq] = newSeq; }
        last = t.pos + t.len;
    });
    out += s.sourceText.slice(last);
    s.sourceText = out;
    s.tags = parseTags(out);
    s.lastParse = out;
    const nr = {};
    Object.entries(s.results).forEach(([q, r]) => { const nn = map[Number(q)]; if (nn) nr[nn] = r; });
    s.results = nr;
    rebuildAssembled(s);
    s.range = { from: 1, to: s.tags.length };
    save();
    renderAll(root);
    return seqSet.size;
}
function commitDelete(root) {
    const s = curSlot();
    const n = DELMODE.sel.size;
    if (!n) { exitDeleteMode(root); return; }
    deletePoints(root, new Set(DELMODE.sel));
    DELMODE.active = false; DELMODE.sel = new Set();
    stat(root, `✅ 已删除${n}个标签(结果平移保留), 可 ↩ 撤销`);
}
function exitDeleteMode(root) {
    DELMODE.active = false;
    DELMODE.sel = new Set();
    renderMap(root);
}

function renderPoints(root) {
    const c = cfg(); const s = curSlot();
    const el = root.querySelector('#i4_points');
    if (!s.tags.length) { el.textContent = '（未解析）'; return; }
    const f = root.querySelector('#i4_filter').value;
    const jump = Number(root.querySelector('#i4_jump').value) || 1;
    const v = validateTags(s.sourceText, s.tags);
    const warnMap = {};
    ((v && v.warns) || []).forEach(w => { (warnMap[w.seq] ??= []).push(w.msg); });
    const totalWords = s.tags.reduce((a, t) => a + tagWords(t, s.params.defWords), 0);
    const rows = [`共${s.tags.length}点｜已完成${okCount(s)}｜扩写总量≈${totalWords}字｜源文本${s.sourceText.length}字（✕删点·结果平移·↩撤销）`];
    s.tags.forEach(t => {
        const done = isDone(s, t.seq);
        const nt = noteText(t);
        if (f === 'nonote' && nt) return;
        if (f === 'undone' && done) return;
        if (f === 'done' && !done) return;
        if (f === 'warn' && !((warnMap[t.seq] || []).length)) return;
        if (t.seq < jump) return;
        const snip = s.sourceText.slice(Math.max(0, t.pos - 12), t.pos + t.len + 12).replace(/\n+/g, ' ');
        rows.push(`<div class="i4-row">第${t.seq}点｜${tagWords(t, s.params.defWords)}字｜${done ? '✅' : '⏳'}｜${nt ? '📝' : '○'}${(warnMap[t.seq] || []).length ? '｜⚠ ' + warnMap[t.seq].join('；') : ''}｜…${esc(snip)}… <button class="menu_button i4-btn" data-px="${t.seq}" style="flex:0 0 34px">✕</button></div>`);
        if (rows.length > POINTS_RENDER_MAX) return;
    });
    el.innerHTML = rows.slice(0, POINTS_RENDER_MAX + 1).join('');
    el.querySelectorAll('button[data-px]').forEach(btn => btn.addEventListener('click', () => {
        const n = deletePoints(root, new Set([Number(btn.dataset.px)]));
        stat(root, `✅ 已删除${n}个标签(结果平移保留), 可 ↩ 撤销`);
    }));
}

function renderPreview(root) {
    const s = curSlot();
    const el = root.querySelector('#i4_preview');
    if (!s.tags.length) { el.textContent = ''; return; }
    const range = readRange(root, s);
    const todo = rangeTodo(s, range);
    if (!todo.length) { el.textContent = '范围内无待生成点(均已生成且勾选跳过)'; return; }
    const plan = computeBatches(s, todo);
    const totalOut = plan.reduce((a, b) => a + b.output, 0);
    el.textContent = `批次预览: ${plan.length}批｜待生成${todo.length}点｜预计总输出≈${totalOut}字｜预计耗时≈${Math.max(1, plan.length)}~${plan.length * 2}分钟\n` +
        plan.map((b, i) => `批${i + 1}: 注入${b.from}~${b.to}(${b.seqs.length}点, 输出≈${b.output}字${b.risk ? ' ⚠超预算风险' : ''})`).join('\n');
}

function renderBatches(root) {
    const s = curSlot();
    const el = root.querySelector('#i4_batches');
    const plan = s.lastPlan;
    if (!plan || !plan.length) { el.textContent = '（未运行）'; return; }
    el.innerHTML = plan.map((b, i) => {
        const done = b.seqs.every(q => isDone(s, q));
        const st = b.status === 'running' ? '🔄 运行中' : done ? '✅' : b.status === 'fail' ? '❌' : '⏳';
        return `<div class="i4-row">批${i + 1}(注入${b.from}~${b.to}, ${b.seqs.length}点, 输出≈${b.output}字) ${st} <button class="menu_button i4-btn" data-bretry="${i}" style="flex:0 0 110px">🔄 重试本批</button></div>`;
    }).join('');
    el.querySelectorAll('button[data-bretry]').forEach(btn => btn.addEventListener('click', async () => {
        if (RUNNING.has(cfg().cur)) { stat(root, '⏳ 本方案运行中'); return; }
        await retryBatch(root, Number(btn.dataset.bretry));
    }));
}

function renderVersions(root) {
    const s = curSlot();
    const el = root.querySelector('#i4_vtabs');
    const info = root.querySelector('#i4_vinfo');
    if (s.viewV == null || !s.versions[s.viewV]) { const f = s.versions.findIndex(Boolean); s.viewV = f; }
    const tabs = s.versions.map((v, i) => {
        if (!v) return `<span style="opacity:.45">[结果${i + 1} 空]</span>`;
        return `<span class="i4-chip${s.viewV === i ? ' on' : ''}" data-v="${i}">结果${i + 1}${v.pin ? ' 📌' : ''}${s.viewV === i ? ' ◀' : ''}</span>`;
    }).join('  ');
    const pins = s.versions.map((v, i) => v ? `<button class="menu_button i4-btn" data-pin="${i}">${v.pin ? '🔓解锁' : '📌锁定'}${i + 1}</button>` : '').join('');
    el.innerHTML = tabs + '<br>' + pins;
    el.querySelectorAll('[data-v]').forEach(ch => ch.addEventListener('click', () => { const c = cfg(); c.slots[c.cur].viewV = Number(ch.dataset.v); save(); renderVersions(root); renderOut(root); }));
    el.querySelectorAll('[data-pin]').forEach(b => b.addEventListener('click', () => {
        const c = cfg(); const i = Number(b.dataset.pin); const v = c.slots[c.cur].versions[i];
        if (v) { v.pin = !v.pin; save(); renderVersions(root); }
    }));
    const v = s.viewV >= 0 ? s.versions[s.viewV] : null;
    info.textContent = v
        ? `时间:${new Date(v.ts).toLocaleString()}｜范围:${v.range}｜成功${v.ok}/${v.total}点｜成稿${v.words}字｜要求快照: ${(v.req || '').slice(0, 40)}…`
        : '（尚无版本; 每次成稿自动存一版, 📌锁定防覆盖）';
}

function renderOut(root) {
    const s = curSlot();
    const view = root.querySelector('#i4_view').value;
    const ta = root.querySelector('#i4_out');
    const v = s.viewV >= 0 ? s.versions[s.viewV] : null;
    if (view === 'full') { ta.value = v ? v.assembled : s.assembled; return; }
    if (view === 'only') {
        const from = Number(root.querySelector('#i4_from').value) || 1;
        const to = Number(root.querySelector('#i4_to').value) || s.tags.length;
        const src = v ? v.exps : {};
        const lines = [];
        s.tags.forEach(t => {
            if (t.seq < from || t.seq > to) return;
            const exp = src[t.seq];
            if (!exp) return;
            let pre = '', post = '';
            if (v.assembled) {
                const pos = v.assembled.indexOf(exp);
                if (pos >= 0) { pre = v.assembled.slice(Math.max(0, pos - 30), pos); post = v.assembled.slice(pos + exp.length, pos + exp.length + 30); }
            }
            lines.push(`【注入${t.seq}】说明:${noteText(t) || '（无）'}｜目标${tagWords(t, s.params.defWords)}字 实际${exp.length}字 (上文: …${pre})\n${exp}\n(下文: ${post}…)`);
        });
        ta.value = lines.join('\n\n————\n\n') || '（该区间无已生成扩写）';
        return;
    }
    ta.value = s.sourceText;
}

function renderEditorPanel(root) {
    const c = cfg(); const s = curSlot();
    const panel = root.querySelector('#i4_edpanel');
    const t = s.tags[editSeq - 1];
    if (editSeq < 1 || !t) { panel.style.display = 'none'; return; }
    panel.style.display = 'block';
    const chips = chipList();
    panel.innerHTML = `
    <div class="i4-edhead"><span>✏ 注入点 ${editSeq}/${s.tags.length}（${esc(s.name)}）</span><button id="i4_ed_close" class="menu_button i4-btn">✕</button></div>
    <div style="font-size:11px;opacity:.75;margin-top:4px">说明 = 该点最高指令（与总要求同级, 点内冲突以说明为准）; 字数留空=全局默认${s.params.defWords}字</div>
    <label>说明（主输入）</label>
    <textarea id="i4_ed_note" class="text_pole textarea_compact" rows="3">${esc(noteText(t))}</textarea>
    <div class="i4-row">
      <span>字数</span><input id="i4_ed_words" type="number" class="i4-num" min="${WORD_MIN}" max="${WORD_MAX}" value="${t.words || ''}" placeholder="默认">
      <span style="font-size:11px;opacity:.7">当前:${tagWords(t, s.params.defWords)}字</span>
    </div>
    <label>快捷元素（备选, 点击追加）</label>
    <div>${chips.map(x => `<span class="i4-chip" data-c="${esc(x)}">${esc(x)}</span>`).join('')}</div>
    <div class="i4-row">
      <button id="i4_ed_prev" class="menu_button i4-btn">◀上一点</button>
      <button id="i4_ed_next" class="menu_button i4-btn">下一点▶</button>
      <button id="i4_ed_unset" class="menu_button i4-btn">▶未说明点</button>
      <button id="i4_ed_save" class="menu_button i4-btn">💾保存</button>
      <button id="i4_ed_savenext" class="menu_button i4-btn">💾▶下一点</button>
      <button id="i4_ed_del" class="menu_button i4-btn" style="border-color:#a33;color:#e77">🗑删点</button>
    </div>`;
    panel.scrollIntoView({ block: 'nearest' });
    panel.querySelectorAll('.i4-chip[data-c]').forEach(ch => ch.addEventListener('click', () => {
        const ta = panel.querySelector('#i4_ed_note');
        if (ta.value.includes(ch.dataset.c)) return;
        ta.value = ta.value ? ta.value + '；' + ch.dataset.c : ch.dataset.c;
    }));
    panel.querySelector('#i4_ed_close').addEventListener('click', () => { panel.style.display = 'none'; editSeq = -1; });
    panel.querySelector('#i4_ed_save').addEventListener('click', () => { writeEditorBack(root); renderAll(root); stat(root, `✅ 注入点${editSeq}说明已保存`); });
    panel.querySelector('#i4_ed_savenext').addEventListener('click', () => {
        writeEditorBack(root); renderAll(root);
        const s2 = curSlot();
        if (editSeq < s2.tags.length) openEditor(root, editSeq + 1);
        else { panel.style.display = 'none'; editSeq = -1; stat(root, '✅ 已到最后一个点'); }
    });
    panel.querySelector('#i4_ed_prev').addEventListener('click', () => { if (editSeq > 1) { writeEditorBack(root); renderAll(root); openEditor(root, editSeq - 1); } });
    panel.querySelector('#i4_ed_next').addEventListener('click', () => { if (editSeq < s.tags.length) { writeEditorBack(root); renderAll(root); openEditor(root, editSeq + 1); } });
    panel.querySelector('#i4_ed_unset').addEventListener('click', () => {
        writeEditorBack(root); renderAll(root);
        const s2 = curSlot();
        let n = -1;
        for (let q = editSeq + 1; q <= s2.tags.length && n < 0; q++) if (!noteText(s2.tags[q - 1])) n = q;
        for (let q = 1; q <= s2.tags.length && n < 0; q++) if (!noteText(s2.tags[q - 1])) n = q;
        if (n > 0) openEditor(root, n);
        else { panel.style.display = 'none'; editSeq = -1; stat(root, '✅ 所有点均已写说明'); }
    });
    panel.querySelector('#i4_ed_del').addEventListener('click', () => {
        const n = deletePoints(root, new Set([editSeq]));
        editSeq = -1; panel.style.display = 'none';
        stat(root, `✅ 已删除${n}个标签(结果平移保留), 可 ↩ 撤销`);
    });
}
function openEditor(root, seq) { editSeq = seq; renderEditorPanel(root); }
function writeEditorBack(root) {
    const s = curSlot();
    const seq = editSeq;
    const t = s.tags[seq - 1];
    if (!t) return;
    const panel = root.querySelector('#i4_edpanel');
    const note = panel.querySelector('#i4_ed_note').value.trim();
    const words = Math.min(WORD_MAX, Math.max(0, Number(panel.querySelector('#i4_ed_words').value) || 0));
    const content = (words ? `扩${words}字` : '') + (note ? (words ? ';' : '') + note : '');
    pushUndo(root);
    s.sourceText = s.sourceText.slice(0, t.pos) + `<<注入${seq}${content ? '|' + content : ''}>>` + s.sourceText.slice(t.pos + t.len);
    s.tags = parseTags(s.sourceText);
    s.lastParse = s.sourceText;
    save();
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
    renderMap(root);
    renderPoints(root);
    renderDensity(root);
    renderPreview(root);
    renderBatches(root);
    renderVersions(root);
    renderOut(root);
    if (editSeq >= 0) renderEditorPanel(root);
    renderStrip();
}

/* ================= 执行引擎 ================= */
function computeQian(s, firstSeq) {
    for (let q = firstSeq - 1; q >= 1; q--) {
        const r = s.results[q];
        if (r && r.status === 'ok' && r.text) return (q === firstSeq - 1) ? (r.text.length > 300 ? r.text.slice(-300) : r.text) : tailSentences(r.text);
    }
    return '';
}

async function runBatch(root, idx, b, batchNo) {
    const c = cfg(); const s = c.slots[idx]; const p = project();
    const tags = b.seqs.map(q => s.tags[q - 1]);
    const first = tags[0], last = tags[tags.length - 1];
    const prevEnd = first.seq > 1 ? (s.tags[first.seq - 2].pos + s.tags[first.seq - 2].len) : 0;
    const nextStart = last.seq < s.tags.length ? s.tags[last.seq].pos : s.sourceText.length;
    const segs = [s.sourceText.slice(prevEnd, first.pos)];
    tags.forEach((t, i) => {
        const nxt = i + 1 < tags.length ? tags[i + 1].pos : nextStart;
        segs.push(s.sourceText.slice(t.pos + t.len, nxt));
    });
    const winStart = Math.max(0, prevEnd - b.ctx);
    const winEnd = Math.min(s.sourceText.length, nextStart + b.ctx);
    const window = s.sourceText.slice(winStart, winEnd);
    const qian = computeQian(s, first.seq);
    const hero = (charList()[0] || {}).name || '女主';
    const SS0 = stateTextOf(hero) || '（无）';
    const IR = getIR(); const L1 = IR.L1 || {};
    const SP0 = speechOf(hero) || '（无）';
    const SA0 = ((L1.samples || []).map(x => '- ' + x).join('\n')) || '（无）';
    let AT0 = '';
    if (s.params.atomsRef) {
        const pool = getPool();
        const top = [...pool].sort((x, y) => (Number(y.tension ?? y.张力值 ?? 0)) - (Number(x.tension ?? x.张力值 ?? 0))).slice(0, 30);
        AT0 = top.map(a => `${a.name}｜动作:${(a.six && a.six.动作) || ''}｜张力:${a.tension ?? a.张力值 ?? ''}`).join('\n') || '（空）';
    }
    const cl = tags.map(t => `<<注入${t.seq}>> 说明:${noteText(t) || '（未设置, 按总要求与上下文发挥）'}｜目标约${tagWords(t, s.params.defWords)}字`).join('\n');
    const reqFull = s.req + (s.rangeNote ? `\n【本区间状态补充】${s.rangeNote}` : '');
    const attempts = s.params.genMode === 'plain'
        ? [['plain', '明文'], ['masked-soft', '掩码soft'], ['masked-hard', '掩码hard']]
        : [['masked-soft', '掩码soft'], ['masked-hard', '掩码hard'], ['plain', '明文']];
    const heavy = tags.some(t => tagWords(t, s.params.defWords) >= 2000);
    const heavyLine = heavy ? '\n【长扩写指令】本批含大扩写点: 其内部需有完整小弧线(进入→铺垫→升级→小顶或波折→收), 分段落书写, 禁止流水账匀速推进。\n' : '';
    let lastLabel = '';
    for (const [attempt, label] of attempts) {
        lastLabel = label;
        let feedback = '';
        for (let t2 = 0; t2 < 2; t2++) {
            if (c.cur === idx) stat(root, `批${batchNo}: 生成中（${label}${t2 ? '·反馈重试' : ''}）…`);
            let A = window, RQ = reqFull, CL = cl, SP = SP0, SA = SA0, SS = SS0, AT = AT0;
            const masked = attempt !== 'plain';
            let map = null;
            const lvl = attempt === 'masked-hard' ? 'hard' : 'soft';
            if (masked) {
                const blob = [window, reqFull, cl, SP0, SA0, SS0, AT0].join('\u0000');
                const m = maskText(blob, lvl, p.mask.customWords);
                const parts = m.text.split('\u0000');
                A = parts[0] || ''; RQ = parts[1] || ''; CL = parts[2] || ''; SP = parts[3] || '';
                SA = parts[4] || ''; SS = parts[5] || ''; AT = parts[6] || '';
                map = m.map;
            }
            const segsM = segs.map(x => x ? maskText(x, masked ? lvl : 'off', p.mask.customWords).text : '');
            const prompt = `【任务】下面【原文窗口】中的<<注入N>>是本批扩写点(共${tags.length}个)。把每个扩写点原位扩写成新的NSFW内容, 输出替换后的【完整窗口全文】。
【优先级·最高指令】①各扩写点的【说明】是该点内容的最高指令, 与总要求同级; 点内与总要求冲突时, 以该点说明为准; ②【总要求】是全局剧情走向/弧线/癖好偏好/禁忌, 管辖说明未覆盖的部分; ③用户需求次之; ④窗口原文上下文暗示再次; 候选元素仅为灵感保底。
【总要求】
${RQ}
【扩写点清单】(本批)
${CL}
${qian ? `【前情】上一扩写点结尾:\n${qian}\n` : ''}【原文窗口·已代号化】
规则: 除本批扩写点外, 窗口内其他<<注入N>>标签与全部原文逐字保留
${A}
【状态卡·基准】
${SS}
【语感库】
${SP}
【文风锚】
POV: ${(L1.pov) || '第三人称'}｜标签: ${(L1.tags || []).join('/')}
例句:
${SA}
${AT ? `【可用玩法参考·代号】(灵感保底, 总要求优先)\n${AT}\n` : ''}【输出要求】
输出=替换后的完整窗口全文: 从窗口第一句到最后一句, 约${b.output}字; 每个<<注入N>>必须被替换为对应扩写内容, 不得丢弃标签、不得原样保留标签; NSFW细节保真(动作序列/身体反应/语言触发全展开, 衣物装饰除外); 保留衣物状态学; 不加任何解释、标题或分隔符; 窗口内其他原文逐字保留。${heavyLine}
${feedback ? `【上次问题反馈·必须修正】${feedback}\n` : ''}${masked ? `【代号对照】${LEGEND}\n【代号书写铁律】全文中的代号原样保留, 禁止替换成露骨词汇, 禁止翻译/改写/增删代号——程序本地自动还原。代号书写不得降低细节密度。\n\n` : ''}`;
            try {
                if (t2 === 0 && c.cur === idx) stat(root, `📨 批${batchNo}请求已发出(${label}), 等待首字节…`);
                const raw = await llm(prompt, { label: `I4·${s.name}·批${batchNo}·${label}` });
                if (isRefusal(raw)) { if (c.cur === idx) stat(root, `批${batchNo}${label}被拦截, 换下一档…`); break; }
                const outM = (raw || '').trim();
                if (!outM) { if (c.cur === idx) stat(root, `批${batchNo}${label}空返回, 换下一档…`); break; }
                const v = verifyExtract(outM, segsM);
                if (v.missing.length === 0) {
                    const expsU = v.exps.map(x => unmaskText(x || '', map));
                    const notes = [];
                    if (expsU[0]) notes.push(`剔除文首游离${expsU[0].length}字`);
                    let tailText = unmaskText(v.tail || '', map);
                    if (tailText && !segs[segs.length - 1]) { expsU[expsU.length - 1] = (expsU[expsU.length - 1] || '') + tailText; tailText = ''; }
                    else if (tailText) notes.push(`剔除文末游离${tailText.length}字`);
                    const problems = [];
                    const shortPts = [];
                    const outResults = {};
                    tags.forEach((t, i) => {
                        const exp = expsU[i + 1] || '';
                        const mergedCont = !exp && i + 1 < tags.length && segs[i + 1] === '';
                        const tw = tagWords(t, s.params.defWords);
                        if (mergedCont) {
                            outResults[t.seq] = { text: '', attempt: label, status: 'ok', merged: tags[i + 1].seq, note: `与注入${tags[i + 1].seq}相邻, 内容并入其扩写`, ts: Date.now() };
                            return;
                        }
                        if (!exp) { problems.push(`注入${t.seq}扩写为空(标签被丢弃)`); return; }
                        if (/<<\s*注入/.test(exp)) { problems.push(`注入${t.seq}处仍残留标签未替换`); return; }
                        if (exp.length < tw * 0.4) shortPts.push(`注入${t.seq}(${exp.length}/${tw}字)`);
                        const echo = dupRatio(exp, (segs[i] || '') + (segs[i + 1] || ''));
                        if (echo > ECHO_THRESHOLD) notes.push(`注入${t.seq}疑似复述原文(${Math.round(echo * 100)}%)`);
                        outResults[t.seq] = { text: exp, attempt: label, status: 'ok', note: '', ts: Date.now() };
                    });
                    if (problems.length) {
                        if (t2 === 0) { feedback = `${problems.join('；')}。必须把每个<<注入N>>标签原位替换为对应扩写内容: 不得丢弃标签、不得原样保留标签。`; continue; }
                        if (c.cur === idx) stat(root, `批${batchNo}${label}: ${problems[0]}…换下一档`);
                        break;
                    }
                    if (shortPts.length && t2 === 0) { feedback = `以下扩写点过短: ${shortPts.join(', ')}。按各自目标字数与质量要求重写, 不得缩水。`; continue; }
                    Object.assign(s.results, outResults);
                    rebuildAssembled(s);
                    save();
                    if (c.cur === idx) stat(root, `✅ 批${batchNo}完成(${label})${notes.length ? '｜' + notes.join('；') : ''}`);
                    return 'ok';
                }
                if (t2 === 0) { feedback = `上次输出有${v.missing.length}段原文未精确保留(疑似改写原文或截断)。必须逐字保留窗口内全部原文, 只替换本批扩写点标签。`; continue; }
                if (c.cur === idx) stat(root, `批${batchNo}${label}校验未通过(${v.missing.length}段), 换下一档…`);
                break;
            } catch (e) {
                if (c.cur === idx) stat(root, `批${batchNo}${label}调用失败: ${e.message}, 换下一档…`);
                break;
            }
        }
    }
    tags.forEach(t => { if (!isDone(s, t.seq)) s.results[t.seq] = { text: '', attempt: lastLabel, status: 'failed', note: '全部档位失败或被拦截', ts: Date.now() }; });
    save();
    return 'fail';
}

async function executeSlot(root, idx, plan, range) {
    const c = cfg(); const s = c.slots[idx];
    let ok = 0, fail = 0, words = 0;
    try {
        for (let bi = 0; bi < plan.length; bi++) {
            if (ABORT.has(idx)) break;
            const b = plan[bi];
            b.status = 'running';
            CURBATCH[idx] = `批${bi + 1}/${plan.length}·注入${b.from}~${b.to}`;
            renderStrip();
            if (c.cur === idx) { stat(root, `运行中·${CURBATCH[idx]}·准备中…`); setBar(root, bi / plan.length); renderBatches(root); }
            let r = 'fail';
            try { r = await runBatch(root, idx, b, bi + 1); }
            catch (e) { if (c.cur === idx) stat(root, `❌ 批${bi + 1}内部异常: ${e.message}`); }
            if (r === 'ok') { ok++; b.status = 'ok'; } else { fail++; b.status = 'fail'; }
            b.seqs.forEach(q => { const rr = s.results[q]; if (rr && rr.status === 'ok') words += rr.text.length; });
            save();
            if (c.cur === idx) { renderBatches(root); setBar(root, (bi + 1) / plan.length); }
        }
    } finally {
        delete CURBATCH[idx];
    }
    const aborted = ABORT.has(idx);
    ABORT.delete(idx);
    s.runlog.push({ ts: Date.now(), range: `${range.from}~${range.to}`, batches: plan.length, ok, fail, points: plan.reduce((a, b) => a + b.seqs.length, 0), words, aborted });
    let vIdx = -1;
    if (ok > 0 && !aborted) {
        let free = s.versions.findIndex(x => !x || !x.pin);
        if (free >= 0) vIdx = free;
        else if (c.cur === idx && confirm(`方案「${s.name}」三个版本槽均已📌锁定。覆盖版本1?（取消=结果仅保留在批次结果中, 不入版本槽）`)) vIdx = 0;
        if (vIdx >= 0) {
            const exps = {}; let w = 0;
            s.tags.forEach(t => { const r = s.results[t.seq]; if (r && r.status === 'ok' && r.text) { exps[t.seq] = r.text; w += r.text.length; } });
            s.versions[vIdx] = { ts: Date.now(), pin: false, req: s.req, range: `${range.from}~${range.to}`, params: JSON.parse(JSON.stringify(s.params)), exps, assembled: s.assembled, words: w, ok, fail, total: plan.reduce((a, b) => a + b.seqs.length, 0) };
            s.viewV = vIdx;
        }
    }
    save();
    if (c.cur === idx) {
        renderBatches(root); renderVersions(root); renderOut(root);
        report(root, `${aborted ? '⏹ 已中止' : '✅ 本方案成稿结束'}: 成功${ok}批 失败${fail}批｜生成${words}字${vIdx >= 0 ? `｜已存入结果${vIdx + 1}` : ''}${fail > 0 ? '｜失败批可单独重试' : ''}`);
    }
}
function report(root, m) { stat(root, m); const el = root.querySelector('#i4_report'); if (el) el.textContent = m; }

function startRun(idx, plan, range) {
    RUNNING.add(idx);
    renderStrip();
    executeSlot(MROOT, idx, plan, range).finally(() => {
        RUNNING.delete(idx);
        renderStrip();
        const c = cfg();
        const limit = c.settings.maxConc || 3;
        while (WAITING.length && RUNNING.size < limit) {
            const nx = WAITING.shift();
            startRun(nx.idx, nx.plan, nx.range);
        }
    });
}

function submitCurrent(root) {
    const c = cfg(); const idx = c.cur; const s = c.slots[idx];
    if (RUNNING.has(idx)) { stat(root, '⏳ 本方案已在运行中'); return; }
    if (WAITING.some(w => w.idx === idx)) { stat(root, '⏸ 本方案已在排队中'); return; }
    if (s.sourceText !== s.lastParse) { stat(root, '❌ 源文本已变更, 请先重新「解析标签」'); return; }
    if (!s.tags.length) { stat(root, '❌ 没有标签, 请先打标并解析'); return; }
    if (!s.req.trim()) { stat(root, '❌ 请先写总要求'); return; }
    const range = readRange(root, s);
    s.range = range; save();
    const todo = rangeTodo(s, range);
    if (!todo.length) { stat(root, '范围内所有点均已生成(跳过已完成); 如需重跑请取消勾选跳过'); return; }
    const plan = computeBatches(s, todo);
    s.lastPlan = plan; save();
    const limit = c.settings.maxConc || 3;
    if (RUNNING.size >= limit) {
        WAITING.push({ idx, plan, range });
        renderStrip();
        stat(root, `⏸ 并发已满(${RUNNING.size}个在跑), 本方案已排队(第${WAITING.length}位), 前面完成自动开始`);
        return;
    }
    startRun(idx, plan, range);
}

async function retryBatch(root, i) {
    const c = cfg(); const idx = c.cur; const s = c.slots[idx];
    const plan = s.lastPlan; const b = plan && plan[i];
    if (!b) return;
    RUNNING.add(idx);
    renderStrip();
    try {
        const r = await runBatch(root, idx, b, i + 1);
        b.status = r === 'ok' ? 'ok' : 'fail';
        rebuildAssembled(s);
        const vs = s.versions.filter(Boolean);
        if (r === 'ok' && vs.length) {
            const v = vs[vs.length - 1];
            const exps = {}; let w = 0;
            s.tags.forEach(t => { const rr = s.results[t.seq]; if (rr && rr.status === 'ok' && rr.text) { exps[t.seq] = rr.text; w += rr.text.length; } });
            v.exps = exps; v.assembled = s.assembled; v.words = w;
            s.runlog.push({ ts: Date.now(), retry: `批${i + 1}`, result: r });
        }
        save();
        renderBatches(root); renderVersions(root); renderOut(root);
        stat(root, r === 'ok' ? `✅ 批${i + 1}重试成功, 最新版本已更新` : `❌ 批${i + 1}重试仍失败, 可调整该点说明后再试`);
    } finally {
        RUNNING.delete(idx);
        renderStrip();
    }
}

/* ================= UI ================= */
const CSS4 = `.i4-strip{display:flex;gap:4px;flex-wrap:wrap;font-size:11px;margin-bottom:4px}
.i4-strip-item{border:1px solid var(--SmartThemeBorderColor,#444);border-radius:6px;padding:1px 6px}
.i4-strip-item.run{border-color:#c8a24a;color:#e7c877}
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

export function mount(root) {
    MROOT = root;
    document.head.insertAdjacentHTML('beforeend', `<style>${CSS4}</style>`);
    const c = cfg();
    root.querySelector('#i4_conc').value = String(c.settings.maxConc || 0);
    renderAll(root);

    root.querySelector('#i4_conc').addEventListener('change', (ev) => { cfg().settings.maxConc = Number(ev.target.value) || 0; save(); });
    root.querySelector('#i4_prev').addEventListener('click', () => { cfg().cur = (cfg().cur + 2) % 3; renderAll(root); });
    root.querySelector('#i4_next').addEventListener('click', () => { cfg().cur = (cfg().cur + 1) % 3; renderAll(root); });
    root.querySelector('#i4_page').addEventListener('click', () => {
        const s = curSlot();
        const n = prompt('方案名称:', s.name);
        if (n) { s.name = n.trim() || s.name; save(); renderAll(root); renderStrip(); }
    });

    root.querySelector('#i4_load').addEventListener('click', () => {
        const s = curSlot();
        const t = project().artifacts.s1_text || '';
        if (!t) { stat(root, '❌ S1全文未载入: 先到 A·解析 面板导入, 或用「📂文件」'); return; }
        pushUndo(root);
        s.sourceText = t; s.tags = []; s.lastParse = ''; s.results = {}; s.assembled = ''; s.range = { from: 1, to: 0 };
        save(); renderAll(root);
        stat(root, `✅ 已载入${t.length}字。请打标或粘贴已含标签的文本后「解析标签」`);
    });
    root.querySelector('#i4_file').addEventListener('change', async (ev) => {
        const f = ev.target.files[0]; if (!f) return;
        const s = curSlot();
        pushUndo(root);
        s.sourceText = await readSmart(f);
        s.tags = []; s.lastParse = ''; s.results = {}; s.assembled = ''; s.range = { from: 1, to: 0 };
        save(); renderAll(root);
        stat(root, `✅ 已载入「${f.name}」共${s.sourceText.length}字`);
    });
    root.querySelector('#i4_ins').addEventListener('click', () => {
        if (MODE !== 'txt') { stat(root, '⚠ 切到文本模式后插入'); return; }
        const s = curSlot();
        const ta = root.querySelector('#i4_src');
        s.sourceText = ta.value;
        const insertPos = ta.selectionStart ?? s.sourceText.length;
        const end = ta.selectionEnd ?? insertPos;
        pushUndo(root);
        const nr = {};
        s.tags.forEach(t => { const r = s.results[t.seq]; if (!r) return; nr[t.pos < insertPos ? t.seq : t.seq + 1] = r; });
        s.results = nr;
        const n = s.tags.filter(t => t.pos < insertPos).length + 1;
        const tag = `<<注入${n}>>`;
        s.sourceText = s.sourceText.slice(0, insertPos) + tag + s.sourceText.slice(Math.max(insertPos, end));
        s.tags = parseTags(s.sourceText);
        s.lastParse = s.sourceText;
        save(); renderAll(root);
        ta.value = s.sourceText; ta.focus(); ta.setSelectionRange(insertPos + tag.length, insertPos + tag.length);
        stat(root, `✅ 已插入 ${tag}（当前${s.tags.length}点; 后续点编号+1, 结果已平移）`);
    });
    root.querySelector('#i4_delcaret').addEventListener('click', () => {
        const s = curSlot();
        const ta = root.querySelector('#i4_src');
        const pos = ta.selectionStart ?? -1;
        const t = s.tags.find(x => pos >= x.pos && pos <= x.pos + x.len);
        if (!t) { stat(root, '❌ 光标不在任何标签内(把光标点进 <<注入N>> 里再删)'); return; }
        const n = deletePoints(root, new Set([t.seq]));
        stat(root, `✅ 已删除${n}个标签, 可 ↩ 撤销`);
    });
    root.querySelector('#i4_norm').addEventListener('click', () => {
        const s = curSlot();
        s.sourceText = root.querySelector('#i4_src').value;
        const tags = parseTags(s.sourceText);
        if (!tags.length) { stat(root, '❌ 未发现可识别的标签'); return; }
        pushUndo(root);
        s.sourceText = normalizeTags(s.sourceText);
        root.querySelector('#i4_src').value = s.sourceText;
        s.tags = parseTags(s.sourceText);
        s.lastParse = s.sourceText;
        save(); renderAll(root);
        stat(root, `✅ 已规范化${tags.length}个标签并重编号`);
    });
    root.querySelector('#i4_undo').addEventListener('click', () => undoSlot(root));
    root.querySelector('#i4_m_txt').addEventListener('click', () => { MODE = 'txt'; renderAll(root); });
    root.querySelector('#i4_m_map').addEventListener('click', () => {
        const s = curSlot();
        if (s.sourceText !== s.lastParse) stat(root, '⚠ 文本有改动未解析, 点图按上次解析显示; 建议先「解析标签」');
        MODE = 'map'; renderAll(root);
    });
    root.querySelector('#i4_src').addEventListener('input', () => { curSlot().sourceText = root.querySelector('#i4_src').value; autoSave(root); });
    root.querySelector('#i4_src').addEventListener('click', () => {
        if (MODE !== 'txt') return;
        const s = curSlot(); if (!s.tags.length) return;
        const ta = root.querySelector('#i4_src');
        const pos = ta.selectionStart ?? -1;
        if (pos < 0) return;
        const t = s.tags.find(x => pos >= x.pos - 3 && pos <= x.pos + x.len + 3);
        if (t) openEditor(root, t.seq);
    });

    root.querySelector('#i4_strategy').addEventListener('change', (ev) => { curSlot().tagger.strategy = ev.target.value; save(); });
    root.querySelector('#i4_count').addEventListener('change', (ev) => { curSlot().tagger.count = Math.max(1, Math.min(200, Number(ev.target.value) || 10)); save(); });
    root.querySelector('#i4_spacing').addEventListener('change', (ev) => { curSlot().tagger.spacing = Number(ev.target.value) || 0; save(); });
    root.querySelector('#i4_bonus').addEventListener('change', (ev) => {
        const v = ev.target.value; const bc = root.querySelector('#i4_bonus_c');
        if (v === 'custom') { bc.style.display = ''; curSlot().tagger.bonus = Math.min(BONUS_MAX, Math.max(0, Number(bc.value) || 0)); }
        else { bc.style.display = 'none'; curSlot().tagger.bonus = Number(v) || 0; }
        save();
    });
    root.querySelector('#i4_bonus_c').addEventListener('change', (ev) => { curSlot().tagger.bonus = Math.min(BONUS_MAX, Math.max(0, Number(ev.target.value) || 0)); save(); });
    root.querySelector('#i4_window').addEventListener('change', (ev) => {
        const v = ev.target.value; const wc = root.querySelector('#i4_window_c');
        if (v === 'custom') { wc.style.display = ''; curSlot().tagger.window = Math.min(DENS_MAX, Math.max(DENS_MIN, Number(wc.value) || 500)); }
        else { wc.style.display = 'none'; curSlot().tagger.window = Number(v) || 500; }
        save(); renderDensity(root);
    });
    root.querySelector('#i4_window_c').addEventListener('change', (ev) => { curSlot().tagger.window = Math.min(DENS_MAX, Math.max(DENS_MIN, Number(ev.target.value) || 500)); save(); renderDensity(root); });
    root.querySelector('#i4_pw').addEventListener('change', (ev) => {
        const v = ev.target.value; const pc = root.querySelector('#i4_pw_c');
        if (v === 'custom') { pc.style.display = ''; curSlot().params.defWords = Math.min(WORD_MAX, Math.max(WORD_MIN, Number(pc.value) || 300)); }
        else { pc.style.display = 'none'; curSlot().params.defWords = Number(v) || 300; }
        save(); renderPoints(root); renderPreview(root);
    });
    root.querySelector('#i4_pw_c').addEventListener('change', (ev) => { curSlot().params.defWords = Math.min(WORD_MAX, Math.max(WORD_MIN, Number(ev.target.value) || 300)); save(); renderPoints(root); renderPreview(root); });
    root.querySelector('#i4_tag').addEventListener('click', () => autoTagRun(root));

    root.querySelector('#i4_parse').addEventListener('click', () => {
        const s = curSlot();
        s.sourceText = root.querySelector('#i4_src').value;
        const tags = parseTags(s.sourceText);
        const v = validateTags(s.sourceText, tags);
        if (v.hard.length) { renderPoints(root); stat(root, '❌ ' + v.hard.join('；')); return; }
        const prevCount = s.tags.length;
        s.tags = tags; s.lastParse = s.sourceText;
        if (prevCount && prevCount !== tags.length) { s.results = {}; s.assembled = ''; }
        s.range = { from: 1, to: tags.length };
        save(); renderAll(root);
        stat(root, `✅ 解析到${tags.length}个注入点${v.warns.length ? '｜⚠ 警告见点表' : ''}。写总要求 → 选范围 → 成稿`);
    });
    root.querySelector('#i4_filter').addEventListener('change', () => renderPoints(root));
    root.querySelector('#i4_jump').addEventListener('change', () => renderPoints(root));

    root.querySelector('#i4_req').addEventListener('input', () => { curSlot().req = root.querySelector('#i4_req').value; autoSave(root); });
    root.querySelector('#i4_rn').addEventListener('input', () => { curSlot().rangeNote = root.querySelector('#i4_rn').value; autoSave(root); });

    root.querySelector('#i4_from').addEventListener('change', (ev) => { curSlot().range.from = Math.max(1, Number(ev.target.value) || 1); save(); renderPreview(root); });
    root.querySelector('#i4_to').addEventListener('change', (ev) => { curSlot().range.to = Number(ev.target.value) || curSlot().tags.length; save(); renderPreview(root); });
    root.querySelector('#i4_skip').addEventListener('change', (ev) => { curSlot().params.skipDone = ev.target.checked; save(); renderPreview(root); });
    root.querySelector('#i4_batch').addEventListener('change', (ev) => { curSlot().params.batch = Number(ev.target.value); save(); renderPreview(root); });
    root.querySelector('#i4_gen').addEventListener('change', (ev) => { curSlot().params.genMode = ev.target.value; save(); });
    root.querySelector('#i4_atoms').addEventListener('change', (ev) => { curSlot().params.atomsRef = ev.target.checked; save(); });
    root.querySelector('#i4_all').addEventListener('click', () => {
        const s = curSlot();
        root.querySelector('#i4_from').value = 1; root.querySelector('#i4_to').value = s.tags.length;
        s.range = { from: 1, to: s.tags.length }; save(); renderPreview(root);
    });
    root.querySelector('#i4_undone').addEventListener('click', () => {
        const s = curSlot();
        root.querySelector('#i4_from').value = 1; root.querySelector('#i4_to').value = s.tags.length;
        root.querySelector('#i4_skip').checked = true; s.params.skipDone = true;
        s.range = { from: 1, to: s.tags.length }; save(); renderPreview(root);
        stat(root, '✅ 已设为全部范围+跳过已完成');
    });

    root.querySelector('#i4_go').addEventListener('click', () => submitCurrent(root));
    root.querySelector('#i4_abort').addEventListener('click', () => { ABORT.add(cfg().cur); stat(root, '⏹ 将在当前批结束后中止本方案'); });

    root.querySelector('#i4_view').addEventListener('change', () => renderOut(root));
    root.querySelector('#i4_copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(root.querySelector('#i4_out').value);
        stat(root, '✅ 已复制');
    });
    root.querySelector('#i4_dl_txt').addEventListener('click', () => {
        const s = curSlot();
        const v = s.viewV >= 0 ? s.versions[s.viewV] : null;
        download(`${project().meta.name}_${s.name}_成稿.txt`, v ? v.assembled : s.assembled, 'text/plain');
        stat(root, '✅ 已导出成稿txt');
    });
    root.querySelector('#i4_dl_exps').addEventListener('click', () => {
        const s = curSlot();
        const v = s.viewV >= 0 ? s.versions[s.viewV] : null;
        const exps = v ? v.exps : {};
        const lines = s.tags.map(t => {
            const exp = exps[t.seq];
            if (!exp) return null;
            return `【注入${t.seq}】说明:${noteText(t) || '（无）'}｜${exp.length}字\n${exp}`;
        }).filter(Boolean);
        download(`${project().meta.name}_${s.name}_只看扩写.txt`, lines.join('\n\n————\n\n'), 'text/plain');
        stat(root, `✅ 已导出${lines.length}个扩写段`);
    });
    root.querySelector('#i4_dl_json').addEventListener('click', () => {
        const s = curSlot();
        downloadJSON(`${project().meta.name}_${s.name}_方案档案.json`, {
            name: s.name, sourceText: s.sourceText, tags: s.tags, req: s.req, rangeNote: s.rangeNote,
            params: s.params, tagger: s.tagger, results: s.results, versions: s.versions, runlog: s.runlog, assembled: s.assembled
        });
        stat(root, '✅ 已导出方案档案JSON');
    });
    root.querySelector('#i4_clear').addEventListener('click', () => {
        if (RUNNING.has(cfg().cur)) { stat(root, '⏳ 本方案运行中, 请先中止'); return; }
        if (!confirm(`清空方案「${curSlot().name}」的全部内容?（版本槽一并清空, 可先导出备份; 误删可 ↩ 撤销）`)) return;
        const c = cfg(); const idx = c.cur;
        pushUndo(root);
        c.slots[idx] = mkSlot(idx);
        save(); renderAll(root);
        stat(root, '🧹 已清空本方案(可 ↩ 撤销)');
    });
}

bus.on('llm:progress', (d) => {
    const c = cfg();
    RUNNING.forEach(idx => {
        if (c.cur !== idx) return;
        const el = document.querySelector('#i4_stat');
        if (el) el.textContent = d.text;
    });
});
