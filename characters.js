import { project, setStep, staleAfter, save, bus } from './core.js';

export const id = 'characters';
export const title = 'C·角色·语感';

function chars() {
    const p = project();
    p.artifacts.s4_characters ??= { list: [], baseline: '样本开局阶段' };
    return p.artifacts.s4_characters;
}
bus.on('characters:list', ({ set }) => set(chars().list));
bus.on('characters:stateText', ({ name, set }) => {
    const ch = chars().list.find(c => c.name === name);
    set(ch ? stateCardText(ch) : '');
});
bus.on('characters:speech', ({ name, set }) => {
    const ch = chars().list.find(c => c.name === name);
    set(ch ? JSON.stringify(ch.语感库 || {}, null, 2) : '');
});
export function stateCardText(ch) {
    const s = ch.状态卡 || {};
    return `${ch.name}｜关系阶段:${s.阶段 ?? 0}｜温度:${s.温度 ?? 0}｜衣着状态:${s.衣着状态 || '基准'}｜已用玩法:${(s.已用玩法 || []).join('、') || '无'}`;
}

export function html() {
    return `
    <div class="ne-buttons">
        <button id="ch_fromir" class="menu_button">从IR导入角色</button>
        <button id="ch_new" class="menu_button">➕ 新角色</button>
    </div>
    <label>选择角色</label>
    <select id="ch_sel"></select>
    <label>档案JSON(含语感库/关系动力学/性张力)</label>
    <textarea id="ch_edit" class="text_pole textarea_compact" rows="12"></textarea>
    <div class="ne-buttons">
        <button id="ch_save" class="menu_button">💾 保存档案</button>
        <button id="ch_del" class="menu_button">🗑 删除角色</button>
    </div>
    <label>状态卡快捷修正(外部生成后回填)</label>
    <div class="ns-row">
        <span>阶段<input id="ch_stage" type="number"></span>
        <span>温度<input id="ch_temp" type="number"></span>
        <span>衣着状态<input id="ch_cloth" type="text"></span>
    </div>
    <button id="ch_apply" class="menu_button" style="width:100%">应用状态修正</button>
    <div id="ch_status" class="ne-status"></div>`;
}

function cur(root) { return chars().list[Number(root.querySelector('#ch_sel').value) || 0]; }
function render(root) {
    const sel = root.querySelector('#ch_sel');
    sel.innerHTML = chars().list.map((c, i) => `<option value="${i}">${c.name || i}</option>`).join('');
    fill(root);
}
function fill(root) {
    const ch = cur(root);
    root.querySelector('#ch_edit').value = ch ? JSON.stringify(ch, null, 2) : '';
    const s = (ch && ch.状态卡) || {};
    root.querySelector('#ch_stage').value = s.阶段 ?? 0;
    root.querySelector('#ch_temp').value = s.温度 ?? 0;
    root.querySelector('#ch_cloth').value = s.衣着状态 ?? '基准';
}

export function mount(root) {
    const st = m => { root.querySelector('#ch_status').textContent = m; };
    root.querySelector('#ch_fromir').addEventListener('click', () => {
        const p = project();
        const list = (p.artifacts.s2_ir || {}).L5 || [];
        if (!list.length) { st('IR中无角色, 请先完成A解析'); return; }
        const L = chars();
        const names = new Set(L.list.map(c => c.name));
        let added = 0;
        list.forEach(c => {
            if (c.name && !names.has(c.name)) {
                L.list.push({ ...c, 状态卡: { 阶段: 0, 温度: 0, 衣着状态: '基准', 已用玩法: [], 筹码: [] }, 语感库: c.语感库 || { 语气词: [], 招牌句式: [], 台词样本: [c.quote || ''] } });
                names.add(c.name); added++;
            }
        });
        save(); setStep('S4', 'done', `${L.list.length}角色`);
        render(root); bus.emit('characters:updated');
        st(`从IR导入${added}个角色`);
    });
    root.querySelector('#ch_new').addEventListener('click', () => {
        chars().list.push({ name: '新角色', age: 25, 性格: { 表面: '', 内里: '' }, 说话风格: {}, 语感库: { 语气词: [], 招牌句式: [], 台词样本: [] }, 关系动力学: '', 状态卡: { 阶段: 0, 温度: 0, 衣着状态: '基准', 已用玩法: [], 筹码: [] } });
        save(); render(root);
    });
    root.querySelector('#ch_sel').addEventListener('change', () => fill(root));
    root.querySelector('#ch_save').addEventListener('click', () => {
        const i = Number(root.querySelector('#ch_sel').value) || 0;
        try {
            chars().list[i] = JSON.parse(root.querySelector('#ch_edit').value);
            save(); bus.emit('characters:updated'); staleAfter('S4');
            st('档案已保存');
        } catch (e) { st('JSON错误: ' + e.message); }
    });
    root.querySelector('#ch_del').addEventListener('click', () => {
        const i = Number(root.querySelector('#ch_sel').value) || 0;
        chars().list.splice(i, 1);
        save(); render(root);
    });
    root.querySelector('#ch_apply').addEventListener('click', () => {
        const ch = cur(root);
        if (!ch) return;
        ch.状态卡 ??= { 已用玩法: [], 筹码: [] };
        ch.状态卡.阶段 = Number(root.querySelector('#ch_stage').value) || 0;
        ch.状态卡.温度 = Number(root.querySelector('#ch_temp').value) || 0;
        ch.状态卡.衣着状态 = root.querySelector('#ch_cloth').value;
        save(); bus.emit('characters:updated'); staleAfter('S4');
        st('状态已应用');
    });
    render(root);
}
