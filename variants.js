import { project, setStep, save, bus, llm, safeJSON, REFUSAL } from './core.js';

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

/* ===== 🧬 原子变体实验室 ===== */
const VACTS = ['口交', '手交', '足交', '乳交', '指奸', '后入', '骑乘', '腿交', '肛交', '道具', '边缘控制', '双穴同用'];
const IV = { '轻': [1, 4], '中': [3, 7], '重': [5, 10] };
const autoLv = a => a.intensity || ((a.tension || 0) >= 7 ? '重' : (a.tension || 0) >= 4 ? '中' : '轻');
function atomVariants() { const p = project(); p.artifacts.s3_variant_atoms ??= []; return p.artifacts.s3_variant_atoms; }
function allAtoms() {
    const seen = new Set(); const out = [];
    for (const a of [...getPool(), ...atomVariants()]) {
        const k = a.id || a.name;
        if (k && seen.has(k)) continue;
        if (k) seen.add(k); out.push(a);
    }
    return out;
}
let MROOT = null, mountSync = null;
window.VLabGate = (atom, chapterT) => {
    const [lo, hi] = IV[autoLv(atom)] || [1, 10]; const t = chapterT || 5;
    return (t < lo || t > hi) ? { ok: false, msg: `⚠张力不匹配：章${t} vs ${autoLv(atom)}档(${lo}~${hi})` } : { ok: true };
};

/* ===== 池子合并拦截：所有经 bus 取联合池的模块自动看到 🧬 原子 ===== */
(function patchBus() {
    if (bus.__vlPatched) return;
    bus.__vlPatched = true;
    const _emit = bus.emit;
    bus.emit = function (ev, data) {
        if (ev === 'lexicon:pool' && data && typeof data.set === 'function' && !data.__vl) {
            const orig = data.set;
            data.__vl = true;
            data.set = (v) => {
                orig(v);
                try {
                    const extra = atomVariants();
                    if (extra.length) orig([...(v || []), ...extra]);
                } catch (e) { console.error('[VLab]', e); }
            };
        }
        return _emit.apply(this, arguments);
    };
})();

function variants() { const p = project(); p.artifacts.s6_variants ??= []; return p.artifacts.s6_variants; }
function usedList() { const p = project(); p.artifacts.used ??= []; return p.artifacts.used; }
function getPool() { let out = []; bus.emit('lexicon:pool', { set: v => { out = v || []; } }); return out; }
function getScenes() { let out = []; bus.emit('extract:ir', { set: v => { out = (v && v.L3) || []; } }); return out.map(s => s.name); }
function getChars() {
    let out = [];
    bus.emit('extract:ir', { set: v => {
        const IR = v || {};
        if (Array.isArray(IR.L5)) out = IR.L5;          // 角色(正确层)
        else if (Array.isArray(IR.L2)) out = IR.L2;     // 兼容旧结构
        else out = [];
    } }); return out;
}

export function html() {
    return `
    <details class="vl-box">
        <summary>🧬 原子变体实验室（点开填写：换核心动作，保留心理曲线）</summary>
        <label>基底原子</label>
        <select id="vl_base"></select>
        <label>新核心动作（可多选）</label>
        <div>${VACTS.map(a => `<span class="vchip" data-act="${a}">${a}</span>`).join('')}</div>
        <input type="text" id="vl_custom" placeholder="自定义动作，逗号分隔">
        <label>强度档位</label>
        <select id="vl_lv"><option>轻</option><option selected>中</option><option>重</option></select>
        <label>数量</label>
        <select id="vl_n"><option>1</option><option selected>2</option><option>3</option></select>
        <label>场景约束（留空=沿用基底情境）</label>
        <input type="text" id="vl_scene" placeholder="例：轿车内·夜间">
        <label>自由引导备注</label>
        <textarea id="vl_note" class="text_pole textarea_compact" rows="2" placeholder="例：更温柔一点 / 保留那句羞耻感"></textarea>
        <div class="ne-buttons"><button id="vl_go" class="menu_button">✨ 生成变体原子</button></div>
    </details>
    <div id="vl_out" class="ne-status">（生成状态与预览会显示在这条线下方）</div>
    <div id="vl_prev"></div>
    <label>已入库变体原子</label>
    <div id="vl_atoms"></div>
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

function renderVAtoms(root) {
    const el = root.querySelector('#vl_atoms'); if (!el) return;
    el.innerHTML = atomVariants().map((a, i) =>
        `<div class="vl-row">🧬 ${a.name} <span class="vbadge">${autoLv(a)}</span> 张力${a.tension == null ? '?' : a.tension} ← 基底:${a.variantOf || '?'} <button class="menu_button" data-vdel="${i}">🗑</button></div>`
    ).join('') || '(空)';
    el.querySelectorAll('button[data-vdel]').forEach(b => b.addEventListener('click', () => {
        atomVariants().splice(Number(b.dataset.vdel), 1);
        save(); renderVAtoms(root);
    }));
}

export function mount(root) {
    MROOT = root;
    const st = m => { root.querySelector('#vr_out').textContent = m; };
    const modeSel = root.querySelector('#vr_mode');
    const syncBoxes = () => {
        root.querySelector('#vr_dicebox').style.display = modeSel.value === 'dice' ? '' : 'none';
        root.querySelector('#vr_userbox').style.display = modeSel.value === 'user' ? '' : 'none';
        root.querySelector('#vr_llmbox').style.display = modeSel.value === 'llm' ? '' : 'none';
        const opt = a => `<option value="${a.id || a.name}">${a.name || a.id}${a.src === '变体' ? ' 🧬' : ''} [${autoLv(a)}]</option>`;
        root.querySelector('#vr_uatom').innerHTML = allAtoms().map(opt).join('');
        root.querySelector('#vl_base').innerHTML = allAtoms().map(opt).join('');
    };
    mountSync = syncBoxes;
    modeSel.addEventListener('change', syncBoxes);
    root.querySelector('#vr_go').addEventListener('click', () => {
        if (modeSel.value === 'dice') diceCard(root, st);
        else if (modeSel.value === 'user') userCard(root, st);
        else llmCard(root, st);
    });
    root.querySelectorAll('.vchip').forEach(ch => ch.addEventListener('click', () => ch.classList.toggle('on')));
    root.querySelector('#vl_go').addEventListener('click', () => genAtomVariants(root));
    renderList(root); renderVAtoms(root); syncBoxes();
}

function buildAtomPrompt(base, acts, lv, n, chars, scene, note) {
    const cj = chars.map(c => `- ${c.name}：口吻=${c.speech || ''}；例句=${String(c.quote || '').slice(0, 60)}`).join('\n') || '（无，台词写中性叙述）';
    return `你是情色小说的玩法原子设计师。基于【基底原子】设计${n}个变体原子。
核心新动作：${acts}；强度档位：${lv}（张力参考：轻≤3、中4-6、重≥7，据此重估tension数值）。

【不变量——违反任何一条即作废】
1. 心理演进曲线不变：基底中"抗拒→动摇→失控（或实际走向）"的幅度与节奏逐段保留，只换身体载体。
2. 主动方/承受方身份与权力动态完全不变：谁引导、谁承受、如何翻转，逐条保持。
3. 台词与独白口吻严格符合【角色风格】；无角色信息时用中性叙述。
4. 所有动作在【场景约束】内物理可行。
5. 结束状态的关系走向与基底一致（更亲密/更疏离/埋下张力，不改性质）。

【变量——必须全部重新设计】
a. 引入触发：设计一个从基底当前情绪自然滑入新动作的临界时刻（台词/眼神/位置变化），写在动作维度的开头。
b. 动作/姿态/位置/衣物状态/接触面等身体维度全部按"${acts}"的真实身体逻辑重写，禁止套用基底描写。
c. 每个变体≥2个基底中不存在的具体感官细节（气味/触感/声音/温度），禁用基底已出现的感官词汇。
d. ${n > 1 ? '各变体节奏与视角必须差异化，不得雷同。' : '细节要具体，禁模板句。'}

【基底原子】
${JSON.stringify(base, null, 1)}

【角色风格】
${cj}

【场景约束】
${scene || '沿用基底原子情境，不新增地点道具'}

【用户备注】
${note || '无'}

【输出】只输出JSON数组，无任何解释。每个元素与基底原子字段完全同构（键名照抄基底，six各维度键名不变），另加三个字段："intensity":"${lv}"、"variantOf":"${base.id || base.name}"、tags=基底tags加"${acts}变体"。`;
}

async function genAtomVariants(root) {
  try {
    const stv = m => { const el = root.querySelector('#vl_out'); if (el) el.textContent = m; else alert('[VLab] ' + m); };
    const prev = root.querySelector('#vl_prev');
    const box = root.querySelector('.vl-box'); if (box) box.open = true;
    const pool = allAtoms();
    if (!pool.length) { stv('⚠ 联合池为空——先到 B·玩法库 点"从解析结果导入"，或先完成 A·解析'); return; }
    const base = pool.find(a => (a.id || a.name) === root.querySelector('#vl_base').value) || pool[0];
    const selActs = [...root.querySelectorAll('.vchip.on')].map(c => c.dataset.act);
    const custom = root.querySelector('#vl_custom').value.trim();
    const acts = [...selActs, ...(custom ? custom.split(/[,，、]\s*/) : [])].filter(Boolean).join('、') || '口交';
    const lv = root.querySelector('#vl_lv').value, n = +root.querySelector('#vl_n').value;
    const scene = root.querySelector('#vl_scene').value.trim(), note = root.querySelector('#vl_note').value.trim();
    const baseName = base.name || '';
    const chars = getChars().filter(c => baseName.includes(c.name) || (base.tags || []).some(t => String(t).includes(c.name)));

    const btn = root.querySelector('#vl_go');
    btn.disabled = true; btn.textContent = '生成中…'; stv('LLM再生成中…');
    if (prev) prev.innerHTML = '';
    let raw = '', err = '';
    for (let i = 0; i < 2; i++) {
      try {
        raw = await llm(buildAtomPrompt(base, acts, lv, n, chars, scene, note), { label: '🧬变体' });
        const j = safeJSON(raw);
        const arr = Array.isArray(j) ? j : (j ? [j] : []);
        if (!arr.length) throw new Error('未解析到数组');
        return showVPreview(root, base, arr, acts);
      } catch (e) {
        err = e.message;
        if (REFUSAL.test(raw)) { err = '模型政策级拒绝：' + String(raw).slice(0, 120); break; }
      }
    }
    btn.disabled = false; btn.textContent = '✨ 生成变体原子';
    stv('生成失败：' + err + '\n——原始返回前300字——\n' + String(raw).slice(0, 300));
  } catch (e) {
    alert('[VLab] 点击处理出错: ' + e.message + '\n（把F12控制台的红字截图发我）');
    console.error('[VLab]', e);
  }
}

function showVPreview(root, base, arr, acts) {
    const stv = m => { root.querySelector('#vl_out').textContent = m; };
    const btn = root.querySelector('#vl_go');
    btn.disabled = false; btn.textContent = '✨ 生成变体原子';
    const prev = root.querySelector('#vl_prev');
    prev.innerHTML = '<label>预览（勾选后入库）</label>' + arr.map((v, i) =>
        `<div class="vl-row"><label><input type="checkbox" class="v-keep" data-i="${i}" checked> <b>${String(v.name || '变体' + (i + 1)).slice(0, 30)}</b> <span class="vbadge">${v.intensity || autoLv(v)}</span> 张力${v.tension == null ? '?' : v.tension}</label></div>`
    ).join('') + '<div class="ne-buttons"><button id="vl_commit" class="menu_button">入库所选</button></div>';
    stv(`已生成 ${arr.length} 个候选，勾选后点入库`);
    prev.querySelector('#vl_commit').addEventListener('click', () => {
        let cnt = 0;
        prev.querySelectorAll('.v-keep').forEach(k => {
            if (!k.checked) return;
            const v = arr[+k.dataset.i];
            v.id = 'v' + Date.now() + Math.random().toString(36).slice(2, 6);
            v.variantOf = base.id || base.name; v.series = base.series || base.id || base.name;
            v.src = '变体'; v.intensity = v.intensity || autoLv(v);
            if (v.tension == null) v.tension = { '轻': 3, '中': 5, '重': 7 }[v.intensity];
            if (!Array.isArray(v.tags)) v.tags = [];
            if (!v.tags.some(t => String(t).includes('变体'))) v.tags.push(acts + '变体');
            atomVariants().push(v); cnt++;
        });
        save(); renderVAtoms(root); mountSync && mountSync();
        prev.innerHTML = ''; stv(`✅ 已入库 ${cnt} 个变体原子（骰子/用户/LLM模式与素材包链路已可用）`);
    });
}

function diceCard(root, st) {
    const pool = allAtoms();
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
    const pool = allAtoms();
    const val = root.querySelector('#vr_uatom').value;
    const atom = pool.find(a => (a.id || a.name) === val) || pool[0];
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
    const pool = allAtoms();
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
