/* 📚 总库管理 — 跨小说玩法原子累积（挂载式, 不改任何子程序文件）
 * v3.3 自诊断版: 所有按钮点击/初始化的错误都会直接显示在状态行（不再静默失败）
 * 数据: ext.masterPool = [ { ...原子字段(原样搬运), on:true, src:'来源工程' } ]（全局, 跨工程共享）
 * 部件:
 *   总库管理器(本抽屉): 简要列表/点开详情/启停/删除/来源与类别筛选/⬇备份
 *   汇入总库: 一键把当前工程分库的新原子按名称去重累积进总库
 *     入口两处: B·玩法库面板内嵌快捷钮 + 本抽屉按钮（幂等, 重复点不会越积越多）
 *   候选池来源: 总库 / 本工程 / 其他工程分库 → ✅应用到本工程 → I2 方案与逐点零改动生效
 *     应用前自动把原池备份到 artifacts.s3_lexicon_prev; 覆盖前弹确认
 * 对子程序接触面 = 读写 s3_lexicon（数据字段, 已申报）+ B 面板插入一个快捷钮; 其余零改动
 * 零 AI 调用 / 零定时器 / 零轮询
 */
import { ext, project, save, download } from './core.js';

export const id = 'masterlib';
export const title = '📚 总库管理（跨小说原子累积·自诊断版）';

let ui = null;
let pending = null;   // 文件预览待合并的原子

const setStat = m => { if (ui && ui.stat) ui.stat.textContent = m; };

const atomName = (a, i) => {
    if (!a) return '';
    for (const k of ['名称', 'name', '名字', 'title']) { const v = String(a[k] || '').trim(); if (v) return v; }
    for (const k of Object.keys(a)) { const v = a[k]; if (typeof v === 'string' && v.trim() && v.length <= 40) return v.trim(); }
    return i != null ? `未命名${i + 1}` : '未命名';
};
const atomCat = a => String(a && (a.类别 || a.category) || '').trim() || '未分类';
const escHtml = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = s => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function html() {
    return `
    <div class="ne-status">做什么: 把多本小说的玩法原子累积成一个总库。三个动作: 📤汇入（当前工程分库的新原子→总库，按名称去重）、✅应用（把所选来源的启用原子写进当前工程候选池——I2 零改动生效）、⬇备份。总库存全局设置，不随页面丢失。零AI调用。【自诊断版：任何错误都会直接显示在下面状态行】</div>
    <div class="ns-row">
        <span>来源筛选<select data-mb="fsrc" class="text_pole"></select></span>
        <span>类别筛选<select data-mb="fcat" class="text_pole"></select></span>
        <button data-mb="backup" class="menu_button" style="flex:0 0 130px">⬇ 备份总库</button>
        <button data-mb="merge" class="menu_button" style="flex:0 0 210px">📤 汇入总库（当前分库）</button>
    </div>
    <div data-mb="list" class="ne-status" style="max-height:280px"></div>
    <label>候选池来源（应用到当前工程 → I2 生成自动使用）</label>
    <div class="ns-row">
        <span><select data-mb="srcsel" class="text_pole"></select></span>
        <button data-mb="apply" class="menu_button" style="flex:0 0 170px">✅ 应用到本工程</button>
    </div>
    <div data-mb="stat" class="ne-status">就绪（自诊断版：任何错误都会显示在这里）</div>`;
}

export function mount(root) {
    ext.masterPool ??= { atoms: [] };
    ui = { root, stat: root.querySelector('[data-mb="stat"]'), list: root.querySelector('[data-mb="list"]'), fsrc: root.querySelector('[data-mb="fsrc"]'), fcat: root.querySelector('[data-mb="fcat"]'), srcsel: root.querySelector('[data-mb="srcsel"]') };
    const bind = (sel, fn, name, ev = 'click') => {
        const el = root.querySelector(sel);
        if (!el) { setStat(`⚠ 找不到 ${sel}（${name}）`); return; }
        el.addEventListener(ev, ev2 => {
            try { fn(ev2); } catch (e) { setStat(`❌ ${name}执行出错: ${e && e.message ? e.message : e}`); }
        });
    };
    bind('[data-mb="backup"]', backupMaster, '备份总库');
    bind('[data-mb="merge"]', mergeIntoMaster, '汇入总库');
    bind('[data-mb="apply"]', applySource, '应用来源');
    bind('[data-mb="fsrc"]', () => renderList(), '来源筛选', 'change');
    bind('[data-mb="fcat"]', () => renderList(), '类别筛选', 'change');
    try { buildSrcSel(); renderList(); }
    catch (e) { setStat(`❌ 初始化失败: ${e && e.message ? e.message : e}`); }
    setStat('就绪（自诊断版：任何错误都会显示在这里）');
}

/* ---- 文件导入（可选——也可手动建条目） ---- */
async function onFile(f) {
    try {
        const d = JSON.parse(await f.text());
        let arr = null;
        if (d && d.meta && d.artifacts) arr = d.artifacts.s3_lexicon;
        else if (Array.isArray(d)) arr = d;
        if (!Array.isArray(arr)) throw new Error('文件里没找到玩法原子数组');
        pending = arr;
        const names = new Set((ext.masterPool || []).map(a => keyOf(a)));
        let dup = 0;
        arr.forEach(a => { if (names.has(keyOf(a))) dup++; });
        setStat(`已识别 ${arr.length} 条｜其中与总库重复 ${dup} 条——点「✅ 合并进总库」完成`);
    } catch (e) { setStat(`❌ 文件读取失败: ${e && e.message ? e.message : e}`); }
}

/* ---- ✅ 合并进总库（幂等：同名跳过，不改动现有条目） ---- */
function mergeIn() {
    const src = pending;
    if (!src) { setStat('❌ 请先选择文件'); return; }
    const pool = ext.masterPool ??= [];
    const have = new Set(pool.map(keyOf));
    let added = 0, dup = 0;
    src.forEach(a => {
        const k = keyOf(a);
        if (have.has(k)) { dup++; return; }
        pool.push({ ...a, on: a.on !== false, from: a.from || '' });
        have.add(k); added++;
    });
    save();
    setStat(`✅ 合并完成: 新增${added}条｜重复跳过${dup}条｜总库现有${pool.length}条`);
}
