/* W·路标织入 — 主程序（数据层 + 通道 + 界面骨架 + 子模块装载器）
 * 子程序: waypoint_ui.js(界面渲染) / waypoint_gen.js(生成引擎)
 * 主程序只含: 词池简码数据 / 规律库数据 / 工程数据 / 工具 / 通道 / html骨架 / 文本区接线 / 清空
 * 每个子文件独立动态加载: 单文件损坏只降级该子模块, 主界面永在
 */
import { ext, project, save, bus, readSmart } from './core.js';

export const id = 'waypoint';
export const title = 'W·路标织入（完形填空·独立文本）';

/* ================= 词池（简码·不带主观描写） ================= */
const TYPES = ['事件', '契机', '转折', '口味', '事后', '定位'];
const CONTACT_UNITS = ['跌坐·臀压裆', '跪趴·裆磨臀', '叠睡·腿乳压臂', '挤车·臀贴裆', '搀扶·掌托臀', '拉链·指背蹭脊', '按摩·掌根入缝', '洗浴·手滑侧腰', '抱起·胸沉臂弯', '脚踝·丝袜蹭腿', '喂食·指腹擦唇', '递物·指尖相叠'];
const PRESETS = {
    '契机': ['纯意外', '酒精', '赌约', '嫉妒', '将错就错', '试探', '报复', '仪式感'],
    '转折': ['来电按掉继续', '门外脚步险被发现', '道具滑落', '姿势滑脱', '意外敏感点被发现', '突然温柔', '粗暴反转'],
    '口味': ['羞耻感', '边缘控制', '权力反转', '耳语命令', '镜面', '温柔粗暴切换'],
    '事后': ['默契装没事', '涨红脸各自逃开', '他调侃她佯怒', '深夜各自回味', '装醉试探次日装忘', '次日当无事多看一眼', '拉黑一周又解黑', '就这一次口头否认'],
    '定位': ['事后清醒', '晨起逃开毯子叠齐', '酒精免责', '刻意回避几天', '反话切割', '差点被抓侥幸未破'],
    '事件': []
};
function pools() {
    ext.waypools ??= { '契机': [], '转折': [], '口味': [], '事后': [], '定位': [], '事件': [] };
    TYPES.forEach(t => { ext.waypools[t] ??= []; });
    return ext.waypools;
}
function catWords(cat) {
    const cus = pools()[cat] || [];
    return cat === '事件' ? [...CONTACT_UNITS, ...cus] : [...PRESETS[cat], ...cus];
}

/* ================= 规律库（默认五组·全部可改） ================= */
const RULE_KEYS = ['结构', '男主视角', '女主书写', '循环剂量', '不可明说'];
const DEFAULT_RULES = {
    '结构': { on: true, tx: '· 铺垫与合理性解释压缩至最少(不超过两成篇幅), 篇幅大头给接触主体\n· 接触客观上短暂, 主观上绵长: 客观两秒, 描写写足\n· 双通道叠写: 男主的触觉感受 + 女主的视觉泄露, 同时在场' },
    '男主视角': { on: true, tx: '· 以男主感受为主视角\n· 五感锚点逐项落实: 温度 / 形状 / 软度 / 湿意 / 重量 / 滑' },
    '女主书写': { on: true, tx: '· 只给三件套: 酡红的脸 / 娇羞慌乱的表情 / 事后处理\n· 反应式框架: 身体先于决定, 动机另记名目(太累/太醉/没醒透)\n· 禁止: 内心戏、动机归因、标签句式(她主动/她渴望/压抑不住)' },
    '循环剂量': { on: true, tx: '· 剂量三档: 初火=隔布一触即分 / 升温=滞留湿意往复 / 摊牌=直接\n· 循环升级: 初火逐轮缩短, 升温变体逐轮加强, 回退装置逐轮升级\n· 高潮归属: 仅她 / 仅他 / 双方 / 未至——按剧情自然择一' },
    '不可明说': { on: true, tx: '· 行为可发生, 定义禁止; 禁止任何角色说出关系定义句\n· 结尾停在未定义状态, 事后处理决定关系走向' }
};
function rules() {
    ext.wayrules ??= JSON.parse(JSON.stringify(DEFAULT_RULES));
    RULE_KEYS.forEach(k => { ext.wayrules[k] ??= JSON.parse(JSON.stringify(DEFAULT_RULES[k])); });
    return ext.wayrules;
}
function rulesBlockText() {
    const r = rules();
    return RULE_KEYS.filter(k => r[k] && r[k].on && String(r[k].tx).trim())
        .map(k => `【织入纪律·${k}】\n${r[k].tx}`).join('\n');
}
function 恢复默认规律() {
    ext.wayrules = JSON.parse(JSON.stringify(DEFAULT_RULES));
    save();
}

/* ================= 工程数据 ================= */
function wp() {
    const p = project();
    const w = p.artifacts.waypoint ??= {
        src: '', kw: '', pre: 600, post: 200, hits: [], curHit: -1,
        frag: '', fs: -1, fe: -1,
        nodes: [], orderMode: 'free', wantPrev: false, preview: '',
        result: ''
    };
    w.nodes ??= []; w.hits ??= [];
    return w;
}

/* ================= 工具（全程序唯一声明处） ================= */
const esc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = x => String(x ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const enc = (cat, text) => encodeURIComponent(cat + '\u0001' + text);
const dec = k => { const [cat = '', text = ''] = String(decodeURIComponent(k)).split('\u0001'); return { cat, text }; };
let MROOT = null;
let mgrMode = false;
let wpRunning = false;

function stat(m) { const el = MROOT && MROOT.querySelector('#wp_stat'); if (el) el.textContent = m; }
async function copyText(text) {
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
function updateSrcLen() {
    const el = MROOT.querySelector('#wp_srclen');
    if (el) el.textContent = '源文本: ' + (MROOT.querySelector('#wp_src').value || '').length + '字';
}
function lock(v) { wpRunning = !!v; }
function isLocked() { return wpRunning; }

/* 供子程序使用的共享工具(经通道下发) */
function maskCfg() { const p = project(); p.mask ??= { level: 'soft', customWords: [] }; return p.mask; }
function poolAtoms() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
const MODE_LINE = {
    during: '织入规则: 在原文动作进行到一半时自然织入, 原有动作不停顿, 新内容与原动作并行展开',
    before: '织入规则: 织入内容作为原动作的前置铺垫, 由片段开头的互动自然升级',
    after: '织入规则: 织入内容在原动作收尾后延续发生, 情绪与身体状态承接收尾时的状态'
};

/* ================= 子模块通信 ================= */
const 渲染表 = {};
const 订阅表 = {};
function 订阅(事件, fn) { (订阅表[事件] ??= []).push(fn); }
function 发布(事件, 数据) { (订阅表[事件] || []).forEach(fn => { try { fn(数据); } catch (e) { console.error('[WP]·' + 事件, e); } }); }
function 注册渲染(名, fn) { 渲染表[名] = fn; }
function 全部刷新() {
    Object.entries(渲染表).forEach(([名, fn]) => {
        try { fn(MROOT); } catch (e) { console.error('[WP]渲染·' + 名, e); }
    });
}
function lock(v) { wpRunning = !!v; }
function isLocked() { return wpRunning; }

/* ================= 通道（子模块唯一可见对象） ================= */
const 通 = {
    root: () => MROOT,
    TYPES,
    wp, pools, catWords,
    rules, rulesBlockText, 恢复默认规律,
    maskCfg, poolAtoms, MODE_LINE,
    esc, escAttr, enc, dec,
    stat, copyText, updateSrcLen, 全部刷新,
    订阅, 发布, 注册渲染,
    lock, isLocked
};

/* ================= UI ================= */
const WP_CSS = `
.wp-chip{display:inline-block;border:1px solid var(--SmartThemeBorderColor,#666);border-radius:12px;padding:2px 10px;margin:2px;cursor:pointer;font-size:12px;user-select:none}
.wp-chip.on{background:#7c3aed;border-color:#7c3aed;color:#fff}
.wp-sec{border:1px solid var(--SmartThemeBorderColor,#666);border-radius:8px;padding:6px 8px;margin:8px 0}
.wp-sec b.cat{font-size:12px}`;

export function html() {
    return `
    <div class="ne-status">做什么: 完形填空式织入——定位一段文本(独立读文件/粘贴/S1借入, 不碰主程序) → 点选3~5个路标(六类) → 生成。路标是必经路标不是剧本, 节点之间的因果过渡由AI结合原文原创; 全程掩码; 生成后逐路标验收, 缺失自动补写; 结果可⤒写回源文本连续加工。<b>创作规律全部在「规·规律库」里, 可自由修改调教写法。</b></div>

    <div class="ns-row">
        <button id="wp_ruletg" class="menu_button" style="flex:0 0 auto">规·规律库（点开展开）</button>
        <span id="wp_ruleline" style="font-size:12px;opacity:.85;align-self:center"></span>
    </div>
    <div id="wp_rulebox" style="display:none;border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:4px 0">
        <div class="ne-status">规律=每次生成自动注入的写法规则。直接改文本、拨开关即调教写法; 全局生效(跨工程)。</div>
        <div id="wp_rules_box"></div>
        <div class="ne-buttons">
            <button id="wp_rdef" class="menu_button" style="flex:0 0 140px">↺ 恢复默认规律</button>
            <button id="wp_rexp" class="menu_button" style="flex:0 0 140px">⬇ 导出规律</button>
            <label class="menu_button" style="cursor:pointer;flex:0 0 140px">📂 导入规律<input id="wp_rimp" type="file" accept=".json" style="display:none"></label>
        </div>
    </div>

    <div class="wp-sec">
        <b>① 文本（独立·不依赖主程序载入）</b>
        <div class="ne-buttons">
            <label class="menu_button" style="cursor:pointer">📂 读文件<input id="wp_file" type="file" accept=".txt,.md" style="display:none"></label>
            <button id="wp_pastebtn" class="menu_button">📋 粘贴长文</button>
            <button id="wp_s1" class="menu_button">📄 从S1借入</button>
        </div>
        <textarea id="wp_src" class="text_pole textarea_compact" rows="8" placeholder="读文件/粘贴/从S1借入——整章或整段都行, 可自由编辑"></textarea>
        <span id="wp_srclen" style="font-size:11px;opacity:.7">源文本: 0字</span>
        <div class="ns-row">
            <span>关键词<input id="wp_kw" type="text" class="text_pole" placeholder="在源文本中定位"></span>
            <span>前<input id="wp_pre" type="number" value="600"></span>
            <span>后<input id="wp_post" type="number" value="200"></span>
        </div>
        <div class="ne-buttons">
            <button id="wp_grab" class="menu_button">🔍 按关键词截取片段</button>
            <button id="wp_takesel" class="menu_button">✂ 取源文本中所选为片段</button>
        </div>
        <label>待改写片段（可编辑/直接粘贴; 生成结果将替换这一段）</label>
        <textarea id="wp_frag" class="text_pole textarea_compact" rows="6"></textarea>
    </div>

    <div class="wp-sec">
        <b>② 选路标（点一下=选中, 再点=取消; 3~5个最自然）</b>
        <b class="cat">▸ 事件 · 做什么（玩法原子 + 接触单元 + 自填）——至少1个</b>
        <input id="wp_atom_q" type="text" class="text_pole" placeholder="🔍 搜原子(留空=全部)">
        <div id="wp_atoms" class="ne-status" style="max-height:120px"></div>
        <div class="ns-row">
            <span>自由事件<input id="wp_addev" type="text" class="text_pole" placeholder="例: 车内后座"></span>
            <button id="wp_addevb" class="menu_button" style="flex:0 0 60px">➕</button>
        </div>
        <b class="cat">▸ 契机 · 为什么发生</b>
        <div id="wp_ch_契机" class="ne-status"></div>
        <div class="ns-row"><span>自定义契机<input id="wp_add_契机" type="text" class="text_pole"></span><button class="menu_button" data-wpadd="契机" style="flex:0 0 60px">➕</button></div>
        <b class="cat">▸ 转折 · 中途变量</b>
        <div id="wp_ch_转折" class="ne-status"></div>
        <div class="ns-row"><span>自定义转折<input id="wp_add_转折" type="text" class="text_pole"></span><button class="menu_button" data-wpadd="转折" style="flex:0 0 60px">➕</button></div>
        <b class="cat">▸ 口味 · 氛围倾向</b>
        <div id="wp_ch_口味" class="ne-status"></div>
        <div class="ns-row"><span>自定义口味<input id="wp_add_口味" type="text" class="text_pole"></span><button class="menu_button" data-wpadd="口味" style="flex:0 0 60px">➕</button></div>
        <b class="cat">▸ 事后 · 事后处理（决定关系走向）</b>
        <div id="wp_ch_事后" class="ne-status"></div>
        <div class="ns-row"><span>自定义事后<input id="wp_add_事后" type="text" class="text_pole"></span><button class="menu_button" data-wpadd="事后" style="flex:0 0 60px">➕</button></div>
        <b class="cat">▸ 定位 · 循环回退装置</b>
        <div id="wp_ch_定位" class="ne-status"></div>
        <div class="ns-row"><span>自定义定位<input id="wp_add_定位" type="text" class="text_pole"></span><button class="menu_button" data-wpadd="定位" style="flex:0 0 60px">➕</button></div>
        <div class="ne-buttons"><button id="wp_mgr" class="menu_button" style="flex:0 0 200px">⚙ 管理词池(删除自加词)</button></div>
    </div>

    <div class="wp-sec">
        <b>③ 已选路标</b>
        <div id="wp_nodes" class="ne-status"></div>
        <div id="wp_hint" class="ne-status" style="color:#e2a35f"></div>
        <div class="ns-row">
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input type="radio" name="wp_ord" id="wp_ord_forced" value="forced">按我的顺序</label>
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input type="radio" name="wp_ord" id="wp_ord_free" value="free" checked>AI自由排列</label>
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input id="wp_wantprev" type="checkbox">先出接线图</label>
        </div>
    </div>

    <details class="wp-sec">
        <summary>参数（默认即可）</summary>
        <div class="ns-row">
            <span>织入方式<select id="wp_mode" class="text_pole"><option value="during">动作进行中织入</option><option value="before">前置铺垫</option><option value="after">收尾延续</option></select></span>
            <span>前后文锚<input id="wp_anch" type="number" value="300"></span>
        </div>
        <div class="ns-row">
            <span>目标字数<input id="wp_words" type="number" value="800"></span>
            <span>生成模式<select id="wp_gen" class="text_pole"><option value="masked">掩码直写</option><option value="plain">明文直写</option></select></span>
        </div>
    </details>

    <div class="ne-buttons">
        <button id="wp_go" class="menu_button">📝 织入生成（掩码·自动验收补写）</button>
        <button id="wp_clear" class="menu_button" style="flex:0 0 160px;border-color:#a33;color:#e77">🧹 清空本面板</button>
    </div>
    <div id="wp_stat" class="ne-status">就绪</div>

    <div id="wp_prevbox" style="display:none;border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:6px 0">
        <b>接线图（顺序 + 因果）</b>
        <div id="wp_prev_tx" class="ne-status" style="max-height:180px"></div>
        <div class="ne-buttons">
            <button id="wp_pv_go" class="menu_button" style="flex:0 0 190px">✅ 按这个出正文</button>
            <button id="wp_pv_reroll" class="menu_button" style="flex:0 0 160px">🔄 重新接线</button>
            <button id="wp_pv_skip" class="menu_button" style="flex:0 0 170px">跳过, 直接生成</button>
        </div>
    </div>

    <label>结果（可编辑）</label>
    <textarea id="wp_out" class="text_pole textarea_compact" rows="12"></textarea>
    <div class="ne-buttons">
        <button id="wp_back" class="menu_button" style="flex:0 0 220px">⤒ 写回源文本(替换片段处)</button>
        <button id="wp_copy" class="menu_button" style="flex:0 0 140px">📋 复制</button>
        <button id="wp_dlout" class="menu_button" style="flex:0 0 140px">⬇ 下载结果</button>
        <button id="wp_dlsrc" class="menu_button" style="flex:0 0 170px">⬇ 下载源文本全文</button>
    </div>`;
}

/* ================= 挂载 ================= */
const SUBS = [
    { file: './waypoint_ui.js', name: '界面' },
    { file: './waypoint_gen.js', name: '生成引擎' }
];
function errMsg(e) { return String((e && e.message) || e); }
async function loadSubs() {
    for (const s of SUBS) {
        try {
            const mod = await import(s.file);
            mod.init(通);
        } catch (e) {
            stat(`⚠ 子模块「${s.name}」加载失败: ${errMsg(e)}——其余功能不受影响`);
        }
    }
    全部刷新();
    stat('✅ W·路标织入 全部就绪');
}

export function mount(root) {
    MROOT = root;
    document.head.insertAdjacentHTML('beforeend', `<style>${WP_CSS}</style>`);
    const w = wp();
    root.querySelector('#wp_src').value = w.src || '';
    root.querySelector('#wp_frag').value = w.frag || '';
    root.querySelector('#wp_kw').value = w.kw || '';
    root.querySelector('#wp_pre').value = w.pre || 600;
    root.querySelector('#wp_post').value = w.post || 200;
    root.querySelector('#wp_out').value = w.result || '';
    const ordEl = root.querySelector(`#wp_ord_${w.orderMode === 'forced' ? 'forced' : 'free'}`);
    if (ordEl) ordEl.checked = true;
    root.querySelector('#wp_wantprev').checked = !!w.wantPrev;
    注册渲染('源字数', updateSrcLen);

    /* ① 文本区（主程序自有功能） */
    root.querySelector('#wp_file').addEventListener('change', async (ev) => {
        const f = ev.target.files[0];
        if (!f) return;
        ev.target.value = '';
        try {
            const t = await readSmart(f);
            const ta = root.querySelector('#wp_src');
            ta.value = ta.value ? ta.value + '\n\n' + t : t;
            wp().src = ta.value; save(); updateSrcLen();
            stat(`✅ 已读入"${f.name}"(${t.length}字)——源文本独立于主程序`);
        } catch (e) { stat('❌ 读取失败: ' + e.message); }
    });
    root.querySelector('#wp_pastebtn').addEventListener('click', async () => {
        try {
            const t = await navigator.clipboard.readText();
            if (t) {
                const ta = root.querySelector('#wp_src');
                ta.value = ta.value ? ta.value + '\n\n' + t : t;
                wp().src = ta.value; save(); updateSrcLen();
                stat('✅ 已粘贴');
            } else stat('剪贴板为空');
        } catch (e) { stat('⚠ 无法读取剪贴板(手机http限制)——请长按源文本框手动粘贴'); }
    });
    root.querySelector('#wp_s1').addEventListener('click', () => {
        const t = project().artifacts.s1_text || '';
        if (!t) { stat('❌ 主程序未载入S1(本面板可不依赖S1: 直接读文件/粘贴)'); return; }
        const ta = root.querySelector('#wp_src');
        ta.value = ta.value ? ta.value + '\n\n' + t : t;
        wp().src = ta.value; save(); updateSrcLen();
        stat(`✅ 已借入S1全文(${t.length}字)——副本独立, 主程序不受影响`);
    });
    let srcTimer = null;
    root.querySelector('#wp_src').addEventListener('input', () => {
        if (srcTimer) clearTimeout(srcTimer);
        srcTimer = setTimeout(() => { wp().src = root.querySelector('#wp_src').value; save(); updateSrcLen(); }, 600);
    });
    let fragTimer = null;
    root.querySelector('#wp_frag').addEventListener('input', () => {
        if (fragTimer) clearTimeout(fragTimer);
        fragTimer = setTimeout(() => {
            const x = wp();
            x.frag = root.querySelector('#wp_frag').value;
            x.fs = -1; x.fe = -1;
            save();
        }, 600);
    });
    root.querySelector('#wp_kw').addEventListener('change', () => { wp().kw = root.querySelector('#wp_kw').value; save(); });
    root.querySelector('#wp_pre').addEventListener('change', () => { wp().pre = Number(root.querySelector('#wp_pre').value) || 600; save(); });
    root.querySelector('#wp_post').addEventListener('change', () => { wp().post = Number(root.querySelector('#wp_post').value) || 200; save(); });

    root.querySelector('#wp_clear').addEventListener('click', () => {
        if (!confirm('清空路标织入面板全部内容?(词池与规律库保留)')) return;
        delete project().artifacts.waypoint;
        save();
        ['#wp_src', '#wp_frag', '#wp_out'].forEach(s => root.querySelector(s).value = '');
        root.querySelector('#wp_kw').value = '';
        root.querySelector('#wp_pre').value = 600;
        root.querySelector('#wp_post').value = 200;
        root.querySelector('#wp_wantprev').checked = false;
        全部刷新();
        stat('🧹 已清空, 可以开始新一轮');
    });

    /* 子模块装载（异步·互不连坐），装载完成后再统一刷新界面 */
    loadSubs();
}
