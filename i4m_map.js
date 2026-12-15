/* I4·模块·点图 — 点图渲染/胶囊单击编辑/长按批量删除模式
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
export function init(通) {
    const NEED = ['读槽', '刷新', '报错', '发布', 'noteText', 'tagWords', 'esc'];
    for (const k of NEED) if (!通[k]) throw new Error('通道缺少: ' + k);
    const DELMODE = { active: false, sel: new Set() };
    let suppressClickUntil = 0;

    function renderMap(root) {
        const s = 通.读槽();
        const el = root.querySelector('#i4_map');
        const parts = [];
        if (DELMODE.active) {
            parts.push(`<div class="i4-delbar"><b>🗑 删除模式</b> 已选${DELMODE.sel.size}个 <button class="menu_button i4-btn" id="i4_delok">🗑 删除所选</button> <button class="menu_button i4-btn" id="i4_delexit">完成</button></div>`);
        }
        let last = 0;
        for (const t of s.tags) {
            parts.push(通.esc(s.sourceText.slice(last, t.pos)));
            const ntx = 通.noteText(t);
            const selCls = DELMODE.active && DELMODE.sel.has(t.seq) ? ' delsel' : '';
            const label = `«注入${t.seq} · ${ntx ? (ntx.length > 14 ? ntx.slice(0, 14) + '…' : ntx) + ' · ' : ''}${通.tagWords(t, s.params.defWords)}字»`;
            parts.push(`<span class="i4-chip${ntx ? '' : ' empty'}${selCls}" data-seq="${t.seq}">${通.esc(label)}</span>`);
            last = t.pos + t.len;
        }
        parts.push(通.esc(s.sourceText.slice(last)));
        el.innerHTML = parts.join('') || '（空）';
        el.querySelectorAll('.i4-chip').forEach(ch => {
            const seq = Number(ch.dataset.seq);
            let lp = null, fired = false;
            ch.addEventListener('touchstart', () => { fired = false; lp = setTimeout(() => { fired = true; enterDeleteMode(seq); }, 500); }, { passive: true });
            ch.addEventListener('touchmove', () => { if (lp) clearTimeout(lp); }, { passive: true });
            ch.addEventListener('touchend', () => { if (lp) clearTimeout(lp); });
            ch.addEventListener('touchcancel', () => { if (lp) clearTimeout(lp); });
            ch.addEventListener('contextmenu', (ev) => { ev.preventDefault(); enterDeleteMode(seq); });
            ch.addEventListener('click', (ev) => {
                if (fired) { fired = false; ev.preventDefault(); return; }
                if (Date.now() < suppressClickUntil) return;
                if (DELMODE.active) { toggleDelSel(seq); return; }
                通.发布('编辑请求', { seq });
            });
        });
        const okb = el.querySelector('#i4_delok');
        if (okb) okb.addEventListener('click', () => commitDelete());
        const exb = el.querySelector('#i4_delexit');
        if (exb) exb.addEventListener('click', () => exitDeleteMode());
    }
    function enterDeleteMode(seq) {
        DELMODE.active = true;
        DELMODE.sel = new Set([seq]);
        suppressClickUntil = Date.now() + 700;
        通.刷新('点图');
    }
    function toggleDelSel(seq) {
        if (DELMODE.sel.has(seq)) DELMODE.sel.delete(seq); else DELMODE.sel.add(seq);
        通.刷新('点图');
    }
    function exitDeleteMode() {
        DELMODE.active = false;
        DELMODE.sel = new Set();
        通.刷新('点图');
    }
    function commitDelete() {
        const seqs = [...DELMODE.sel];
        if (!seqs.length) { exitDeleteMode(); return; }
        通.发布('删除请求', { seqs });
        DELMODE.active = false;
        DELMODE.sel = new Set();
        通.刷新('点图');
    }
    通.注册渲染('点图', (root) => { try { renderMap(root); } catch (e) { 通.报错('点图·渲染', '执行', e); } });
    return {};
}
