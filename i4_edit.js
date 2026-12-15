/* I4·二级·编辑子程序(编辑侧)
 * 由一级壳 inject4.js 动态加载: export function init(ctx)
 * 职责: 标签插删/规范化/点图渲染/长按批量删除/点说明编辑面板/密度打标器
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
export function init(ctx) {
    const { cfg, curSlot, save, esc, parseTags, tagString, tagWords, noteText, normalizeTags, inDialogue, validateTags, stat, autoSave, pushUndo, renderAll, getMode, okCount, C } = ctx;
    const WORD_MIN = C.WORD_MIN, WORD_MAX = C.WORD_MAX, ADJ_GAP = C.ADJ_GAP;

    const ELEMS = {
        light: ['舌吻/深吻', '耳后舔舐', '隔布抚摸', '大腿内侧游走', '指尖逗弄', '颈侧吮吻'],
        mid: ['手交', '指奸', '足交', '腿交', '浅口交', '乳交'],
        heavy: ['深喉口交', '后入', '骑乘', '正常位结合', '肛交/臀位', '边缘控制', '道具使用'],
        verbal: ['命令式淫语', '羞耻撩拨', '哄诱低语', '喘到断句的呻吟'],
        mem: ['回忆闪回', '镜面', '突然的声响', '物件滑落'],
        surprise: ['险些被发现', '电话/敲门打断', '姿势滑脱', '意外敏感点', '羞耻感回涌']
    };
    const STRAT_NAME = { uniform: '均匀', follow: '跟随原文密度', fill: '填充密度', random: '随机' };
    const DENS_MIN = 100, DENS_MAX = 5000, BONUS_MAX = 500;
    const POINTS_RENDER_MAX = 120;
    const DELMODE = { active: false, sel: new Set() };
    let editSeq = -1;
    let suppressClickUntil = 0;

    function chipList() {
        const base = [...ELEMS.light, ...ELEMS.mid, ...ELEMS.heavy, ...ELEMS.verbal, ...ELEMS.mem, ...ELEMS.surprise];
        const pool = getPool().map(a => a.name).filter(Boolean);
        return [...new Set([...base, ...pool])];
    }
    function getPool() { let o = []; ctx.bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }

    function dictWords() {
        const d = ctx.dict(); const arr = [];
        ['T1', 'T2'].forEach(k => (d[k] || []).forEach(([, ws]) => ws.forEach(w => arr.push(w))));
        (d.RS || []).forEach(([, ws]) => ws.forEach(w => arr.push(w)));
        (d.US || []).forEach(([, ws]) => ws.forEach(w => arr.push(w)));
        return arr;
    }
    function densityCurve(text, win) {
        const words = dictWords();
        const n = Math.max(1, Math.ceil(text.length / win));
        const cur = [];
        for (let i = 0; i < n; i++) {
            const s = i * win, e = Math.min(text.length, s + win);
            const seg = text.slice(s, e);
            let hits = 0;
            for (const w of words) { let idx = seg.indexOf(w); while (idx >= 0) { hits++; idx = seg.indexOf(w, idx + w.length); } }
            cur.push({ start: s, end: e, hits, score: hits / Math.max(1, e - s) * 1000 });
        }
        return cur;
    }
    function boundaries(text) {
        const b = [0];
        for (let i = 0; i < text.length; i++) if (text[i] === '\n') b.push(i + 1);
        b.push(text.length);
        return b;
    }
    function pickPos(text, ws, we, placed, spacing) {
        const cands = boundaries(text).filter(b => b >= ws && b <= we);
        const mid = Math.floor((ws + we) / 2);
        cands.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
        for (const b of cands) {
            if (inDialogue(text, b)) continue;
            if (placed.some(p => Math.abs(p - b) < spacing)) continue;
            return b;
        }
        const mid2 = Math.max(0, Math.min(text.length, mid));
        if (!inDialogue(text, mid2) && !placed.some(p => Math.abs(p - mid2) < spacing)) return mid2;
        return -1;
    }
    function nearestWindow(curve, pos) {
        let best = 0, bd = Infinity;
        curve.forEach((c, i) => { const d = Math.abs((c.start + c.end) / 2 - pos); if (d < bd) { bd = d; best = i; } });
        return best;
    }

    function autoTagRun(root) {
        const s = curSlot();
        const tg = s.tagger;
        const text = s.sourceText;
        if (!text) { stat(root, '❌ 先载入源文本'); return; }
        pushUndo(root);
        const N = Math.max(1, Math.min(200, Number(tg.count) || 10));
        const spacing = Number(tg.spacing) || 0;
        const win = Math.min(DENS_MAX, Math.max(DENS_MIN, Number(tg.window) || 500));
        const curve = densityCurve(text, win);
        let chosen = [];
        if (tg.strategy === 'follow') chosen = curve.map((c, i) => i).sort((a, b) => curve[b].score - curve[a].score).slice(0, N);
        else if (tg.strategy === 'fill') chosen = curve.map((c, i) => i).sort((a, b) => curve[a].score - curve[b].score).slice(0, N);
        else if (tg.strategy === 'random') chosen = shuffle(curve.map((c, i) => i)).slice(0, N);
        else {
            const step = text.length / N;
            for (let i = 0; i < N; i++) {
                const ws = Math.floor(i * step), we = Math.min(text.length, Math.floor((i + 1) * step));
                chosen.push(nearestWindow(curve, Math.floor((ws + we) / 2)));
            }
        }
        const placed = [];
        for (const wi of chosen) {
            const c = curve[wi];
            const pos = pickPos(text, c.start, c.end, placed, spacing);
            if (pos >= 0) placed.push(pos);
            if (placed.length >= N) break;
        }
        if (!placed.length) { stat(root, '❌ 未能找到合适的铺点位置(间距过大或文本过短)'); return; }
        placed.sort((a, b) => a - b);
        let out = text;
        for (let i = placed.length - 1; i >= 0; i--) out = out.slice(0, placed[i]) + `<<注入${i + 1}>>` + out.slice(placed[i]);
        s.sourceText = out;
        s.tags = parseTags(out);
        s.lastParse = out;
        if (tg.strategy === 'fill' && tg.bonus > 0) {
            s.tags.forEach(t => {
                const w = Math.min(WORD_MAX, Math.max(WORD_MIN, Math.round(s.params.defWords * (1 + tg.bonus / 100))));
                t.note = `扩${w}字` + (t.note ? ';' + t.note : '');
                t.words = w;
            });
            let t2 = s.sourceText;
            for (let i = s.tags.length - 1; i >= 0; i--) { const t = s.tags[i]; t2 = t2.slice(0, t.pos) + tagString(t) + t2.slice(t.pos + t.len); }
            s.sourceText = t2; s.tags = parseTags(t2); s.lastParse = t2;
        }
        s.results = {}; s.assembled = ''; s.range = { from: 1, to: s.tags.length };
        save();
        renderAll(root);
        stat(root, `✅ ${STRAT_NAME[tg.strategy]}打标完成: 铺了${s.tags.length}个点(请求${N}个)${tg.strategy === 'fill' && tg.bonus > 0 ? `；填充点字数+${tg.bonus}%` : ''}。建议进点图模式逐点写说明`);
    }

    function renderDensity(root) {
        const s = curSlot();
        const el = root.querySelector('#i4_density');
        if (!s.sourceText) { el.textContent = ''; return; }
        const win = Math.min(DENS_MAX, Math.max(DENS_MIN, Number(s.tagger.window) || 500));
        const curve = densityCurve(s.sourceText, win);
        const blocks = Math.min(curve.length, 40);
        const per = Math.ceil(curve.length / blocks);
        const scores = [];
        for (let b = 0; b < blocks; b++) {
            const seg = curve.slice(b * per, (b + 1) * per);
            scores.push(seg.reduce((t, c) => t + c.score, 0) / Math.max(1, seg.length));
        }
        const max = Math.max(...scores, 0.0001);
        const bars = scores.map(v => '▁▂▄▆█'[Math.min(4, Math.floor(v / max * 4.999))]).join('');
        const marks = scores.map((_, b) => {
            const s0 = b * per * win, s1 = Math.min(s.sourceText.length, (b + 1) * per * win);
            return s.tags.some(t => t.pos >= s0 && t.pos < s1) ? '▼' : '　';
        }).join('');
        el.textContent = `密度: ${bars}\n打标: ${marks}\n(窗口${win}字×${curve.length}段, 分块显示; ▼=标签位置)`;
    }

    function renderMap(root) {
        const s = curSlot();
        const el = root.querySelector('#i4_map');
        const parts = [];
        if (DELMODE.active) {
            parts.push(`<div class="i4-delbar"><b>🗑 删除模式</b> 已选${DELMODE.sel.size}个 <button class="menu_button i4-btn" id="i4_delok">🗑 删除所选</button> <button class="menu_button i4-btn" id="i4_delexit">完成</button></div>`);
        }
        let last = 0;
        for (const t of s.tags) {
            parts.push(esc(s.sourceText.slice(last, t.pos)));
            const nt = noteText(t);
            const selCls = DELMODE.active && DELMODE.sel.has(t.seq) ? ' delsel' : '';
            const label = `«注入${t.seq} · ${nt ? (nt.length > 14 ? nt.slice(0, 14) + '…' : nt) + ' · ' : ''}${tagWords(t, s.params.defWords)}字»`;
            parts.push(`<span class="i4-chip${nt ? '' : ' empty'}${selCls}" data-seq="${t.seq}">${esc(label)}</span>`);
            last = t.pos + t.len;
        }
        parts.push(esc(s.sourceText.slice(last)));
        el.innerHTML = parts.join('') || '（空）';
        el.querySelectorAll('.i4-chip').forEach(ch => {
            const seq = Number(ch.dataset.seq);
            let lp = null, fired = false;
            ch.addEventListener('touchstart', () => { fired = false; lp = setTimeout(() => { fired = true; enterDeleteMode(root, seq); }, 500); }, { passive: true });
            ch.addEventListener('touchmove', () => { if (lp) clearTimeout(lp); }, { passive: true });
            ch.addEventListener('touchend', () => { if (lp) clearTimeout(lp); });
            ch.addEventListener('touchcancel', () => { if (lp) clearTimeout(lp); });
            ch.addEventListener('contextmenu', (ev) => { ev.preventDefault(); enterDeleteMode(root, seq); });
            ch.addEventListener('click', (ev) => {
                if (fired) { fired = false; ev.preventDefault(); return; }
                if (Date.now() < suppressClickUntil) return;
                if (DELMODE.active) { toggleDelSel(root, seq); return; }
                openEditor(root, seq);
            });
        });
        const okb = el.querySelector('#i4_delok');
        if (okb) okb.addEventListener('click', () => commitDelete(root));
        const exb = el.querySelector('#i4_delexit');
        if (exb) exb.addEventListener('click', () => exitDeleteMode(root));
    }
    function enterDeleteMode(root, seq) {
        DELMODE.active = true;
        DELMODE.sel = new Set([seq]);
        suppressClickUntil = Date.now() + 700;
        renderMap(root);
    }
    function toggleDelSel(root, seq) {
        if (DELMODE.sel.has(seq)) DELMODE.sel.delete(seq); else DELMODE.sel.add(seq);
        renderMap(root);
    }
    function exitDeleteMode(root) {
        DELMODE.active = false;
        DELMODE.sel = new Set();
        renderMap(root);
    }
    function commitDelete(root) {
        const n = DELMODE.sel.size;
        if (!n) { exitDeleteMode(root); return; }
        deletePoints(root, new Set(DELMODE.sel));
        DELMODE.active = false; DELMODE.sel = new Set();
        stat(root, `✅ 已删除${n}个标签(结果平移保留), 可 ↩ 撤销`);
    }
    function deletePoints(root, seqSet) {
        const s = curSlot();
        pushUndo(root);
        let out = ''; let last = 0; let newSeq = 0;
        const map = {};
        s.tags.forEach(t => {
            out += s.sourceText.slice(last, t.pos);
            if (!seqSet.has(t.seq)) { newSeq++; map[t.seq] = newSeq; }
            last = t.pos + t.len;
        });
        out += s.sourceText.slice(last);
        s.sourceText = out;
        s.tags = parseTags(out);
        s.lastParse = out;
        const nr = {};
        Object.entries(s.results).forEach(([q, r]) => { const nn = map[Number(q)]; if (nn) nr[nn] = r; });
        s.results = nr;
        ctx.rebuildAssembled(s);
        s.range = { from: 1, to: s.tags.length };
        save();
        renderAll(root);
        return seqSet.size;
    }

    function renderPoints(root) {
        const s = curSlot();
        const el = root.querySelector('#i4_points');
        if (!s.tags.length) { el.textContent = '（未解析）'; return; }
        const f = root.querySelector('#i4_filter').value;
        const jump = Number(root.querySelector('#i4_jump').value) || 1;
        const v = validateTags(s.sourceText, s.tags);
        const warnMap = {};
        ((v && v.warns) || []).forEach(w => { (warnMap[w.seq] ??= []).push(w.msg); });
        const totalWords = s.tags.reduce((a, t) => a + tagWords(t, s.params.defWords), 0);
        const rows = [`共${s.tags.length}点｜已完成${okCount(s)}｜扩写总量≈${totalWords}字｜源文本${s.sourceText.length}字（✕删点·结果平移·↩撤销）`];
        s.tags.forEach(t => {
            const done = ctx.isDone(s, t.seq);
            const nt = noteText(t);
            if (f === 'nonote' && nt) return;
            if (f === 'undone' && done) return;
            if (f === 'done' && !done) return;
            if (f === 'warn' && !((warnMap[t.seq] || []).length)) return;
            if (t.seq < jump) return;
            const snip = s.sourceText.slice(Math.max(0, t.pos - 12), t.pos + t.len + 12).replace(/\n+/g, ' ');
            rows.push(`<div class="i4-row">第${t.seq}点｜${tagWords(t, s.params.defWords)}字｜${done ? '✅' : '⏳'}｜${nt ? '📝' : '○'}${(warnMap[t.seq] || []).length ? '｜⚠ ' + warnMap[t.seq].join('；') : ''}｜…${esc(snip)}… <button class="menu_button i4-btn" data-px="${t.seq}" style="flex:0 0 34px">✕</button></div>`);
            if (rows.length > POINTS_RENDER_MAX) return;
        });
        el.innerHTML = rows.slice(0, POINTS_RENDER_MAX + 1).join('');
        el.querySelectorAll('button[data-px]').forEach(btn => btn.addEventListener('click', () => {
            const n = deletePoints(root, new Set([Number(btn.dataset.px)]));
            stat(root, `✅ 已删除${n}个标签(结果平移保留), 可 ↩ 撤销`);
        }));
    }

    function renderEditorPanel(root) {
        const s = curSlot();
        const panel = root.querySelector('#i4_edpanel');
        const t = s.tags[editSeq - 1];
        if (editSeq < 1 || !t) { panel.style.display = 'none'; return; }
        panel.style.display = 'block';
        const chips = chipList();
        panel.innerHTML = `
        <div class="i4-edhead"><span>✏ 注入点 ${editSeq}/${s.tags.length}（${esc(s.name)}）</span><button id="i4_ed_close" class="menu_button i4-btn">✕</button></div>
        <div style="font-size:11px;opacity:.75;margin-top:4px">说明 = 该点最高指令（与总要求同级, 点内冲突以说明为准）; 字数留空=全局默认${s.params.defWords}字</div>
        <label>说明（主输入）</label>
        <textarea id="i4_ed_note" class="text_pole textarea_compact" rows="3">${esc(nt(t))}</textarea>
        <div class="i4-row">
          <span>字数</span><input id="i4_ed_words" type="number" class="i4-num" min="${WORD_MIN}" max="${WORD_MAX}" value="${t.words || ''}" placeholder="默认">
          <span style="font-size:11px;opacity:.7">当前:${tagWords(t, s.params.defWords)}字</span>
        </div>
        <label>快捷元素（备选, 点击追加）</label>
        <div>${chips.map(x => `<span class="i4-chip" data-c="${esc(x)}">${esc(x)}</span>`).join('')}</div>
        <div class="i4-row">
          <button id="i4_ed_prev" class="menu_button i4-btn">◀上一点</button>
          <button id="i4_ed_next" class="menu_button i4-btn">下一点▶</button>
          <button id="i4_ed_unset" class="menu_button i4-btn">▶未说明点</button>
          <button id="i4_ed_save" class="menu_button i4-btn">💾保存</button>
          <button id="i4_ed_savenext" class="menu_button i4-btn">💾▶下一点</button>
          <button id="i4_ed_del" class="menu_button i4-btn" style="border-color:#a33;color:#e77">🗑删点</button>
        </div>`;
        panel.scrollIntoView({ block: 'nearest' });
        panel.querySelectorAll('.i4-chip[data-c]').forEach(ch => ch.addEventListener('click', () => {
            const ta = panel.querySelector('#i4_ed_note');
            if (ta.value.includes(ch.dataset.c)) return;
            ta.value = ta.value ? ta.value + '；' + ch.dataset.c : ch.dataset.c;
        }));
        panel.querySelector('#i4_ed_close').addEventListener('click', () => { panel.style.display = 'none'; editSeq = -1; });
        panel.querySelector('#i4_ed_save').addEventListener('click', () => { writeEditorBack(root); renderAll(root); stat(root, `✅ 注入点${editSeq}说明已保存`); });
        panel.querySelector('#i4_ed_savenext').addEventListener('click', () => {
            writeEditorBack(root); renderAll(root);
            const s2 = curSlot();
            if (editSeq < s2.tags.length) openEditor(root, editSeq + 1);
            else { panel.style.display = 'none'; editSeq = -1; stat(root, '✅ 已到最后一个点'); }
        });
        panel.querySelector('#i4_ed_prev').addEventListener('click', () => { if (editSeq > 1) { writeEditorBack(root); renderAll(root); openEditor(root, editSeq - 1); } });
        panel.querySelector('#i4_ed_next').addEventListener('click', () => { if (editSeq < s.tags.length) { writeEditorBack(root); renderAll(root); openEditor(root, editSeq + 1); } });
        panel.querySelector('#i4_ed_unset').addEventListener('click', () => {
            writeEditorBack(root); renderAll(root);
            const s2 = curSlot();
            let n = -1;
            for (let q = editSeq + 1; q <= s2.tags.length && n < 0; q++) if (!noteText(s2.tags[q - 1])) n = q;
            for (let q = 1; q <= s2.tags.length && n < 0; q++) if (!noteText(s2.tags[q - 1])) n = q;
            if (n > 0) openEditor(root, n);
            else { panel.style.display = 'none'; editSeq = -1; stat(root, '✅ 所有点均已写说明'); }
        });
        panel.querySelector('#i4_ed_del').addEventListener('click', () => {
            const n = deletePoints(root, new Set([editSeq]));
            editSeq = -1; panel.style.display = 'none';
            stat(root, `✅ 已删除${n}个标签(结果平移保留), 可 ↩ 撤销`);
        });
    }
    function nt(t) { return noteText(t); }
    function openEditor(root, seq) { editSeq = seq; renderEditorPanel(root); }
    function rerenderEditorPanel(root) { if (editSeq >= 0) renderEditorPanel(root); }
    function writeEditorBack(root) {
        const s = curSlot();
        const t = s.tags[editSeq - 1];
        if (!t) return;
        const panel = root.querySelector('#i4_edpanel');
        const note = panel.querySelector('#i4_ed_note').value.trim();
        const words = Math.min(WORD_MAX, Math.max(0, Number(panel.querySelector('#i4_ed_words').value) || 0));
        const content = (words ? `扩${words}字` : '') + (note ? (words ? ';' : '') + note : '');
        pushUndo(root);
        s.sourceText = s.sourceText.slice(0, t.pos) + `<<注入${editSeq}${content ? '|' + content : ''}>>` + s.sourceText.slice(t.pos + t.len);
        s.tags = parseTags(s.sourceText);
        s.lastParse = s.sourceText;
        save();
    }

    function loadS1(root) {
        const s = curSlot();
        const t = ctx.project().artifacts.s1_text || '';
        if (!t) { stat(root, '❌ S1全文未载入: 先到 A·解析 面板导入, 或用「📂文件」'); return; }
        pushUndo(root);
        s.sourceText = t; s.tags = []; s.lastParse = ''; s.results = {}; s.assembled = ''; s.range = { from: 1, to: 0 };
        save(); renderAll(root);
        stat(root, `✅ 已载入${t.length}字。请打标或粘贴已含标签的文本后「解析标签」`);
    }
    function loadFile(root, ev) {
        const s = curSlot();
        const f = ev.target.files[0]; if (!f) return;
        pushUndo(root);
        ctx.readSmart(f).then(t => {
            s.sourceText = t; s.tags = []; s.lastParse = ''; s.results = {}; s.assembled = ''; s.range = { from: 1, to: 0 };
            save(); renderAll(root);
            stat(root, `✅ 已载入「${f.name}」共${t.length}字`);
        });
    }
    function insertTag(root) {
        if (getMode() !== 'txt') { stat(root, '⚠ 切到文本模式后插入'); return; }
        const s = curSlot();
        const ta = root.querySelector('#i4_src');
        s.sourceText = ta.value;
        const insertPos = ta.selectionStart ?? s.sourceText.length;
        const end = ta.selectionEnd ?? insertPos;
        pushUndo(root);
        const nr = {};
        s.tags.forEach(t => { const r = s.results[t.seq]; if (!r) return; nr[t.pos < insertPos ? t.seq : t.seq + 1] = r; });
        s.results = nr;
        const n = s.tags.filter(t => t.pos < insertPos).length + 1;
        const tag = `<<注入${n}>>`;
        s.sourceText = s.sourceText.slice(0, insertPos) + tag + s.sourceText.slice(Math.max(insertPos, end));
        s.tags = parseTags(s.sourceText);
        s.lastParse = s.sourceText;
        save(); renderAll(root);
        ta.value = s.sourceText; ta.focus(); ta.setSelectionRange(insertPos + tag.length, insertPos + tag.length);
        stat(root, `✅ 已插入 ${tag}（当前${s.tags.length}点; 后续点编号+1, 结果已平移）`);
    }
    function deleteTagCaret(root) {
        const s = curSlot();
        const ta = root.querySelector('#i4_src');
        const pos = ta.selectionStart ?? -1;
        const t = s.tags.find(x => pos >= x.pos && pos <= x.pos + x.len);
        if (!t) { stat(root, '❌ 光标不在任何标签内(把光标点进 <<注入N>> 里再删)'); return; }
        const n = deletePoints(root, new Set([t.seq]));
        stat(root, `✅ 已删除${n}个标签, 可 ↩ 撤销`);
    }
    function normalizeRun(root) {
        const s = curSlot();
        s.sourceText = root.querySelector('#i4_src').value;
        const tags = parseTags(s.sourceText);
        if (!tags.length) { stat(root, '❌ 未发现可识别的标签'); return; }
        pushUndo(root);
        s.sourceText = normalizeTags(s.sourceText);
        root.querySelector('#i4_src').value = s.sourceText;
        s.tags = parseTags(s.sourceText);
        s.lastParse = s.sourceText;
        save(); renderAll(root);
        stat(root, `✅ 已规范化${tags.length}个标签并重编号`);
    }

    return {
        autoTagRun, renderDensity, renderMap, renderPoints, renderEditorPanel,
        openEditor, rerenderEditorPanel, loadS1, loadFile, insertTag, deleteTagCaret, normalizeRun
    };
}
