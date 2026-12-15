/* I4·模块·解析 — 解析标签/点表渲染/行点击编辑/✕删点
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
export function init(通) {
    const NEED = ['读槽', '写槽', '刷新', '反馈', '报错', '发布', '取根', 'parseTags', 'validateTags', 'tagWords', 'noteText', 'esc', 'isDone', 'okCount', '常量'];
    for (const k of NEED) if (!通[k]) throw new Error('通道缺少: ' + k);
    const PMAX = 通.常量.POINTS_RENDER_MAX;

    function doParse() {
        const s = 通.读槽();
        const tags = 通.parseTags(s.sourceText);
        const v = 通.validateTags(s.sourceText, tags);
        if (v.hard.length) { 通.报错('解析·解析标签', '校验', new Error(v.hard.join('；'))); 通.刷新('点表'); return; }
        const prev = s.tags.length;
        const 提交 = { tags, lastParse: s.sourceText, range: { from: 1, to: tags.length } };
        if (prev && prev !== tags.length) 提交.results = {};
        通.写槽(提交);
        通.反馈(`✅ 解析到${tags.length}个注入点${v.warns.length ? '｜⚠ ' + v.warns.length + '条警告见点表' : ''}。写总要求 → 选范围 → 成稿`);
    }
    function renderPoints(root) {
        const s = 通.读槽();
        const el = root.querySelector('#i4_points');
        if (!s.tags.length) { el.textContent = '（本方案槽未解析标签: 点上方「🔍解析标签」）'; return; }
        const f = root.querySelector('#i4_filter').value;
        const jump = Number(root.querySelector('#i4_jump').value) || 1;
        const v = 通.validateTags(s.sourceText, s.tags);
        const warnMap = {};
        ((v && v.warns) || []).forEach(w => { (warnMap[w.seq] ??= []).push(w.msg); });
        const totalWords = s.tags.reduce((a, t) => a + 通.tagWords(t, s.params.defWords), 0);
        const rows = [`共${s.tags.length}点｜已完成${通.okCount(s)}｜扩写总量≈${totalWords}字｜源文本${s.sourceText.length}字（行点击编辑·✕删点·结果平移·↩撤销）`];
        s.tags.forEach(t => {
            const done = 通.isDone(s, t.seq);
            const ntx = 通.noteText(t);
            if (f === 'nonote' && ntx) return;
            if (f === 'undone' && done) return;
            if (f === 'done' && !done) return;
            if (f === 'warn' && !((warnMap[t.seq] || []).length)) return;
            if (t.seq < jump) return;
            const snip = s.sourceText.slice(Math.max(0, t.pos - 12), t.pos + t.len + 12).replace(/\n+/g, ' ');
            rows.push(`<div class="i4-row" data-seq="${t.seq}" style="cursor:pointer">第${t.seq}点｜${通.tagWords(t, s.params.defWords)}字｜${done ? '✅' : '⏳'}｜${ntx ? '📝' : '○'}${(warnMap[t.seq] || []).length ? '｜⚠ ' + warnMap[t.seq].join('；') : ''}｜…${通.esc(snip)}… <button class="menu_button i4-btn" data-px="${t.seq}" style="flex:0 0 34px">✕</button></div>`);
            if (rows.length > PMAX + 1) return;
        });
        el.innerHTML = rows.slice(0, PMAX + 1).join('');
        el.querySelectorAll('button[data-px]').forEach(btn => btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            通.发布('删除请求', { seqs: [Number(btn.dataset.px)] });
        }));
        el.querySelectorAll('.i4-row[data-seq]').forEach(row => row.addEventListener('click', () => {
            通.发布('编辑请求', { seq: Number(row.dataset.seq) });
        }));
    }
    通.订阅('解析请求', () => { try { doParse(通.取根()); } catch (e) { 通.报错('解析·解析', '执行', e); } });
    通.注册渲染('点表', (root) => { try { renderPoints(root); } catch (e) { 通.报错('解析·点表', '渲染', e); } });
    return {};
}
