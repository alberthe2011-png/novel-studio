/* 📚 总库管理 — 跨小说玩法原子累积（挂载式, 不改任何子程序文件）
 * 数据: ext.masterPool = [ { ...原子字段(原样搬运), on:true, src:'来源工程' } ]（全局, 跨工程共享）
 * 动作:
 *   🔍 识别分库结构: 转储当前 s3_lexicon 的形状（读不到原子时的诊断）
 *   📤 汇入总库: 深度采集——递归读取当前工程数据的真实结构, 收集所有原子
 *      （多库/联合池/扁平/包装 通吃）→ 按名称去重累积进总库（幂等; 不写 I2 任何数据）
 *   ✅ 应用到本工程: 把总库启用原子写进当前工程候选池(s3_lexicon)——尽量保持 B 面板认识的容器形状
 *      → I2 方案/逐点 零改动生效
 *   ⬇ 备份总库: 下载总库JSON
 * 总库管理器: 简要列表(启用/名称/张力/来源) + 点击展开完整详情 + 来源/类别筛选 + 删除勾选
 * 零 AI 调用 / 零定时器 / 零轮询
 * 【v3.2】汇入改为深度采集(递归收集原子样对象; 多库/联合池/扁平/包装通吃;
 *         库容器不误收); 应用写回尽量保持原容器形状; 新增 🔍识别;
 *         修复: 未定义标识符扫描已过
 */
import { ext, project, save, download } from './core.js';

export const id = 'masterlib';
export const title = '📚 总库管理（跨小说原子累积）';

let R = null;
let ui = null;
const $ = s => R.querySelector(s);

const STRONG = ['tension', '张力', 'tags', '高潮', 'endState', 'startState', '失败态', '动作', '部位', '场景'];
const CONTAINER_ARR = ['原子', 'atoms', '库', 'libs'];

const keyOf = a => String((a && (a.名称 || a.name)) || '').trim();
const atomCat = a => String(a && (a.类别 || a.category) || '').trim() || '未分类';
const atomName = (a, i) => { const n = keyOf(a) || String(a && (a.名字 || a.title || a.标题) || '').trim(); return n || (i != null ? `未命名${i + 1}` : ''); };
const escHtml = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const isLibContainer = v => CONTAINER_ARR.some(k => v && Array.isArray(v[k]));
const isAtomLike = v => STRONG.some(k => v && k in v);

/* 【v3.2核心】深度采集: 递归走任意结构, 收集所有"原子样"对象; 库容器不误收 */
function harvest(node, out, seen) {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach(x => harvest(x, out, seen)); return; }
    if (!isLibContainer(node) && isAtomLike(node)) out.push(node);
    Object.keys(node).forEach(k => harvest(node[k], out, seen));
}

function atomsFrom(node) { const out = []; harvest(node, out, new Set()); return out; }

function shapeOf(v, d) {
    if (d > 2) return '…';
    if (Array.isArray(v)) return `数组[${v.length}]{ ${v.slice(0, 2).map(x => shapeOf(x, d + 1)).join(' ｜ ')} }`;
    if (v && typeof v === 'object') return `对象{ ${Object.keys(v).slice(0, 8).map(k => `${k}:${shapeOf(v[k], d + 1)}`).join('，')} }`;
    return String(v).slice(0, 24);
}

export function html() {
    return `
    <div class="ne-status">做什么: 把每本小说解析出的玩法原子累积进一本跨工程的"总库"，生成时按需取用。四个动作: 🔍识别（诊断当前分库结构）、📤汇入（深度采集当前工程数据里的全部原子→按名称去重累积）、✅应用（把总库启用原子写进当前工程候选池——I2 零改动生效）、⬇备份。零AI调用。</div>
    <div class="ns-row">
        <span>候选池来源<select id="ml_src" class="text_pole"></select></span>
        <button id="ml_apply" class="menu_button" style="flex:0 0 170px">✅ 应用到本工程</button>
    </div>
    <div id="ml_srcstat" class="ne-status"></div>
    <div class="ne-buttons">
        <button id="ml_diag" class="menu_button" style="flex:0 0 160px">🔍 识别分库结构</button>
        <button id="ml_merge" class="menu_button">📤 汇入总库（深度采集）</button>
        <button id="ml_backup" class="menu_button" style="flex:0 0 130px">⬇ 备份总库</button>
    </div>
    <label>筛选（名称/类别/来源，包含即显示）</label>
    <input id="ml_filter" type="text" class="text_pole" placeholder="留空=显示全部">
    <div id="ml_list" class="ne-status" style="max-height:320px"></div>
    <div class="ne-buttons"><button id="ml_del" class="menu_button" style="flex:0 0 170px">🗑 删除勾选条目</button></div>
    <div id="ml_stat" class="ne-status">就绪</div>`;
}

export function mount(root) {
    R = root;
    ext.masterPool ??= [];
    ui = { stat: $('#ml_stat'), list: $('#ml_list'), filter: $('#ml_filter'), srcsel: $('#ml_src') };
    $('#ml_apply').addEventListener('click', applySource);
    $('#ml_diag').addEventListener('click', runDiagnose);
    $('#ml_merge').addEventListener('click', mergeIntoMaster);
    $('#ml_backup').addEventListener('click', backupMaster);
    ui.filter.addEventListener('input', renderList);
    $('#ml_del').addEventListener('click', deleteChecked);
    renderList();
    setStat('就绪');
}

/* ---- 🔍 识别分库结构（诊断） ---- */
function runDiagnose() {
    const c = i2cfg();
    setStat('🔍 当前分库结构: ' + shapeOf(c.s3_lexicon, 0).slice(0, 300));
}

/* ---- 📤 汇入总库: 深度采集（任意结构通吃） ---- */
function mergeIntoMaster() {
    const p = project();
    const src = atomsFrom(p.artifacts.s3_lexicon);
    if (!src.length) { setStat('❌ 深度采集未找到原子——点 🔍识别分库结构 把结果发我'); runDiagnose(); return; }
    const mp = ext.masterPool ??= [];
    const have = new Set(mp.atoms.map(atomName));
    let added = 0, skipped = 0;
    src.forEach((a, i) => {
        const nm = atomName(a, i);
        if (nm && have.has(nm)) { skipped++; return; }
        mp.atoms.push({ ...a, on: a.on !== false, from: p.meta.name });
        have.add(nm); added++;
    });
    save(); renderList();
    setStat(`✅ 深度采集完成: 捕获${src.length}条｜新增${added}条｜重复跳过${skipped}条｜总库现有${mp.atoms.length}条`);
}

/* ---- ✅ 应用到本工程（写回尽量保持原容器形状） ---- */
function applySource() {
    const key = ui.srcsel.value;
    const c = i2cfg();
    let atoms = [], label = '';
    if (key === 'master') { atoms = (ext.masterPool || []).filter(a => a.on !== false); label = '总库(启用)'; }
    else if (key === 'self') { atoms = atomsOf(c.s3_lexicon); label = '本工程(当前池)'; }
    else { const nm = key.slice(2); const pj = ext.projects[nm]; atoms = atomsOf(pj && pj.artifacts && pj.artifacts.s3_lexicon); label = `分库·${nm}`; }
    if (!atoms.length) { setStat(`❌ 所选来源「${label}」为空`); return; }
    const cur = atomsFrom(c.s3_lexicon);
    if (cur.length && !confirm(`将把当前候选池(${cur.length}条)替换为「${label}」(${atoms.length}条), 继续?`)) return;
    const s3 = c.s3_lexicon;
    let wrote = false;
    if (s3 && typeof s3 === 'object' && !Array.isArray(s3)) wrote = insertAsLib(s3, atoms);
    if (!wrote) c.s3_lexicon = atoms.map(a => ({ ...a }));
    save();
    setStat(`✅ 候选池已应用「${label}」（${atoms.length}条）${wrote ? '' : '（扁平写入——B面板若显示异常, 从IR重新导入原始原子即可恢复）'}`);
    renderList();
}

function insertAsLib(node, atoms) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return false;
    for (const k of Object.keys(node)) {
        const arr = node[k];
        if (Array.isArray(arr) && arr.length && arr.every(x => x && typeof x === 'object' && isLibContainer(x))) {
            node[k] = [{ 名称: '总库', 计入: true, 原子: atoms.map(a => ({ ...a })) }];
            return true;
        }
        for (const x of arr) if (insertAsLib(x, atoms)) return true;
    }
    return false;
}

/* ---- 总库列表（简要行+点击展开详情+筛选） ---- */
function renderList() {
    if (!ui) return;
    const pool = ext.masterPool || [];
    const srcs = [...new Set(pool.map(a => a.from || '—'))];
    const cats = [...new Set(pool.map(a => atomCat(a)))];
    const keepSel = (sel, list, val) => { const c = sel.value; sel.innerHTML = `<option value="">全部</option>` + list.map(x => `<option value="${escAttr(x)}">${escHtml(x)}</option>`).join(''); if (list.includes(c)) sel.value = c; };
    keepSel(ui.fsrc, srcs, ui.fsrc.value);
    keepSel(ui.fcat, cats, ui.fcat.value);
    const fs = ui.fsrc.value, fc = ui.fcat.value;
    ui.list.innerHTML = pool.map((a, i) => ({ a, i })).filter(({ a }) =>
        (!fs || (a.from || '—') === fs) && (!fc || atomCat(a) === fc)
    ).map(({ a, i }) => `
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:4px;margin:3px 0">
            <div class="ns-row" style="align-items:center">
                <input type="checkbox" data-on="${i}" ${a.on !== false ? 'checked' : ''} title="启用=参与候选池">
                <span data-det="${i}" style="cursor:pointer;flex:1">${escHtml(keyOf(a) || '(未命名)')}｜${escHtml(String(a.类别 || ''))}｜张力:${escHtml(String(a.张力 ?? ''))}｜${escHtml(a.src || '')}</span>
                <input type="checkbox" data-del="${i}" title="勾选待删除" style="flex:0 0 20px">
            </div>
            <div data-det="${i}" style="display:none;white-space:pre-wrap;font-size:12px;opacity:.9;margin:4px 0">${escHtml(detailOf(a))}</div>
        </div>`).join('') || '（无匹配条目）';
    ui.list.querySelectorAll('input[data-on]').forEach(cb => cb.addEventListener('change', () => {
        const a = (ext.masterPool || [])[Number(cb.dataset.on)];
        if (a) { a.on = cb.checked; save(); }
    }));
    ui.list.querySelectorAll('span[data-det]').forEach(sp => sp.addEventListener('click', () => {
        const det = ui.list.querySelector(`[data-det="${sp.dataset.det}"]`);
        if (det) det.style.display = det.style.display === 'none' ? '' : 'none';
    }));
}

function deleteChecked() {
    const mp = ext.masterPool ??= { atoms: [] };
    const dels = Array.from(R.querySelectorAll('input[data-del]:checked')).map(cb => Number(cb.dataset.del)).sort((x, y) => y - x);
    if (!dels.length) { ui.stat.textContent = '（没有勾选待删除的条目）'; return; }
    if (!confirm(`确认删除勾选的 ${dels.length} 条总库条目? (可先⬇备份)`)) return;
    for (const i of dels) mp.atoms.splice(i, 1);
    save(); renderList();
    ui.stat.textContent = `🗑 已删除 ${dels.length} 条`;
}
