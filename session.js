/* S0·章节会话 — 核心会话层（输入/加载）
 * 职责:
 *   ① 章节切分与"本次选用范围"——写 s1_text（下游 I2/I4/I 点「载入」自动取得所选范围，零改动生效）
 *   ② 原文逻辑三层（本章/选取/全文，懒生成+缓存+阅读）+ ⤒ 插入 I2 总纲开头（前插·禁覆盖·标记包裹）
 * 数据: s1_full=原件(永不改写) / s1_text=会话工作文本 / session={selected, logicScope, logic}
 * 边界: 本模块不写任何子程序逻辑；唯一外部写入 = I2 总纲字段（前插式）
 */
import { project, save, llm, isRefusalLike } from './core.js';

export const id = 'session';
export const title = 'S0·章节会话（加载范围与原文逻辑）';

const MARK_RE = /^[ \t]*(第[0-9零一二三四五六七八九十百千万两]+[章节卷回部集]|序章|序幕|楔子|尾声|终章|番外|外传|Chapter\s*\d+).{0,60}$/gm;

function splitChapters(text) {
    const marks = [];
    MARK_RE.lastIndex = 0;
    let m;
    while ((m = MARK_RE.exec(text)) !== null) marks.push({ pos: m.index, title: m[0].trim().slice(0, 40) });
    const chs = [];
    const push = (start, end, title) => {
        const t = text.slice(start, end);
        if (t.trim()) chs.push({ no: chs.length + 1, start, end, chars: t.length, title });
    };
    if (!marks.length) {
        for (let s = 0; s < text.length; s += 5000)
            push(s, Math.min(text.length, s + 5000), `段${chs.length + 1}·${s}-${Math.min(text.length, s + 5000)}字`);
        if (!chs.length) chs.push({ no: 1, start: 0, end: text.length, chars: 0, title: '空' });
        return chs;
    }
    if (marks[0].pos > 0) push(0, marks[0].pos, '开头（无章节标记）');
    for (let i = 0; i < marks.length; i++) {
        const end = i + 1 < marks.length ? marks[i + 1].pos : text.length;
        push(marks[i].pos, end, marks[i].title);
    }
    return chs;
}

export function html() {
    return `
    <div class="ne-status">做什么: ① 勾选本次要做的章节 → ✅确认选用 → 下游 I2/I4/I 点「载入」时自动只取得所选范围（不勾选=全文）。② 阅读并选择本次原文逻辑（本章/选取/全文，每章摘要懒生成·1次调用·缓存），⤒ 插入 I2 总纲开头——只前插、禁覆盖，插入后在 I2 总纲框自行删减成要点。本面板不改任何子程序逻辑；唯一外部写入 = I2 总纲字段（前插式）。</div>
    <label>章节列表（筛选标题/编号）</label>
    <input id="ss_filter" type="text" class="text_pole" placeholder="筛选：如 3 或 章名关键字">
    <div class="ne-buttons">
        <button id="ss_all" class="menu_button">全选</button>
        <button id="ss_none" class="menu_button">清空勾选</button>
        <button id="ss_confirm" class="menu_button">✅ 确认选用</button>
        <button id="ss_restore" class="menu_button">↩ 恢复全文</button>
        <button id="ss_refresh" class="menu_button">🔄 重读列表</button>
    </div>
    <div id="ss_chlist" class="ne-status" style="max-height:240px"></div>
    <div id="ss_scope" class="ne-status"></div>
    <label>本次原文逻辑（读取 / 选择范围；每章摘要懒生成·1次调用·缓存）</label>
    <div class="ns-row">
        <span>范围
            <select id="ss_lscope" class="text_pole">
                <option value="chapter">本章节</option>
                <option value="multi">选取的多章节</option>
                <option value="full">全文</option>
            </select>
        </span>
        <span>章节（范围=本章节时选择）
            <select id="ss_lch" class="text_pole"></select>
        </span>
        <button id="ss_lgen" class="menu_button" style="flex:0 0 170px">📄 生成/阅读逻辑</button>
    </div>
    <div id="ss_ldoc" class="ne-status" style="max-height:260px">（未生成）</div>
    <div class="ne-buttons">
        <button id="ss_insert" class="menu_button">⤒ 插入 I2 总纲开头（前插·禁覆盖）</button>
        <button id="ss_lcopy" class="menu_button">📋 复制插入内容</button>
    </div>
    <div id="ss_master" class="ne-status"></div>
    <div id="ss_stat" class="ne-status"></div>`;
}

export function mount(root) {
    const p = project();
    p.artifacts.s1_full ??= p.artifacts.s1_text || '';
    p.artifacts.session ??= { selected: [], logicScope: 'chapter', logic: { chapters: {}, multi: {}, full: null } };
    const sess = p.artifacts.session;
    let chapters = [];
    let docFull = '';   // 阅读版（含各章摘要明细）
    let docCore = '';   // 插入版（本章摘要 / 选取综述 / 全文设定条目）
    let docScope = '';

    const $ = s => root.querySelector(s);
    const esc = x => String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const stat = m => { $('#ss_stat').textContent = m; };
    const fingerprint = () => { const f = p.artifacts.s1_full || ''; return `${f.length}|${f.slice(0, 50)}|${f.slice(-50)}`; };

    function refreshList() {
        const fp = fingerprint();
        if (sess.fp && sess.fp !== fp) {
            sess.selected = [];
            sess.logic = { chapters: {}, multi: {}, full: null };
            docFull = ''; docCore = ''; docScope = '';
            $('#ss_ldoc').textContent = '（原文已更换，历史逻辑缓存已失效）';
            stat('⚠ 原文已更换：历史章节选择与逻辑缓存已失效，请重新选择');
        }
        sess.fp = fp;
        chapters = splitChapters(p.artifacts.s1_full);
        const kw = $('#ss_filter').value.trim();
        const rows = chapters.filter(c => !kw || c.title.includes(kw) || String(c.no).includes(kw)).map(c =>
            `<div class="ns-row"><label style="font-weight:400;display:flex;gap:6px;align-items:center"><input type="checkbox" data-no="${c.no}" ${sess.selected.includes(c.no) ? 'checked' : ''}> 第${c.no}章｜${esc(c.title)}｜${c.chars}字${sess.logic.chapters[c.no] ? '｜◆逻辑已缓存' : ''}</label></div>`
        ).join('') || '（无章节）';
        $('#ss_chlist').innerHTML = rows;
        $('#ss_chlist').querySelectorAll('input[data-no]').forEach(cb => cb.addEventListener('change', () => {
            const no = Number(cb.dataset.no);
            const i = sess.selected.indexOf(no);
            if (cb.checked && i < 0) sess.selected.push(no);
            if (!cb.checked && i >= 0) sess.selected.splice(i, 1);
            save(); updateScope(); refreshLch();
        }));
        refreshLch();
        updateScope();
        updateMaster();
    }

    function updateScope() {
        const sel = chapters.filter(c => sess.selected.includes(c.no));
        const chars = sel.reduce((a, c) => a + c.chars, 0);
        $('#ss_scope').textContent = `当前 s1_text: ${(p.artifacts.s1_text || '').length}字｜勾选: ${sel.length}章/共${chars}字${sess.selected.length ? '' : '（未勾选=全文范围）'}`;
    }

    function refreshLch() {
        const sel = $('#ss_lch');
        const cur = sel.value;
        sel.innerHTML = chapters.map(c => `<option value="${c.no}">第${c.no}章｜${esc(c.title.slice(0, 24))}｜${c.chars}字${sess.logic.chapters[c.no] ? '｜◆' : ''}</option>`).join('');
        const firstSel = chapters.find(c => sess.selected.includes(c.no));
        sel.value = String(cur && chapters.some(c => c.no === Number(cur)) ? cur : (firstSel ? firstSel.no : 1));
    }

    function confirmSel() {
        const sel = chapters.filter(c => sess.selected.includes(c.no)).sort((a, b) => a.start - b.start);
        if (!sel.length) {
            p.artifacts.s1_text = p.artifacts.s1_full;
            save(); updateScope();
            stat('未勾选章节——已恢复全文范围（下游「载入」生效）');
            return;
        }
        let t = '', prevEnd = null, chars = 0;
        for (const ch of sel) {
            if (prevEnd !== null && ch.start > prevEnd) t += '\n\n';
            t += p.artifacts.s1_full.slice(ch.start, ch.end);
            prevEnd = ch.end; chars += ch.chars;
        }
        p.artifacts.s1_text = t;
        save(); updateScope();
        stat(`✅ 确认选用: ${sel.map(c => '第' + c.no + '章').join('、')}｜共${chars}字——到 I2/I4 点「载入」生效`);
    }

    function restoreFull() {
        p.artifacts.s1_text = p.artifacts.s1_full;
        sess.selected = [];
        save(); refreshList();
        stat('↩ 已恢复全文范围（下游「载入」生效）');
    }

    const briefPrompt = t => `你是剧情逻辑梳理器。只依据给定的本章文本，输出该章的剧情逻辑摘要。固定四条，每条一行，总长≤400字：
【前情衔接】本章开始时承接上文的局面（开篇写"开篇"）
【本章走向】本章事件顺序（一句一事件）
【出场人物】出场人物与其状态变化
【结束状态】本章结束时的局面与悬念
只输出这四条，不要任何解释。\n【本章文本】\n${t}`;

    async function genLogic() {
        const scope = $('#ss_lscope').value;
        const docEl = $('#ss_ldoc');
        try {
            if (scope === 'chapter') {
                const no = Number($('#ss_lch').value) || 1;
                const ch = chapters.find(c => c.no === no);
                if (!ch || ch.chars === 0) { stat('❌ 请先在 A·解析 载入文本'); return; }
                if (sess.logic.chapters[no]) {
                    docFull = sess.logic.chapters[no]; docCore = docFull; docScope = `本章节·第${no}章`;
                    docEl.textContent = docFull;
                    stat(`✅ 第${no}章摘要已缓存（${docFull.length}字）——可 ⤒ 插入`);
                    return;
                }
                stat(`生成中: 第${no}章摘要…`);
                const raw = await llm(briefPrompt(p.artifacts.s1_full.slice(ch.start, ch.end)), { label: `章节摘要·第${no}章` });
                if (isRefusalLike(raw)) { stat('❌ 被拦截: ' + String(raw || '').slice(0, 120)); return; }
                const brief = String(raw || '').trim();
                if (!brief) { stat('❌ 空返回'); return; }
                sess.logic.chapters[no] = brief; save();
                docFull = brief; docCore = brief; docScope = `本章节·第${no}章`;
                docEl.textContent = docFull;
                stat(`✅ 第${no}章摘要已生成并缓存（${brief.length}字）——可 ⤒ 插入`);
                refreshList();
            } else if (scope === 'multi') {
                const sel = chapters.filter(c => sess.selected.includes(c.no)).sort((a, b) => a.start - b.start);
                if (!sel.length) { stat('❌ 选取的多章节: 请先勾选并 ✅确认选用'); return; }
                for (const ch of sel) {
                    if (sess.logic.chapters[ch.no]) continue;
                    stat(`生成中: 第${ch.no}章摘要（选取综述前置）…`);
                    const raw = await llm(briefPrompt(p.artifacts.s1_full.slice(ch.start, ch.end)), { label: `章节摘要·第${ch.no}章` });
                    if (isRefusalLike(raw)) { stat(`❌ 第${ch.no}章摘要被拦截，中止`); return; }
                    sess.logic.chapters[ch.no] = String(raw || '').trim(); save();
                }
                stat('生成中: 选取综述…');
                const briefs = sel.map(ch => `【第${ch.no}章·${ch.title}】\n${sess.logic.chapters[ch.no]}`).join('\n\n');
                const raw = await llm(`以下是所选各章的剧情逻辑摘要（按原文顺序）。\n${briefs}\n\n输出一段衔接综述（≤400字）：概括整体走向、章间衔接、跨章人物与伏笔线索。只输出综述。`, { label: '选取逻辑综述' });
                if (isRefusalLike(raw)) { stat('❌ 综述被拦截'); return; }
                const review = String(raw || '').trim();
                docFull = briefs + '\n\n【选取综述】\n' + review;
                docCore = review;
                docScope = `选取的多章节·${sel.map(c => '第' + c.no + '章').join('/')}`;
                sess.logic.multi[sel.map(c => c.no).join('-')] = docFull; save();
                docEl.textContent = docFull;
                stat(`✅ 选取逻辑已生成（${sel.length}章摘要+综述）`);
            } else {
                const all = chapters.map(c => ({ no: c.no, title: c.title, brief: sess.logic.chapters[c.no] }));
                const missing = all.filter(a => !a.brief);
                if (missing.length) { stat(`❌ 全文设定需要各章摘要: 尚有 ${missing.length} 章未生成。请将范围切到「本章节」逐章生成（每章1次调用）`); return; }
                stat('生成中: 全文设定…');
                const briefs = all.map(a => `【第${a.no}章·${a.title}】\n${a.brief}`).join('\n\n');
                const raw = await llm(`以下是全书各章的剧情逻辑摘要（按原文顺序）。\n${briefs}\n\n输出"全文设定"文档（≤600字），固定四条：【主线走向】【主要人物与关系】【世界观/设定要点】【贯穿伏笔与悬念】。只输出这四条。`, { label: '全文设定' });
                if (isRefusalLike(raw)) { stat('❌ 被拦截'); return; }
                const brief = String(raw || '').trim();
                docFull = briefs + '\n\n【全文设定】\n' + brief;
                docCore = brief;
                docScope = '全文设定';
                sess.logic.full = docFull; save();
                docEl.textContent = docFull;
                stat(`✅ 全文设定已生成（${all.length}章摘要+总述）`);
            }
        } catch (e) { stat('❌ ' + ((e && e.message) || e)); }
    }

    function insertMaster() {
        if (!docCore) { stat('❌ 请先 📄 生成/阅读 一个范围的逻辑文档'); return; }
        const pp = project();
        pp.artifacts.inject2 ??= { sourceText: '', tags: [], masterOutline: '', planMeta: null, plan: null, candidates: [], settings: {}, results: {}, assembled: '', lastParse: '' };
        const c2 = pp.artifacts.inject2;
        const prev = c2.masterOutline || '';
        const block = `【原文逻辑·${docScope}】\n${docCore}\n【原文逻辑结束】\n\n`;
        c2.masterOutline = block + prev;
        save();
        /* 【#44修】同步刷新 I2 总纲框显示——否则 🧠生成方案 读到旧文本会把逻辑块覆盖丢失 */
        const ota = document.querySelector('#i2_outline');
        if (ota) { const sc = ota.scrollTop; ota.value = c2.masterOutline; ota.scrollTop = sc; }
        const blocks = (c2.masterOutline.match(/【原文逻辑·/g) || []).length;
        $('#ss_master').textContent = `✅ 已前插（${docCore.length}字）｜I2总纲现${c2.masterOutline.length}字｜逻辑块${blocks}个${blocks > 1 ? '（存在多个逻辑块，建议删旧留新）' : ''}——到 I2 总纲框删减成要点`;
        stat('✅ 已插入 I2 总纲开头（你的原总纲内容保全在后，未被覆盖）');
    }

    function copyDoc() {
        if (!docCore) { stat('❌ 无可复制内容（先生成）'); return; }
        navigator.clipboard.writeText(docCore).then(() => stat('✅ 逻辑文档已复制'));
    }

    function updateMaster() {
        const c2 = project().artifacts.inject2;
        const mo = c2 && c2.masterOutline;
        const blocks = mo ? (mo.match(/【原文逻辑·/g) || []).length : 0;
        $('#ss_master').textContent = mo ? `I2总纲: ${mo.length}字｜逻辑块: ${blocks}个` : 'I2总纲: （空）';
    }

    $('#ss_filter').addEventListener('input', () => refreshList());
    $('#ss_all').addEventListener('click', () => { sess.selected = chapters.map(c => c.no); save(); refreshList(); });
    $('#ss_none').addEventListener('click', () => { sess.selected = []; save(); refreshList(); });
    $('#ss_confirm').addEventListener('click', () => confirmSel());
    $('#ss_restore').addEventListener('click', () => restoreFull());
    $('#ss_refresh').addEventListener('click', () => { refreshList(); stat('🔄 已重读列表（章节基于当前原件重算）'); });
    $('#ss_lscope').addEventListener('change', () => { $('#ss_lch').style.display = $('#ss_lscope').value === 'chapter' ? '' : 'none'; });
    $('#ss_lgen').addEventListener('click', () => genLogic());
    $('#ss_insert').addEventListener('click', () => insertMaster());
    $('#ss_lcopy').addEventListener('click', () => copyDoc());
    refreshList();
}
