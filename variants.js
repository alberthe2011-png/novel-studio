import { project, setStep, save, bus, llm, safeJSON } from './core.js';

export const id = 'variants';
export const title = 'D·变体工坊';

const POOLS = {
    '姿态': ['跨坐', '仰卧相贴', '跪趴', '站立后贴', '侧卧相拥', '坐于台面'],
    '位置': ['面对面', '男方身后相贴', '女方背靠墙', '男坐女其上', '并卧'],
    '衣物状态': ['隔布', '半掩', '推至一侧', '敞开未脱', '退至脚踝'],
    '权力情绪': ['女主动·若无其事地挑衅', '男主导·掌握节奏', '相互拉扯', '表面抗拒实则迎合'],
    '接触面': ['大腿与下身', '腰背与胸腹', '颈侧耳后', '腿根与胯']
};
const AXES = Object.keys(POOLS);

function variants() { const p = project(); p.artifacts.s6_variants ??= []; return p.artifacts.s6_variants; }
function usedList() { const p = project(); p.artifacts.used ??= []; return p.artifacts.used; }
function getPool() { let out = []; bus.emit('lexicon:pool', { set: v => { out = v || []; } }); return out; }
function getScenes() { let out = []; bus.emit('extract:ir', { set: v => { out = (v && v.L3) || []; } }); return out.map(s => s.name); }

export function html() {
    return `
    <label>变体模式</label>
    <select id="vr_mode">
        <option value="dice">程序掷骰</option>
        <option value="user">用户输入</option>
        <option value="llm">LLM自由发挥</option>
    </select>
    <div id="vr_dicebox"><div class="ne-status">掷骰: 从联合池选原子, 随机替换1~3个维度(避开已用组合), 其余锁定。</div></div>
    <div id="vr_userbox" style="display:none">
        <label>源原子</label>
        <select id="vr_uatom"></select>
        <label>替换(每行: 维度=新值; 可用维度: ${AXES.join('/')}/场景)</label>
        <textarea id="vr_udesc" class="text_pole textarea_compact" rows="3" placeholder="姿态=仰卧相贴
场景=书房·夜"></textarea>
    </div>
    <div id="vr_llmbox" style="display:none"></div>
    <div class="ne-buttons"><button id="vr_go" class="menu_button">🎲 生成变体卡</button></div>
    <div id="vr_out" class="ne-status"></div>
    <label>已生成变体卡</label>
    <div id="vr_list"></div>`;
}

function renderList(root) {
    const el = root.querySelector('#vr_list');
    el.innerHTML = variants().map((c, i) => {
        const rep = Object.entries(c.替换 || {}).map(([k, vv]) => `${k}:${vv}`).join(', ');
        return `<div>#${i + 1} ${c.atomName || c.sourceAtom}(${c.驱动器}) — ${rep} <button class="menu_button" data-del="${i}">🗑</button></div>`;
    }).join('') || '(空)';
    el.querySelectorAll('button[data-del]').forEach(b => b.addEventListener('click', () => {
        variants().splice(Number(b.dataset.del), 1);
        save(); renderList(root);
    }));
}

export function mount(root) {
    const st = m => { root.querySelector('#vr_out').textContent = m; };
    const modeSel = root.querySelector('#vr_mode');
    const syncBoxes = () => {
        root.querySelector('#vr_dicebox').style.display = modeSel.value === 'dice' ? '' : 'none';
        root.querySelector('#vr_userbox').style.display = modeSel.value === 'user' ? '' : 'none';
        root.querySelector('#vr_llmbox').style.display = modeSel.value === 'llm' ? '' : 'none';
        const pool = getPool();
        root.querySelector('#vr_uatom').innerHTML = pool.map((a, i) => `<option value="${i}">${a.name || i}</option>`).join('');
    };
    modeSel.addEventListener('change', syncBoxes);
    root.querySelector('#vr_go').addEventListener('click', () => {
        if (modeSel.value === 'dice') diceCard(root, st);
        else if (modeSel.value === 'user') userCard(root, st);
        else llmCard(root, st);
    });
    renderList(root);
    syncBoxes();
}

function diceCard(root, st) {
    const pool = getPool();
    if (!pool.length) { st('联合池为空, 先在B面板导入玩法原子'); return; }
    const scenes = getScenes();
    const used = usedList();
    const v = variants();
    const start = v.length;
    for (let t = 0; t < 12; t++) {
        const atom = pool[(start + t) % pool.length];
        const nAxes = 1 + Math.floor(Math.random() * 3);
        const axes = [...AXES, '场景'].sort(() => Math.random() - 0.5).slice(0, nAxes);
        const rep = {};
        for (const ax of axes) {
            const vals = ax === '场景' ? (scenes.length ? scenes : null) : POOLS[ax];
            if (!vals) continue;
            rep[ax] = vals[Math.floor(Math.random() * vals.length)];
        }
        if (!Object.keys(rep).length) continue;
        const key = `${atom.id || atom.name}|${JSON.stringify(rep)}`;
        if (used.includes(key)) continue;
        const card = { sourceAtom: atom.id || atom.name, atomName: atom.name, 驱动器: 'dice', 替换: rep, 锁定: AXES.filter(ax => !(ax in rep)), 场景参数: {}, created: Date.now() };
        v.push(card); used.push(key);
        save(); setStep('S6', 'done', `${v.length}张`);
        st(`已生成: ${atom.name} → ${Object.entries(rep).map(([k, vv]) => k + ':' + vv).join(', ')}`);
        renderList(root);
        return;
    }
    st('多次尝试均与已用组合重复, 请扩充玩法库或手动指定');
}

function userCard(root, st) {
    const pool = getPool();
    const i = Number(root.querySelector('#vr_uatom').value) || 0;
    const atom = pool[i];
    if (!atom) { st('联合池为空'); return; }
    const rep = {};
    root.querySelector('#vr_udesc').value.split('\n').forEach(line => {
        const p = line.split('=').map(s => s.trim());
        if (p[0] && p[1]) rep[p[0]] = p[1];
    });
    if (!Object.keys(rep).length) { st('请至少填写一行 维度=新值'); return; }
    const v = variants();
    v.push({ sourceAtom: atom.id || atom.name, atomName: atom.name, 驱动器: 'user', 替换: rep, 锁定: [], 场景参数: {}, created: Date.now() });
    usedList().push(`${atom.id || atom.name}|${JSON.stringify(rep)}`);
    save(); setStep('S6', 'done', `${v.length}张`);
    st('变体卡已生成'); renderList(root);
}

async function llmCard(root, st) {
    const pool = getPool();
    if (!pool.length) { st('联合池为空'); return; }
    st('LLM提案中…');
    const raw = await llm(`你是变体提案器。玩法原子库(联合池):
${pool.map(a => `${a.name}[${a.id || a.name}] 动作:${(a.six && a.six.动作) || ''} 姿态:${(a.six && a.six.姿态) || ''} 张力:${a.tension ?? ''}`).join('\n')}
已用组合(不得重复):
${usedList().join('\n') || '无'}
可用替换维度: ${[...AXES, '场景'].join('/')}
只输出JSON: {"sourceAtom":"<id或名>","atomName":"","替换":{"维度":"新值"},"锁定":["维度"],"场景参数":{}}
要求: 替换1~3个维度其余锁定; 与已用组合不同; 替换值符合"同类新意"(如坐→躺)`);
    const j = safeJSON(raw);
    if (!j || !j.替换) { st('提案解析失败, 重试'); return; }
    const v = variants();
    v.push({ sourceAtom: j.sourceAtom, atomName: j.atomName || j.sourceAtom, 驱动器: 'llm', 替换: j.替换, 锁定: j.锁定 || [], 场景参数: j.场景参数 || {}, created: Date.now() });
    usedList().push(`${card_source(j)}|${JSON.stringify(j.替换)}`);
    save(); setStep('S6', 'done', `${v.length}张`);
    st('LLM变体卡已生成'); renderList(root);
}
function card_source(j) { return j.sourceAtom || j.atomName || 'unknown'; }
