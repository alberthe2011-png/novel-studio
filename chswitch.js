/* AI通道快捷切换 — 独立挂载模块(不改动任何子程序文件)
 * 职责: 在各"生成"按钮旁放置通道钮——显示当前AI通道, 点击在 主API(酒馆连接) / 独立API(自填接口) 之间翻转
 * 联动: 与主解析界面的"模式"下拉绑定同一个开关, 两边显示永远一致
 * 语义: 全局开关(所有用AI的步骤一起换线); 生成中切换不影响进行中的调用, 只影响之后的调用
 */
import { ext, save } from './core.js';

export const id = 'chswitch';
export const title = 'AI通道快捷切换';

const TARGETS = [
    { sel: '#ex_start', panel: 'A·解析' },
    { sel: '#ij_build', panel: 'I·注入' },
    { sel: '#i2_plan',  panel: 'I2·生成注入方案' },
    { sel: '#i2_go',    panel: 'I2·逐点生成' },
    { sel: '#i3_go',    panel: 'I3·一次成稿' },
    { sel: '#i4_go',    panel: 'I4·成稿' },
    { sel: '#pl_go',    panel: 'E·章节规划' },
    { sel: '#pk_go',    panel: 'F·素材包' },
    { sel: '#vl_go',    panel: 'D·变体原子' }
];

export function html() {
    return `
    <div class="ne-status">做什么: 在各"生成"按钮旁放一个通道钮——显示当前用的是哪条AI线, 点一下就换线(主API=酒馆自己的连接 / 独立API=你在解析通道面板里另填的接口)。和主解析界面联动: 在哪边换, 两边显示都跟着变。生成中途换线不影响正在生成的, 只影响之后的调用。注意: 这是总开关, 换了之后所有步骤都走新线。</div>
    <div class="ne-buttons">
        <button id="cs_rebuild" class="menu_button">🔧 重建布点</button>
    </div>
    <div id="cs_list" class="ne-status"></div>`;
}

export function mount(root) {
    root.querySelector('#cs_rebuild').addEventListener('click', () => { decorateAll(); renderList(); });
    /* 联动: 主解析界面改模式 → 通道钮显示跟随 */
    const modeSel = document.querySelector('#api_mode');
    if (modeSel) modeSel.addEventListener('change', () => refreshAll());
    decorateAll();
    renderList();
}

function chLabel() {
    if (ext.api.mode === 'st') return '通道:主API';
    const key = (ext.api.key || '').trim();
    const model = (ext.api.model || '').trim();
    if (!key) return '⚠通道:独立API(未配置Key)';
    return `通道:独立API${model ? '·' + model : ''}`;
}

function chTip() {
    if (ext.api.mode === 'st') return '主API——跟随酒馆主连接(模型/参数由酒馆预设决定)';
    return `独立API——地址:${ext.api.base || '(未填)'}｜模型:${ext.api.model || '(未填)'}｜思考模式:${ext.api.think === 'enabled' ? '开' : '关'}`;
}

function refreshAll() {
    document.querySelectorAll('button[data-cs="1"]').forEach(b => {
        b.textContent = chLabel();
        b.title = chTip();
        const warn = ext.api.mode === 'own' && !(ext.api.key || '').trim();
        b.style.color = warn ? '#e77' : '';
        b.style.borderColor = warn ? '#a33' : '';
    });
    renderList();
}

function decorateAll() {
    for (const t of TARGETS) {
        const btn = document.querySelector(t.sel);
        if (!btn) continue;
        if (btn.dataset.csDone === '1') continue;
        btn.dataset.csDone = '1';
        const sw = document.createElement('button');
        sw.className = 'menu_button';
        sw.dataset.cs = '1';
        sw.style.flex = '0 0 auto';
        sw.style.fontSize = '12px';
        sw.addEventListener('click', () => {
            ext.api.mode = ext.api.mode === 'st' ? 'own' : 'st';
            save();
            /* 联动主解析界面: 模式下拉与地址框显隐同步 */
            const modeSel = document.querySelector('#api_mode');
            if (modeSel) modeSel.value = ext.api.mode;
            const ownbox = document.querySelector('#api_ownbox');
            if (ownbox) ownbox.style.display = ext.api.mode === 'own' ? '' : 'none';
            refreshAll();
        });
        btn.insertAdjacentElement('afterend', sw);
    }
    refreshAll();
}

function renderList() {
    const el = document.querySelector('#cs_list');
    if (!el) return;
    const rows = TARGETS.map(t => {
        const btn = document.querySelector(t.sel);
        return `${t.panel}: ${btn ? '已布点 ✓' : '❌ 未找到按钮'}`;
    }).join('\n');
    el.textContent = `布点清单(当前通道: ${ext.api.mode === 'st' ? '主API' : '独立API'}):\n${rows}`;
}
