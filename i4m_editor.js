/* I4·模块·编辑面板 — 点说明编辑(说明/字数/快捷元素/导航/就地反馈)
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
import { bus } from './core.js';

export function init(通) {
    const NEED = ['读槽', '刷新', '报错', '发布', '订阅', 'noteText', 'tagWords', 'tagString', 'esc', '常量', '取根'];
    for (const k of NEED) if (!通[k]) throw new Error('通道缺少: ' + k);
    const WORD_MIN = 通.常量.WORD_MIN, WORD_MAX = 通.常量.WORD_MAX;
    let editSeq = -1;
    const ELEMS = {
        light: ['舌吻/深吻', '耳后舔舐', '隔布抚摸', '大腿内侧游走', '指尖逗弄', '颈侧吮吻'],
        mid: ['手交', '指奸', '足交', '腿交', '浅口交', '乳交'],
        heavy: ['深喉口交', '后入', '骑乘', '正常位结合', '肛交/臀位', '边缘控制', '道具使用'],
        verbal: ['命令式淫语', '羞耻撩拨', '哄诱低语', '喘到断句的呻吟'],
        mem: ['回忆闪回', '镜面', '突然的声响', '物件滑落'],
        surprise: ['险些被发现', '电话/敲门打断', '姿势滑脱', '意外敏感点', '羞耻感回涌']
    };
    function chipList() {
        const base = [...ELEMS.light, ...ELEMS.mid, ...ELEMS.heavy, ...ELEMS.verbal, ...ELEMS.mem, ...ELEMS.surprise];
        let pool = [];
        try { bus.emit('lexicon:pool', { set: v => { pool = v || []; } }); } catch (e) {}
        return [...new Set([...base, ...pool.map(a => a.name).filter(Boolean)])];
    }
    function renderPanel(root) {
        const s = 通.读槽();
        const panel = root.querySelector('#i4_edpanel');
        const t = s.tags[editSeq - 1];
        if (editSeq < 1 || !t) { panel.style.display = 'none'; editSeq = -1; return; }
        const prevNote = panel.querySelector('#i4_ed_note');
        const draft = prevNote ? prevNote.value : null;
        panel.style.display = 'block';
        panel.innerHTML = `
        <div class="i4-edhead"><span>✏ 注入点 ${editSeq}/${s.tags.length}（${通.esc(s.name)}）</span><button id="i4_ed_close" class="menu_button i4-btn">✕</button></div>
        <div style="font-size:11px;opacity:.75;margin-top:4px">说明 = 该点最高指令（与总要求同级, 点内冲突以说明为准）; 字数留空=全局默认${s.params.defWords}字</div>
        <div style="font-size:11px;opacity:.75;margin-top:4px">当前标签串: <span style="color:#9fd">${通.esc(通.tagString(t))}</span></div>
        <label>说明（主输入）</label>
        <textarea id="i4_ed_note" class="text_pole textarea_compact" rows="3" placeholder="（未写说明, 输入后保存）">${通.esc(通.noteText(t))}</textarea>
        <div class="i4-row">
          <span>字数</span><input id="i4_ed_words" type="number" class="i4-num" min="${WORD_MIN}" max="${WORD_MAX}" value="${t.words || ''}" placeholder="默认">
          <span style="font-size:11px;opacity:.7">当前:${通.tagWords(t, s.params.defWords)}字</span>
        </div>
        <div id="i4_ed_fb" style="font-size:12px;margin-top:4px;color:#e7c877"></div>
        <label>快捷元素（备选, 点击追加）</label>
        <div>${chipList().map(x => `<span class="i4-chip" data-c="${通.esc(x)}">${通.esc(x)}</span>`).join('')}</div>
        <div class="i4-row">
          <button id="i4_ed_prev" class="menu_button i4-btn">◀上一点(自动保存)</button>
          <button id="i4_ed_next" class="menu_button i4-btn">下一点▶(自动保存)</button>
          <button id="i4_ed_unset" class="menu_button i4-btn">▶未说明点</button>
          <button id="i4_ed_save" class="menu_button i4-btn">💾保存</button>
          <button id="i4_ed_savenext" class="menu_button i4-btn">💾▶下一点</button>
          <button id="i4_ed_del" class="menu_button i4-btn" style="border-color:#a33;color:#e77">🗑删点</button>
        </div>`;
        if (draft !== null) panel.querySelector('#i4_ed_note').value = draft;
        panel.scrollIntoView({ block: 'nearest' });
        panel.querySelectorAll('.i4-chip[data-c]').forEach(ch => ch.addEventListener('click', () => {
            const ta = panel.querySelector('#i4_ed_note');
            if (ta.value.includes(ch.dataset.c)) return;
            ta.value = ta.value ? ta.value + '；' + ch.dataset.c : ch.dataset.c;
        }));
        panel.querySelector('#i4_ed_close').addEventListener('click', () => { panel.style.display = 'none'; editSeq = -1; });
        const sendSave = () => {
            const note = panel.querySelector('#i4_ed_note').value.trim();
            const words = Math.min(WORD_MAX, Math.max(0, Number(panel.querySelector('#i4_ed_words').value) || 0));
            通.发布('保存请求', { seq: editSeq, note, words });
        };
        panel.querySelector('#i4_ed_save').addEventListener('click', () => sendSave());
        panel.querySelector('#i4_ed_savenext').addEventListener('click', () => {
            sendSave();
            const s2 = 通.读槽();
            if (editSeq < s2.tags.length) { editSeq = editSeq + 1; renderPanel(root); }
            else { panel.style.display = 'none'; editSeq = -1; 通.反馈('✅ 已到最后一个点'); }
        });
        panel.querySelector('#i4_ed_prev').addEventListener('click', () => { sendSave(); if (editSeq > 1) { editSeq = editSeq - 1; renderPanel(root); } });
        panel.querySelector('#i4_ed_next').addEventListener('click', () => { sendSave(); if (editSeq < 通.读槽().tags.length) { editSeq = editSeq + 1; renderPanel(root); } });
        panel.querySelector('#i4_ed_unset').addEventListener('click', () => {
            sendSave();
            const s2 = 通.读槽();
            let n = -1;
            for (let q = editSeq + 1; q <= s2.tags.length && n < 0; q++) if (!通.noteText(s2.tags[q - 1])) n = q;
            for (let q = 1; q <= s2.tags.length && n < 0; q++) if (!通.noteText(s2.tags[q - 1])) n = q;
            if (n > 0) { editSeq = n; renderPanel(root); }
            else 通.反馈('✅ 所有点均已写说明');
        });
        panel.querySelector('#i4_ed_del').addEventListener('click', () => {
            通.发布('删除请求', { seqs: [editSeq] });
            editSeq = -1;
            panel.style.display = 'none';
        });
    }
    通.订阅('编辑请求', (d) => {
        try { editSeq = d.seq; renderPanel(通.取根()); }
        catch (e) { 通.报错('编辑面板·打开', '执行', e); }
    });
    通.订阅('保存结果', (d) => {
        try {
            if (d.seq !== editSeq) return;
            const root = 通.取根();
            const fb = root.querySelector('#i4_ed_fb');
            if (fb) fb.textContent = d.ok ? `✅ 已保存（注入点${d.seq}）` : `❌ 保存失败: ${d.error || ''}`;
        } catch (e) { 通.报错('编辑面板·反馈', '显示', e); }
    });
    通.注册渲染('编辑面板', (root) => { try { if (editSeq >= 1) renderPanel(root); } catch (e) { 通.报错('编辑面板·渲染', '执行', e); } });
    return {};
}
