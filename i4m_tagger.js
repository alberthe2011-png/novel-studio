/* I4·模块·打标器 — 密度检测/四策略铺点/密度图
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
import { dict } from './mask.js';

export function init(通) {
    const NEED = ['读槽', '写槽', '刷新', '反馈', '报错', '发布', '取根', 'parseTags', 'tagString', '常量'];
    for (const k of NEED) if (!通[k]) throw new Error('通道缺少: ' + k);
    const WORD_MIN = 通.常量.WORD_MIN, WORD_MAX = 通.常量.WORD_MAX;
    const DENS_MIN = 100, DENS_MAX = 5000, BONUS_MAX = 500;
    const STRAT_NAME = { uniform: '均匀', follow: '跟随原文密度', fill: '填充密度', random: '随机' };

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
            if (通.inDialogue(text, b)) continue;
            if (placed.some(p => Math.abs(p - b) < spacing)) continue;
            return b;
        }
        const mid2 = Math.max(0, Math.min(text.length, mid));
        if (!通.inDialogue(text, mid2) && !placed.some(p => Math.abs(p - mid2) < spacing)) return mid2;
        return -1;
    }
    function nearestWindow(curve, pos) {
        let best = 0, bd = Infinity;
        curve.forEach((c, i) => { const d = Math.abs((c.start + c.end) / 2 - pos); if (d < bd) { bd = d; best = i; } });
        return best;
    }
    const shuffle = a => a.slice().sort(() => Math.random() - 0.5);

    function autoTagRun() {
        const s = 通.读槽();
        const tg = s.tagger;
        if (!s.sourceText) { 通.报错('打标器·铺点', '前提', new Error('源文本为空, 先载入')); return; }
        通.发布('快照请求', { 说明: '智能打标前快照' });
        const N = Math.max(1, Math.min(200, Number(tg.count) || 10));
        const spacing = Number(tg.spacing) || 0;
        const win = Math.min(DENS_MAX, Math.max(DENS_MIN, Number(tg.window) || 500));
        const curve = densityCurve(s.sourceText, win);
        let chosen = [];
        if (tg.strategy === 'follow') chosen = curve.map((c, i) => i).sort((a, b) => curve[b].score - curve[a].score).slice(0, N);
        else if (tg.strategy === 'fill') chosen = curve.map((c, i) => i).sort((a, b) => curve[a].score - curve[b].score).slice(0, N);
        else if (tg.strategy === 'random') chosen = shuffle(curve.map((c, i) => i)).slice(0, N);
        else {
            const step = s.sourceText.length / N;
            for (let i = 0; i < N; i++) {
                const ws = Math.floor(i * step), we = Math.min(s.sourceText.length, Math.floor((i + 1) * step));
                chosen.push(nearestWindow(curve, Math.floor((ws + we) / 2)));
            }
        }
        const placed = [];
        for (const wi of chosen) {
            const c = curve[wi];
            const pos = pickPos(s.sourceText, c.start, c.end, placed, spacing);
            if (pos >= 0) placed.push(pos);
            if (placed.length >= N) break;
        }
        if (!placed.length) { 通.报错('打标器·铺点', '前提', new Error('未能找到合适的铺点位置(间距过大或文本过短)')); return; }
        placed.sort((a, b) => a - b);
        let out = s.sourceText;
        for (let i = placed.length - 1; i >= 0; i--) out = out.slice(0, placed[i]) + `<<注入${i + 1}>>` + out.slice(placed[i]);
        let tags = 通.parseTags(out);
        if (tg.strategy === 'fill' && tg.bonus > 0) {
            tags.forEach(t => {
                const w = Math.min(WORD_MAX, Math.max(WORD_MIN, Math.round(s.params.defWords * (1 + tg.bonus / 100))));
                t.note = `扩${w}字` + (t.note ? ';' + t.note : '');
                t.words = w;
            });
            let t2 = out;
            for (let i = tags.length - 1; i >= 0; i--) { const t = tags[i]; t2 = t2.slice(0, t.pos) + 通.tagString(t) + t2.slice(t.pos + t.len); }
            out = t2;
        }
        通.写槽({ sourceText: out, tags: 通.parseTags(out), lastParse: out, results: {}, assembled: '', range: { from: 1, to: 通.parseTags(out).length } });
        通.反馈(`✅ ${STRAT_NAME[tg.strategy]}打标完成: 铺了${通.读槽().tags.length}个点${tg.strategy === 'fill' && tg.bonus > 0 ? `；填充点字数+${tg.bonus}%` : ''}。建议进点图模式逐点写说明`);
    }
    function renderDensity(root) {
        const s = 通.读槽();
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
    通.订阅('打标请求', () => { try { autoTagRun(); } catch (e) { 通.报错('打标器·铺点', '执行', e); } });
    通.注册渲染('密度', (root) => { try { renderDensity(root); } catch (e) { 通.报错('打标器·密度图', '渲染', e); } });
    return {};
}
