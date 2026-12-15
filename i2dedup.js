/* I2·拼装去重 — 独立挂载模块(不改动 inject2.js)
 * 职责: 只读消费 inject2 的工程数据(sourceText/tags/results), 按逐点接缝修剪重新拼装全文, 输出去重版
 * 手动触发; 强度档位持久记忆(ext.i2dedup); inject2 数据零改动, 换档重拼即可还原
 * 修剪范围锁死: 每个注入点只对它自己的接缝上下文(左右锚窗)做逐字重叠修剪
 */
import { ext, project, save, download } from './core.js';

export const id = 'i2dedup';
export const title = 'I2·拼装去重（手动·强度记忆·不改inject2）';

ext.i2dedup ??= { level: 'L2' };

export function html() {
    return `
    <div class="ne-status">做什么: 读取 I2·多点注入 的工程数据, 按"逐点接缝修剪"重新拼装全文——每个注入点只剪掉它与左右原文逐字重叠的部分(模型复述带回来的锚点), 其余一字不动。inject2.js 与工程数据零改动; 换档重拼即可还原。原始拼装稿仍在 I2 面板, 可随时对照。</div>
    <label>去重强度(记住上次选择)</label>
    <select id="dd_level" class="text_pole">
        <option value="L1">L1 严格(含标点逐字, ≥15字)</option>
        <option value="L2">L2 标准(标点不敏感, ≥12实义字)</option>
        <option value="L3">L3 增强(L2 + 句级嵌入去重)</option>
    </select>
    <div class="ne-buttons">
        <button id="dd_go" class="menu_button">🔍 去重拼装</button>
        <button id="dd_copy" class="menu_button">📋 复制</button>
        <button id="dd_dl" class="menu_button">⬇ 下载</button>
    </div>
    <div id="dd_report" class="ne-status">就绪</div>
    <label>去重后全文</label>
    <textarea id="dd_out" class="text_pole textarea_compact" rows="16"></textarea>`;
}

export function mount(root) {
    const levelSel = root.querySelector('#dd_level');
    levelSel.value = ext.i2dedup.level || 'L2';
    levelSel.addEventListener('change', () => { ext.i2dedup.level = levelSel.value; save(); });
    root.querySelector('#dd_go').addEventListener('click', () => run(root));
    root.querySelector('#dd_copy').addEventListener('click', async () => {
        await navigator.clipboard.writeText(root.querySelector('#dd_out').value);
        root.querySelector('#dd_report').textContent = '✅ 已复制(去重后全文)';
    });
    root.querySelector('#dd_dl').addEventListener('click', () => {
        download(`${project().meta.name}_去重拼装.txt`, root.querySelector('#dd_out').value || '', 'text/plain');
        root.querySelector('#dd_report').textContent = '✅ 已下载(去重后全文)';
    });
}

/* ---- 纯函数工具 ---- */
const isSkip = ch => /[\s\p{P}\p{S}]/u.test(ch);
function realMap(s) { const a = []; for (let i = 0; i < s.length; i++) if (!isSkip(s[i])) a.push(i); return a; }
function realJoin(s) { return realMap(s).map(i => s[i]).join(''); }
function tail2(s) { const m = String(s || '').match(/[^。！？…]+[。！？…]/g) || []; return (m.slice(-2).join('') || String(s || '').slice(-160)).trim(); }

/* L1: 含标点严格对齐 */
function strictFront(ref, t, minK) {
    const max = Math.min(ref.length, t.length);
    let best = 0;
    for (let k = minK; k <= max; k++) { if (t.startsWith(ref.slice(ref.length - k))) best = k; else break; }
    return best;
}
function strictBack(ref, t, minK) {
    const max = Math.min(ref.length, t.length);
    let best = 0;
    for (let k = minK; k <= max; k++) { if (t.endsWith(ref.slice(0, k))) best = k; else break; }
    return best;
}
/* L2/L3: 标点不敏感的实义字对齐 */
function frontOverlapReal(ref, t, minK) {
    const aR = realMap(ref), aT = realMap(t);
    const maxK = Math.min(aR.length, aT.length);
    for (let cand = maxK; cand >= minK; cand--) {
        let ok = true;
        for (let j = 0; j < cand; j++) { if (ref[aR[aR.length - cand + j]] !== t[aT[j]]) { ok = false; break; } }
        if (ok) return { cut: cand < aT.length ? aT[cand] : t.length, k: cand };
    }
    return { cut: 0, k: 0 };
}
function backOverlapReal(ref, t, minK) {
    const aR = realMap(ref), aT = realMap(t);
    const maxK = Math.min(aR.length, aT.length);
    for (let cand = maxK; cand >= minK; cand--) {
        let ok = true;
        for (let j = 0; j < cand; j++) { if (t[aT[aT.length - cand + j]] !== ref[aR[j]]) { ok = false; break; } }
        if (ok) return { cut: aT[aT.length - cand], k: cand };
    }
    return { cut: t.length, k: 0 };
}
/* L3: 句级嵌入去重(整句逐字命中锚窗才删, 每点最多3句) */
function sentenceDedup(t, leftRef, rightRef, maxS) {
    const win = realJoin(leftRef) + '|' + realJoin(rightRef);
    const sents = t.match(/[^。！？…；]+[。！？…；]?/g) || [];
    const keep = []; let removed = 0;
    for (const s of sents) {
        const rs = realJoin(s);
        if (removed < maxS && rs.length >= 12 && win.includes(rs)) { removed++; continue; }
        keep.push(s);
    }
    return { text: keep.join(''), removed };
}

/* 单点修剪: 前缝→后缝→句级(按档位)→下限保护(剪剩过少=疑似整段复述, 整点放弃修剪) */
function trimOne(text, level, leftRef, rightRef, prevRef, target) {
    const floor = Math.max(50, Math.floor(target * 0.25));
    let t = text, head = 0, tail = 0, sents = 0;
    if (level === 'L1') {
        const k1 = strictFront(leftRef, t, 15); if (k1) { head += k1; t = t.slice(k1); }
        const k2 = strictFront(prevRef, t, 15); if (k2) { head += k2; t = t.slice(k2); }
        const k3 = strictBack(rightRef, t, 15); if (k3) { tail += k3; t = t.slice(0, t.length - k3); }
    } else {
        const r1 = frontOverlapReal(leftRef, t, 12); if (r1.k) { head += r1.cut; t = t.slice(r1.cut); }
        const r2 = frontOverlapReal(prevRef, t, 12); if (r2.k) { head += r2.cut; t = t.slice(r2.cut); }
        const r3 = backOverlapReal(rightRef, t, 12); if (r3.k) { tail += (t.length - r3.cut); t = t.slice(0, r3.cut); }
    }
    if (level === 'L3') {
        const sd = sentenceDedup(t, leftRef, rightRef, 3);
        if (sd.removed) { sents = sd.removed; t = sd.text; }
    }
    if (t.length < floor) return { text, trimmed: false, note: '疑似整段复述, 未自动修剪(请人工处理)' };
    if (!head && !tail && !sents) return { text, trimmed: false, note: '' };
    return { text: t, trimmed: true, note: `去重:头-${head}字 尾-${tail}字${sents ? ` 句-${sents}句` : ''}` };
}

function run(root) {
    const rep = root.querySelector('#dd_report');
    const out = root.querySelector('#dd_out');
    const c = project().artifacts.inject2;
    if (!c || !c.sourceText || !c.tags || !c.tags.length) {
        rep.textContent = '❌ I2·多点注入 无数据: 先在 I2 面板载入原文、打标并生成';
        out.value = '';
        return;
    }
    const level = ext.i2dedup.level || 'L2';
    const anch = Math.min(300, Math.max(80, Number(c.settings && c.settings.anchorN) || 150));
    const chain = (c.settings && c.settings.syncMode) === 'chain';
    const tags = c.tags, src = c.sourceText, res = c.results || {};
    let outText = src;
    const detail = []; let trimmedPts = 0, headSum = 0, tailSum = 0, sentSum = 0;
    for (let i = tags.length - 1; i >= 0; i--) {
        const tg = tags[i];
        const r = res[tg.seq];
        let insert;
        if (r && r.status === 'ok') {
            let text = r.text || '';
            if (text) {
                const leftRef = src.slice(Math.max(0, tg.pos - anch), tg.pos);
                const rightRef = src.slice(tg.pos + tg.len, Math.min(src.length, tg.pos + tg.len + anch));
                let prevRef = '';
                if (chain) {
                    for (let j = tg.seq - 1; j >= 1; j--) {
                        const rr = res[j];
                        if (rr && rr.status === 'ok' && rr.text) { prevRef = tail2(rr.text); break; }
                    }
                }
                const entry = Array.isArray(c.plan) ? c.plan[tg.seq - 1] : null;
                const target = (entry && entry.字数) || (c.settings && c.settings.pointWords) || 400;
                const tr = trimOne(text, level, leftRef, rightRef, prevRef, target);
                text = tr.text;
                if (tr.trimmed) { trimmedPts++; headSum += tr.head; tailSum += tr.tail; sentSum += tr.sents; detail.push(`注入${tg.seq}: ${tr.note}`); }
                else if (tr.note) detail.push(`注入${tg.seq}: ${tr.note}`);
            }
            insert = text;
        } else {
            insert = `<<注入${tg.seq}>>`;
        }
        outText = outText.slice(0, tg.pos) + insert + outText.slice(tg.pos + tg.len);
    }
    out.value = outText;
    rep.textContent = `去重(${level}): ${tags.length}点｜修剪${trimmedPts}点｜头-${headSum}字 尾-${tailSum}字 句-${sentSum}` +
        (detail.length ? '\n' + detail.join('\n') : (trimmedPts === 0 ? '｜本次无可修剪重叠' : ''));
}
