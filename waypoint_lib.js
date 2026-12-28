/* W·路标织入 — 共享库 v3.8(数据层 + 纯工具 + 素材组装 + 接线对账) 所有共享名字只声明一次
 * 【v3.8·三文件并行】新增内存态任务表:
 *   任务表: { 槽号: 'plan'|'text' } —— 每个文件各自最多挂一个生成任务, 不同文件并行互不阻塞
 *   完成提醒: { 槽号: '✅…' } —— 后台完成的任务在此留信, 用户切回该文件时播报一次
 *   两者只存内存、永不落盘: 刷新页面=在跑任务作废(已完成成果在工程数据里, 不丢)
 *   任务起/任务停 会 emit bus 'wp:taskchanged' → ui 重画槽条+同步按钮
 * 【v3.7·三文件工作台】数据层三槽:
 *   p.artifacts.waypoint = { cur, slots:[文件1, 文件2, 文件3] }
 *   每槽独立: 源文本/片段定位/已选路标/排序/接线方案+历史+指令/结果/生成历史/素材配置/生成参数
 *   全局总库不变: 词池(ext.waypools)/规律(ext.wayrules)/B表(ext.wayMaskB/wayWords) —— 跨槽跨工程共用
 *   旧版平铺单份数据首次读取自动整体迁入「文件1」, 一字不丢
 *   wp() 永远返回"当前槽"
 */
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
export const HISTORY_MAX = 10;    /* 历史/撤销/方案历史栈上限 */
export const FULL_CAP = 8000;     /* scope=full 输入截断上限 */
export const WEAVE_MARK = '‸';    /* 织入点标记符(U+2038) */
export const WORDS_CAP = 6000;    /* 目标字数上限 */
export const INPUT_WARN = 12000;  /* 输入预算警告阈值 */
export const ASSETS_CAP = 2000;   /* 素材块总字数上限 */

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
    '#wp_copy', '#wp_dlout', '#wp_dlsrc', '#wp_errclear',
    /* 【v3.7】三文件工作台 */
    '#wp_slot_prev', '#wp_slot_next', '#wp_slotname', '#wp_slotchips', '#wp_minichips'
];
export function 对账(list) { return (list || ALL_IDS).filter(s => !HANDLED.has(s)); }
export function errMsg(e) { return String((e && e.message) || e); }

/* ================= 任务表(v3.8·三文件并行·内存态不落盘) =================
 * 每个文件各自最多挂一个生成任务('plan'=接线方案 / 'text'=织入正文); 不同文件并行互不阻塞
 * 完成提醒: 后台完成的任务在此留信, 用户切回该文件时由 ui 播报一次并清除
 * 任务起/停 会 emit bus 'wp:taskchanged' → ui 重画槽条 + 同步当前文件的按钮忙闲 */
export const 任务表 = {};
export const 完成提醒 = {};
export function 任务查(idx) { return 任务表[idx] || null; }
export function 任务数() { return Object.keys(任务表).length; }
export function 任务起(idx, kind) {
    任务表[idx] = (kind === 'plan') ? 'plan' : 'text';
    try { bus.emit('wp:taskchanged', { idx, kind: 任务表[idx] }); } catch (e) { console.error('[WP]taskchanged', e); }
}
export function 任务停(idx, msg) {
    delete 任务表[idx];
    if (msg) 完成提醒[idx] = msg;
    try { bus.emit('wp:taskchanged', { idx }); } catch (e) { console.error('[WP]taskchanged', e); }
}

/* ================= 槽位数据层(v3.7·三文件工作台) =================
 * 每槽独立: 源文本/片段定位/已选路标/排序/接线方案+历史+指令/结果/生成历史/素材配置/生成参数
 * 全局总库(不动): 词池 pools() / 规律 rules() / B表 mask2 —— 跨槽跨工程共用
 * 旧版平铺单份数据 → 自动整体迁入「文件1」 */
export function mkSlot(i = 0) {
    return {
        name: '文件' + (i + 1),
        /* ① 文本与片段定位 */
        src: '', kw: '', pre: 600, post: 200, hits: [], curHit: -1,
        frag: '', fs: -1, fe: -1, origFrag: '',
        /* ②③ 路标选择与排序 */
        nodes: [], orderMode: 'free',
        /* ③′ 接线方案 */
        plan: '', planHist: [], planReq: '',
        /* 参数与结果 */
        scope: 'ctx', result: '',
        genMode: 'masked-soft', mode: 'during',
        words: 800, anch: 300,
        useAssets: true,
        /* 素材配置(F) */
        assetCfg: { style: true, speech: true, state: true, atoms: true },
        assetOv: { style: '', speech: '', state: '', atoms: '' },
        atomSel: {}, assetChar: '',
        /* 生成/写回历史 */
        history: []
    };
}

/* 容器: { cur, slots[3] } —— 含旧数据迁移与逐槽字段兜底 */
export function wpAll() {
    const p = project();
    let W = p.artifacts.waypoint;
    /* 旧版平铺单份数据 → 整体迁入槽1(文件1), 一字不丢 */
    if (!W || !W.slots) {
        const old = (W && typeof W === 'object') ? W : {};
        const s0 = mkSlot(0);
        Object.keys(s0).forEach(k => { if (old[k] !== undefined && old[k] !== null) s0[k] = old[k]; });
        if (typeof old.name === 'string' && old.name.trim()) s0.name = old.name;
        p.artifacts.waypoint = { cur: 0, slots: [s0, mkSlot(1), mkSlot(2)] };
        W = p.artifacts.waypoint;
    }
    if (!Array.isArray(W.slots) || !W.slots.length) W.slots = [mkSlot(0), mkSlot(1), mkSlot(2)];
    while (W.slots.length < 3) W.slots.push(mkSlot(W.slots.length));
    if (W.slots.length > 3) W.slots = W.slots.slice(0, 3);
    W.cur = Math.max(0, Math.min(W.slots.length - 1, Number(W.cur) || 0));
    W.slots.forEach((s, i) => {
        const base = mkSlot(i);
        Object.keys(base).forEach(k => { if (s[k] === undefined) s[k] = base[k]; });
        s.nodes ??= []; s.hits ??= []; s.history ??= []; s.planHist ??= [];
        s.assetCfg ??= { style: true, speech: true, state: true, atoms: true };
        s.assetOv ??= { style: '', speech: '', state: '', atoms: '' };
        s.atomSel ??= {};
        if (!['masked-soft', 'masked-hard', 'plain'].includes(s.genMode)) s.genMode = 'masked-soft';
        if (typeof s.name !== 'string' || !s.name.trim()) s.name = base.name;
    });
    return W;
}

/* 唯一数据出口: 永远返回"当前槽" —— gen/ui 全部经此自动跟随当前文件 */
export function wp() {
    const W = wpAll();
    return W.slots[W.cur];
}

/* ================= v3.5·F 素材自动组装(唯一实现, gen/ui 共用) =================
 * 返回 { style:{head,text}, speech:{head,text}, state:{head,text},
 *        atoms:{head, text, names:[...], dets:[{name,text}] } }
 * text 为空串 = 该类当前无内容 */
export function assetBlocks(nodes) {
    let ir = {}; bus.emit('extract:ir', { set: v => { ir = v || {}; } });
    let chars = []; bus.emit('characters:list', { set: v => { chars = v || []; } });
    const hero = (chars[0] || {}).name || '';
    let speech = ''; bus.emit('characters:speech', { name: hero, set: v => { speech = v || ''; } });
    let state = ''; bus.emit('characters:stateText', { name: hero, set: v => { state = v || ''; } });
    let pool = []; bus.emit('lexicon:pool', { set: v => { pool = v || []; } });
    const L1 = ir.L1 || {};
    const samples = (L1.samples || []).slice(0, 3).map(s => '- ' + s).join('\n');
    const style = { head: '【文风锚·例句】', text: samples ? `POV: ${L1.pov || '第三人称'}｜标签: ${(L1.tags || []).join('/')}\n${samples}` : '' };
    const sp = String(speech || '').trim();
    const speechB = { head: `【语感库·${hero || '主角'}】`, text: (sp && sp !== '{}') ? sp.slice(0, 600) : '' };
    const st = String(state || '').trim();
    const stateB = { head: '【状态卡·基准】', text: st ? st.slice(0, 300) : '' };
    const evNames = (nodes || []).filter(n => n.type === '事件').map(n => n.text);
    const detsList = evNames.map(nm => pool.find(a => a.name === nm)).filter(Boolean).map(a => {
        const six = a.six ? Object.entries(a.six).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `${k}:${v}`).join('｜') : '';
        const steps = (a.steps || []).slice(0, 6).map((s, i) => `${i + 1}. ${s}`).join('\n');
        return { name: a.name || '?', text: `◆${a.name}${six ? '｜' + six : ''}${steps ? '\n' + steps : ''}` };
    });
    const atoms = {
        head: '【事件路标·原子细节】',
        names: detsList.map(d => d.name),
        dets: detsList,
        text: detsList.map(d => d.text).join('\n')
    };
    return { style, speech: speechB, state: stateB, atoms };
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
