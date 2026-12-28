/* W·路标织入 — 共享库 v3.6(数据层 + 三工作区 + 素材组装 + 接线对账) 所有共享名字只声明一次 */
import { ext, project, save, bus } from './core.js';

export const TYPES = ['事件', '契机', '转折', '口味', '事后', '定位'];
export const CONTACT_UNITS = ['跌坐·臀压裆', '跪趴·裆磨臀', '叠睡·腿乳压臂', '挤车·臀贴裆', '搀扶·掌托臀', '拉链·指背蹭脊', '按摩·掌根入缝', '洗浴·手滑侧腰', '抱起·胸沉臂弯', '脚踝·丝袜蹭腿', '喂食·指腹擦唇', '递物·指尖相叠'];
export const PRESETS = {
    '契机': ['纯意外', '酒精', '赌约', '嫉妒', '将错就错', '试探', '报复', '仪式感'],
    '转折': ['来电按掉继续', '门外脚步险被发现', '道具滑落', '姿势滑脱', '意外敏感点被发现', '突然温柔', '粗暴反转'],
    '口味': ['羞耻感', '边缘控制', '权力反转', '耳语命令', '镜面', '温柔粗暴切换'],
    '事后': ['默契装没事', '涨红脸各自逃开', '他调侃她佯怒', '深夜各自回味', '装醉试探次日装忘', '次日当无事多看一眼', '拉黑一周又解黑', '就这一次口头否认'],
    '定位': ['事后清醒', '晨起逃开毯子叠齐', '酒精免责', '刻意回避几天', '反话切割', '差点被抓侥幸未破'],
    '事件': []
};
export function pools() {
    ext.waypools ??= { '契机': [], '转折': [], '口味': [], '事后': [], '定位': [], '事件': [] };
    TYPES.forEach(t => { ext.waypools[t] ??= []; });
    return ext.waypools;
}
export function catWords(cat) {
    const cus = pools()[cat] || [];
    return cat === '事件' ? [...CONTACT_UNITS, ...cus] : [...PRESETS[cat], ...cus];
}

export const RULE_KEYS = ['结构', '男主视角', '女主书写', '循环剂量', '不可明说'];
export const DEFAULT_RULES = {
    '结构': { on: true, tx: '· 铺垫与合理性解释压缩至最少(不超过两成篇幅), 篇幅大头给接触主体\n· 接触客观上短暂, 主观上绵长: 客观两秒, 描写写足\n· 双通道叠写: 男主的触觉感受 + 女主的视觉泄露, 同时在场' },
    '男主视角': { on: true, tx: '· 以男主感受为主视角\n· 五感锚点逐项落实: 温度 / 形状 / 软度 / 湿意 / 重量 / 滑' },
    '女主书写': { on: true, tx: '· 只给三件套: 酡红的脸 / 娇羞慌乱的表情 / 事后处理\n· 反应式框架: 身体先于决定, 动机另记名目(太累/太醉/没醒透)\n· 禁止: 内心戏、动机归因、标签句式(她主动/她渴望/压抑不住)' },
    '循环剂量': { on: true, tx: '· 剂量三档: 初火=隔布一触即分 / 升温=滞留湿意往复 / 摊牌=直接\n· 循环升级: 初火逐轮缩短, 升温变体逐轮加强, 回退装置逐轮升级\n· 高潮归属: 仅她 / 仅他 / 双方 / 未至——按剧情自然择一' },
    '不可明说': { on: true, tx: '· 行为可发生, 定义禁止; 禁止任何角色说出关系定义句\n· 结尾停在未定义状态, 事后处理决定关系走向' }
};
export function rules() {
    ext.wayrules ??= JSON.parse(JSON.stringify(DEFAULT_RULES));
    RULE_KEYS.forEach(k => { ext.wayrules[k] ??= JSON.parse(JSON.stringify(DEFAULT_RULES[k])); });
    return ext.wayrules;
}
export function rulesBlockText() {
    const r = rules();
    return RULE_KEYS.filter(k => r[k] && r[k].on && String(r[k].tx).trim())
        .map(k => `【织入纪律·${k}】\n${r[k].tx}`).join('\n');
}
export function 恢复默认规律() {
    ext.wayrules = JSON.parse(JSON.stringify(DEFAULT_RULES));
    save();
}

/* ================= 常量 ================= */
export const HISTORY_MAX = 10;
export const FULL_CAP = 8000;
export const WEAVE_MARK = '‸';
export const WORDS_CAP = 6000;
export const INPUT_WARN = 12000;
export const ASSETS_CAP = 2000;
export const WORKSPACE_MAX = 3;   /* 【v3.6】三工作区 */

/* 运行标志(供切换守卫查询; gen置位) */
export const RUN = { busy: false };

/* ================= 接线对账 ================= */
const HANDLED = new Set();
export function 接(root, sel, ev, fn) {
    HANDLED.add(sel);
    try { const els = root ? root.querySelectorAll(sel) : []; els.forEach(el => el.addEventListener(ev, fn)); }
    catch (e) { console.error('[WP]', sel, e); }
}
export const ALL_IDS = [
    '#wp_ruletg', '#wp_rdef', '#wp_rexp', '#wp_rimp',
    '#wp_file', '#wp_pastebtn', '#wp_s1', '#wp_grab', '#wp_takesel', '#wp_mark',
    '#wp_atom_q', '#wp_addevb',
    '[data-wpadd="契机"]', '[data-wpadd="转折"]', '[data-wpadd="口味"]', '[data-wpadd="事后"]', '[data-wpadd="定位"]',
    '#wp_mgr', 'input[name="wp_ord"]', '#wp_useassets',
    '#wp_btg', '#wp_wmgb', '#wp_wadd',
    '#wp_plan', '#wp_planopen', '#wp_plango', '#wp_plansave', '#wp_planhide',
    '#wp_starall',
    '#wp_assetbox_tg', '#wp_assetsave', '#wp_assetreset', '#wp_assetreload',
    '#wp_go', '#wp_clear', '#wp_chn', '#wp_back', '#wp_undo', '#wp_histbtn',
    '#wp_copy', '#wp_dlout', '#wp_dlsrc', '#wp_errclear'
];
export function 对账(list) { return (list || ALL_IDS).filter(s => !HANDLED.has(s)); }
export function errMsg(e) { return String((e && e.message) || e); }

/* ================= v3.6 三工作区 ================= */
function mkSlot() {
    return {
        name: '',
        src: '', kw: '', pre: 600, post: 200, hits: [], curHit: -1,
        frag: '', fs: -1, fe: -1, origFrag: '',
        nodes: [], orderMode: 'free',
        scope: 'ctx', result: '',
        genMode: 'masked-soft', anch: 300, words: 800, mode: 'during',
        plan: '', planHist: [],
        history: []
    };
}
/* 元数据层: cur指针 + 三槽 + 全局字段(useAssets/assetChar; assetCfg/assetOv/atomSel为三槽共享引用)
 * 旧单份数据(p.artifacts.waypoint)自动整体迁移进工作区1, 零丢失 */
export function wpMeta() {
    const p = project();
    if (!p.artifacts.waypoints || !Array.isArray(p.artifacts.waypoints.slots)) {
        const old = p.artifacts.waypoint;
        const base = (old && typeof old === 'object') ? old : null;
        const g = {
            useAssets: base ? (base.useAssets !== false) : true,
            assetChar: base ? (base.assetChar || '') : '',
            assetCfg: (base && base.assetCfg) ? base.assetCfg : { style: true, speech: true, state: true, atoms: true },
            assetOv: (base && base.assetOv) ? base.assetOv : { style: '', speech: '', state: '', atoms: '' },
            atomSel: (base && base.atomSel) ? base.atomSel : {}
        };
        const s0 = base || mkSlot();
        p.artifacts.waypoints = { cur: 0, slots: [s0, mkSlot(), mkSlot()], ...g };
        save();
    }
    const W = p.artifacts.waypoints;
    while (W.slots.length < WORKSPACE_MAX) W.slots.push(mkSlot());
    if (W.cur < 0 || W.cur >= W.slots.length) W.cur = 0;
    /* 三槽共享全局对象引用(改一处=三处同步) */
    W.slots.forEach(s => { s.assetCfg = W.assetCfg; s.assetOv = W.assetOv; s.atomSel = W.atomSel; });
    return W;
}
/* 当前工作区对象(所有既有 通.wp() 调用自动跟随指针) */
export function wp() {
    const W = wpMeta();
    return W.slots[W.cur];
}
/* 全局值字段访问器(useAssets/assetChar 存元数据层, 跨槽一致) */
export function wg(key, val) {
    const W = wpMeta();
    if (val === undefined) return W[key];
    W[key] = val; save();
    return W[key];
}

export const esc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = x => String(x ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const enc = (cat, text) => encodeURIComponent(cat + '\u0001' + text);
export const dec = k => { const [cat = '', text = ''] = String(decodeURIComponent(k)).split('\u0001'); return { cat, text }; };

export function grams(text) {
    const t = String(text).replace(/[·、,，\s]/g, '');
    const out = [];
    for (let i = 0; i + 2 <= t.length; i++) out.push(t.slice(i, i + 2));
    return out;
}
export function nodeHit(text, out) { return grams(text).some(g => out.includes(g)); }

export const MODE_LINE = {
    during: '织入规则: 新内容在织入点处与原动作并行展开, 前后与原文状态自然衔接',
    before: '织入规则: 新内容作为原动作的前置铺垫, 结尾自然过渡进织入点之后的原文',
    after: '织入规则: 新内容在织入点之前的原动作结束后延续发生, 承接其结束状态'
};

export async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.focus(); ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch (e2) { return false; }
    }
}

export function maskCfg() { const p = project(); p.mask ??= { level: 'soft', customWords: [] }; return p.mask; }
export function poolAtoms() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }

export function stat(rootEl, msg) { const el = rootEl && rootEl.querySelector('#wp_stat'); if (el) el.textContent = msg; }
export function updateSrcLen(rootEl) {
    const el = rootEl && rootEl.querySelector('#wp_srclen');
    const srcEl = rootEl && rootEl.querySelector('#wp_src');
    if (el) el.textContent = '源文本: ' + ((srcEl && srcEl.value) || '').length + '字';
}

export function splitForWeave(frag, p, win) {
    const s = String(frag || '');
    const pos = Math.max(0, Math.min(s.length, Number(p) || 0));
    const wd = Math.max(60, Number(win) || 300);
    return {
        pre: s.slice(0, pos),
        post: s.slice(pos),
        ctx: s.slice(Math.max(0, pos - wd), Math.min(s.length, pos + wd)),
        pos
    };
}

export const WP_CSS = `
.wp-chip{display:inline-block;border:1px solid var(--SmartThemeBorderColor,#666);border-radius:12px;padding:2px 10px;margin:2px;cursor:pointer;font-size:12px;user-select:none}
.wp-chip.on{background:#7c3aed;border-color:#7c3aed;color:#fff}
.wp-sec{border:1px solid var(--SmartThemeBorderColor,#666);border-radius:8px;padding:6px 8px;margin:8px 0}
.wp-sec b.cat{font-size:12px;cursor:pointer}
.wp-fold{max-height:220px;overflow:auto}
.wp-c-事件{border-color:#7c3aed}
.wp-c-契机{border-color:#2e8b57}
.wp-c-转折{border-color:#c8a24a}
.wp-c-口味{border-color:#4a90d9}
.wp-c-事后{border-color:#b06f2e}
.wp-c-定位{border-color:#9463bd}
#wp_budget{font-size:11px;opacity:.85}
.wp-hrow{display:flex;gap:6px;align-items:center;border-bottom:1px dashed var(--SmartThemeBorderColor,#444);padding:2px 0;cursor:pointer;font-size:12px}
.wp-hrow:hover{color:#c4b5fd}`;
