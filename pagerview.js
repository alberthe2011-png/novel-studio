/* 输出分页 · 统一外壳 —— 单向: 拉取模块输出 → 本地编辑/阅读/下载; 永不写回任何模块与工程数据
 * 目标清单一行一个(可扩充); 原框隐藏(模块照旧写入=原始输出); 就地显示"分页可编辑外壳"
 * ⟳ 拉取模块最新(覆盖外壳, 有编辑先确认); 原始视图=只读对照; 复制/下载=外壳编辑版
 * 【#42】每次装载页内容后强制滚动/光标归顶
 * 【本批】翻页钮移到左侧并加大, 页码缩小右移; 操作钮放第二行; 隐藏 I2 拼装区被替代的复制/下载
 */
import { ext, project, save, download } from './core.js';

export const id = 'pagerview';
export const title = '输出分页（全局每页字数）';

ext.pagerview ??= { size: 2000 };

const TARGETS = [
    { sel: '#i2_out', label: 'I2拼装稿' },
    { sel: '#i3_out', label: 'I3成稿' },
    { sel: '#i4_out', label: 'I4成稿' },
    { sel: '#ij_out', label: 'I注入正文' },
    { sel: '#dd_out', label: 'I2去重稿' }
];

const states = new Map();
const SENT = '。！？…';

export function html() {
    return `
    <div class="ne-status">做什么: 统一接管下列输出框——原框隐藏(模块照旧写入=原始输出), 就地显示"分页可编辑外壳"。单向: 外壳内的编辑只存在本面板(复制/下载输出编辑版), 不写回任何模块与工程数据; 模块重新生成/切换视图后, 点该外壳的 ⟳ 拉取最新(外壳有修改会先确认)。折叠对应抽屉=外壳休眠(零开销)。每次装载新页内容都会自动回到页首。翻页钮在左侧(加大), 页码在其右侧(缩小), 操作钮在第二行。I2 拼装区的复制/下载已隐藏(由本外壳的复制/下载替代)。</div>
    <div class="ns-row">
        <span>每页字数
            <select id="pv_size" class="text_pole">
                <option value="1000">1000</option>
                <option value="2000">2000</option>
                <option value="3000">3000</option>
                <option value="5000">5000</option>
            </select>
        </span>
        <button id="pv_rebuild" class="menu_button" style="flex:0 0 140px">🔧 重建外壳</button>
    </div>
    <div id="pv_list" class="ne-status"></div>`;
}

export function mount(root) {
    const css = document.createElement('style');
    css.textContent = `
      .pv-nav{font-size:16px !important;padding:8px 20px !important;min-width:70px}
      .pv-page{font-size:11px !important;opacity:.75;white-space:nowrap;align-self:center;margin-left:6px}
      /* 【本批】隐藏 I2 拼装区已被分页外壳替代的控件 */
      #i2_copy, #i2_dl { display: none !important; }`;
    document.head.appendChild(css);
    const sizeSel = root.querySelector('#pv_size');
    sizeSel.value = String(ext.pagerview.size || 2000);
    sizeSel.addEventListener('change', () => {
        ext.pagerview.size = Number(sizeSel.value) || 2000; save();
        for (const t of TARGETS) {
            const st = states.get(t.sel);
            if (st && !st.missing) { st.bounds = computeBounds(st.full, ext.pagerview.size); st.page = 1; loadPage(st); }
        }
        renderList();
    });
    root.querySelector('#pv_rebuild').addEventListener('click', () => { decorateAll(); renderList(); });
    decorateAll();
    renderList();
}

function computeBounds(doc, size) {
    const b = [0];
    const n = doc.length;
    let start = 0;
    while (start < n) {
        let end = Math.min(n, start + size);
        if (end < n) {
            const lim = Math.min(n, end + 200);
            let p = end;
            while (p < lim && !SENT.includes(doc[p])) p++;
            if (p < lim) end = p + 1; else end = lim;
        }
        b.push(end);
        start = end;
    }
    return b;
}

function decorateAll() {
    for (const t of TARGETS) {
        const el = document.querySelector(t.sel);
        if (!el) { states.set(t.sel, { missing: true, label: t.label }); continue; }
        const prev = states.get(t.sel);
        if (prev && !prev.missing && prev.el === el) { refreshOne(t.sel); continue; }
        /* 接管: 唯一对外部元素的写入 = display:none(样式隐藏, 数据/值从不写) */
        el.style.display = 'none';
        const shell = document.createElement('div');
        shell.innerHTML = `
          <div class="ns-row">
            <button class="menu_button pv-nav" data-act="prev" title="上一页">◀</button>
            <button class="menu_button pv-nav" data-act="next" title="下一页">▶</button>
            <span class="pv-page" data-role="page">第1/1页</span>
          </div>
          <div class="ns-row">
            <button class="menu_button" data-act="mode">原始</button>
            <button class="menu_button" data-act="sync">⟳ 拉取模块内容</button>
            <button class="menu_button" data-act="copy">📋 复制全文</button>
            <button class="menu_button" data-act="dl">⬇ 下载全文</button>
          </div>
          <div data-role="raw" style="display:none;max-height:220px;overflow:auto;white-space:pre-wrap;font-size:12px;opacity:.85"></div>
          <textarea class="text_pole" data-role="editor" rows="${el.rows || 10}"></textarea>`;
        el.insertAdjacentElement('afterend', shell);
        const st = {
            el, shell,
            editor: shell.querySelector('[data-role="editor"]'),
            raw: shell.querySelector('[data-role="raw"]'),
            pageSpan: shell.querySelector('[data-role="page"]'),
            full: el.value,
            bounds: computeBounds(el.value, ext.pagerview.size || 2000),
            page: 1, rawMode: false, label: t.label, timer: null
        };
        states.set(t.sel, st);
        st.editor.value = pageSlice(st);
        /* 【#42】装载后滚动/光标归顶 */
        st.editor.scrollTop = 0;
        try { st.editor.setSelectionRange(0, 0); } catch (e) {}
        st.editor.addEventListener('input', () => {
            if (st.timer) clearTimeout(st.timer);
            st.timer = setTimeout(() => commitEdit(t.sel), 400);
        });
        shell.querySelectorAll('button[data-act]').forEach(btn => btn.addEventListener('click', () => act(t.sel, btn.dataset.act)));
        refreshOne(t.sel);
    }
}

function pageSlice(st) { return st.full.slice(st.bounds[st.page - 1], st.bounds[st.page]); }

function refreshOne(sel) {
    const st = states.get(sel);
    if (!st || st.missing) return;
    st.pageSpan.textContent = `第${st.page}/${st.bounds.length - 1}页`;
}

function loadPage(st) {
    st.editor.value = pageSlice(st);
    /* 【#42】换内容后滚动/光标归顶 */
    st.editor.scrollTop = 0;
    try { st.editor.setSelectionRange(0, 0); } catch (e) {}
    st.pageSpan.textContent = `第${st.page}/${st.bounds.length - 1}页`;
}

function commitEdit(sel) {
    const st = states.get(sel);
    if (!st || st.missing) return;
    const pos = st.bounds[st.page - 1], oldEnd = st.bounds[st.page];
    const v = st.editor.value;
    if (st.full.slice(pos, oldEnd) === v) return;
    st.full = st.full.slice(0, pos) + v + st.full.slice(oldEnd);
    /* 前缀稳定重排: 当前页=编辑值原样, 后续页从页尾重新流排(编辑器内容/滚动/光标不动) */
    const b = st.bounds.slice(0, st.page);
    const n = st.full.length;
    let cur = pos + v.length;
    b.push(cur);
    while (cur < n) {
        let end = Math.min(n, cur + (ext.pagerview.size || 2000));
        if (end < n) {
            const lim = Math.min(n, end + 200);
            let p = end;
            while (p < lim && !SENT.includes(st.full[p])) p++;
            if (p < lim) end = p + 1; else end = lim;
        }
        b.push(end);
        cur = end;
    }
    st.bounds = b;
}

function nav(sel, dir) {
    const st = states.get(sel);
    if (!st || st.missing) return;
    commitEdit(sel);
    st.page = Math.min(st.bounds.length - 1, Math.max(1, st.page + dir));
    loadPage(st);
}

function toggleMode(sel) {
    const st = states.get(sel);
    if (!st || st.missing) return;
    commitEdit(sel);
    st.rawMode = !st.rawMode;
    if (st.rawMode) {
        st.raw.textContent = st.el.value;
        st.raw.scrollTop = 0;
        st.raw.style.display = '';
        st.editor.style.display = 'none';
        st.shell.querySelector('[data-act="mode"]').textContent = '返回分页';
    } else {
        st.raw.style.display = 'none';
        st.editor.style.display = '';
        st.editor.scrollTop = 0;
        st.shell.querySelector('[data-act="mode"]').textContent = '原始';
    }
}

function syncPull(sel) {
    const st = states.get(sel);
    if (!st || st.missing) return;
    commitEdit(sel);
    if (st.el.value === st.full) { refreshOne(sel); return; }
    if (!confirm(`拉取模块最新内容将覆盖外壳内的当前内容(含你的编辑)。建议先 ⬇ 下载全文 备份。继续拉取?`)) return;
    st.full = st.el.value;
    st.bounds = computeBounds(st.full, ext.pagerview.size || 2000);
    st.page = 1;
    loadPage(st);
}

function act(sel, actName) {
    const st = states.get(sel);
    if (!st || st.missing) return;
    if (actName === 'prev') nav(sel, -1);
    else if (actName === 'next') nav(sel, 1);
    else if (actName === 'mode') toggleMode(sel);
    else if (actName === 'sync') syncPull(sel);
    else if (actName === 'copy') navigator.clipboard.writeText(st.full).then(() => {
        st.pageSpan.textContent = `✅ 已复制全文(${st.full.length}字)`;
        setTimeout(() => refreshOne(sel), 1500);
    });
    else if (actName === 'dl') download(`${project().meta.name}_${st.label}_编辑版.txt`, st.full, 'text/plain');
}

function renderList() {
    const el = document.querySelector('#pv_list');
    if (!el) return;
    const rows = TARGETS.map(t => {
        const st = states.get(t.sel);
        if (!st) return `${t.label}: 未接管`;
        if (st.missing) return `${t.label}: ❌ 未找到元素`;
        return `${t.label}: ${st.bounds.length - 1}页/${st.full.length}字${st.rawMode ? '｜原始视图' : ''}`;
    }).join('\n');
    el.textContent = `目标清单:\n${rows}`;
}
