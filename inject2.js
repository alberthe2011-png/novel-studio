import { project, save, bus, llm, safeJSON, REFUSAL, download } from './core.js';
import { maskText, unmaskText, dict, LEGEND } from './mask.js';

export const id = 'inject2';
export const title = 'I2·多点注入（打标+总纲+方案+逐点织入）';

const MAX_TAGS_HARD = 20;
const MAX_TAGS_SOFT = 8;

let running2 = false;
let aborted2 = false;
let MROOT = null;

function cfg() {
    const p = project();
    p.artifacts.inject2 ??= {
        sourceText: '', tags: [], masterOutline: '',
        planMeta: null, plan: null,
        settings: { anchorN: 300, genMode: 'masked', pointWords: 400 },
        results: {}, assembled: '', lastParse: ''
    };
    return p.artifacts.inject2;
}

function getPool() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
function charList() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }
function stateTextOf(name) { let o = ''; bus.emit('characters:stateText', { name, set: v => { o = v; } }); return o; }
function speechOf(name) { let o = ''; bus.emit('characters:speech', { name, set: v => { o = v; } }); return o; }
function getIR() { let o = {}; bus.emit('extract:ir', { set: v => { o = v || {}; } }); return o; }
function chapters() { return project().artifacts.s5_chapters || []; }

const isRefusal = (raw) => !!raw && REFUSAL.test(raw) && !/[{\[]/.test(raw);

function stat(root, m) { root.querySelector('#i2_stat').textContent = m; }
function setBar(root, ratio) { root.querySelector('#i2_bar').style.width = Math.round(Math.min(1, Math.max(0, ratio)) * 100) + '%'; }

/* ============ 标签解析与校验 ============ */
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

/* ============ 方案 ============ */
function normalizePlanEntry(e, i, defWords) {
    e = e || {};
    const sc = e.状态变化 || {};
    return {
        tag: i + 1,
        主题: String(e.主题 || ''),
        原子: String(e.原子 || ''),
        自由要点: Array.isArray(e.自由要点) ? e.自由要点.map(String) : [],
        谁主动: String(e.谁主动 || ''),
        视角重心: String(e.视角重心 || ''),
        字数: Math.min(1500, Math.max(100, Number(e.字数) || defWords)),
        强度: ['轻', '中', '重'].includes(e.强度) ? e.强度 : '中',
        含台词: e.含台词 !== false,
        状态变化: { 温度: Number(sc.温度) || 0, 衣物状态: String(sc.衣物状态 || ''), 筹码: String(sc.筹码 || '') },
        承上: String(e.承上 || ''),
        启下: String(e.启下 || ''),
        备注: String(e.备注 || '')
    };
}

function accumulateState(k) {
    const c = cfg();
    let temp = 0, cloth = '';
    const chips = [];
    for (let i = 0; i < k - 1; i++) {
        const s = ((c.plan || [])[i] || {}).状态变化 || {};
        temp += Number(s.温度) || 0;
        if (s.衣物状态) cloth = s.衣物状态;
        if (s.筹码) chips.push(s.筹码);
    }
    const bits = [];
    if (temp) bits.push(`注入进度温度累计:${temp > 0 ? '+' : ''}${temp}`);
    if (cloth) bits.push(`注入进度衣物状态:${cloth}`);
    if (chips.length) bits.push(`注入进度筹码:${chips.join('、')}`);
    return bits.join('｜');
}

/* ============ 渲染 ============ */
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
    el.textContent = `强度: ${c.plan.map(x => x.强度).join('·')} ｜ 字数: ${c.plan.map(x => x.字数).join('/')}（合计${sum}）｜ 弧线: ${(c.planMeta || {}).弧线 || '（未填）'}`;
}

function renderPoints(root) {
    const c = cfg();
    const el = root.querySelector('#i2_points');
    if (!c.plan || !c.plan.length) { el.textContent = ''; return; }
    el.innerHTML = c.plan.map((e, i) => {
        const k = i + 1;
        const r = c.results[k];
        const s = !r ? '⏳ 未生成' : r.status === 'ok'
            ? `✅ ${r.attempt} ${r.text.length}字${r.note ? ' ' + r.note : ''}`
            : `❌ ${r.note}`;
        return `<div class="ns-row"><span style="flex:4;min-width:220px">第${k}点｜${e.强度}·约${e.字数}字｜${e.原子 || '自由描述'}｜${e.主题 || ''}<br>${s}</span><button class="menu_button" data-rk="${k}" style="flex:0 0 96px">🔄 重生成</button></div>`;
    }).join('');
    el.querySelectorAll('button[data-rk]').forEach(b => b.addEventListener('click', async () => {
        if (running2) return;
        const k = Number(b.dataset.rk);
        running2 = true; aborted2 = false;
        root.querySelector('#i2_go').disabled = true;
        root.querySelector('#i2_redoall').disabled = true;
        root.querySelector('#i2_abort').disabled = false;
        const r = await runPoint(root, k);
        running2 = false; aborted2 = false;
        root.querySelector('#i2_go').disabled = false;
        root.querySelector('#i2_redoall').disabled = false;
        root.querySelector('#i2_abort').disabled = true;
        if (r && r.status === 'ok') {
            const cc = cfg();
            const hasDown = cc.plan.some((_, i) => i + 1 > k && cc.results[i + 1] && cc.results[i + 1].status === 'ok');
            if (hasDown && confirm(`第${k}点已更新。后续点是基于旧前情生成的, 是否连锁重生成第${k + 1}…${cc.plan.length}点?`)) {
                running2 = true; aborted2 = false;
                root.querySelector('#i2_go').disabled = true;
                root.querySelector('#i2_redoall').disabled = true;
                root.querySelector('#i2_abort').disabled = false;
                for (let j = k + 1; j <= cc.plan.length; j++) {
                    if (aborted2) break;
                    await runPoint(root, j);
                    setBar(root, j / cc.plan.length);
                }
                running2 = false; aborted2 = false;
                root.querySelector('#i2_go').disabled = false;
                root.querySelector('#i2_redoall').disabled = false;
                root.querySelector('#i2_abort').disabled = true;
            }
        }
    }));
}

/* ============ 拼装 ============ */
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

/* ============ 步骤逻辑 ============ */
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
        c.plan = null;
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
    stat(root, 'AI拟纲中…');
    const raw = await llm(`你是NSFW小说注入策划。用户在原文中打了${c.tags.length}个注入点, 请写一份「注入总纲」供后续逐点编排使用。
总纲需包含: ①本段推进目标与关系弧线(一句话) ②强度曲线与各点分工(铺垫/升级/失控收尾等) ③建议使用的玩法类型 ④笔调与禁忌。
只输出总纲正文(150字以内, 分行书写), 不解释。
【原文速览】(敏感词已代号化)
${m.text}
${p.requirements ? '【用户需求·最高优先级】\n' + p.requirements : ''}`, { label: 'AI拟纲' });
    if (isRefusal(raw)) { stat(root, '❌ 拟纲被拦截, 请手写总纲或调整措辞后重试'); return; }
    c.masterOutline = (raw || '').trim();
    root.querySelector('#i2_outline').value = c.masterOutline;
    save();
    stat(root, '✅ 总纲已生成, 可自由编辑');
}

async function genPlan(root) {
    const c = cfg();
    const p = project();
    if (c.sourceText !== c.lastParse) { stat(root, '源文本已变更, 请先重新「解析标签」'); return; }
    if (!c.tags.length) { stat(root, '没有标签, 请先打标并解析'); return; }
    c.masterOutline = root.querySelector('#i2_outline').value.trim();
    save();
    const pool = getPool();
    const chars = charList();
    const text = c.sourceText;
    const hood = c.tags.map(t => {
        const pre = text.slice(Math.max(0, t.pos - 200), t.pos).replace(/\n+/g, ' ');
        const post = text.slice(t.pos + t.len, t.pos + t.len + 200).replace(/\n+/g, ' ');
        return `<<注入${t.seq}>>${t.note ? '(备注:' + t.note + ')' : ''}\n  前: …${pre}\n  后: ${post}…`;
    }).join('\n');
    const poolLines = pool.map(a => `${a.name}｜动作:${(a.six && a.six.动作) || ''}｜姿态:${(a.six && a.six.姿态) || ''}｜张力:${a.tension ?? a.张力值 ?? ''}`).join('\n') || '（空）';
    const N = c.tags.length;
    const prompt = `你是多点注入编排器。一段NSFW小说原文中打了${N}个注入点, 请为每个点设计注入方案。
【总纲】
${c.masterOutline || '（无, 按邻域内容自由补全, 强度递增）'}
${p.requirements ? '【用户需求·最高优先级】\n' + p.requirements + '\n' : ''}【可用玩法原子】(原子字段只能从下列名称中选, 或留空""做纯自由描述)
${poolLines}
【角色】${chars.map(x => x.name).join('/') || '（无）'}
【注入点邻域】(只写新增量, 邻域已有的动作不得重复展开)
${hood}
只输出JSON(不带markdown, 不带解释):
{"弧线":"整段关系/情绪弧线一句话","points":[{"tag":1,"主题":"","原子":"","自由要点":["补充动作"],"谁主动":"角色名/男主/女主","视角重心":"身体反应/心理/对白","字数":400,"强度":"轻|中|重","含台词":true,"状态变化":{"温度":0,"衣物状态":"","筹码":""},"承上":"","启下":"","备注":""}]}
规则: points恰${N}个且tag=1..${N}; 强度语义: 轻≤3/中4-6/重≥7; 字数100~1500且按递增曲线分布; 同一原子不分配给两点(原子不足时留空原子改自由描述)。`;
    stat(root, '方案编排中…');
    setBar(root, 0);
    let raw = await llm(prompt, { label: '注入方案' });
    let j = safeJSON(raw);
    if (!j) {
        stat(root, '方案JSON解析失败, 紧凑重试…');
        raw = await llm(prompt + '\n【重试要求】上次输出不是合法JSON。重新输出: 每点字段可精简为 主题/原子/字数/强度/承上/启下, 总输出≤1200字, 只输出JSON本体。', { label: '注入方案重试' });
        j = safeJSON(raw);
    }
    if (!j) { stat(root, '❌ 方案解析失败, 可重试或手写方案JSON后保存'); return; }
    const pts = Array.isArray(j) ? j : (Array.isArray(j.points) ? j.points : []);
    if (!pts.length) { stat(root, '❌ 方案为空'); return; }
    const defW = c.settings.pointWords || 400;
    c.planMeta = { 弧线: String(j.弧线 || ''), 分配策略: '递增', 原子去重: true, 总字数: pts.reduce((s, x) => s + (Number(x && x.字数) || defW), 0) };
    c.plan = c.tags.map((t, i) => normalizePlanEntry(pts[i] || {}, i, defW));
    save();
    root.querySelector('#i2_plantext').value = JSON.stringify({ 弧线: c.planMeta.弧线, points: c.plan }, null, 2);
    renderCurve(root);
    renderPoints(root);
    stat(root, `✅ 方案已生成（${c.plan.length}点）, 请人审编辑后点「💾 保存方案」`);
}

function savePlan(root) {
    const c = cfg();
    try {
        const d = JSON.parse(root.querySelector('#i2_plantext').value);
        const pts = Array.isArray(d) ? d : d.points;
        if (!Array.isArray(pts)) throw new Error('缺少 points 数组');
        if (pts.length !== c.tags.length) throw new Error(`points数量(${pts.length})与标签数(${c.tags.length})不一致`);
        const names = new Set(getPool().map(a => a.name));
        const unknown = pts.filter(x => x && x.原子 && !names.has(x.原子)).map(x => x.原子);
        if (unknown.length) throw new Error(`原子不在联合池: ${[...new Set(unknown)].join('、')}（可改为空""做自由描述）`);
        c.planMeta ??= { 分配策略: '自定义', 原子去重: true };
        if (!Array.isArray(d)) c.planMeta.弧线 = String(d.弧线 || '');
        c.planMeta.总字数 = pts.reduce((s, x) => s + (Number(x && x.字数) || 0), 0);
        c.plan = pts.map((x, i) => normalizePlanEntry(x, i, c.settings.pointWords || 400));
        save(); renderCurve(root); renderPoints(root);
        stat(root, '✅ 方案已保存, 可开始逐点生成');
    } catch (e) { stat(root, '❌ ' + e.message); }
}

/* ============ 逐点生成 ============ */
async function runPoint(root, k) {
    const c = cfg();
    const p = project();
    const t = c.tags[k - 1];
    const entry = (c.plan || [])[k - 1];
    if (!t || !entry) { stat(root, `第${k}点缺少标签或方案`); return { status: 'failed', note: '缺少标签或方案' }; }
    const text = c.sourceText;
    const anchorN = Math.max(50, Number(root.querySelector('#i2_anch').value) || c.settings.anchorN || 300);
    const preA = text.slice(Math.max(0, t.pos - anchorN), t.pos);
    const postA = text.slice(t.pos + t.len, t.pos + t.len + anchorN);
    let prevTail = '';
    for (let j = k - 1; j >= 1; j--) {
        if (c.results[j] && c.results[j].status === 'ok') { prevTail = tailSentences(c.results[j].text); break; }
    }
    const hero = (charList()[0] || {}).name || '女主';
    const SSTATE0 = [stateTextOf(hero), accumulateState(k)].filter(Boolean).join('\n');
    const IR = getIR();
    const L1 = IR.L1 || {};
    const SP0 = speechOf(hero) || '（无）';
    const SA0 = ((L1.samples || []).map(s => '- ' + s).join('\n')) || '（无）';
    const PJ0 = JSON.stringify(entry, null, 1);
    const OL0 = c.masterOutline || '（无）';
    const ARC0 = (c.planMeta || {}).弧线 || '';
    const genMode = root.querySelector('#i2_gen').value;
    const attempts = genMode === 'plain'
        ? [['plain', '明文'], ['masked-soft', '掩码soft'], ['masked-hard', '掩码hard']]
        : [['masked-soft', '掩码soft'], ['masked-hard', '掩码hard'], ['plain', '明文']];
    for (const [attempt, label] of attempts) {
        stat(root, `第${k}/${c.tags.length}点 生成中（${label}）…`);
        let PA = preA, PO = postA, PT = prevTail, PJ = PJ0, OL = OL0, SP = SP0, SA = SA0, SS = SSTATE0, AR = ARC0;
        const masked = attempt !== 'plain';
        let map = null;
        if (masked) {
            const level = attempt === 'masked-hard' ? 'hard' : 'soft';
            const blob = [PA, PO, PT, PJ, OL, SP, SA, SS, AR].join('\u0000');
            const m = maskText(blob, level, p.mask.customWords);
            const parts = m.text.split('\u0000');
            PA = parts[0] || ''; PO = parts[1] || ''; PT = parts[2] || ''; PJ = parts[3] || '';
            OL = parts[4] || ''; SP = parts[5] || ''; SA = parts[6] || ''; SS = parts[7] || ''; AR = parts[8] || '';
            map = m.map;
        }
        const codeRule = masked
            ? `【代号对照】${LEGEND}\n【代号书写铁律】正文中的敏感部位与行为一律沿用【代号对照】中的代号原样书写(如[P][V][SX]), 禁止替换成任何露骨词汇, 禁止翻译/改写/增删代号——程序会在本地自动还原为真实用词。除此之外的正文完全正常书写。\n\n`
            : '';
        const prompt = `【任务】在【前文锚】与【后文锚】的接缝处, 织入一段全新的NSFW正文。只输出注入内容本身。
【铁律】
- 只输出注入正文: 不输出原文、不输出标签、不输出解释、不输出状态行
- 由【前文锚】结尾的既有动作/状态自然引出, 禁止突兀切入
- 不得提前发生【后文锚】中已有的事件; 结尾状态必须能无缝接回【后文锚】开头
- 文风逐句对齐【文风锚】例句; 对白严格符合【语感库】
${AR ? `【弧线速览】${AR}(本点是第${k}/${c.tags.length}个)\n` : ''}【总纲】
${OL}
【本点方案】
${PJ}
${PT ? '【前情】上一注入结尾:\n' + PT + '\n' : ''}【前文锚】
${PA || '（无, 文首）'}
【后文锚】
${PO || '（无, 文尾）'}
【状态卡】
${SS || '（无）'}
【语感库】
${SP}
【文风锚】
POV: ${(L1.pov) || '第三人称'}｜标签: ${(L1.tags || []).join('/')}
例句:
${SA}
【输出要求】
约${entry.字数}字; 强度:${entry.强度}(轻≤3/中4-6/重≥7); ${entry.含台词 ? '包含角色对白' : '纯叙述, 不含对白'}; NSFW细节保真(动作序列/身体反应/语言触发全展开, 衣物装饰除外); 保留衣物状态学。
${codeRule}`;
        try {
            const raw = await llm(prompt, { label: `注入点${k}·${label}` });
            if (isRefusal(raw)) { stat(root, `第${k}点${label}被拦截, 换下一档…`); continue; }
            let final = (raw || '').trim();
            let leftover = [];
            if (masked && final) {
                final = unmaskText(final, map);
                leftover = (final.match(/\[[A-Za-z][A-Za-z-]*\]/g) || []).filter(cd => map && map[cd]);
            }
            if (!final) { stat(root, `第${k}点${label}空返回, 换下一档…`); continue; }
            if (final.includes('<<注入')) { stat(root, `第${k}点${label}输出了标签串, 换下一档…`); continue; }
            const target = entry.字数 || 400;
            const dev = (final.length < target * 0.4 || final.length > target * 1.6) ? ` ⚠ 字数${final.length}偏离目标${target}` : '';
            const note = (leftover.length ? `⚠ ${leftover.length}处代号未还原: ${leftover.slice(0, 5).join(' ')}` : '') + dev;
            c.results[k] = { text: final, attempt: label, status: 'ok', note, ts: Date.now() };
            save(); renderPoints(root); assemble(root);
            stat(root, `✅ 第${k}点完成（${label}, ${final.length}字）${note}`);
            return c.results[k];
        } catch (e) {
            stat(root, `第${k}点${label}调用失败: ${e.message}, 换下一档…`);
        }
    }
    c.results[k] = { text: '', attempt: '', status: 'failed', note: '全部档位被拦截或失败', ts: Date.now() };
    save(); renderPoints(root);
    return c.results[k];
}

async function runAll(root, force) {
    const c = cfg();
    if (running2) return;
    if (c.sourceText !== c.lastParse) { stat(root, '源文本已变更, 请先重新「解析标签」'); return; }
    if (!c.plan || !c.plan.length) { stat(root, '请先生成并保存注入方案'); return; }
    c.masterOutline = root.querySelector('#i2_outline').value.trim() || c.masterOutline;
    save();
    running2 = true; aborted2 = false;
    root.querySelector('#i2_go').disabled = true;
    root.querySelector('#i2_redoall').disabled = true;
    root.querySelector('#i2_abort').disabled = false;
    const N = c.plan.length;
    let ok = 0, bad = 0, stopped = false;
    for (let k = 1; k <= N; k++) {
        if (aborted2) { stopped = true; break; }
        if (!force && c.results[k] && c.results[k].status === 'ok') continue;
        const r = await runPoint(root, k);
        if (r && r.status === 'ok') ok++; else bad++;
        setBar(root, k / N);
    }
    running2 = false; aborted2 = false;
    root.querySelector('#i2_go').disabled = false;
    root.querySelector('#i2_redoall').disabled = false;
    root.querySelector('#i2_abort').disabled = true;
    assemble(root);
    stat(root, `生成结束: 成功${ok} 失败${bad}${stopped ? '（已中止）' : ''}。失败点可在点表单点重试; 结果见下方拼装。`);
}

/* ============ UI ============ */
export function html() {
    return `
    <div class="ne-status">做什么: 在原文多个位置插标签(<<注入1>>), 写一份总纲, AI先编排"每点写什么"的方案(人审), 再逐点生成注入正文并拼回原文——原文一字不动, 只替换标签位置。</div>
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
    <label>③ 总纲（推进目标/弧线/强度曲线/原子偏好/禁忌）</label>
    <div class="ne-buttons">
        <select id="i2_chsel" style="flex:2"></select>
        <button id="i2_fromch" class="menu_button">📥 章节卡导入</button>
        <button id="i2_aioutline" class="menu_button">✨ AI拟纲</button>
    </div>
    <textarea id="i2_outline" class="text_pole textarea_compact" rows="4" placeholder="例: 本段完成女主从抗拒到失控; 三点承担铺垫/升级/失控, 强度递增; 禁止道具"></textarea>
    <label>④ 参数</label>
    <div class="ns-row">
        <span>每点锚字数<input id="i2_anch" type="number" value="300"></span>
        <span>默认单点字数<input id="i2_pw" type="number" value="400"></span>
        <span>生成模式<select id="i2_gen"><option value="masked">掩码直写</option><option value="plain">明文直写</option></select></span>
    </div>
    <label>⑤ 注入方案（AI编排→人审→保存）</label>
    <div class="ne-buttons"><button id="i2_plan" class="menu_button">🧠 生成注入方案</button></div>
    <div id="i2_curve" class="ne-status"></div>
    <textarea id="i2_plantext" class="text_pole textarea_compact" rows="12" placeholder='方案JSON: {"弧线":"…","points":[…]}'></textarea>
    <div class="ne-buttons"><button id="i2_saveplan" class="menu_button">💾 保存方案</button></div>
    <label>⑥ 逐点生成</label>
    <div class="ne-buttons">
        <button id="i2_go" class="menu_button">▶ 生成全部未完成点</button>
        <button id="i2_redoall" class="menu_button">🔄 全部重来</button>
        <button id="i2_abort" class="menu_button" disabled>⏹ 中止</button>
    </div>
    <div class="ne-progress"><div id="i2_bar" class="ne-progress-bar"></div></div>
    <div id="i2_stat" class="ne-status">就绪</div>
    <div id="i2_points" class="ne-status"></div>
    <label>⑦ 拼装结果</label>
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
    const c = cfg();
    root.querySelector('#i2_src').value = c.sourceText || '';
    root.querySelector('#i2_outline').value = c.masterOutline || '';
    root.querySelector('#i2_anch').value = c.settings.anchorN ?? 300;
    root.querySelector('#i2_pw').value = c.settings.pointWords ?? 400;
    root.querySelector('#i2_gen').value = c.settings.genMode || 'masked';
    if (c.plan) root.querySelector('#i2_plantext').value = JSON.stringify({ 弧线: (c.planMeta || {}).弧线 || '', points: c.plan }, null, 2);
    if (c.assembled) root.querySelector('#i2_out').value = c.assembled;
    renderChapters(root);
    if (c.tags.length) renderTagTable(root, validateTags(c.sourceText, c.tags));
    renderCurve(root);
    renderPoints(root);

    root.querySelector('#i2_load').addEventListener('click', () => {
        const p = project();
        const t = p.artifacts.s1_text || '';
        if (!t) { stat(root, 'S1全文未载入: 先到 A·解析 面板导入文件, 或直接粘贴到下方文本框'); return; }
        const kw = root.querySelector('#i2_kw').value.trim();
        if (!kw) {
            c.sourceText = t;
        } else {
            const pos = t.indexOf(kw);
            if (pos < 0) { stat(root, `全文中未找到"${kw}"`); return; }
            const pre = Math.max(0, Number(root.querySelector('#i2_pre').value) || 600);
            const post = Math.max(0, Number(root.querySelector('#i2_post').value) || 1200);
            c.sourceText = t.slice(Math.max(0, pos - pre), Math.min(t.length, pos + kw.length + post));
        }
        c.tags = []; c.plan = null; c.results = {}; c.assembled = ''; c.lastParse = '';
        save();
        root.querySelector('#i2_src').value = c.sourceText;
        root.querySelector('#i2_plantext').value = '';
        root.querySelector('#i2_out').value = '';
        renderTagTable(root, null); renderCurve(root); renderPoints(root);
        stat(root, `✅ 已载入${c.sourceText.length}字。请在文中插入标签后「解析标签」。`);
    });

    root.querySelector('#i2_ins').addEventListener('click', () => {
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
        stat(root, `已插入 ${tag}（当前${n}个点, 记得「解析标签」）`);
    });

    root.querySelector('#i2_norm').addEventListener('click', () => {
        c.sourceText = root.querySelector('#i2_src').value;
        const tags = parseTags(c.sourceText);
        if (!tags.length) { stat(root, '未发现可识别的标签'); return; }
        c.sourceText = normalizeTags(c.sourceText);
        root.querySelector('#i2_src').value = c.sourceText;
        save();
        stat(root, `✅ 已规范化${tags.length}个标签并按出现顺序重编号（可再「解析标签」确认）`);
    });

    root.querySelector('#i2_parse').addEventListener('click', () => doParse(root));

    root.querySelector('#i2_fromch').addEventListener('click', () => {
        const chs = chapters();
        const ch = chs[Number(root.querySelector('#i2_chsel').value) || 0];
        if (!ch) { stat(root, '没有章节卡: 先完成 E·章节规划'); return; }
        const g = ch.状态目标 || {};
        c.masterOutline = `【章节卡·第${ch.no}章】${ch.标题 || ''}
场景: ${ch.场景 || ''}｜玩法: ${(ch.玩法原子 || []).join('、') || '自选'}
状态目标: 阶段${g.阶段 ?? 0} 温度${g.温度 ?? 0}
NSFW要点: ${ch.NSFW要点 || ''}
衔接: ${ch.衔接 || ''}
(来自章节卡, 可自由修改)`;
        root.querySelector('#i2_outline').value = c.masterOutline;
        save();
        stat(root, '✅ 已从章节卡导入总纲初稿');
    });

    root.querySelector('#i2_aioutline').addEventListener('click', async () => {
        if (running2) return;
        cfg().sourceText = root.querySelector('#i2_src').value;
        if (cfg().sourceText !== cfg().lastParse) doParse(root);
        if (!cfg().tags.length) { stat(root, '请先插入至少一个标签'); return; }
        running2 = true;
        try { await genOutline(root); } catch (e) { stat(root, '❌ ' + e.message); }
        running2 = false;
    });

    root.querySelector('#i2_outline').addEventListener('change', () => { cfg().masterOutline = root.querySelector('#i2_outline').value; save(); });

    [['#i2_anch', 'anchorN', 300], ['#i2_pw', 'pointWords', 400]].forEach(([sel, key, dft]) => {
        root.querySelector(sel).addEventListener('change', (ev) => { cfg().settings[key] = Number(ev.target.value) || dft; save(); });
    });
    root.querySelector('#i2_gen').addEventListener('change', () => { cfg().settings.genMode = root.querySelector('#i2_gen').value; save(); });

    root.querySelector('#i2_plan').addEventListener('click', async () => {
        if (running2) return;
        running2 = true;
        try { await genPlan(root); } catch (e) { stat(root, '❌ ' + e.message); }
        running2 = false;
    });
    root.querySelector('#i2_saveplan').addEventListener('click', () => savePlan(root));

    root.querySelector('#i2_go').addEventListener('click', () => { if (!running2) runAll(root, false); });
    root.querySelector('#i2_redoall').addEventListener('click', () => {
        if (running2) return;
        if (!confirm('清空已有生成结果并全部重生成?')) return;
        cfg().results = {}; save(); renderPoints(root);
        runAll(root, true);
    });
    root.querySelector('#i2_abort').addEventListener('click', () => { aborted2 = true; stat(root, '⏹ 将在当前点结束后中止'); });

    root.querySelector('#i2_view').addEventListener('change', () => assemble(root));
    root.querySelector('#i2_asm').addEventListener('click', () => {
        if (!cfg().tags.length) { stat(root, '请先解析标签'); return; }
        assemble(root);
    });
    root.querySelector('#i2_copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(root.querySelector('#i2_out').value);
        stat(root, '已复制');
    });
    root.querySelector('#i2_dl').addEventListener('click', () => {
        const c2 = cfg();
        download(`${project().meta.name}_多点注入.txt`, c2.tags.length ? buildFull() : (root.querySelector('#i2_out').value || ''), 'text/plain');
    });
    root.querySelector('#i2_clear').addEventListener('click', () => {
        if (!confirm('清空多点注入面板的全部内容?（不影响工程其他数据）')) return;
        delete project().artifacts.inject2;
        save();
        ['#i2_src', '#i2_outline', '#i2_plantext', '#i2_out'].forEach(s => { root.querySelector(s).value = ''; });
        root.querySelector('#i2_kw').value = '';
        root.querySelector('#i2_anch').value = 300;
        root.querySelector('#i2_pw').value = 400;
        root.querySelector('#i2_gen').value = 'masked';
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
