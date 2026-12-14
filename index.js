import { ext, project, save, bus, drawer, download, downloadJSON, newProject, llmTest, fetchModels } from './core.js';
import * as A from './extractor.js';
import * as B from './lexicon.js';
import * as C from './characters.js';
import * as D from './variants.js';
import * as E from './planner.js';
import * as F from './packets.js';
import * as G from './cardforge.js';
import * as H from './mask.js';

const MODULES = [A, B, C, D, E, F, G, H];
const ORDER = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'];
const NAMES = { S1: '①导入解码', S2: '②解析', S3: '③玩法库', S4: '④角色语感', S5: '⑤章节规划', S6: '⑥变体', S7: '⑦卡锻造' };

const TITLES = {
    extractor: 'A·解析（上传小说→自动提取素材）',
    lexicon: 'B·玩法库（互动玩法集合，可手动编辑）',
    characters: 'C·角色·语感（人物设定与状态卡）',
    variants: 'D·变体工坊（玩法自动演变，如坐→躺）',
    planner: 'E·章节规划（自动挑出性张力最高的片段编排成章）',
    packets: 'F·素材包（生成写作素材包，复制给你的LLM用）',
    cardforge: 'G·卡锻造（打包成酒馆角色卡，导入即用）',
    mask: 'H·掩码护盾（降低NSFW拦截概率）'
};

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
多个小说=多个工程，在"工程管理"切换；
解析走"🔌 解析通道"：三个独立API槽位随时切换，模型列表可自动拉取，不受酒馆主连接影响。`;

const API_HTML = `
    <div class="ne-status">三个独立API槽位，随时切换；"拉取模型列表"走接口的 /models，拉不到就手动填模型名。</div>
    <label>生成走哪条通道</label>
    <select id="api_mode">
        <option value="own">独立API（当前槽位）</option>
        <option value="st">跟随酒馆主连接</option>
    </select>
    <label>槽位切换（当前配置自动保存）</label>
    <div class="ne-buttons" id="api_tabs">
        <button class="menu_button ns-step" data-slot="0">API 1</button>
        <button class="menu_button ns-step" data-slot="1">API 2</button>
        <button class="menu_button ns-step" data-slot="2">API 3</button>
    </div>
    <label>槽位备注名</label>
    <input id="api_name" type="text">
    <label>API地址（OpenAI兼容，填到版本号那级）</label>
    <input id="api_base" type="text" placeholder="https://open.bigmodel.cn/api/paas/v4">
    <label>API Key</label>
    <input id="api_key" type="password">
    <label>模型（可拉取列表后下拉选择，或手动输入）</label>
    <input id="api_model" type="text" list="api_models_dl">
    <datalist id="api_models_dl"></datalist>
    <label>思考模式（提取建议关闭）</label>
    <select id="api_think">
        <option value="disabled">关闭（快且稳）</option>
        <option value="enabled">开启</option>
    </select>
    <div class="ne-buttons">
        <button id="api_fetch" class="menu_button">🔄 拉取模型列表</button>
        <button id="api_test" class="menu_button">🧪 测试通道</button>
    </div>
    <div id="api_testout" class="ne-status"></div>`;

function artifactFile(stepId) {
    const p = project();
    const A = p.artifacts;
    const n = p.meta.name;
    const J = (o) => (o === null || o === undefined) ? null : JSON.stringify(o, null, 4);
    switch (stepId) {
        case 'S1': return [`${n}_S1_标准文本.txt`, A.s1_text || null, 'text/plain'];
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
    const slot = () => ext.slots[ext.apiSlot || 0];
    function fillForm() {
        const s = slot();
        root.querySelector('#api_name').value = s.name || '';
        root.querySelector('#api_base').value = s.base || '';
        root.querySelector('#api_key').value = s.key || '';
        root.querySelector('#api_model').value = s.model || '';
        root.querySelector('#api_think').value = s.think || 'disabled';
        root.querySelector('#api_models_dl').innerHTML = (s.models || []).map(m => `<option value="${m}">`).join('');
        root.querySelector('#api_mode').value = ext.apiMode;
        root.querySelectorAll('#api_tabs .ns-step').forEach(b => {
            b.classList.toggle('cur', Number(b.dataset.slot) === (ext.apiSlot || 0));
        });
    }
    function saveForm() {
        const s = slot();
        s.name = root.querySelector('#api_name').value.trim() || s.name;
        s.base = root.querySelector('#api_base').value.trim();
        s.key = root.querySelector('#api_key').value.trim();
        s.model = root.querySelector('#api_model').value.trim();
        s.think = root.querySelector('#api_think').value;
        save();
    }
    fillForm();
    root.querySelectorAll('#api_tabs [data-slot]').forEach(b => b.addEventListener('click', () => {
        saveForm();
        ext.apiSlot = Number(b.dataset.slot);
        save(); fillForm();
    }));
    [['#api_name', 'name'], ['#api_base', 'base'], ['#api_key', 'key'], ['#api_model', 'model']].forEach(([sel, k]) => {
        root.querySelector(sel).addEventListener('change', (ev) => { slot()[k] = ev.target.value.trim(); save(); });
    });
    root.querySelector('#api_think').addEventListener('change', (ev) => { slot().think = ev.target.value; save(); });
    root.querySelector('#api_mode').addEventListener('change', (ev) => {
        ext.apiMode = ev.target.value; save();
        root.querySelector('#api_ownbox') && (root.querySelector('#api_ownbox').style.display = ext.apiMode === 'own' ? '' : 'none');
    });
    root.querySelector('#api_fetch').addEventListener('click', async () => {
        const el = root.querySelector('#api_testout');
        try {
            saveForm();
            el.textContent = '拉取模型列表中…';
            const ids = await fetchModels();
            slot().models = ids;
            root.querySelector('#api_models_dl').innerHTML = ids.map(m => `<option value="${m}">`).join('');
            el.textContent = `✅ 拉取到 ${ids.length} 个模型，模型输入框下拉可选`;
        } catch (e) {
            el.textContent = '❌ ' + e.message;
        }
    });
    root.querySelector('#api_test').addEventListener('click', async () => {
        const el = root.querySelector('#api_testout');
        try {
            saveForm();
            el.textContent = '测试中…';
            const r = await llmTest();
            el.textContent = `✅ 通道正常｜槽位[${slot().name}]｜模型 ${slot().model}｜首字节 ${r.firstByteMs}ms｜总耗时 ${r.ms}ms｜返回: ${r.out}`;
        } catch (e) {
            el.textContent = '❌ ' + e.message;
        }
    });
}

jQuery(() => {
    document.head.insertAdjacentHTML('beforeend', `<style>${PANEL_CSS}</style>`);
    const host = document.querySelector('#extensions_settings');
    if (!host) return;
    const statusHTML = `
        <div class="ns-guide">${GUIDE}</div>
        <div id="sb_steps" class="ns-steps"></div>
        <div id="sb_detail" class="ns-stepdetail"></div>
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
    master += drawer('📊 状态栏（进度与产物下载）', statusHTML);
    master += drawer('🔌 解析通道（三槽位·独立API·防挂死）', `<div id="ns_api">${API_HTML}</div>`);
    master += drawer('📁 工程管理', projHTML);
    MODULES.forEach(m => { master += drawer(TITLES[m.id] || m.title, `<div id="ns_${m.id}">${m.html()}</div>`); });
    master += '</div>';
    host.insertAdjacentHTML('beforeend', drawer('📖 小说工坊（点开使用）', master));

    mountApi(document.getElementById('ns_api'));
    MODULES.forEach(m => {
        try { m.mount(document.getElementById('ns_' + m.id)); }
        catch (e) { console.error('[NovelStudio] 模块挂载失败:', m.id, e); }
    });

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
});
