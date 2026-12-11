import { project, setStep, staleAfter, save, bus, downloadJSON } from './core.js';

export const id = 'lexicon';
export const title = 'B·玩法库';

function lex() {
    const p = project();
    p.artifacts.s3_lexicon ??= { sets: [] };
    return p.artifacts.s3_lexicon;
}
function unionNames() {
    const p = project();
    p.artifacts.s3_union ??= [];
    return p.artifacts.s3_union;
}
function unionPool() {
    const un = unionNames();
    const sets = un.length ? lex().sets.filter(s => un.includes(s.name)) : lex().sets;
    return sets.flatMap(s => s.atoms);
}
bus.on('lexicon:pool', ({ set }) => set(unionPool()));

export function html() {
    return `
    <div id="lx_info" class="ne-status"></div>
    <div class="ne-buttons">
        <button id="lx_fromir" class="menu_button">从IR导入原始原子</button>
        <button id="lx_addset" class="menu_button">新建空库</button>
        <label class="menu_button" style="cursor:pointer">导入库JSON<input id="lx_imp" type="file" accept=".json" style="display:none"></label>
    </div>
    <label>库列表(勾选=计入联合池)</label>
    <div id="lx_sets"></div>
    <label>原子编辑</label>
    <div class="ns-row">
        <span>库<select id="lx_set"></select></span>
        <span>原子<select id="lx_atom"></select></span>
    </div>
    <textarea id="lx_edit" class="text_pole textarea_compact" rows="12"></textarea>
    <div class="ne-buttons">
        <button id="lx_save" class="menu_button">💾 保存原子</button>
        <button id="lx_del" class="menu_button">🗑 删除原子</button>
        <button id="lx_new" class="menu_button">➕ 新原子</button>
    </div>`;
}

function findSet(name) { return lex().sets.find(s => s.name === name); }
function render(root) {
    const info = root.querySelector('#lx_info');
    info.textContent = `库${lex().sets.length}个, 联合池原子${unionPool().length}个`;
    const setsEl = root.querySelector('#lx_sets');
    setsEl.innerHTML = '';
    lex().sets.forEach(s => {
        const row = document.createElement('div');
        row.className = 'ns-row';
        const lab = document.createElement('label');
        lab.style.fontWeight = '400';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        const un = unionNames();
        cb.checked = un.length === 0 || un.includes(s.name);
        cb.addEventListener('change', () => {
            const un2 = unionNames();
            const all = lex().sets.map(x => x.name);
            let cur = un2.length ? un2 : all;
            if (cb.checked) { if (!cur.includes(s.name)) cur.push(s.name); }
            else cur = cur.filter(n => n !== s.name);
            project().artifacts.s3_union = cur;
            save(); render(root); bus.emit('lexicon:updated'); staleAfter('S3');
        });
        lab.append(cb, document.createTextNode(` ${s.name} (${s.atoms.length}原子)`));
        const bexp = document.createElement('button');
        bexp.className = 'menu_button'; bexp.textContent = '⬇';
        bexp.addEventListener('click', () => downloadJSON(`${s.name}_玩法库.json`, s));
        const bdel = document.createElement('button');
        bdel.className = 'menu_button'; bdel.textContent = '🗑';
        bdel.addEventListener('click', () => {
            lex().sets = lex().sets.filter(x => x !== s);
            save(); render(root); bus.emit('lexicon:updated'); staleAfter('S3');
        });
        row.append(lab, bexp, bdel);
        setsEl.append(row);
    });
    const setSel = root.querySelector('#lx_set');
    setSel.innerHTML = lex().sets.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
    fillAtoms(root);
}
function fillAtoms(root) {
    const atomSel = root.querySelector('#lx_atom');
    const s = findSet(root.querySelector('#lx_set').value);
    atomSel.innerHTML = (s ? s.atoms : []).map((a, i) => `<option value="${i}">${a.name || i}</option>`).join('');
    const a = s && s.atoms[Number(atomSel.value) || 0];
    root.querySelector('#lx_edit').value = a ? JSON.stringify(a, null, 2) : '';
}
function curAtom(root) {
    const s = findSet(root.querySelector('#lx_set').value);
    const i = Number(root.querySelector('#lx_atom').value) || 0;
    return s ? { set: s, atom: s.atoms[i], index: i } : {};
}

export function mount(root) {
    root.querySelector('#lx_fromir').addEventListener('click', () => {
        const p = project();
        const raw = (p.artifacts.s2_ir || {}).atoms_raw || [];
        if (!raw.length) { root.querySelector('#lx_info').textContent = 'IR中无原子, 请先完成A解析'; return; }
        let s = findSet('原始');
        if (!s) { s = { name: '原始', atoms: [] }; lex().sets.push(s); }
        const names = new Set(s.atoms.map(a => a.name));
        let added = 0;
        raw.forEach(a => {
            if (a.name && !names.has(a.name)) { s.atoms.push(a); names.add(a.name); added++; }
        });
        save(); setStep('S3', 'done', `联合池${unionPool().length}原子`);
        render(root); bus.emit('lexicon:updated');
        root.querySelector('#lx_info').textContent = `从IR导入${added}个原子`;
    });
    root.querySelector('#lx_addset').addEventListener('click', () => {
        const name = prompt('库名称:', '库' + (lex().sets.length + 1));
        if (!name) return;
        lex().sets.push({ name, atoms: [] });
        save(); render(root);
    });
    root.querySelector('#lx_imp').addEventListener('change', async (ev) => {
        const f = ev.target.files[0]; if (!f) return;
        try {
            const d = JSON.parse(await f.text());
            if (!d.name || !Array.isArray(d.atoms)) throw new Error('格式应为{name, atoms:[]}');
            if (findSet(d.name)) d.name = d.name + '_' + (Date.now() % 1000);
            lex().sets.push(d);
            save(); render(root);
        } catch (e) { alert('导入失败: ' + e.message); }
    });
    root.querySelector('#lx_set').addEventListener('change', () => fillAtoms(root));
    root.querySelector('#lx_atom').addEventListener('change', () => {
        const { atom } = curAtom(root);
        root.querySelector('#lx_edit').value = atom ? JSON.stringify(atom, null, 2) : '';
    });
    root.querySelector('#lx_save').addEventListener('click', () => {
        const { set: s, index } = curAtom(root);
        try {
            s.atoms[index] = JSON.parse(root.querySelector('#lx_edit').value);
            save(); render(root); bus.emit('lexicon:updated'); staleAfter('S3');
        } catch (e) { alert('JSON格式错误: ' + e.message); }
    });
    root.querySelector('#lx_del').addEventListener('click', () => {
        const { set: s, index } = curAtom(root);
        if (s) { s.atoms.splice(index, 1); save(); render(root); bus.emit('lexicon:updated'); staleAfter('S3'); }
    });
    root.querySelector('#lx_new').addEventListener('click', () => {
        const s = findSet(root.querySelector('#lx_set').value);
        if (!s) { alert('先新建一个库'); return; }
        s.atoms.push({ id: 'atom_' + Date.now(), name: '新玩法', six: { 接触面: '', 动作: '', 姿态: '', 位置: '', 衣物状态: '', 权力情绪: '' }, steps: [], reactions: [], verbal: [], arc: { 铺垫: '', 加速: '', 高潮: '', 失败态: '' }, endState: '', 张力值: 5, tags: { 场景: [], 部位: [] }, 来源: '手动' });
        save(); render(root); bus.emit('lexicon:updated'); staleAfter('S3');
    });
    render(root);
}
