/* R·规则库 — 三层规则模型（规划层/执行层/常驻层）
 * 全界面嵌入 I2 面板总纲框上方（默认折叠单行，点「📖 规则库」展开）
 * 数据: p.artifacts.rulebook = { entries: [{name, keys, content, always}] }
 * 规划层: 📋规则对应 → 《分点规则表》插总纲头 → 🧠生成方案连表读 → 每点主题按规则写
 * 执行层: 📤分发到方案 → 命中规则写各点备注(逐点提醒) + 自动撤除分点规则表(用完即撤)
 * 常驻层: ⤒ 常驻条目前插总纲头(每个点都带)
 * 导入(v3.2): 三档手动按钮(soft/hard/明文), 每次点击=1次AI调用, 无自动重试;
 *   soft/hard成功后条目内容unmask还原成原文入库; 触发词=AI提取(滤代号)+本地词表兜底
 * 对 inject2 接触面 = 读写方案条目备注 + masterOutline 标记块 + 两个文本框显示同步(均已在蓝图申报)
 */
import { project, save, llm, isRefusalLike, safeJSON } from './core.js';
import { maskText, unmaskText } from './mask.js';

export const id = 'rulebook';
export const title = 'R·规则库（探测触发·三层规则模型）';

const TABLE_MARK = '【分点规则】';
const TABLE_END = '【/分点规则】';
const RULES_MARK = '【常驻规则】';
const RULES_END = '【/常驻规则】';

/* 本地元素词表: 导入后按条目原文自动匹配触发词的候选池(可手改) */
const ELEM_WORDS = ['走光','窥视','偷窥','性幻想','春梦','亵玩','原味','舌吻','口交','臀交','足交','手交','性交','爱抚','舔舐','淫语','丝袜脚','丝袜','高跟鞋','内裤','胸罩','私处','小穴','阴唇','乳沟','乳头','乳房','臀部','大腿','鸡吧','裤裆','暴露','器官','快感','时间跨度','空间'];

/* 【#47】状态显示统一走这里: 双保险, 显示失败绝不阻断主流程 */
function setStat(m) {
    try {
        if (embed && embed.statEl) { embed.statEl.textContent = m; return; }
        const d = document.querySelector('#rb_stat');
        if (d) d.textContent = m;
    } catch (e) { /* 显示失败不阻断 */ }
}

let embed = null;

export function html() {
    return `
    <div class="ne-status">✅ 规则库的操作界面已全部嵌入 <b>I2 面板的总纲框上方</b>（默认折叠成一行，点「📖 规则库」展开）。使用节奏: 打标 → 📋规则对应 → 🧠生成方案 → 📤分发 → 逐点。导入为三档手动选择（soft/hard/明文），每次点击=1次调用，无自动重试。本模块不改任何子程序文件。</div>
    <div id="rb_stat" class="ne-status">状态: 待嵌入</div>`;
}

export function mount(root) {
    const p = project();
    p.artifacts.rulebook ??= { entries: [] };
    const stat = root.querySelector('#rb_stat');
    try {
        decorateI2();
        stat.textContent = embed ? '✅ 已嵌入 I2 面板（总纲框上方）——展开即用' : '⚠ 未找到 I2 总纲框: 请确认 I2·多点注入 已安装';
    } catch (e) {
        stat.textContent = '❌ 嵌入失败: ' + ((e && e.message) || e);
    }
}

function i2cfg() {
    const p = project();
    p.artifacts.inject2 ??= { sourceText: '', tags: [], masterOutline: '', planMeta: null, plan: null, candidates: [], settings: {}, results: {}, assembled: '', lastParse: '' };
    const c = p.artifacts.inject2;
    c.tags ??= []; c.masterOutline ??= ''; c.sourceText ??= ''; c.plan ??= null; c.results ??= {}; c.settings ??= {};
    return c;
}

function escAttr(s) { return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/* 触发词兼容: 数组或"文本"都能识别 */
function normKeys(v) {
    if (Array.isArray(v)) return v.map(k => String(k).trim()).filter(Boolean);
    if (typeof v === 'string') return v.split(/[、,，;；\s]+/).map(x => x.trim()).filter(Boolean);
    return [];
}

function syncOutline() {
    const ota = document.querySelector('#i2_outline');
    if (ota) { const sc = ota.scrollTop; ota.value = i2cfg().masterOutline; ota.scrollTop = sc; }
}

function syncPlanText() {
    const ta = document.querySelector('#i2_plantext');
    if (ta) ta.value = JSON.stringify(i2cfg().plan, null, 4);
}

/* ---- 嵌入 I2 面板（总纲框上方） ---- */
function decorateI2() {
    const ota = document.querySelector('#i2_outline');
    if (!ota || embed) return;
    const blk = document.createElement('div');
    blk.innerHTML = `
      <div class="ns-row" style="align-items:center">
        <button class="menu_button" data-rb="toggle" style="flex:0 0 auto">📖 规则库（点开展开）</button>
        <span data-rb="row" style="font-size:12px;opacity:.85"></span>
      </div>
      <div data-rb="body" style="display:none;border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:4px 0">
        <label>① 规则手册（粘贴全文 → 下方三选一导入；每次点击=1次AI调用，失败即停不自动重试）</label>
        <textarea id="rb_manual" class="text_pole textarea_compact" rows="3" placeholder="粘贴规则手册全文"></textarea>
        <div class="ne-buttons">
            <button id="rb_soft" class="menu_button">📥 soft导入</button>
            <button id="rb_hard" class="menu_button">📥 hard导入</button>
            <button id="rb_plain" class="menu_button">📝 明文导入</button>
        </div>
        <label>② 条目库（全部可编辑；触发词留空=该条不参与探测分发）</label>
        <div id="rb_entries" class="ne-status" style="max-height:260px"></div>
        <label>③ 三层动作（节奏: 📋对应 → 🧠生成方案 → 📤分发 → 逐点）</label>
        <div class="ne-buttons">
            <button id="rb_map" class="menu_button">📋 规则对应到方案前</button>
            <button id="rb_dist" class="menu_button">📤 分发到方案备注</button>
            <button id="rb_always" class="menu_button">⤒ 常驻条目前插总纲</button>
        </div>
        <label>④ 分点规则表（当前总纲头中的表——可查看/编辑后保存）</label>
        <textarea data-rb="table" class="text_pole" rows="4"></textarea>
        <div class="ne-buttons"><button data-rb="savetable" class="menu_button" style="flex:0 0 160px">💾 保存分点规则表</button></div>
        <label>⑤ 各点备注（执行层分发结果——可查看/编辑）</label>
        <div class="ns-row">
            <span>选择注入点<select data-rb="ptsel" class="text_pole"></select></span>
            <button data-rb="save" class="menu_button" style="flex:0 0 130px">💾 保存该点备注</button>
        </div>
        <textarea data-rb="edit" class="text_pole" rows="5"></textarea>
        <label>全部点备注汇总（只读）</label>
        <div data-rb="all" class="ne-status" style="max-height:200px"></div>
        <div data-rb="stat" class="ne-status">就绪</div>
      </div>`;
    ota.insertAdjacentElement('beforebegin', blk);
    embed = {
        blk,
        row: blk.querySelector('[data-rb="row"]'),
        body: blk.querySelector('[data-rb="body"]'),
        togBtn: blk.querySelector('[data-rb="toggle"]'),
        statEl: blk.querySelector('[data-rb="stat"]'),
        tableEl: blk.querySelector('[data-rb="table"]'),
        ptsel: blk.querySelector('[data-rb="ptsel"]'),
        editor: blk.querySelector('[data-rb="edit"]'),
        rawAll: blk.querySelector('[data-rb="all"]'),
        curPt: 1
    };
    embed.togBtn.addEventListener('click', () => {
        const open = embed.body.style.display !== 'none';
        embed.body.style.display = open ? 'none' : '';
        if (open) embed.togBtn.textContent = '📖 规则库（点开展开）';
        else { refreshAll(); embed.togBtn.textContent = '📖 收起规则库'; }
    });
    document.querySelector('#rb_soft').addEventListener('click', () => importWith('soft'));
    document.querySelector('#rb_hard').addEventListener('click', () => importWith('hard'));
    document.querySelector('#rb_plain').addEventListener('click', () => importWith('plain'));
    document.querySelector('#rb_map').addEventListener('click', () => mapRules());
    document.querySelector('#rb_dist').addEventListener('click', () => distribute());
    document.querySelector('#rb_always').addEventListener('click', () => insertAlways());
    blk.querySelector('[data-rb="savetable"]').addEventListener('click', () => saveTable());
    blk.querySelector('[data-rb="save"]').addEventListener('click', () => savePt());
    embed.ptsel.addEventListener('change', () => { embed.curPt = Number(embed.ptsel.value) || 1; loadPt(); });
    refreshAll();
}

function setStat(m) {
    try {
        if (embed && embed.statEl) { embed.statEl.textContent = m; return; }
        const d = document.querySelector('#rb_stat');
        if (d) d.textContent = m;
    } catch (e) { /* 显示失败不阻断主流程 */ }
}

/* ---- 导入(三档手动, 每次=1次调用, 无自动重试) ---- */
async function importWith(level) {
    const t = String(document.querySelector('#rb_manual').value || '').trim();
    if (!t) { setStat('❌ 请先粘贴规则手册'); return; }
    const lvName = level === 'plain' ? '明文' : level.toUpperCase();
    setStat(`导入中: ${lvName} 送AI…`);
    try {
        let map = null;
        let sendText = t;
        if (level !== 'plain') {
            const m = maskText(t, level);
            map = m.map;
            sendText = m.text;
            setStat(`导入中: ${lvName}（已掩码${(m.codes || []).length}个词）送AI…`);
        }
        const raw = await llm(importPrompt(sendText), { label: `规则库导入·${lvName}` });
        if (isRefusalLike(raw)) { setStat(`❌ ${lvName}被拦截——可试其他按钮，或换通道 / ➕手动建条目`); return; }
        if (!raw || !String(raw).trim()) {
            setStat(`❌ ${lvName}返回为空（疑似内容审核拦截）——可试其他按钮，或换通道 / ➕手动建条目`);
            return;
        }
        const arr = parseEntries(raw);
        if (!arr.length) {
            setStat(`❌ ${lvName}返回无法解析成条目——可试其他按钮，或换通道 / ➕手动建条目。原文开头: ` + String(raw).slice(0, 100));
            return;
        }
        const rb = project().artifacts.rulebook ??= { entries: [] };
        let codes = 0;
        rb.entries = arr.map(e => {
            let content = String((e && e.content) || '').trim();
            if (map) {
                content = unmaskText(content, map);   /* 还原成原文入库(掩码只用于传输) */
                codes += (content.match(/\[[A-Za-z]{1,3}\d{0,2}\]/g) || []).length;
            }
            const aiKeys = normKeys(e && e.keys).filter(k => !/\[[A-Za-z]{1,3}\d{0,2}\]/.test(k));
            const localKeys = ELEM_WORDS.filter(w => content.includes(w));
            const keys = Array.from(new Set([...aiKeys, ...localKeys])).slice(0, 8);
            return {
                name: String((e && e.name) || '条目').slice(0, 20),
                keys,
                content,
                always: !!(e && e.always)
            };
        }).filter(e => e.name || e.content);
        save();
        /* 数据入库与显示刷新分离: 显示失败不影响已保存的条目 */
        try { renderEntries(); refreshAll(); } catch (e) { console.error('[rulebook] 刷新显示失败', e); }
        setStat(`✅ ${lvName}导入成功: ${rb.entries.length} 条目｜常驻 ${rb.entries.filter(e => e.always).length} 条｜触发词已自动匹配${codes ? `｜⚠ 残留代号${codes}处，可手动清理` : ''}`);
    } catch (e) { setStat('❌ 导入失败: ' + ((e && e.message) || e)); }
}

function importPrompt(manualText) {
    return `你是规则条目编辑器。把给定的"规则手册"拆分成结构化条目。手册中可能出现[字母]形式的敏感词代号——如出现请原样保留，不要还原，不要解释。只输出JSON数组（不要markdown、不要解释），每项：
{"name":"条目名(≤12字)","keys":["触发词1","触发词2","触发词3"],"content":"该条目在手册中的原文(一字不改)","always":false}
拆分规则：
1. always=true 仅用于对所有注入点都适用的通用规范(如：逐点规范/变体分布/全局禁忌/关系进展原则)
2. 其余条目 always=false，keys 从该条目内容里提取3~8个触发词(名词/动作/身体部位/玩法名)
3. content=手册中对应段落的原文，一字不改；手册里嵌的"示例"单独拆一条(always=false)
4. 按手册自然段落划分条目，不合并不相邻的内容
只输出JSON数组。\n【规则手册】\n${manualText}`;
}

function parseEntries(raw) {
    if (isRefusalLike(raw)) return [];
    if (!raw || !String(raw).trim()) return [];
    const arr = safeJSON(raw);
    return Array.isArray(arr) ? arr : [];
}

/* ---- 规划层: 📋 规则对应到方案前 ---- */
function mapRules() {
    const c = i2cfg();
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const probe = (rb.entries || []).filter(e => !e.always && (e.keys || []).length && e.content);
    if (!(c.tags || []).length) { alert('❌ 无注入点: 先打标'); return; }
    if (!probe.length) { alert('❌ 没有可对应的探测条目（触发词为空的条目不参与）。请在条目里补触发词'); return; }
    const anch = Math.min(300, Math.max(80, Number(c.settings.anchorN) || 150));
    const lines = [];
    let hitPts = 0;
    for (let k = 1; k <= c.tags.length; k++) {
        const tg = c.tags[k - 1];
        const left = c.sourceText.slice(Math.max(0, tg.pos - anch), tg.pos);
        const right = c.sourceText.slice(tg.pos + tg.len, Math.min(c.sourceText.length, tg.pos + tg.len + anch));
        const scan = left + '\u0000' + right;
        const hits = probe.filter(e => (e.keys || []).some(kk => scan.includes(kk)));
        lines.push(`第${k}点：` + (hits.length ? hits.map(e => `【${e.name}】${e.content}`).join(' ') : '（无命中——如需特定规则可在④编辑补充）'));
        if (hits.length) hitPts++;
    }
    const block = TABLE_MARK + '\n' + lines.join('\n') + '\n' + TABLE_END + '\n\n';
    const mo = c.masterOutline || '';
    const s = mo.indexOf(TABLE_MARK);
    const epos = s >= 0 ? mo.indexOf(TABLE_END) : -1;
    if (s >= 0 && epos > s) c.masterOutline = mo.slice(0, s) + block + mo.slice(epos + TABLE_END.length);
    else c.masterOutline = block + mo;
    save(); syncOutline(); refreshAll();
    embed.statEl.textContent = `✅ 分点规则表已写入总纲头（${c.tags.length}点中${hitPts}点命中）——下一步: 🧠 生成注入方案（主题将按规则写）`;
}

/* ---- 执行层: 📤 分发到方案备注 + 用完即撤 ---- */
function distribute() {
    const c = i2cfg();
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const probe = (rb.entries || []).filter(e => !e.always && (e.keys || []).length && e.content);
    if (!(c.tags || []).length) { alert('❌ 无注入点: 先打标'); return; }
    if (!c.plan || !c.plan.length) { alert('❌ 无注入方案: 先 🧠 生成注入方案'); return; }
    if (c.plan.length !== c.tags.length) { alert('❌ 方案与注入点数不一致: 重新生成方案'); return; }
    if (!probe.length) { alert('❌ 没有可分发的探测条目（触发词为空的条目不参与）。请在条目里补触发词'); return; }
    const anch = Math.min(300, Math.max(80, Number(c.settings.anchorN) || 150));
    const filled = c.plan.filter(pl => (pl.备注 || '').trim()).length;
    if (filled > 0 && !confirm(`分发将覆盖 ${filled} 个点的现有备注内容(含你的手改), 继续?`)) return;
    let hitPts = 0;
    for (let k = 1; k <= c.plan.length; k++) {
        const tg = c.tags[k - 1], pl = c.plan[k - 1];
        if (!tg || !pl) continue;
        const left = c.sourceText.slice(Math.max(0, tg.pos - anch), tg.pos);
        const right = c.sourceText.slice(tg.pos + tg.len, Math.min(c.sourceText.length, tg.pos + tg.len + anch));
        const scan = left + '\u0000' + right + '\u0000' + JSON.stringify({ ...pl, 备注: '' });
        const hits = probe.filter(e => (e.keys || []).some(kk => scan.includes(kk)));
        pl.备注 = hits.length
            ? '【触发规则】\n' + hits.map(e => `【${e.name}】${e.content}`).join('\n') + '\n【/触发规则】'
            : '';
        if (hits.length) hitPts++;
    }
    save(); syncPlanText();
    /* 【用完即撤】方案已用完分点规则表 → 从总纲头移除（逐点阶段不重复背表） */
    const mo = c.masterOutline || '';
    const s = mo.indexOf(TABLE_MARK);
    if (s >= 0) {
        const epos = mo.indexOf(TABLE_END);
        c.masterOutline = epos > s
            ? (mo.slice(0, s) + mo.slice(epos + TABLE_END.length)).replace(/\n{3,}/g, '\n\n')
            : mo.slice(0, s);
        save();
    }
    syncOutline(); refreshAll();
    embed.statEl.textContent = `✅ 已分发: ${c.plan.length}点中${hitPts}点命中规则（分点规则表已从总纲撤除）——逐点生成即可`;
}

/* ---- 常驻层: ⤒ 前插总纲 ---- */
function insertAlways() {
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const always = rb.entries.filter(e => e.always);
    if (!always.length) { alert('❌ 没有常驻条目（先在条目里打开"常驻"开关）'); return; }
    const c = i2cfg();
    const block = RULES_MARK + '\n' + always.map(e => `【${e.name}】${e.content}`).join('\n') + '\n' + RULES_END + '\n\n';
    const mo = c.masterOutline || '';
    const s = mo.indexOf(RULES_MARK);
    const epos = s >= 0 ? mo.indexOf(RULES_END) : -1;
    if (s >= 0 && epos > s) c.masterOutline = mo.slice(0, s) + block + mo.slice(epos + RULES_END.length);
    else c.masterOutline = block + mo;
    save(); syncOutline(); refreshAll();
    embed.statEl.textContent = `✅ 常驻规则已前插 I2 总纲（${always.length}条）——条目更新后再次点击即按标记替换`;
}

/* ---- 条目库渲染/编辑 ---- */
function renderEntries() {
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const list = document.querySelector('#rb_entries');
    if (!list) return;
    list.innerHTML = rb.entries.length ? rb.entries.map((e, i) => `
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:4px 0">
            <div class="ns-row">
                <span>名称<input type="text" class="text_pole" data-e="${i}" data-f="name" value="${escAttr(e.name)}"></span>
                <span style="flex:0 0 100px">常驻<input type="checkbox" data-e="${i}" data-f="always" ${e.always ? 'checked' : ''}></span>
                <button class="menu_button" data-del="${i}" style="flex:0 0 60px">🗑 删</button>
            </div>
            <label>触发词（顿号/逗号分隔，留空=该条不参与探测分发）</label>
            <input type="text" class="text_pole" data-e="${i}" data-f="keysStr" value="${escAttr((e.keys || []).join('、'))}">
            <label>内容</label>
            <textarea class="text_pole" rows="3" data-e="${i}" data-f="content">${escAttr(e.content)}</textarea>
        </div>`).join('') : '（空——点 📥导入 或 ➕手动加条目）';
    list.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('change', () => {
        const i = Number(inp.dataset.e), f = inp.dataset.f;
        const e = (project().artifacts.rulebook || {}).entries[i];
        if (!e) return;
        if (f === 'keysStr') e.keys = normKeys(inp.value);
        else if (f === 'always') e.always = inp.checked;
        else e[f] = inp.value;
        save(); updateRowLine();
    }));
    list.querySelectorAll('button[data-del]').forEach(b => b.addEventListener('click', () => {
        project().artifacts.rulebook.entries.splice(Number(b.dataset.del), 1);
        save(); renderEntries(); refreshAll();
    }));
}

/* ---- 查看/编辑 ---- */
function updateRowLine() {
    if (!embed) return;
    const c = i2cfg();
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const plan = c.plan || [];
    const withRules = plan.filter(pl => (pl.备注 || '').includes('【触发规则】')).length;
    embed.row.textContent = `条目:${rb.entries.length}｜常驻:${rb.entries.filter(e => e.always).length}｜分发:${withRules}/${plan.length}点｜分点表:${(c.masterOutline || '').includes(TABLE_MARK) ? '在总纲头' : '未插入'}`;
}

function loadTable() {
    if (!embed) return;
    const mo = i2cfg().masterOutline || '';
    const s = mo.indexOf(TABLE_MARK), e = mo.indexOf(TABLE_END);
    if (s >= 0 && e > s) embed.tableEl.value = mo.slice(s + TABLE_MARK.length + 1, e);
    else embed.tableEl.value = '';
}

function saveTable() {
    if (!embed) return;
    const c = i2cfg();
    const txt = String(embed.tableEl.value || '').replace(/^\n+|\n+$/g, '');
    if (!txt.trim()) { embed.statEl.textContent = '❌ 内容为空'; return; }
    const mo = c.masterOutline || '';
    const s = mo.indexOf(TABLE_MARK), e = s >= 0 ? mo.indexOf(TABLE_END) : -1;
    if (s >= 0 && e > s) c.masterOutline = mo.slice(0, s + TABLE_MARK.length) + '\n' + txt + '\n' + mo.slice(e);
    else c.masterOutline = TABLE_MARK + '\n' + txt + '\n' + TABLE_END + '\n\n' + mo;
    save(); syncOutline(); updateRowLine();
    embed.statEl.textContent = '✅ 分点规则表已保存进总纲头';
}

function loadPt() {
    if (!embed) return;
    const c = i2cfg();
    const pl = (c.plan || [])[embed.curPt - 1];
    embed.editor.value = (pl && pl.备注) || '';
    embed.statEl.textContent = `第${embed.curPt}点${(pl && pl.备注 && pl.备注.trim()) ? '' : '（无备注）'}`;
}

function savePt() {
    if (!embed) return;
    const c = i2cfg();
    const pl = (c.plan || [])[embed.curPt - 1];
    if (!pl) { embed.statEl.textContent = '❌ 该点无方案'; return; }
    pl.备注 = embed.editor.value;
    save(); syncPlanText(); renderAllSummary(); updateRowLine();
    embed.statEl.textContent = `✅ 已保存第${embed.curPt}点备注（${pl.备注.length}字）——之后的逐点生成立即带上`;
}

function renderAllSummary() {
    if (!embed) return;
    const c = i2cfg();
    const plan = c.plan || [];
    const lines = [];
    for (let k = 1; k <= plan.length; k++) {
        const pl = plan[k - 1];
        lines.push(`第${k}点：\n${(pl.备注 || '').trim() ? pl.备注 : '（无备注）'}`);
    }
    embed.rawAll.textContent = lines.join('\n\n') || '（尚无注入点/方案）';
}

function refreshAll() {
    if (!embed) return;
    const c = i2cfg();
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const plan = c.plan || [];
    const withRules = plan.filter(pl => (pl.备注 || '').includes('【触发规则】')).length;
    embed.row.textContent = `条目:${rb.entries.length}｜常驻:${rb.entries.filter(e => e.always).length}｜分发:${withRules}/${plan.length}点｜分点表:${(c.masterOutline || '').includes(TABLE_MARK) ? '在总纲头' : '未插入'}`;
    const prev = embed.ptsel.value;
    embed.ptsel.innerHTML = Array.from({ length: (c.tags || []).length }, (_, i) => {
        const pl = plan[i];
        const has = pl && (pl.备注 || '').trim();
        return `<option value="${i + 1}">第${i + 1}点${has ? '·有备注' : ''}</option>`;
    }).join('') || '<option value="1">（无注入点）</option>';
    if (prev && (c.tags || []).length >= Number(prev)) embed.ptsel.value = prev; else embed.ptsel.value = '1';
    embed.curPt = Number(embed.ptsel.value) || 1;
    loadPt();
    renderAllSummary();
    loadTable();
    updateRowLine();
}
