/* mask2.js — B表·路标补充掩码(独立文件，mask.js 零改动)
 * 职责: B表词表(预置19+自加·全局跨工程) / 开关 / 多表叠加应用(A表先行→B表补充)
 * 被 waypoint_gen 经通道(mask2)调用; 预留其他模块复用
 * 【v3.4】addWayWord 补 WORDS_B 预置代号冲突校验(K1)
 */
import { ext, save } from './core.js';
import { maskText, dict } from './mask.js';

/* ---- B表预置词 ---- */
export const WORDS_B = [
    { w: '臀', c: '[B1]' }, { w: '裆', c: '[B2]' }, { w: '乳', c: '[B3]' }, { w: '穴', c: '[B4]' },
    { w: '腿', c: '[B5]' }, { w: '缝', c: '[B6]' }, { w: '颈', c: '[B7]' }, { w: '舌', c: '[B8]' },
    { w: '唇', c: '[B9]' }, { w: '胸', c: '[B10]' }, { w: '腰', c: '[B11]' }, { w: '股', c: '[B12]' },
    { w: '凸起', c: '[B13]' }, { w: '翘臀', c: '[B14]' }, { w: '湿意', c: '[B15]' }, { w: '半掩', c: '[B16]' },
    { w: '褪去', c: '[B17]' }, { w: '酥胸', c: '[B18]' }, { w: '丰臀', c: '[B19]' }
];

/* ---- 开关(全局) ---- */
export function bOn() { ext.wayMaskB ??= true; return !!ext.wayMaskB; }
export function bSet(v) { ext.wayMaskB = !!v; save(); }

/* ---- 自加词(全局·跨工程) [{w,c,t,note,ts}] ---- */
export function wayWords() { ext.wayWords ??= []; return ext.wayWords; }

function aCodes() {
    try {
        const d = dict();
        return new Set([...(d.T1 || []), ...(d.T2 || []), ...(d.RS || []), ...(d.US || [])].map(x => x[0]));
    } catch (e) { return new Set(); }
}

export function addWayWord(w, c, t, note) {
    w = String(w || '').trim();
    c = String(c || '').trim();
    if (!w) throw new Error('词为空');
    if (w.length > 20) throw new Error('词过长(>20字)');
    if (!/^\[[A-Za-z0-9]{1,6}\]$/.test(c)) throw new Error('代号格式须为 [字母数字]');
    const arr = wayWords();
    if (arr.some(x => x.w === w)) throw new Error('词已存在');
    if (arr.some(x => x.c === c)) throw new Error('代号已被自加词占用');
    if (aCodes().has(c)) throw new Error('代号与A表冲突');
    if (WORDS_B.some(x => x.c === c)) throw new Error('代号与B表预置冲突'); /* 【v3.4 K1】 */
    const e = { w, c, t: t || 'B', note: note || '', ts: Date.now() };
    arr.push(e); save();
    return e;
}
export function delWayWord(c) { ext.wayWords = wayWords().filter(x => x.c !== c); save(); }
export function setWayWordGroup(c, g) {
    const x = wayWords().find(x => x.c === c);
    if (x) { x.g = String(g || '').trim(); save(); }
}
export function nextWayCode() {
    const used = new Set(wayWords().map(x => x.c));
    for (let i = 20; i <= 999; i++) { const c = '[B' + i + ']'; if (!used.has(c)) return c; }
    throw new Error('B代号池已用尽');
}

/* ---- 多表叠加应用 ----
 * parts: string[]  level: 'soft'|'hard'  custom: 工程级自定义词(H面板)
 * 返回 { segs, map }  map: 代号→词, 供 unmaskText 还原
 */
export function applyTables(parts, level, custom) {
    const a = maskText(parts.join('\u0000'), level, custom || []);
    let text = a.text;
    const map = Object.assign({}, a.map);
    if (bOn()) {
        const all = [...wayWords().map(x => ({ w: x.w, c: x.c })), ...WORDS_B]
            .sort((x, y) => String(y.w).length - String(x.w).length);
        for (const e of all) {
            if (!e.w || !e.c || map[e.c]) continue;
            if (text.indexOf(e.w) < 0) continue;
            text = text.split(e.w).join(e.c);
            map[e.c] = e.w;
        }
    }
    return { segs: text.split('\u0000'), map };
}
