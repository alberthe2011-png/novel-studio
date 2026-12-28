import { ext, project, save, bus, drawer, download, downloadJSON, newProject, llmTest } from './core.js';

/* ================= 模块清单（动态加载·自诊断） =================
 * 与旧版的区别: 不再静态 import 各模块, 而是**逐个动态加载**——
 * 某个文件缺失/改名/上传不完整/语法错误 → 只有该模块降级,
 * 工坊照常出现, 并在「模块自检」清单里显示: 哪个文件 + 什么错误。
 * 手机上不用 F12 也能直接看到病因。 */
const MODULES = [
    { key: 'session',    title: 'S0·章节会话（加载范围与原文逻辑）', file: './session.js' },
    { key: 'extractor',  title: 'A·解析（上传小说→自动提取素材）', file: './extractor.js' },
    { key: 'lexicon',    title: 'B·玩法库（互动玩法集合，可手动编辑）', file: './lexicon.js' },
    { key: 'playforge',  title: 'P·玩法锻造（调整原库原子·跨工程总库）', file: './playforge.js' },
    { key: 'waypoint',   title: 'W·路标织入（完形填空·独立文本）', file: './waypoint.js' },
    { key: 'characters', title: 'C·角色·语感（人物设定与状态卡）', file: './characters.js' },
    { key: 'variants',   title: 'D·变体工坊（玩法自动演变，如坐→躺）', file: './variants.js' },
    { key: 'injector',   title: 'I·剧情注入（往NSFW场景织入新行为）', file: './injector.js' },
    { key: 'inject2',    title: 'I2·多点注入（多处打标+总纲+方案+逐点织入）', file: './inject2.js' },
    { key: 'i2dedup',    title: 'I2·拼装去重（手动·强度记忆·不改inject2）', file: './i2dedup.js' },
    { key: 'rulebook',   title: 'R·规则库（探测触发·分发到方案）', file: './rulebook.js' },
    { key: 'inject3',    title: 'I3·密度注入（路线A·多点扩写·一次成稿）', file: './inject3.js' },
    { key: 'inject4',    title: 'I4·方案工作台（三方案·密度打标·范围分批·版本管理）', file: './inject4.js' },
    { key: 'pagerview',  title: '输出分页（全局每页字数）', file: './pagerview.js' },
    { key: 'chswitch',   title: 'AI通道快捷切换（全局·双向联动）', file: './chswitch.js' },
    { key: 'planner',    title: 'E·章节规划（自动挑出性张力最高的片段编排成章）', file: './planner.js' },
    { key: 'packets',    title: 'F·素材包（生成写作素材包，复制给你的LLM用）', file: './packets.js' },
    { key: 'cardforge',  title: 'G·卡锻造（打包成酒馆角色卡，导入即用）', file: './cardforge.js' },
    { key: 'mask',       title: 'H·掩码护盾（降低NSFW拦截概率）', file: './mask.js' }
];

const ORDER = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'];
const NAMES = { S1: '①导入解码', S2: '②解析', S3: '③玩法库', S4: '④角色语感', S5: '⑤章节规划', S6: '⑥变体', S7: '⑦卡锻造' };

const PANEL_CSS = `
.novel-studio label { display:block; margin-top:8px; font-weight:600; }
.novel-studio .ns-row { display:flex; gap:10px; flex-wrap:wrap; margin:6px 0; }
.novel-studio .ns-row > span { flex:1; min-width:110px; }
.novel-studio textarea, .novel-studio input[type=text], .novel-studio select { width:100%; }
.novel-studio .ne-buttons { display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; }
.novel-studio .ne-buttons .menu_button { flex:1 1 150px; white-space:normal; text-align:center; }
.novel-studio .ne-progress { height:8px; background:var(--grey30,#444); border-radius:4px; margin-top:10px; overflow:hidden; }
.novel-studio .ne-progress-bar { height:100%; width:0%; background:var(--golden,#c8a24a); transition:width .3s; }
.novel-studio .ne-status { margin-top:6px; font-size:12px; opacity:.85; white-space:pre-wrap; max-height:180px; overflow:auto; }
.novel-studio .ns-guide { font-size:12px; opacity:.92; white-space:pre-wrap; background:var(--grey30,#333); border-radius:6px; padding:8px; margin-bottom:8px; line-height:1.5; }
.ns-steps { display:flex; gap:4px; flex-wrap:wrap; margin:8px 0; }
.ns-step { padding:4px 8px; border:1px solid var(--SmartThemeBorderColor,#666); border-radius:6px; font-size:12px; cursor:pointer; opacity:.55; }
.ns-step.done { border-color:#2e8b57; color:#7fdca4; opacity:1; }
.ns-step.run { border-color:#c8a24a; color:#e7c877; opacity:1; }
.ns-step.stale { border-color:#b06f2e; color:#e2a35f; opacity:1; }
.ns-step.fail { border-color:#a33; color:#e77; opacity:1; }
.ns-step.cur { outline:1px solid #e2a35f; opacity:1; }
.ns-stepdetail { font-size:12px; opacity:.85; white-space:pre-wrap; margin-top:6px; }`;

const GUIDE = `【四步出卡·使用流程】
① A·解析：上传小说txt → 点"开始解析小说" → 自动提取剧情/角色/场景/玩法
② B·玩法库 和 C·角色：各点一次"从解析结果导入" → 可手动编辑
③ E·章节规划：点"开始规划" → 审阅章节卡(可改) → 保存
④ G·卡锻造：点"锻造角色卡" → 下载JSON → 酒馆导入角色 → 开新聊天发命令写故事

提示：D·变体 和 F·素材包 是进阶功能；顶部状态栏随时下载各步骤产物；
进阶织入：I·单片段、I2·逐点织入、I2·拼装去重、I3·一次成稿、I4·方案工作台(三方案/密度打标/范围分批/版本管理)；
P·玩法锻造 可对 B·玩法库 的原子做AI深化/改写(原位替换·可还原), 并提供跨工程总库；
W·路标织入=完形填空式注入: 独立文本(可不依赖S1)+点选路标+因果AI原创+规律库调教写法；
多个小说=多个工程，在"工程管理"切换；解析走"🔌 解析通道"的独立API，不受酒馆主连接影响。`;

const API_HTML = `
    <div class="ne-status">提取/规划/变体提案走这条独立通道，不经过酒馆主连接。已内置：强制流式、关闭思考、45秒静默超时、300秒总超时、失败自动重试一次——挂死的三种可能全部封死。</div>
    <label>模式</label>
    <select id="api_mode">
        <option value="own">独立API（推荐）</option>
        <option value="st">跟随酒馆主连接（旧方式，仅有超时保护）</option>
    </select>
    <div id="api_ownbox">
        <label>API地址（OpenAI兼容，填到版本号那一级）</label>
        <input id="api_base" type="text" placeholder="https://open.bigmodel.cn/api/paas/v4">
        <label>API Key</label>
        <input id="api_key" type="password" placeholder="填你的智谱Key">
        <label>模型名</label>
        <input id="api_model" type="text" placeholder="glm-4.5-flash">
        <label>提取时思考模式</label>
        <select id="api_think">
            <option value="disabled">关闭（推荐，快且稳，杜绝长思考挂流）</option>
            <option value="enabled">开启（慢，可能长时间只出思考增量）</option>
        </select>
        <div class="ne-buttons"><button id="api_test" class="menu_button">🧪 测试通道</button></div>
        <div id="api_testout" class="ne-status"></div>
    </div>`;

const escH = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const errMsg = e => String((e && e.message) || e);
const modState = {};   /* key → null(正常) | 错误信息 */

function artifactFile(stepId) {
    const p = project();
    const A = p.artifacts;
    const n = p.meta.name;
    const J = (o) => (o === null || o === undefined) ? null : JSON.stringify(o, null, 4);
    switch (stepId) {
        case 'S1': return [`${n}_S1_原文.txt`, A.s1_full || A.s1_text || null, 'text/plain'];
        case 'S2': return [`${n}_S2_五层IR.json`, J(A.s2_ir)];
        case 'S3': return [`${n}_S3_玩法库.json`, J(A.s3_lexicon)];
        case 'S4': return [`${n}_S4_角色档案.json`, J(A.s4_characters)];
        case 'S5': return [`${n}_S5_章节卡.json`, J(A.s5_chapters)];
        case 'S6': return [`${n}_S6_变体卡.json`, J(A.s6_variants)];
        case 'S7': return [`${n}_S7_角色卡.json`, J(A.s7_card)];
    }
    return null;
}

function renderSteps() {
    const p = project();
    const el = document.querySelector('#sb_steps');
    if (!el) return;
    el.innerHTML = ORDER.map(id => {
        const st = p.steps[id] || {};
        const isCur = p.meta.currentStep === id && (!st.status || st.status === 'run' || st.status === 'stale');
        const cls = [st.status, isCur ? 'cur' : ''].filter(Boolean).join(' ');
        return `<span class="ns-step ${cls}" data-step="${id}">${NAMES[id]}</span>`;
    }).join('<span style="opacity:.4">→</span>');
    el.querySelectorAll('.ns-step').forEach(node => node.addEventListener('click', () => showDetail(node.dataset.step)));
}

function showDetail(stepId) {
    const p = project();
    const st = p.steps[stepId] || {};
    const f = artifactFile(stepId);
    const el = document.querySelector('#sb_detail');
    el.textContent = `${NAMES[stepId]}\n状态: ${st.status || '未开始'}${st.note ? '\n' + st.note : ''}`;
    if (f && f[1]) {
        const btn = document.createElement('button');
        btn.className = 'menu_button';
        btn.textContent = '⬇ 下载当前步骤文件';
        btn.style.marginTop = '4px';
        btn.addEventListener('click', () => download(f[0], f[1], f[2] || 'application/json'));
        el.append(document.createElement('br'), btn);
    }
    document.querySelectorAll('#sb_steps .ns-step').forEach(n => n.classList.toggle('cur', n.dataset.step === stepId));
}

function renderProjects() {
    const sel = document.querySelector('#pm_sel');
    if (!sel) return;
    sel.innerHTML = Object.keys(ext.projects).map(n => `<option value="${n}" ${n === ext.active ? 'selected' : ''}>${n}</option>`).join('');
}

function mountApi(root) {
    root.querySelector('#api_mode').value = ext.api.mode;
    root.querySelector('#api_base').value = ext.api.base;
    root.querySelector('#api_key').value = ext.api.key;
    root.querySelector('#api_model').value = ext.api.model;
    root.querySelector('#api_think').value = ext.api.think;
    root.querySelector('#api_ownbox').style.display = ext.api.mode === 'own' ? '' : 'none';
    root.querySelector('#api_mode').addEventListener('change', (ev) => {
        ext.api.mode = ev.target.value; save();
        root.querySelector('#api_ownbox').style.display = ext.api.mode === 'own' ? '' : 'none';
    });
    [['#api_base', 'base'], ['#api_key', 'key'], ['#api_model', 'model']].forEach(([sel, k]) => {
        root.querySelector(sel).addEventListener('change', (ev) => { ext.api[k] = ev.target.value.trim(); save(); });
    });
    root.querySelector('#api_think').addEventListener('change', (ev) => { ext.api.think = ev.target.value; save(); });
    root.querySelector('#api_test').addEventListener('click', async () => {
        const el = root.querySelector('#api_testout');
        try {
            el.textContent = '测试中…';
            const r = await llmTest();
            el.textContent = `✅ 通道正常｜首字节 ${r.firstByteMs}ms｜总耗时 ${r.ms}ms｜返回: ${r.out}`;
        } catch (e) {
            el.textContent = '❌ ' + e.message;
        }
    });
}

/* ================= 动态加载 + 自诊断 ================= */
function renderLoad() {
    const el = document.querySelector('#ns_load');
    if (!el) return;
    const bad = MODULES.filter(m => modState[m.key]);
    const lines = MODULES.map(m => modState[m.key]
        ? `❌ ${m.key}.js — ${modState[m.key]}`
        : `✅ ${m.key}.js`);
    el.textContent = `模块自检 ${MODULES.length - bad.length}/${MODULES.length} 正常\n` + lines.join('\n');
}

function appendErr(box, m) {
    const d = document.createElement('div');
    d.className = 'ne-status';
    d.style.color = '#e77';
    d.textContent = '⚠ ' + m;
    box.appendChild(d);
}

async function loadOne(m) {
    const box = document.getElementById('ns_' + m.key);
    try {
        const mod = await import(m.file);
        if (!box) throw new Error('页面容器不存在');
        let inner = '';
        try {
            inner = (typeof mod.html === 'function') ? mod.html() : '<div class="ne-status">⚠ 此模块缺少 html 导出</div>';
        } catch (e) {
            modState[m.key] = 'html渲染失败: ' + errMsg(e);
            box.innerHTML = `<div class="ne-status" style="color:#e77">❌ ${escH(m.title)} 界面渲染失败: ${escH(errMsg(e))}（其余模块不受影响）</div>`;
            renderLoad();
            return;
        }
        box.innerHTML = inner;
        try {
            if (typeof mod.mount === 'function') mod.mount(box);
        } catch (e) {
            modState[m.key] = '挂载失败: ' + errMsg(e);
            appendErr(box, '挂载失败: ' + errMsg(e) + '（界面已显示, 部分功能可能不可用）');
            renderLoad();
            return;
        }
        modState[m.key] = null;
    } catch (e) {
        modState[m.key] = '加载失败: ' + errMsg(e);
        if (box) box.innerHTML = `<div class="ne-status" style="color:#e77">❌ ${escH(m.title)} 加载失败: ${escH(errMsg(e))}
常见原因: ①文件没上传到本扩展文件夹 ②文件名不对(如被存成 xxx.js.txt) ③上传内容不完整(语法错误)
修复文件后 Ctrl+F5 刷新即可。其余模块不受影响。</div>`;
    }
    renderLoad();
}

async function loadAllModules() {
    for (const m of MODULES) await loadOne(m);   /* 顺序加载, 保持原面板次序与依赖次序 */
}

/* ================= 主入口 ================= */
jQuery(() => {
    try {
        document.head.insertAdjacentHTML('beforeend', `<style>${PANEL_CSS}</style>`);
    } catch (e) { console.error('[NovelStudio]', e); }
    const host = document.querySelector('#extensions_settings');
    if (!host) return;
    const statusHTML = `
        <div class="ns-guide">${GUIDE}</div>
        <div id="sb_steps" class="ns-steps"></div>
        <div id="sb_detail" class="ns-stepdetail"></div>
        <div id="ns_load" class="ne-status">模块自检中…</div>
        <div class="ne-buttons">
            <button id="sb_dlcur" class="menu_button">⬇ 当前步骤文件</button>
            <button id="sb_dlproj" class="menu_button">⬇ 下载整个工程</button>
            <label class="menu_button" style="cursor:pointer">⬆ 导入工程文件<input id="sb_impproj" type="file" accept=".json" style="display:none"></label>
        </div>`;
    const projHTML = `
        <label>当前工程（一本小说=一个工程）</label>
        <select id="pm_sel" class="text_pole"></select>
        <div class="ne-buttons">
            <button id="pm_new" class="menu_button">➕ 新建工程</button>
            <button id="pm_ren" class="menu_button">✏ 重命名</button>
            <button id="pm_del" class="menu_button">🗑 删除当前工程</button>
        </div>`;
    let master = '<div class="novel-studio">';
    master += drawer('📊 状态栏（进度·自检·产物下载）', statusHTML);
    master += drawer('🔌 解析通道（独立API·防挂死）', `<div id="ns_api">${API_HTML}</div>`);
    master += drawer('📁 工程管理', projHTML);
    /* 每个模块先立"加载中…"占位抽屉, 随后由动态加载器填充/降级 */
    MODULES.forEach(m => {
        master += drawer(m.title, `<div id="ns_${m.key}"><div class="ne-status">⏳ 加载中…</div></div>`);
    });
    master += '</div>';
    host.insertAdjacentHTML('beforeend', drawer('📖 小说工坊（点开使用）', master));

    try { mountApi(document.getElementById('ns_api')); }
    catch (e) { console.error('[NovelStudio] API面板', e); }

    renderSteps();
    renderProjects();
    bus.on('steps:changed', renderSteps);

    document.querySelector('#sb_dlcur').addEventListener('click', () => {
        const f = artifactFile(project().meta.currentStep);
        if (f && f[1]) download(f[0], f[1], f[2] || 'application/json');
        else alert('当前步骤尚无产物');
    });
    document.querySelector('#sb_dlproj').addEventListener('click', () => downloadJSON(`${project().meta.name}_工程.json`, project()));
    document.querySelector('#sb_impproj').addEventListener('change', async (ev) => {
        const f = ev.target.files[0]; if (!f) return;
        try {
            const d = JSON.parse(await f.text());
            if (!d.meta || !d.artifacts) throw new Error('不是工程文件');
            ext.projects[d.meta.name] = d;
            ext.active = d.meta.name;
            save(); location.reload();
        } catch (e) { alert('导入失败: ' + e.message); }
    });
    document.querySelector('#pm_sel').addEventListener('change', (ev) => {
        ext.active = ev.target.value; save(); location.reload();
    });
    document.querySelector('#pm_new').addEventListener('click', () => {
        const n = prompt('工程名称:', '工程' + (Object.keys(ext.projects).length + 1));
        if (!n) return;
        ext.projects[n] = newProject(n); ext.active = n; save(); location.reload();
    });
    document.querySelector('#pm_ren').addEventListener('click', () => {
        const n = prompt('新名称:', project().meta.name);
        if (!n) return;
        const old = ext.active;
        ext.projects[n] = ext.projects[old]; delete ext.projects[old];
        ext.projects[n].meta.name = n; ext.active = n; save(); location.reload();
    });
    document.querySelector('#pm_del').addEventListener('click', () => {
        if (!confirm('删除当前工程?')) return;
        delete ext.projects[ext.active]; ext.active = ''; save(); location.reload();
    });

    /* 壳与静态功能就绪后, 再逐个加载模块——任何失败都只降级该模块并显示在面板里 */
    loadAllModules();
});
