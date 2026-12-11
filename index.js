import { ext, project, save, bus, drawer, download, downloadJSON, newProject } from './core.js';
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

function artifactFile(stepId) {
    const p = project();
    const A = p.artifacts;
    const n = p.meta.name;
    switch (stepId) {
        case 'S1': return [`${n}_S1_标准文本.txt`, A.s1_text || '', 'text/plain'];
        case 'S2': return [`${n}_S2_五层IR.json`, A.s2_ir || null];
        case 'S3': return [`${n}_S3_玩法库.json`, A.s3_lexicon || null];
        case 'S4': return [`${n}_S4_角色档案.json`, A.s4_characters || null];
        case 'S5': return [`${n}_S5_章节卡.json`, A.s5_chapters || null];
        case 'S6': return [`${n}_S6_变体卡.json`, A.s6_variants || null];
        case 'S7': return [`${n}_S7_角色卡.json`, A.s7_card || null];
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

jQuery(() => {
    const host = document.querySelector('#extensions_settings');
    if (!host) return;
    let html = '<div class="novel-studio">';
    html += drawer('📊 工程状态栏', `
        <div id="sb_steps" class="ns-steps"></div>
        <div id="sb_detail" class="ns-stepdetail"></div>
        <div class="ne-buttons">
            <button id="sb_dlcur" class="menu_button">⬇ 当前步骤文件</button>
            <button id="sb_dlproj" class="menu_button">⬇ 下载工程</button>
            <label class="menu_button" style="cursor:pointer">⬆ 导入工程<input id="sb_impproj" type="file" accept=".json" style="display:none"></label>
        </div>`);
    html += drawer('📁 工程管理', `
        <label>当前工程</label>
        <select id="pm_sel" class="text_pole"></select>
        <div class="ne-buttons">
            <button id="pm_new" class="menu_button">➕ 新建</button>
            <button id="pm_ren" class="menu_button">✏ 重命名</button>
            <button id="pm_del" class="menu_button">🗑 删除</button>
        </div>`);
    MODULES.forEach(m => { html += drawer(m.title, `<div id="ns_${m.id}">${m.html()}</div>`); });
    html += '</div>';
    host.insertAdjacentHTML('beforeend', html);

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
