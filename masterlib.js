/* 📚 总库管理 — 跨小说原子累积（独立挂载, 不改任何子程序文件）
 * 数据: ext.masterPool = { atoms: [ 原子对象 + { on:启用, src:来源工程 } ] } （全局, 跨工程共享）
 * 三个动作:
 *   📤 汇入总库: 当前工程分库(s3_lexicon)的新原子按名称去重累积进总库（幂等; 不写 I2 任何数据）
 *   ✅ 应用到本工程: 所选来源(总库/本工程/其他工程分库)的启用原子写入当前工程候选池(s3_lexicon)
 *      → I2 方案/逐点 零改动生效
 *   ⬇ 备份总库: 下载总库JSON
 * 总库管理器: 简要列表(启用/名称/张力/来源) + 点击名称展开完整详情 + 来源/类别筛选 + 删除勾选
 * 零定时器零轮询零AI调用
 */
import { ext, project, save, download } from './core.js';

export const id = 'masterlib';
export const title = '📚 总库管理（跨小说原子累积）';

let R = null;
const $ = s => R.querySelector(s);

function atomsOf(store) {
    if (Array.isArray(store)) return store;
    if (store && Array.isArray(store.原子)) return store.原子;
    if (store && Array.isArray(store.atoms)) return store.atoms;
    if (store && Array.isArray(store.玩法原子)) return store.玩法原子;
    return [];
}
function keyOf(a) { return String((a && (a.名称 || a.name)) || '').trim(); }
function escHtml(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function escAttr(s) { return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function detailOf(a) {
    return Object.keys(a || {}).map(k => {
        const v = a[k];
        if (v === undefined || v === null) return `${k}: —`;
        return `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`;
    }).join('\n') || '（空条目）';
}

export function html() {
    return `
    <div class="ne-status">做什么: 把每本小说解析出的玩法原子累积进一本跨工程的"总库"，生成时按需取用。三个动作: 📤汇入（当前工程分库的新原子→总库，按名称去重，幂等）、✅应用（把所选来源的启用原子写进当前工程候选池——I2 零改动生效）、⬇备份。总库存全局设置，不随页面丢失。零AI调用。</div>
    <div class="ns-row">
        <span>候选池来源<select id="ml_src" class="text_pole"></select></span>
        <button id="ml_apply" class="menu_button" style="flex:0 0 170px">✅ 应用到本工程</button>
    </div>
    <div id="ml_srcstat" class="ne-status"></div>
    <div class="ne-buttons">
        <button id="ml_merge" class="menu_button">📤 汇入总库（当前分库的新原子）</button>
        <button id="ml_backup" class="menu_button">⬇ 备份总库</button>
    </div>
    <label>筛选（名称/类别/来源，包含即显示）</label>
    <input id="ml_filter" type="text" class="text_pole" placeholder="留空=显示全部">
    <div id="ml_list" class="ne-status" style="max-height:320px"></div>
    <div class="ne-buttons"><button id="ml_del" class="menu_button" style="flex:0 0 170px">🗑 删除勾选条目</button></div>
    <div id="ml_stat" class="ne-status">就绪</div>`;
}

export function mount(root) {
    R = root;
    ext.masterPool ??= { atoms: [] };
    buildSrc();
    $('#ml_apply').addEventListener('click', applySource);
    $('#ml_merge').addEventListener('click', mergeIntoMaster);
    $('#ml_backup').addEventListener('click', backupMaster);
    $('#ml_filter').addEventListener('input', renderList);
    $('#ml_del').addEventListener('click', deleteChecked);
    renderList();
    $('#ml_stat').textContent = '就绪';
}

/* ---- 候选池来源下拉 ---- */
function buildSrc() {
    const cur = project();
    const mp = ext.masterPool ??= { atoms: [] };
    const curN = atomsOf(cur.artifacts.s3_lexicon).length;
    let opts = `<option value="master">📚 总库（${mp.atoms.length}条）</option>`;
    opts += `<option value="self">本工程分库（${curN}条）</option>`;
    for (const nm of Object.keys(ext.projects)) {
        if (nm === ext.active) continue;
        const pp = ext.projects[nm];
        const n = atomsOf(pp && pp.artifacts && pp.artifacts.s3_lexicon).length;
        opts += `<option value="p:${escAttr(nm)}">分库·${escHtml(nm)}（${n}条）</option>`;
    }
    const sel = $('#ml_src');
    const prev = sel.value;
    sel.innerHTML = opts;
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev; else sel.value = 'master';
}

/* ---- ✅ 应用到本工程: 所选来源 → 当前工程候选池 ---- */
function applySource() {
    const v = $('#ml_src').value;
    const c = i2cfg();
    let atoms = [], label = '';
    if (v === 'master') { atoms = atomsOf(ext.masterPool).filter(a => a.on !== false); label = '总库(启用)'; }
    else if (v === 'self') { atoms = atomsOf(c.s3_lexicon); label = '本工程分库'; }
    else { const nm = v.slice(2); const pp = ext.projects[nm]; atoms = atomsOf(pp && pp.artifacts && pp.artifacts.s3_lexicon); label = `分库·${nm}`; }
    if (!atoms.length) { $('#ml_stat').textContent = `❌ 所选来源「${label}」为空`; return; }
    const cur = atomsOf(c.s3_lexicon);
    if (cur.length && !confirm(`将把当前工程候选池(${cur.length}条)替换为「${label}」(${atoms.length}条), 继续? (可先⬇备份)`)) return;
    c.s3_lexicon = JSON.parse(JSON.stringify(atoms));
    save();
    $('#ml_srcstat').textContent = `✅ 候选池已切换为「${label}」（${atoms.length}条）——I2 方案/逐点生成立即使用新池`;
}

/* ---- 📤 汇入总库: 当前分库的新原子 → 总库（幂等） ---- */
function mergeIntoMaster() {
    const p = project();
    const src = atomsOf(p.artifacts.s3_lexicon);
    if (!src.length) { $('#ml_stat').textContent = '❌ 当前工程分库为空——先完成 A·解析 并在 B 导入玩法库'; return; }
    const mp = ext.masterPool ??= { atoms: [] };
    const have = new Set(mp.atoms.map(keyOf));
    let add = 0, dup = 0;
    for (const a of src) {
        const kk = keyOf(a);
        if (!kk) { dup++; continue; }
        if (have.has(kk)) { dup++; continue; }
        mp.atoms.push({ ...a, on: true, src: p.meta.name });
        have.add(kk); add++;
    }
    save(); renderList(); buildSrc();
    $('#ml_stat').textContent = `✅ 汇入完成: 分库${src.length}条｜新增${add}条｜重复跳过${dup}条｜总库现有${mp.atoms.length}条`;
}

function backupMaster() {
    download(`总库_玩法原子_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(ext.masterPool, null, 4), 'application/json');
    $('#ml_stat').textContent = '✅ 总库已备份下载';
}

/* ---- 总库列表（简要行+点击展开详情+筛选） ---- */
function renderList() {
    const mp = ext.masterPool ??= { atoms: [] };
    const fl = String($('#ml_filter').value || '').trim();
    const rows = mp.atoms.map((a, i) => ({ a, i })).filter(({ a }) => {
        if (!fl) return true;
        return `${keyOf(a)}｜${a.类别 || ''}｜${a.src || ''}｜${a.张力 ?? ''}`.includes(fl);
    });
    const list = $('#ml_list');
    list.innerHTML = rows.length ? rows.map(({ a, i }) => `
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:4px 6px;margin:3px 0">
            <div class="ns-row" style="align-items:center">
                <input type="checkbox" data-on="${i}" ${a.on !== false ? 'checked' : ''} title="启用=参与候选池">
                <span data-info="${i}" style="cursor:pointer;flex:1">${escHtml(keyOf(a) || '(未命名)')}｜${escHtml(String(a.类别 || ''))}｜张力:${escHtml(String(a.张力 ?? ''))}${a.src ? '｜来自:' + escHtml(a.src) : ''}</span>
                <input type="checkbox" data-del="${i}" title="勾选待删除" style="flex:0 0 20px">
            </div>
            <div data-det="${i}" style="display:none;white-space:pre-wrap;font-size:12px;opacity:.9;margin:4px 0">${escHtml(detailOf(a))}</div>
        </div>`).join('') : '（无匹配条目）';
    list.querySelectorAll('input[data-on]').forEach(cb => cb.addEventListener('change', () => {
        const a = (ext.masterPool.atoms || [])[Number(cb.dataset.on)];
        if (a) { a.on = cb.checked; save(); }
    }));
    list.querySelectorAll('span[data-info]').forEach(sp => sp.addEventListener('click', () => {
        const det = list.querySelector(`[data-det="${sp.dataset.info}"]`);
        if (det) det.style.display = det.style.display === 'none' ? '' : 'none';
    }));
}

function deleteChecked() {
    const mp = ext.masterPool ??= { atoms: [] };
    const dels = Array.from(R.querySelectorAll('input[data-del]:checked')).map(cb => Number(cb.dataset.del)).sort((x, y) => y - x);
    if (!dels.length) { $('#ml_stat').textContent = '（没有勾选待删除的条目）'; return; }
    if (!confirm(`确认删除勾选的 ${dels.length} 条总库条目? (可先⬇备份)`)) return;
    for (const i of dels) mp.atoms.splice(i, 1);
    save(); renderList(); buildSrc();
    $('#ml_stat').textContent = `🗑 已删除 ${dels.length} 条`;
}
