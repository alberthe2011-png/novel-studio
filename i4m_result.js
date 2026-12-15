/* I4·模块·结果 — 版本槽/视图/导出
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
import { download, downloadJSON } from './core.js';

export function init(通) {
    const NEED = ['读槽', '写槽', '刷新', '反馈', '报错', '注册渲染', 'noteText', 'tagWords', '取工程名'];
    for (const k of NEED) if (!通[k]) throw new Error('通道缺少: ' + k);

    function 活动版本(s) {
        if (s.viewV >= 0 && s.versions[s.viewV]) return s.viewV;
        return s.versions.findIndex(Boolean);
    }
    function renderVersions(root) {
        const s = 通.读槽();
        const el = root.querySelector('#i4_vtabs');
        const info = root.querySelector('#i4_vinfo');
        const vi = 活动版本(s);
        const tabs = s.versions.map((v, i) => {
            if (!v) return `<span style="opacity:.45">[结果${i + 1} 空]</span>`;
            return `<span class="i4-chip${vi === i ? ' on' : ''}" data-v="${i}">结果${i + 1}${v.pin ? ' 📌' : ''}${vi === i ? ' ◀' : ''}</span>`;
        }).join('  ');
        const pins = s.versions.map((v, i) => v ? `<button class="menu_button i4-btn" data-pin="${i}">${v.pin ? '🔓解锁' : '📌锁定'}${i + 1}</button>` : '').join('');
        el.innerHTML = tabs + '<br>' + pins;
        el.querySelectorAll('[data-v]').forEach(ch => ch.addEventListener('click', () => {
            通.写槽({ viewV: Number(ch.dataset.v) });
        }));
        el.querySelectorAll('[data-pin]').forEach(b => b.addEventListener('click', () => {
            const s2 = 通.读槽(); const i = Number(b.dataset.pin); const v = s2.versions[i];
            if (v) 通.写槽({ versions: s2.versions.map((x, j) => j === i ? { ...x, pin: !x.pin } : x) });
        }));
        const v = vi >= 0 ? s.versions[vi] : null;
        info.textContent = v
            ? `时间:${new Date(v.ts).toLocaleString()}｜范围:${v.range}｜成功${v.ok}/${v.total}点｜成稿${v.words}字｜要求快照: ${(v.req || '').slice(0, 40)}…`
            : '（尚无版本; 每次成稿自动存一版, 📌锁定防覆盖）';
    }
    function renderOut(root) {
        const s = 通.读槽();
        const view = root.querySelector('#i4_view').value;
        const ta = root.querySelector('#i4_out');
        const vi = 活动版本(s);
        const v = vi >= 0 ? s.versions[vi] : null;
        if (view === 'full') { ta.value = v ? v.assembled : s.assembled; return; }
        if (view === 'only') {
            const from = Number(root.querySelector('#i4_from').value) || 1;
            const to = Number(root.querySelector('#i4_to').value) || s.tags.length;
            const src = v ? v.exps : {};
            const lines = [];
            s.tags.forEach(t => {
                if (t.seq < from || t.seq > to) return;
                const exp = src[t.seq];
                if (!exp) return;
                let pre = '', post = '';
                if (v.assembled) {
                    const pos = v.assembled.indexOf(exp);
                    if (pos >= 0) { pre = v.assembled.slice(Math.max(0, pos - 30), pos); post = v.assembled.slice(pos + exp.length, pos + exp.length + 30); }
                }
                lines.push(`【注入${t.seq}】说明:${通.noteText(t) || '（无）'}｜目标${通.tagWords(t, s.params.defWords)}字 实际${exp.length}字 (上文: …${pre})\n${exp}\n(下文: ${post}…)`);
            });
            ta.value = lines.join('\n\n————\n\n') || '（该区间无已生成扩写）';
            return;
        }
        ta.value = s.sourceText;
    }
    通.注册渲染('版本', (root) => { try { renderVersions(root); } catch (e) { 通.报错('结果·版本槽', '渲染', e); } });
    通.注册渲染('全文', (root) => { try { renderOut(root); } catch (e) { 通.报错('结果·全文', '渲染', e); } });
    通.订阅('导出请求', (d) => {
        try {
            const s = 通.读槽();
            const vi = 活动版本(s);
            const v = vi >= 0 ? s.versions[vi] : null;
            const name = 通.取工程名() + '_' + s.name;
            if (d.kind === 'txt') { download(`${name}_成稿.txt`, v ? v.assembled : s.assembled, 'text/plain'); 通.反馈('✅ 已导出成稿txt'); }
            else if (d.kind === 'exps') {
                const exps = v ? v.exps : {};
                const lines = s.tags.map(t => {
                    const exp = exps[t.seq];
                    if (!exp) return null;
                    return `【注入${t.seq}】说明:${通.noteText(t) || '（无）'}｜${exp.length}字\n${exp}`;
                }).filter(Boolean);
                download(`${name}_只看扩写.txt`, lines.join('\n\n————\n\n'), 'text/plain');
                通.反馈(`✅ 已导出${lines.length}个扩写段`);
            } else {
                downloadJSON(`${name}_方案档案.json`, {
                    name: s.name, sourceText: s.sourceText, tags: s.tags, req: s.req, rangeNote: s.rangeNote,
                    params: s.params, tagger: s.tagger, results: s.results, versions: s.versions, runlog: s.runlog, assembled: s.assembled
                });
                通.反馈('✅ 已导出方案档案JSON');
            }
        } catch (e) { 通.报错('结果·导出', '执行', e); }
    });
    return {};
}
