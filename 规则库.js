/* R·规则库 — 探测触发条目库 + 一键分发 + 分发结果查看/编辑
 * 独立挂载模块(不改动任何子程序文件)
 * 数据: p.artifacts.rulebook = { entries: [{name, keys:[], content, always}] }
 * 常驻条目(always=true) → 前插 I2 总纲开头(每个点都带)
 * 探测条目(always=false) → 分发到命中的注入点方案备注(只有该点带)
 * 对 inject2 的接触面 = 读写方案条目备注(数据) + 同步方案JSON文本框 + 总纲框显示同步
 */
import { project, save, llm, isRefusalLike, safeJSON } from './core.js';

export const id = 'rulebook';
export const title = 'R·规则库（探测触发·分发到方案）';

export function html() {
    return `
    <div class="ne-status">做什么: 把你的规则手册拆成"条目库"（每条=名称+触发词+内容）。常驻条目前插到 I2 总纲（每个点都带）；探测条目按触发词分发到命中的注入点备注（只有该点带）。分发结果可在 I2 面板的方案框上方查看和编辑。本模块不改任何子程序文件，只读写方案条目的备注数据。</div>
    <label>规则手册（粘贴全文）</label>
    <textarea id="rb_manual" class="text_pole textarea_compact" rows="6" placeholder="粘贴你的规则手册全文"></textarea>
    <div class="ne-buttons">
        <button id="rb_import" class="menu_button">📥 导入（AI拆条目+配触发词）</button>
        <button id="rb_add" class="menu_button">➕ 手动加条目</button>
    </div>
    <div id="rb_entries" class="ne-status" style="max-height:300px"></div>
    <div class="ne-buttons">
        <button id="rb_always" class="menu_button">⤒ 常驻条目前插到 I2 总纲</button>
    </div>
    <div id="rb_stat" class="ne-status">就绪</div>`;
}

function i2cfg() {
    const p = project();
    p.artifacts.inject2 ??= { sourceText: '', tags: [], masterOutline: '', planMeta: null, plan: null, candidates: [], settings: {}, results: {}, assembled: '', lastParse: '' };
    const c = p.artifacts.inject2;
    c.tags ??= []; c.masterOutline ??= ''; c.sourceText ??= ''; c.plan ??= null; c.results ??= {}; c.settings ??= {};
    return c;
}

function escAttr(s) { return String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export function mount(root) {
    const p = project();
    p.artifacts.rulebook ??= { entries: [] };
    root.querySelector('#rb_import').addEventListener('click', () => importManual(root));
    root.querySelector('#rb_add').addEventListener('click', () => {
        project().artifacts.rulebook.entries.push({ name: '新条目', keys: [], content: '', always: false });
        save(); renderEntries(root);
    });
    root.querySelector('#rb_always').addEventListener('click', () => insertAlways(root));
    decorateI2(root);
    renderEntries(root);
    updateMasterLine(root);
}

async function importManual(root) {
    const stEl = root.querySelector('#rb_stat');
    const t = String(root.querySelector('#rb_manual').value || '').trim();
    if (!t) { stEl.textContent = '❌ 请先粘贴规则手册'; return; }
    stEl.textContent = '导入中（AI拆条目+配触发词）…';
    try {
        const raw = await llm(`你是规则条目编辑器。把给定的"规则手册"拆分成结构化条目。只输出JSON数组（不要markdown、不要解释），每项：
{"name":"条目名(≤12字)","keys":["触发词1","触发词2","触发词3"],"content":"该条目在手册中的原文(一字不改)","always":false}
拆分规则：
1. always=true 仅用于对所有注入点都适用的通用规范(如：逐点规范/变体分布/全局禁忌/关系进展原则)
2. 其余条目 always=false，keys 从该条目内容里提取3~8个触发词(名词/动作/身体部位/玩法名)
3. content=手册中对应段落的原文，一字不改；手册里嵌的"示例"单独拆一条(always=false)
4. 按手册自然段落划分条目，不合并不相邻的内容
只输出JSON数组。\n【规则手册】\n${t}`, { label: '规则库导入' });
        if (isRefusalLike(raw)) { stEl.textContent = '❌ 被拦截: ' + String(raw || '').slice(0, 120); return; }
        const arr = safeJSON(raw);
        if (!Array.isArray(arr) || !arr.length) { stEl.textContent = '❌ 导入失败: AI返回不是条目数组'; return; }
        const rb = project().artifacts.rulebook ??= { entries: [] };
        rb.entries = arr.map(e => ({
            name: String((e && e.name) || '条目').slice(0, 20),
            keys: Array.isArray(e && e.keys) ? e.keys.map(k => String(k).trim()).filter(Boolean) : [],
            content: String((e && e.content) || '').trim(),
            always: !!(e && e.always)
        })).filter(e => e.name || e.content);
        save();
        renderEntries(root);
        stEl.textContent = `✅ 导入 ${rb.entries.length} 条（常驻 ${rb.entries.filter(e => e.always).length} 条）——触发词与内容可手改`;
    } catch (e) { stEl.textContent = '❌ 导入失败: ' + ((e && e.message) || e); }
}

function renderEntries(root) {
    const p = project();
    const rb = p.artifacts.rulebook ??= { entries: [] };
    const list = root.querySelector('#rb_entries');
    list.innerHTML = rb.entries.length ? rb.entries.map((e, i) => `
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:4px 0">
            <div class="ns-row">
                <span>名称<input type="text" class="text_pole" data-e="${i}" data-f="name" value="${escAttr(e.name)}"></span>
                <span style="flex:0 0 100px">常驻<input type="checkbox" data-e="${i}" data-f="always" ${e.always ? 'checked' : ''}></span>
                <button class="menu_button" data-del="${i}" style="flex:0 0 60px">🗑 删</button>
            </div>
            <label>触发词（顿号/逗号分隔，留空=该条不分发）</label>
            <input type="text" class="text_pole" data-e="${i}" data-f="keysStr" value="${escAttr((e.keys || []).join('、'))}">
            <label>内容</label>
            <textarea class="text_pole" rows="3" data-e="${i}" data-f="content">${escAttr(e.content)}</textarea>
        </div>`).join('') : '（空——点 📥导入 或 ➕手动加条目）';
    list.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('change', () => {
        const i = Number(inp.dataset.e), f = inp.dataset.f;
        const e = (project().artifacts.rulebook || {}).entries[i];
        if (!e) return;
        if (f === 'keysStr') e.keys = inp.value.split(/[、,，\s]+/).map(x => x.trim()).filter(Boolean);
        else if (f === 'always') e.always = inp.checked;
        else e[f] = inp.value;
        save();
    }));
    list.querySelectorAll('button[data-del]').forEach(b => b.addEventListener('click', () => {
        project().artifacts.rulebook.entries.splice(Number(b.dataset.del), 1);
        save(); renderEntries(root);
    }));
}

function insertAlways(root) {
    const stEl = root.querySelector('#rb_stat');
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const always = rb.entries.filter(e => e.always);
    if (!always.length) { stEl.textContent = '❌ 没有常驻条目（先在条目里打开"常驻"开关）'; return; }
    const c = i2cfg();
    const block = '【常驻规则】\n' + always.map(e => `【${e.name}】${e.content}`).join('\n') + '\n【/常驻规则】\n\n';
    const mo = c.masterOutline || '';
    const s = mo.indexOf('【常驻规则】');
    const epos = s >= 0 ? mo.indexOf('【/常驻规则】') : -1;
    if (s >= 0 && epos > s) c.masterOutline = mo.slice(0, s) + block + mo.slice(epos + 8);
    else c.masterOutline = block + mo;
    save();
    /* 【同步】写数据必同步 I2 总纲框显示（#44 同类防护） */
    const ota = document.querySelector('#i2_outline');
    if (ota) { const sc = ota.scrollTop; ota.value = c.masterOutline; ota.scrollTop = sc; }
    stEl.textContent = `✅ 常驻规则已前插 I2 总纲（${always.length}条）——条目更新后再次点击即按标记替换`;
}

function updateMasterLine(root) {
    const c2 = i2cfg();
    const mo = c2.masterOutline || '';
    const blocks = (mo.match(/【原文逻辑·/g) || []).length;
    root.querySelector('#ss_master') && (document.querySelector('#ns_session #ss_master') ? document.querySelector('#ns_session #ss_master').textContent = `I2总纲: ${mo.length}字｜逻辑块: ${blocks}个` : 0);
}

/* ---- I2 面板内嵌：分发钮 + 查看/编辑块 ---- */
let embed = null;

function decorateI2(root) {
    const planBtn = document.querySelector('#i2_plan');
    const pt = document.querySelector('#i2_plantext');
    if (!planBtn || !pt) return;
    if (embed) { refreshEmbed(); return; }
    /* 分发钮: 紧跟 🧠生成注入方案 */
    const dist = document.createElement('button');
    dist.className = 'menu_button';
    dist.style.flex = '0 0 auto';
    dist.style.fontSize = '12px';
    dist.textContent = '📤 分发规则';
    dist.title = '扫描全部注入点, 把命中的规则条目写入各点备注';
    dist.addEventListener('click', () => distribute(root));
    planBtn.insertAdjacentElement('afterend', dist);
    /* 查看/编辑块: 方案JSON框上方 */
    const blk = document.createElement('div');
    blk.innerHTML = `
      <div class="ns-row">
        <button class="menu_button" data-rb="toggle" style="flex:0 0 auto">👁 分发结果（未分发）</button>
        <span data-rb="stat" style="font-size:12px;opacity:.85"></span>
      </div>
      <div data-rb="body" style="display:none;border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:4px 0">
        <div class="ns-row">
            <span>查看/编辑注入点
                <select data-rb="ptsel" class="text_pole"></select>
            </span>
            <button class="menu_button" data-rb="save" style="flex:0 0 110px">💾 保存该点</button>
            <button class="menu_button" data-rb="refresh" style="flex:0 0 110px">🔄 刷新显示</button>
        </div>
        <textarea data-rb="edit" class="text_pole" rows="6"></textarea>
        <label>全部点汇总（只读）</label>
        <div data-rb="all" class="ne-status" style="max-height:220px"></div>
      </div>`;
    pt.insertAdjacentElement('beforebegin', blk);
    embed = {
        pt, planBtn, dist, blk,
        editor: blk.querySelector('[data-rb="edit"]'),
        ptsel: blk.querySelector('[data-rb="ptsel"]'),
        body: blk.querySelector('[data-rb="body"]'),
        rawAll: blk.querySelector('[data-rb="all"]'),
        togBtn: blk.querySelector('[data-rb="toggle"]'),
        statEl: blk.querySelector('[data-rb="stat"]'),
        curPt: 1
    };
    embed.togBtn.addEventListener('click', () => {
        const open = embed.body.style.display !== 'none';
        embed.body.style.display = open ? 'none' : '';
        if (open) { embed.togBtn.textContent = '👁 分发结果'; }
        else { refreshEmbed(); embed.togBtn.textContent = '👁 收起'; }
    });
    embed.ptsel.addEventListener('change', () => { embed.curPt = Number(embed.ptsel.value) || 1; loadPt(); });
    blk.querySelector('[data-rb="save"]').addEventListener('click', () => savePt());
    blk.querySelector('[data-rb="refresh"]').addEventListener('click', () => loadPt());
    refreshEmbed();
}

function setEmbedStat(m) { if (embed) embed.statEl.textContent = m; }

function loadPt() {
    if (!embed) return;
    const c = i2cfg();
    const pl = (c.plan || [])[embed.curPt - 1];
    embed.editor.value = (pl && pl.备注) || '';
    embed.statEl.textContent = `第${embed.curPt}点${(pl && pl.备注 && pl.备注.trim()) ? '' : '（未分发）'}`;
}

function refreshEmbed() {
    if (!embed) return;
    const c = i2cfg();
    const n = (c.tags || []).length;
    const prev = embed.ptsel.value;
    embed.ptsel.innerHTML = Array.from({ length: n }, (_, i) => {
        const pl = (c.plan || [])[i];
        const has = pl && (pl.备注 || '').trim();
        return `<option value="${i + 1}">第${i + 1}点${has ? '·已分发' : ''}</option>`;
    }).join('') || '<option value="1">（无注入点）</option>';
    if (prev && n >= Number(prev)) embed.ptsel.value = prev; else embed.ptsel.value = '1';
    embed.curPt = Number(embed.ptsel.value) || 1;
    loadPt();
    renderAllSummary();
    updateTogLabel();
}

function updateTogLabel() {
    if (!embed) return;
    const c = i2cfg();
    const plan = c.plan || [];
    const withRules = plan.filter(pl => (pl.备注 || '').includes('【触发规则】')).length;
    const chars = plan.reduce((a, pl) => a + (pl.备注 || '').length, 0);
    embed.togBtn.textContent = `👁 分发结果（${withRules}/${plan.length}点·共${chars}字）`;
}

function renderAllSummary() {
    if (!embed) return;
    const c = i2cfg();
    const plan = c.plan || [];
    const lines = [];
    for (let k = 1; k <= plan.length; k++) {
        const pl = plan[k - 1];
        lines.push(`第${k}点：\n${(pl.备注 || '').trim() ? pl.备注 : '（未分发）'}`);
    }
    embed.rawAll.textContent = lines.join('\n\n') || '（尚无注入点/方案）';
}

function savePt() {
    if (!embed) return;
    const c = i2cfg();
    const pl = (c.plan || [])[embed.curPt - 1];
    if (!pl) { embed.statEl.textContent = '❌ 该点无方案'; return; }
    pl.备注 = embed.editor.value;
    save();
    syncPlanText();
    renderAllSummary();
    updateTogLabel();
    embed.statEl.textContent = `✅ 已保存第${embed.curPt}点备注（${pl.备注.length}字）——之后的逐点生成立即带上`;
}

function syncPlanText() {
    const ta = document.querySelector('#i2_plantext');
    if (ta) ta.value = JSON.stringify(i2cfg().plan, null, 4);
}

function distribute() {
    if (!embed) return;
    const c = i2cfg();
    const rb = project().artifacts.rulebook ??= { entries: [] };
    const probe = (rb.entries || []).filter(e => !e.always && (e.keys || []).length && e.content);
    if (!(c.tags || []).length) { embed.statEl.textContent = '❌ 无注入点: 先打标'; return; }
    if (!c.plan || !c.plan.length) { embed.statEl.textContent = '❌ 无注入方案: 先 🧠 生成注入方案'; return; }
    if (c.plan.length !== c.tags.length) { embed.statEl.textContent = '❌ 方案与注入点数不一致: 重新生成方案'; return; }
    if (!probe.length) { embed.statEl.textContent = '❌ 没有可分发的探测条目（触发词为空的条目不参与）'; return; }
    const anch = Math.min(300, Math.max(80, Number(c.settings.anchorN) || 150));
    const filled = c.plan.filter(pl => (pl.备注 || '').trim()).length;
    if (filled > 0 && !confirm(`分发将覆盖 ${filled} 个点的现有备注内容(含你的手改), 继续?`)) return;
    let hitPts = 0;
    for (let k = 1; k <= c.plan.length; k++) {
        const tg = c.tags[k - 1], pl = c.plan[k - 1];
        if (!tg || !pl) continue;
        const left = c.sourceText.slice(Math.max(0, tg.pos - anch), tg.pos);
        const right = c.sourceText.slice(tg.pos + tg.len, Math.min(c.sourceText.length, tg.pos + tg.len + anch));
        const scan = left + '\u0000' + JSON.stringify({ ...pl, 备注: '' }) + '\u0000' + right;
        const hits = probe.filter(e => (e.keys || []).some(kk => scan.includes(kk)));
        pl.备注 = hits.length
            ? '【触发规则】\n' + hits.map(e => `【${e.name}】${e.content}`).join('\n') + '\n【/触发规则】'
            : '';
        if (hits.length) hitPts++;
    }
    save();
    syncPlanText();
    refreshEmbed();
    embed.statEl.textContent = `✅ 已分发: ${c.plan.length}点中${hitPts}点命中规则（未命中的点备注已清空）`;
}
