/* AI通道快捷切换 — 全局通道开关的就近遥控（独立挂载, 不改任何子程序文件）
 * 原理: 程序里所有用AI的步骤共用同一个"总开关"(ext.api.mode, 装在 🔌解析通道)
 * 本模块 = 在各生成按钮旁插入"遥控钮": 显示当前线路, 点击翻转; 与 🔌面板 双向联动(同一状态两处显示)
 * 布点: 一行一个目标(可扩充); 零定时器零轮询(纯事件驱动); 可整体拔除
 * v3: 目标清单新增 微型小说 📖扩写(#rb_novel)
 */
import { ext, save } from './core.js';

export const id = 'chswitch';
export const title = 'AI通道快捷切换（全局·双向联动）';

const TARGETS = [
    { sel: '#ex_start',  note: 'A·解析 ▶开始解析' },
    { sel: '#ij_build',  note: 'I·注入 📝生成正文' },
    { sel: '#i2_plan',   note: 'I2 🧠生成注入方案' },
    { sel: '#i2_go',     note: 'I2 ▶生成全部未完成点' },
    { sel: '#rb_gen',    note: '规则库 🎯生成分点规则' },
    { sel: '#rb_novel',  note: '微型小说 📖扩写' },
    { sel: '#i3_go',     note: 'I3 🚀一次成稿' },
    { sel: '#i4_go',     note: 'I4 🚀成稿' },
    { sel: '#pl_go',     note: 'E·规划 ⑤热点扫描' },
    { sel: '#pk_go',     note: 'F·素材包 📨生成' },
    { sel: '#vl_go',     note: 'D·变体 ✨生成原子' }
];

export function html() {
    return `
    <div class="ne-status">做什么: 在各生成按钮旁插入"通道钮"——显示当前线路，点一下即换线；与 🔌解析通道 面板双向联动（同一个总开关的两处显示，永远一致）。全部步骤跟随同一条线（全局开关）。零定时器、零轮询，纯点击驱动。</div>
    <div class="ne-buttons"><button id="cs_rebuild" class="menu_button" style="flex:0 0 150px">🔧 重建布点</button></div>
    <div id="cs_list" class="ne-status"></div>`;
}

function chText() {
    if (ext.api.mode !== 'own') return '通道:主API';
    const model = (ext.api.model || '').trim();
    const key = (ext.api.key || '').trim();
    return key ? `通道:独立API·${model || '未填模型'}` : '通道:独立API(未配置Key)';
}

function refreshAllButtons() {
    document.querySelectorAll('button[data-cs]').forEach(b => {
        b.textContent = chText();
        b.style.color = (ext.api.mode === 'own' && !(ext.api.key || '').trim()) ? '#e2a35f' : '';
    });
}

function wireChannelButton(btn) {
    btn.addEventListener('click', () => {
        ext.api.mode = ext.api.mode === 'own' ? 'st' : 'own';
        save();
        /* 双向联动: 同步 🔌面板的模式下拉与地址框显隐 */
        const sel = document.querySelector('#api_mode');
        if (sel) { sel.value = ext.api.mode; sel.dispatchEvent(new Event('change')); }
        refreshAllButtons();
    });
}

function decorateAll() {
    for (const t of TARGETS) {
        const el = document.querySelector(t.sel);
        if (!el || el.dataset.csDone === '1') continue;
        el.dataset.csDone = '1';
        const btn = document.createElement('button');
        btn.className = 'menu_button';
        btn.dataset.cs = '1';
        btn.style.flex = '0 0 auto';
        btn.style.fontSize = '12px';
        btn.title = '点击切换 主API ↔ 独立API（全局生效；与 🔌解析通道 双向联动）';
        wireChannelButton(btn);
        el.insertAdjacentElement('afterend', btn);
    }
    refreshAllButtons();
}

function renderList() {
    const el = document.querySelector('#cs_list');
    if (!el) return;
    const rows = TARGETS.map(t => {
        const el = document.querySelector(t.sel);
        return `${t.note}: ${el ? '✅已布点' : '❌未找到'}`;
    }).join('\n');
    el.textContent = `布点清单:\n${rows}\n当前: ${chText()}`;
}

export function mount(root) {
    root.querySelector('#cs_rebuild').addEventListener('click', () => { decorateAll(); renderList(); });
    const sel = document.querySelector('#api_mode');
    if (sel) sel.addEventListener('change', () => refreshAllButtons());
    decorateAll();
    renderList();
}
