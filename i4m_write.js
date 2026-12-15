/* I4·模块·写入引擎 — 快照/保存写回/删除平移/规范化/撤销
 * 规则: 快照失败不阻断写入(跳过快照+警告); 所有异常走报错通道
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
export function init(通) {
    const NEED = ['读槽', '写槽', '反馈', '报错', '发布', '订阅', 'parseTags', 'normalizeTags', '常量'];
    for (const k of NEED) if (!通[k]) throw new Error('通道缺少: ' + k);
    const WORD_MAX = 通.常量.WORD_MAX;
    const UNDO = [];
    const UNDO_MAX = 10;

    function snapshot() {
        try {
            const s = 通.读槽();
            UNDO.push({
                sourceText: s.sourceText, tags: s.tags, lastParse: s.lastParse,
                results: { ...s.results }, assembled: s.assembled
            });
            if (UNDO.length > UNDO_MAX) UNDO.shift();
            return { ok: true };
        } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    }
    function 保存(d) {
        const s = 通.读槽();
        if (!s.tags.length) { 通.报错('写入引擎·保存', '前提', new Error('本方案槽未解析标签(先点🔍解析标签)')); 通.发布('保存结果', { seq: d.seq, ok: false, error: '未解析标签' }); return; }
        const t = s.tags[(Number(d.seq) || 0) - 1];
        if (!t) { 通.报错('写入引擎·保存', '前提', new Error(`注入点${d.seq}不存在`)); 通.发布('保存结果', { seq: d.seq, ok: false, error: '注入点不存在' }); return; }
        const snap = snapshot();
        if (!snap.ok) { 通.报错('写入引擎·快照', '执行', new Error(snap.error)); 通.反馈('⚠ 快照失败已跳过, 写入不受影响'); }
        const note = String(d.note || '').trim();
        const words = Math.min(WORD_MAX, Math.max(0, Number(d.words) || 0));
        const content = (words ? `扩${words}字` : '') + (note ? (words ? ';' : '') + note : '');
        const sourceText = s.sourceText.slice(0, t.pos) + `<<注入${d.seq}${content ? '|' + content : ''}>>` + s.sourceText.slice(t.pos + t.len);
        const tags = 通.parseTags(sourceText);
        通.写槽({ sourceText, tags, lastParse: sourceText });
        通.反馈(`✅ 注入点${d.seq}说明已保存`);
        通.发布('保存结果', { seq: d.seq, ok: true });
    }
    function 删除(d) {
        const s = 通.读槽();
        if (!s.tags.length) { 通.报错('写入引擎·删除', '前提', new Error('本方案槽未解析标签(先点🔍解析标签)')); return; }
        const seqSet = new Set(d.seqs || []);
        if (!seqSet.size) { 通.报错('写入引擎·删除', '前提', new Error('未指定要删除的点')); return; }
        const snap = snapshot();
        if (!snap.ok) { 通.报错('写入引擎·快照', '执行', new Error(snap.error)); 通.反馈('⚠ 快照失败已跳过, 写入不受影响'); }
        let out = ''; let last = 0; let n = 0; const map = {};
        s.tags.forEach(t => {
            out += s.sourceText.slice(last, t.pos);
            if (!seqSet.has(t.seq)) { n++; map[t.seq] = n; }
            last = t.pos + t.len;
        });
        out += s.sourceText.slice(last);
        const resultsAfter = {};
        Object.entries(s.results).forEach(([q, r]) => { const nn = map[Number(q)]; if (nn) resultsAfter[nn] = r; });
        通.写槽({ sourceText: out, tags: 通.parseTags(out), lastParse: out, results: resultsAfter });
        通.反馈(`✅ 已删除${seqSet.size}个标签(结果平移保留), 可 ↩ 撤销`);
    }
    function 规范化() {
        const s = 通.读槽();
        if (!s.tags.length) { 通.报错('写入引擎·规范化', '前提', new Error('本方案槽未解析标签(先点🔍解析标签)')); return; }
        const cnt = s.tags.length;
        const snap = snapshot();
        if (!snap.ok) { 通.报错('写入引擎·快照', '执行', new Error(snap.error)); 通.反馈('⚠ 快照失败已跳过, 写入不受影响'); }
        const sourceText = 通.normalizeTags(s.sourceText);
        通.写槽({ sourceText, tags: 通.parseTags(sourceText), lastParse: sourceText });
        通.反馈(`✅ 已规范化${cnt}个标签并重编号`);
    }
    function 撤销() {
        if (!UNDO.length) { 通.报错('写入引擎·撤销', '前提', new Error('没有可撤销的操作')); return; }
        const snap = UNDO.pop();
        通.写槽({ sourceText: snap.sourceText, tags: snap.tags, lastParse: snap.lastParse, results: snap.results });
        通.反馈('↩ 已撤销一步');
    }
    通.订阅('保存请求', (d) => { try { 保存(d); } catch (e) { 通.报错('写入引擎·保存', '执行', e); 通.发布('保存结果', { seq: d && d.seq, ok: false, error: String((e && e.message) || e) }); } });
    通.订阅('删除请求', (d) => { try { 删除(d); } catch (e) { 通.报错('写入引擎·删除', '执行', e); } });
    通.订阅('规范化请求', () => { try { 规范化(); } catch (e) { 通.报错('写入引擎·规范化', '执行', e); } });
    通.订阅('撤销请求', () => { try { 撤销(); } catch (e) { 通.报错('写入引擎·撤销', '执行', e); } });
    通.订阅('快照请求', (d) => { try { const r = snapshot(); if (!r.ok) 通.报错('写入引擎·快照', '执行', new Error(r.error)); } catch (e) { 通.报错('写入引擎·快照', '执行', e); } });
    return {};
}
