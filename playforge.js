/* P·玩法锻造 — 原库原子调整层 + 跨工程总库
 * 架构(定稿): B·玩法库(lexicon.js) 仍是唯一"联合池"provider, 本模块不注册 'lexicon:pool' → 零冲突
 * 调整 = 原位替换工程内 s3_lexicon 的原子; 替换前原版快照自动进总库, 可一键还原
 * 总库 = ext 级中转站(收进/交付/导出/导入), 不进池、无勾选语义
 * 文字锻造的新原子写入工程内「锻造」库 → 自动进联合池, 下游立即可用
 * 数据: ext.playforge = { vault: [{vid,ts,kind:'snap'|'collect',src:{project,set},baseId,baseName,atom}] }
 */
import { ext, project, save, bus, llm, isRefusalLike, safeJSON, downloadJSON, staleAfter } from './core.js';
import { maskText, unmaskText } from './mask.js';

export const id = 'playforge';
export const title = 'P·玩法锻造（调整原库原子·跨工程总库）';

/* ================= 数据层 ================= */
function pf() { ext.playforge ??= { vault: [] }; ext.playforge.vault ??= []; return ext.playforge; }
function lex() { const p = project(); p.artifacts.s3_lexicon ??= { sets: [] }; return p.artifacts.s3_lexicon; }
function findSet(n) { return lex().sets.find(s => s.name === n) || null; }
function ensureSet(n) {
    let s = findSet(n);
    if (!s) {
        s = { name: n, atoms: [] };
        lex().sets.push(s);
        const p = project();
        /* 工程若勾选过联合池(固定清单), 新库自动并入, 防止下游读不到 */
        if (Array.isArray(p.artifacts.s3_union) && p.artifacts.s3_union.length && !p.artifacts.s3_union.includes(n))
            p.artifacts.s3_union.push(n);
    }
    return s;
}
const S6 = ['接触面', '动作', '姿态', '位置', '衣物状态', '权力情绪'];
const mkId = () => 'pf_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const deep = o => JSON.parse(JSON.stringify(o));
const esc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = x => String(x ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const encKey = (set, sel) => encodeURIComponent(set + '\u0001' + sel);
const decKey = k => { const [set, sel] = String(decodeURIComponent(k)).split('\u0001'); return { set, sel }; };
const selOf = a => (a && a.id) ? 'i:' + a.id : 'n:' + (a ? a.name : '');
const beatsN = a => (a && Array.isArray(a.beats) && a.beats.length) ? a.beats.length : ((a && Array.isArray(a.steps)) ? a.steps.length : 0);

function toArr(v) {
    if (Array.isArray(v)) return v.map(x => String(x).trim()).filter(Boolean);
    if (typeof v === 'string') return v.split(/[;；\n]+/).map(s => s.trim()).filter(Boolean);
    if (v === undefined || v === null) return [];
    return [String(v).trim()].filter(Boolean);
}

/* 容错归一(字段级兜底, 永不抛错): steps旧格式⇄beats多步数组互兼容; 张力双写(tension+张力值)兼容所有下游 */
export function normalizeAtom(raw) {
    const r = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const grab = (...ks) => { for (const k of ks) { const v = r[k]; if (v !== undefined && v !== null && String(v).trim() !== '') return v; } return undefined; };
    const name = String(grab('name', '名称', '玩法名', 'atomName') ?? '').trim().slice(0, 40) || '未命名原子';
    let tension = Number(grab('tension', '张力值', '张力'));
    if (!Number.isFinite(tension)) tension = 0;
    tension = Math.max(0, Math.min(10, Math.round(tension)));
    let intensity = String(grab('intensity', '强度', '强度档位') ?? '').trim();
    if (!['轻', '中', '重'].includes(intensity)) intensity = tension >= 7 ? '重' : tension >= 4 ? '中' : '轻';
    else if (!tension) tension = { '轻': 3, '中': 5, '重': 7 }[intensity];
    const sixSrc = (r.six && typeof r.six === 'object') ? r.six : (r.六维 && typeof r.六维 === 'object' ? r.六维 : {});
    const six = {}; S6.forEach(k => { six[k] = String(sixSrc[k] ?? '').trim(); });
    let bs = grab('beats', '步骤详情', 'stepsDetailed', 'phases');
    if (!Array.isArray(bs)) bs = Array.isArray(r.steps) ? r.steps : (Array.isArray(r.步骤) ? r.步骤 : []);
    const beats = [];
    bs.forEach(b => {
        if (typeof b === 'string') { if (b.trim()) beats.push({ title: `第${beats.length + 1}步`, detail: b.trim(), reactions: [], verbal: [], clothes: '' }); return; }
        if (b && typeof b === 'object') {
            const title = String(b.title ?? b.phase ?? b.标题 ?? b.阶段 ?? b.name ?? '').trim() || `第${beats.length + 1}步`;
            const detail = String(b.detail ?? b.text ?? b.内容 ?? b.描述 ?? b.desc ?? b.body ?? '').trim();
            const reactions = toArr(b.reactions ?? b.反应 ?? b.身体反应 ?? b.reaction);
            const verbal = toArr(b.verbal ?? b.语言 ?? b.台词 ?? b.lines);
            const clothes = String(b.clothes ?? b.衣物 ?? b.衣物状态 ?? '').trim();
            if (detail || reactions.length || verbal.length) beats.push({ title, detail, reactions, verbal, clothes });
        }
    });
    const arcRaw = (r.arc && typeof r.arc === 'object') ? r.arc : {};
    const atom = {
        id: String(r.id ?? mkId()),
        name,
        tension, 张力值: tension, intensity,
        tags: toArr(grab('tags', '标签')),
        six, beats,
        steps: beats.map(b => (b.detail ? `${b.title}：${b.detail}` : b.title)),
        arc: { 铺垫: String(arcRaw.铺垫 ?? arcRaw.setup ?? '').trim(), 加速: String(arcRaw.加速 ?? arcRaw.rise ?? '').trim(), 高潮: String(arcRaw.高潮 ?? arcRaw.climax ?? '').trim(), 失败态: String(arcRaw.失败态 ?? arcRaw.fail ?? '').trim() },
        endState: String(grab('endState', '结束状态') ?? '').trim()
    };
    const verbatim = toArr(grab('verbatim', '关键句', '保真句'));
    if (verbatim.length) atom.verbatim = verbatim;
    const rawText = String(grab('raw', '原始描述', '来源描述') ?? '').trim();
    if (rawText) atom.raw = rawText;
    ['pfAdj', 'pfBase', 'variantOf', 'series', 'src', '来源'].forEach(k => { if (r[k] !== undefined && r[k] !== '') atom[k] = r[k]; });
    return atom;
}

function locateAtom(setName, sel) {
    const s = findSet(setName);
    if (!s) return null;
    const byId = sel.startsWith('i:') ? sel.slice(2) : '';
    const byName = sel.startsWith('n:') ? sel.slice(2) : '';
    const idx = s.atoms.findIndex(a => (byId ? a.id === byId : a.name === byName));
    return idx < 0 ? null : { set: s, idx, atom: s.atoms[idx] };
}
function addAtoms(setName, arr) {
    const s = ensureSet(setName);
    let n = 0;
    arr.forEach(a => {
        let nm = a.name, i = 2;
        while (s.atoms.some(x => x.name === nm)) nm = `${a.name}·${i++}`;
        s.atoms.push({ ...a, name: nm });
        n++;
    });
    return n;
}
function commit() { save(); bus.emit('lexicon:updated'); staleAfter('S3'); }

/* ================= 总库(快照/收进) ================= */
function snapFor(setName, atom) {
    const pn = project().meta.name;
    const base = atom && atom.pfBase ? String(atom.pfBase) : '';
    return pf().vault.filter(v => v.kind === 'snap' && v.src && v.src.project === pn && v.src.set === setName &&
        (base ? (v.baseId === base || v.baseName === base)
              : ((atom.id && v.baseId === atom.id) || v.baseName === atom.name)))
        .sort((a, b) => b.ts - a.ts)[0] || null;
}

/* ================= 掩码梯队生成（soft→hard） ================= */
function maskCfg() { const p = project(); p.mask ??= { level: 'soft', customWords: [] }; return p.mask; }
async function ladderJSON(payload, promptOf, label) {
    const mk = maskCfg();
    for (const lv of ['soft', 'hard']) {
        const m = maskText(payload, lv, mk.customWords || []);
        const legend = Object.entries(m.map).map(([c, w]) => `${c}=${w}`).join('；');
        const raw = await llm(promptOf(m.text, legend), { label: `${label}·${lv}` });
        if (isRefusalLike(raw)) continue;
        const j = safeJSON(unmaskText(String(raw || ''), m.map));
        if (j) return j;
    }
    return null;
}

/* ================= 提示词 ================= */
const DEEPEN_PROMPT = (txt, legend) => `你是玩法原子深化器。把给定的简陋/旧版原子扩写成细节保真的多步原子。只输出一个JSON对象(不带markdown不解释), 字段同构:
{"name","tension","intensity","tags","six":{六维},"beats":[{"title","detail","reactions":[],"verbal":[],"clothes"}],"arc":{"铺垫","加速","高潮","失败态"},"endState"}
深化铁律:
1. beats 扩成 5~10 步(输入只有≤3步也必须扩), 完整弧线: 进入铺垫→升温→变化/换位→小顶→再升级→收尾
2. 每步 detail 2~4句: 具体身体动作/部位接触/节奏快慢/角度深浅/姿势变化; 禁抽象词堆砌
3. 每步 reactions≥1(部位+反应+时机), 全程 verbal≥2, clothes 逐步衣物状态学(哪层被推上/哪扣被解开/半掩角度)
4. 输入原子的既有信息(名称/六维/已有步骤/标签/关键句)全部保留, 只扩展不改性质
5. 代号沿用【代号对照】原样书写, 禁止还原
【代号对照】${legend}
【原子·已掩码】
${txt}`;

const REWRITE_PROMPT = (dir) => (txt, legend) => `你是玩法原子改写器。按用户的【方向】对给定原子做变形改写(换核心动作/换节奏/换主导关系均可), 但保持原子结构完整。只输出一个JSON对象(字段同上)。
铁律:
1. beats 保持 5~10 步与完整弧线; 每步 detail 2~4句具体身体动作; reactions/verbal/clothes 同深化标准
2. 改写后必须仍是"同一玩法的变体", 不得变成另一个毫无关系的玩法
3. 输入原子里的关键句(若有)尽量保留或自然化用
4. 代号沿用【代号对照】原样书写, 禁止还原
【方向】${dir || '（无——做一次有新意的同族变体）'}
【代号对照】${legend}
【原子·已掩码】
${txt}`;

function forgePromptOf(nSel, req) {
    return (txt, legend) => `你是「玩法原子锻造器」。把用户的玩法描述锻造成结构化"玩法原子"(NSFW·细节保真是最高铁律)。
【输出格式】只输出JSON数组(不要markdown不要解释), 每项:
{"name":"玩法名(≤12字)","tension":5,"intensity":"轻|中|重","tags":["部位/场景/类型"],
 "six":{"接触面":"","动作":"","姿态":"","位置":"","衣物状态":"","权力情绪":""},
 "beats":[
   {"title":"步骤名","detail":"具体身体动作: 部位接触/节奏快慢/角度深浅/姿势变化, 2~4句","reactions":["部位+反应+时机"],"verbal":["触发→回应"],"clothes":"本步衣物状态"}
 ],
 "arc":{"铺垫":"","加速":"","高潮":"","失败态":""},"endState":"结束时身体/衣物/关系状态"}
【保真铁律】
1. 用户描述里的具体细节(动作/部位/节奏/道具/对白/场景)一字不丢, 全部编入 beats; 禁止抽象化, 禁止省略, 禁止"净化"
2. beats 共4~10步, 禁止只写3步; 弧线=进入铺垫→升温→变化或换位→小顶→再升级→收尾
3. 每步 reactions≥1; 全程 verbal≥2; clothes 逐步衣物状态学
4. tension: 轻≤3 中4-6 重≥7, 与 intensity 一致
5. 敏感词已代号化: 输出一律沿用【代号对照】的代号原样书写, 禁止还原
${nSel === 'auto' ? '6. 若描述包含多个独立玩法, 拆成多个原子; 否则输出1个\n' : `6. 恰输出${nSel}个原子, 玩法之间不得雷同\n`}${req ? '【补充要求·优先遵守】\n' + req + '\n' : ''}【代号对照】${legend}
【用户描述·已掩码】
${txt}`;
}

/* ================= UI ================= */
const PF_CSS = `.pf-sec{border:1px solid var(--SmartThemeBorderColor,#666);border-radius:8px;padding:6px 8px;margin:8px 0}.pf-sec summary{cursor:pointer;font-weight:600}`;

let MROOT = null;
let ED = null;   /* { set, key } 当前编辑器载入的原子 */

function stat(m) { const el = MROOT && MROOT.querySelector('#pf_stat'); if (el) el.textContent = m; }
function edStat(m) { const el = MROOT && MROOT.querySelector('#pf_ed_stat'); if (el) el.textContent = m; }

export function html() {
    return `
    <div class="ne-status">做什么: 在 B·玩法库 的原库基础上调整原子——🔨AI深化(旧3步→5~10步·细节保真)/✍按方向改写/手改JSON(写错也能存), 保存时<b>原位替换</b>工程内原子, 原版自动快照进总库可↩还原。文字锻造的新原子写入「锻造」库自动进联合池。总库=跨工程中转(⬆收进/⤓交付), 不进池, 永不断下游的粮。全程自动掩码(soft→hard)。</div>

    <details class="pf-sec" open>
        <summary>① 文字锻造（自然语言 → 新原子）</summary>
        <label>玩法描述（随手写; 描述里多细就存多细; 含多个玩法可自动拆分）</label>
        <textarea id="pf_desc" class="text_pole textarea_compact" rows="5" placeholder="例: 他让她侧躺在沙发扶手上, 从耳后一路舔到膝弯, 丝袜只褪到脚踝…"></textarea>
        <div class="ns-row">
            <span>数量<select id="pf_n"><option value="auto">自动(含多玩法则拆)</option><option value="1" selected>1个</option><option value="2">2个</option><option value="3">3个</option><option value="5">5个</option></select></span>
            <span>入库到<select id="pf_target"></select></span>
        </div>
        <label>补充要求（可选: 角色/强度/禁忌/风格）</label>
        <input id="pf_req" type="text" class="text_pole" placeholder="例: 女主主动; 只写轻-中强度; 禁道具">
        <div class="ne-buttons"><button id="pf_go" class="menu_button">🔨 锻造原子</button></div>
        <div id="pf_prev" class="ne-status"></div>
    </details>

    <details class="pf-sec">
        <summary>② 调整原库原子（深化/改写/手改 → 原位替换·可还原）</summary>
        <div class="ns-row">
            <span>库<select id="pf_set"></select></span>
            <span>原子<select id="pf_atom"></select></span>
            <button id="pf_load" class="menu_button" style="flex:0 0 150px">📋 载入编辑器</button>
        </div>
        <div id="pf_ed" style="display:none;border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:6px 0"></div>
    </details>

    <details class="pf-sec">
        <summary>③ 跨工程总库（中转: 收进/交付/还原/导出导入）</summary>
        <div class="ns-row">
            <span>交付到库<input id="pf_vtarget" type="text" placeholder="留空=各条目的来源库; 不存在则新建"></span>
            <label class="menu_button" style="cursor:pointer;flex:0 0 130px">📂导入总库<input id="pf_vimp" type="file" accept=".json" style="display:none"></label>
            <button id="pf_vexport" class="menu_button" style="flex:0 0 140px">⬇导出总库</button>
            <button id="pf_vclear" class="menu_button" style="flex:0 0 140px;border-color:#a33;color:#e77">🧹清空总库</button>
        </div>
        <div id="pf_vault" class="ne-status" style="max-height:240px"></div>
    </details>
    <div id="pf_stat" class="ne-status">就绪</div>`;
}

/* ================= 渲染 ================= */
function renderSetOpts() {
    const sel = MROOT.querySelector('#pf_set');
    const tgt = MROOT.querySelector('#pf_target');
    const sets = lex().sets;
    const prevS = sel.value, prevT = tgt.value;
    sel.innerHTML = sets.map(s => `<option value="${escAttr(s.name)}">${esc(s.name)}(${s.atoms.length})</option>`).join('') || '<option value="">（无库——先在B面板导入）</option>';
    const hasForge = sets.some(s => s.name === '锻造');
    tgt.innerHTML = sets.map(s => `<option value="${escAttr(s.name)}">${esc(s.name)}</option>).join('')` + `${hasForge ? '' : '<option value="锻造">锻造(新建)</option>'}<option value="__new">➕新库…</option>`;
    if (prevS && sets.some(s => s.name === prevS)) sel.value = prevS;
    if (prevT && (sets.some(s => s.name === prevT) || prevT === '__new')) tgt.value = prevT; else tgt.value = hasForge ? '锻造' : '锻造';
    renderAtomSel();
}

function renderAtomSel() {
    const selSet = MROOT.querySelector('#pf_set');
    const selAtom = MROOT.querySelector('#pf_atom');
    const setName = selSet.value;
    const s = findSet(setName);
    const prev = selAtom.value;
    selAtom.innerHTML = (s ? s.atoms : []).map(a => {
        const adj = a.pfAdj ? '·已调整' : '';
        return `<option value="${escAttr(encKey(setName, selOf(a)))}">${esc(a.name)}·${a.intensity || '?'}·${beatsN(a)}步${adj}</option>`;
    }).join('') || '<option value="">（空库）</option>';
    if (prev && s && s.atoms.some(a => encKey(setName, selOf(a)) === prev)) selAtom.value = prev;
}

function renderEditorInfo() {
    const box = MROOT.querySelector('#pf_ed');
    if (!ED) { box.style.display = 'none'; return; }
    const loc = locateAtom(ED.set, decKey(ED.key).sel);
    if (!loc) { box.style.display = 'none'; ED = null; return; }
    const snap = snapFor(ED.set, loc.atom);
    const info = MROOT.querySelector('#pf_ed_info');
    info.innerHTML = `${esc(loc.atom.name)}｜${loc.atom.intensity || '?'}·张力${loc.atom.tension ?? loc.atom.张力值 ?? '?'}｜${beatsN(loc.atom)}步${loc.atom.pfAdj ? '｜🟢已调整(' + new Date(loc.atom.pfAdj).toLocaleString() + ')' : ''}${snap ? '｜📦总库有原版快照(可↩还原)' : ''}`;
    MROOT.querySelector('#pf_ed_restore').disabled = !snap;
}

function loadEditor() {
    const key = MROOT.querySelector('#pf_atom').value;
    if (!key) { stat('❌ 该库没有原子'); return; }
    const { set, sel } = decKey(key);
    const loc = locateAtom(set, sel);
    if (!loc) { stat('❌ 原子不存在'); return; }
    ED = { set, key };
    const box = MROOT.querySelector('#pf_ed');
    box.style.display = '';
    box.innerHTML = `
        <div class="ns-row" style="align-items:center"><span id="pf_ed_info" style="flex:1;min-width:0"></span><button class="menu_button" id="pf_ed_close" style="flex:0 0 50px">✕</button></div>
        <label>原子JSON（写错也能存: 保存时自动修复/补字段/归一化; beats=多步数组, 每步可带 reactions/verbal/clothes）</label>
        <textarea id="pf_ed_json" class="text_pole textarea_compact" rows="16">${esc(JSON.stringify(loc.atom, null, 2))}</textarea>
        <div class="ns-row">
            <span>改写方向<input id="pf_dir" type="text" class="text_pole" placeholder="例: 更慢更磨蹭 / 换成女主主导 / 加入道具"></span>
        </div>
        <div class="ne-buttons">
            <button class="menu_button" id="pf_ed_save" style="flex:0 0 190px">💾 保存替换(快照→总库)</button>
            <button class="menu_button" id="pf_ed_deep" style="flex:0 0 170px">🔨 AI深化(5~10步)</button>
            <button class="menu_button" id="pf_ed_rewri" style="flex:0 0 160px">✍ AI按方向改写</button>
            <button class="menu_button" id="pf_ed_restore" style="flex:0 0 140px">↩ 还原原版</button>
            <button class="menu_button" id="pf_ed_vault" style="flex:0 0 140px">⬆ 收进总库</button>
        </div>
        <div id="pf_ed_stat" class="ne-status"></div>`;
    MROOT.querySelector('#pf_ed_close').addEventListener('click', () => { ED = null; box.style.display = 'none'; });
    MROOT.querySelector('#pf_ed_save').addEventListener('click', () => saveReplace());
    MROOT.querySelector('#pf_ed_deep').addEventListener('click', () => aiTune(DEEPEN_PROMPT, '原子深化', '深化'));
    MROOT.querySelector('#pf_ed_rewri').addEventListener('click', () => aiTune(REWRITE_PROMPT(MROOT.querySelector('#pf_dir').value.trim()), '原子改写', '改写'));
    MROOT.querySelector('#pf_ed_restore').addEventListener('click', () => restoreEd());
    MROOT.querySelector('#pf_ed_vault').addEventListener('click', () => collectEd());
    renderEditorInfo();
    box.scrollIntoView({ block: 'nearest' });
    stat(`✅ 已载入「${locateAtom(ED.set, decKey(ED.key).sel).atom.name}」`);
}

/* ================= ② 动作 ================= */
function saveReplace() {
    if (!ED) return;
    const ta = MROOT.querySelector('#pf_ed_json');
    const j = safeJSON(ta.value);
    if (!j || Array.isArray(j)) { edStat('❌ 解析失败(文本已保留, 可继续改; 保存会自动修复常见错)'); return; }
    const loc = locateAtom(ED.set, decKey(ED.key).sel);
    if (!loc) { edStat('❌ 原库中已找不到该原子(可能被删), 请重新载入'); return; }
    const cur = loc.atom;
    const next = normalizeAtom(j);
    next.id = cur.id || next.id;                    /* 保持 id 血缘 */
    if (!cur.pfBase) next.pfBase = cur.pfBase || cur.id || cur.name;   /* 血缘锚: 还原/再调整都认它 */
    else next.pfBase = cur.pfBase;
    next.pfAdj = Date.now();
    if (!snapFor(ED.set, cur))                      /* 只存第一次的原版; 中间版不覆盖(还原永远回到真原版) */
        pf().vault.push({ vid: mkId(), ts: Date.now(), kind: 'snap', src: { project: project().meta.name, set: ED.set }, baseId: cur.id || '', baseName: cur.name, atom: deep(cur) });
    loc.set.atoms[loc.idx] = next;
    commit();
    renderSetOpts();
    const nk = encKey(ED.set, selOf(next));
    const selA = MROOT.querySelector('#pf_atom');
    if ([...selA.options].some(o => o.value === nk)) { selA.value = nk; ED.key = nk; }
    renderEditorInfo();
    /* 编辑器JSON刷新为已保存版 */
    MROOT.querySelector('#pf_ed_json').value = JSON.stringify(next, null, 2);
    edStat(`✅ 已原位替换「${next.name}」（${beatsN(next)}步）｜原版快照在总库可还原——下游(I/I2/卡锻造等)立即生效`);
    stat(`✅ 已替换「${next.name}」`);
}

async function aiTune(promptOf, label, verb) {
    if (!ED) return;
    const ta = MROOT.querySelector('#pf_ed_json');
    const j = safeJSON(ta.value);
    const base = (j && !Array.isArray(j)) ? j : (locateAtom(ED.set, decKey(ED.key).sel) || {}).atom;
    if (!base) { edStat('❌ 当前JSON无法解析且找不到原原子'); return; }
    const btn = verb === '深化' ? MROOT.querySelector('#pf_ed_deep') : MROOT.querySelector('#pf_ed_rewri');
    btn.disabled = true; const oldTxt = btn.textContent; btn.textContent = (verb === '深化' ? '⏳ 深化中…' : '⏳ 改写中…');
    edStat(`${verb}中(自动掩码)…`);
    try {
        const out = await ladderJSON(JSON.stringify(base, null, 1), promptOf, label);
        if (!out) { edStat(`❌ 两档掩码均被拦截——可换通道/弱化措辞后重试`); return; }
        const nat = normalizeAtom(out);
        nat.id = base.id || nat.id;
        if (base.pfBase) nat.pfBase = base.pfBase;
        ta.value = JSON.stringify(nat, null, 2);
        renderEditorInfo();
        edStat(`✅ ${verb}完成(→${nat.beats.length}步)——检查后点「💾 保存替换」落库`);
    } catch (e) {
        edStat(`❌ ${verb}失败: ` + ((e && e.message) || e));
    } finally {
        btn.disabled = false; btn.textContent = oldTxt;
    }
}

function restoreEd() {
    if (!ED) return;
    const loc = locateAtom(ED.set, decKey(ED.key).sel);
    if (!loc) { edStat('❌ 原库中已找不到该原子'); return; }
    const snap = snapFor(ED.set, loc.atom);
    if (!snap) { edStat('❌ 总库里没有该原子的原版快照'); return; }
    if (!confirm(`把「${loc.atom.name}」还原为调整前的原版?（当前调整版将被覆盖）`)) return;
    const restored = deep(snap.atom);
    if (!restored.id) restored.id = loc.atom.id || mkId();
    loc.set.atoms[loc.idx] = restored;
    commit();
    renderSetOpts();
    const nk = encKey(ED.set, selOf(restored));
    const selA = MROOT.querySelector('#pf_atom');
    if ([...selA.options].some(o => o.value === nk)) { selA.value = nk; ED.key = nk; }
    MROOT.querySelector('#pf_ed_json').value = JSON.stringify(restored, null, 2);
    renderEditorInfo();
    edStat(`↩ 已还原为原版（快照保留在总库）`);
    stat(`↩ 已还原「${restored.name}」`);
}

function collectEd() {
    if (!ED) return;
    const ta = MROOT.querySelector('#pf_ed_json');
    const j = safeJSON(ta.value);
    const atom = normalizeAtom((j && !Array.isArray(j)) ? j : (locateAtom(ED.set, decKey(ED.key).sel) || {}).atom);
    pf().vault.push({ vid: mkId(), ts: Date.now(), kind: 'collect', src: { project: project().meta.name, set: ED.set }, baseId: atom.id || '', baseName: atom.name, atom });
    save(); renderVault();
    edStat(`⬆ 已收进总库「${atom.name}」（可到其他工程⤓交付）`);
}

/* ================= ① 文字锻造 ================= */
async function pfForge() {
    const desc = MROOT.querySelector('#pf_desc').value.trim();
    if (!desc) { stat('❌ 先写玩法描述'); return; }
    const req = MROOT.querySelector('#pf_req').value.trim();
    const nSel = MROOT.querySelector('#pf_n').value;
    const btn = MROOT.querySelector('#pf_go');
    btn.disabled = true; btn.textContent = '⏳ 锻造中…'; stat('锻造中(soft→hard自动掩码)…');
    try {
        const payload = `【用户描述】\n${desc}\n【补充要求】\n${req || '（无）'}\n【数量】${nSel === 'auto' ? '按描述自动拆分' : nSel + '个'}`;
        const j = await ladderJSON(payload, forgePromptOf(nSel, req), '文字锻造');
        if (!j) { stat('❌ 两档掩码均被拦截: ①换线路 ②改写描述(含蓄些) ③稍后再试'); return; }
        const arr = (Array.isArray(j) ? j : [j]).map(normalizeAtom).filter(a => a.beats.length || a.steps.length);
        if (!arr.length) { stat('❌ AI返回无法解析为原子——重试一次通常即可'); return; }
        renderPrev(arr);
        stat(`✅ 锻造出${arr.length}个候选(最多${Math.max(...arr.map(a => beatsN(a)))}步)——勾选后入库`);
    } catch (e) {
        stat('❌ 锻造失败: ' + ((e && e.message) || e) + '（可换通道重试）');
    } finally {
        btn.disabled = false; btn.textContent = '🔨 锻造原子';
    }
}

function renderPrev(arr) {
    const el = MROOT.querySelector('#pf_prev');
    el.innerHTML = `<label>预览（勾选后入库到上方「入库到」所选库）</label>` +
        arr.map((a, i) => `<div class="ns-row" style="margin:2px 0"><label style="font-weight:400;display:flex;gap:6px;align-items:center"><input type="checkbox" data-pfpv="${i}" checked> <b>${esc(a.name)}</b> <span style="font-size:11px;opacity:.8">${a.intensity}·张力${a.tension}·${beatsN(a)}步${a.tags.length ? '·' + esc(a.tags.slice(0, 3).join('/')) : ''}</span></label></div>`).join('') +
        `<div class="ne-buttons"><button class="menu_button" id="pf_commit" style="flex:0 0 200px">⬇ 入库所选</button></div>`;
    el.querySelector('#pf_commit').addEventListener('click', () => {
        const sel = MROOT.querySelector('#pf_target');
        let tgtName = sel.value;
        if (tgtName === '__new') {
            tgtName = prompt('新库名:', '锻造' + (lex().sets.length + 1));
            if (!tgtName) return;
        }
        const picked = arr.filter((_, i) => el.querySelector(`[data-pfpv="${i}"]`)?.checked);
        if (!picked.length) { stat('❌ 未勾选任何原子'); return; }
        const n = addAtoms(tgtName, picked);
        commit(); renderSetOpts();
        stat(`✅ 已入库${n}个到「${tgtName}」——自动进联合池, 下游(I/I2/卡锻造等)立即可用`);
        el.innerHTML = '';
    });
}

/* ================= ③ 总库 ================= */
function renderVault() {
    const el = MROOT.querySelector('#pf_vault');
    const v = pf().vault;
    el.innerHTML = v.length ? v.slice().sort((a, b) => b.ts - a.ts).map(e => {
        const tag = e.kind === 'snap' ? '📦原版快照' : '⬆收进';
        return `<div class="ns-row" style="margin:2px 0;border-bottom:1px dashed var(--SmartThemeBorderColor,#444)">
            <label style="font-weight:400;display:flex;gap:6px;align-items:center;flex:1;min-width:0"><input type="checkbox" data-pfv="${escAttr(e.vid)}"> <b>${esc(e.atom.name || e.baseName)}</b> <span style="font-size:11px;opacity:.8">${tag}·${e.atom.intensity || '?'}·${beatsN(e.atom)}步｜来自 ${esc((e.src && e.src.project) || '?')}·${esc((e.src && e.src.set) || '?')}｜${new Date(e.ts).toLocaleString()}</span></label>
            <button class="menu_button" data-vdeli="${escAttr(e.vid)}" style="flex:0 0 150px">⤓ 交付到本工程</button>
            ${e.kind === 'snap' ? `<button class="menu_button" data-vres="${escAttr(e.vid)}" style="flex:0 0 150px">↩ 还原到来源位置</button>` : ''}
            <button class="menu_button" data-vdel="${escAttr(e.vid)}" style="flex:0 0 50px">🗑</button>
        </div>`;
    }).join('') : '（总库为空——在②里「⬆ 收进总库」，或从其他工程导入总库JSON）';
    el.querySelectorAll('button[data-vdeli]').forEach(b => b.addEventListener('click', () => deliverVault(b.dataset.vdeli)));
    el.querySelectorAll('button[data-vres]').forEach(b => b.addEventListener('click', () => restoreVault(b.dataset.vres)));
    el.querySelectorAll('button[data-vdel]').forEach(b => b.addEventListener('click', () => {
        pf().vault = pf().vault.filter(x => x.vid !== b.dataset.vdel);
        save(); renderVault(); renderEditorInfo();
    }));
}

function deliverVault(vid) {
    const e = pf().vault.find(x => x.vid === vid);
    if (!e) return;
    const tgtName = String(MROOT.querySelector('#pf_vtarget').value || '').trim() || (findSet(e.src && e.src.set) ? e.src.set : '锻造');
    const s = ensureSet(tgtName);
    const hit = (e.atom.id || e.baseId) ? s.atoms.findIndex(a => a.id && a.id === (e.atom.id || e.baseId)) : -1;
    let msg;
    if (hit >= 0) {
        const old = s.atoms[hit];
        if (!pf().vault.some(x => x.kind === 'snap' && x.src && x.src.project === project().meta.name && x.src.set === tgtName && x.baseId === old.id))
            pf().vault.push({ vid: mkId(), ts: Date.now(), kind: 'snap', src: { project: project().meta.name, set: tgtName }, baseId: old.id || '', baseName: old.name, atom: deep(old) });
        s.atoms[hit] = normalizeAtom(e.atom);
        msg = `✅ 已按 id 原位替换「${s.atoms[hit].name}」（交付到「${tgtName}」）`;
    } else {
        const n = addAtoms(tgtName, [normalizeAtom(e.atom)]);
        msg = `✅ 已交付${n}个原子到「${tgtName}」`;
    }
    commit(); renderSetOpts(); renderVault();
    stat(msg + '——下游立即可用');
}

function restoreVault(vid) {
    const e = pf().vault.find(x => x.vid === vid);
    if (!e) return;
    const pn = project().meta.name;
    const setName = (e.src && e.src.project === pn) ? e.src.set : null;
    if (!setName || !findSet(setName)) { stat('❌ 来源库不在当前工程——可用「⤓交付」把它放回本工程'); return; }
    const sel = e.baseId ? 'i:' + e.baseId : 'n:' + e.baseName;
    const loc = locateAtom(setName, sel);
    if (!loc) { stat('❌ 来源位置找不到该原子(可能已删/已改名)——可用「⤓交付」作为新原子放回'); return; }
    if (!confirm(`把「${loc.atom.name}」还原为调整前的原版?`)) return;
    const restored = deep(e.atom);
    if (!restored.id) restored.id = loc.atom.id || mkId();
    loc.set.atoms[loc.idx] = restored;
    commit(); renderSetOpts(); renderVault(); renderEditorInfo();
    stat(`↩ 已还原「${restored.name}」（${setName}）`);
}

/* ================= 挂载 ================= */
function renderAll() { renderSetOpts(); renderVault(); }

export function mount(root) {
    MROOT = root;
    document.head.insertAdjacentHTML('beforeend', `<style>${PF_CSS}</style>`);
    renderAll();

    root.querySelector('#pf_go').addEventListener('click', () => pfForge());
    root.querySelector('#pf_set').addEventListener('change', () => renderAtomSel());
    root.querySelector('#pf_load').addEventListener('click', () => loadEditor());

    root.querySelector('#pf_vexport').addEventListener('click', () => {
        downloadJSON(`玩法总库_${new Date().toISOString().slice(0, 10)}.json`, { version: 'pfv1', exportedAt: Date.now(), vault: pf().vault });
        stat('✅ 已导出总库');
    });
    root.querySelector('#pf_vimp').addEventListener('change', (ev) => {
        const f = ev.target.files[0];
        if (!f) return;
        ev.target.value = '';
        f.text().then(t => {
            const d = safeJSON(t);
            const arr = d && Array.isArray(d.vault) ? d.vault : (Array.isArray(d) ? d : null);
            if (!arr) { stat('❌ 导入失败: 无法识别的格式(应为总库导出JSON)'); return; }
            const known = new Set(pf().vault.map(x => x.vid));
            let n = 0;
            arr.forEach(e => {
                if (!e || !e.atom) return;
                if (!e.vid || known.has(e.vid)) e = { ...e, vid: mkId() };
                e.kind = e.kind === 'snap' ? 'snap' : 'collect';
                e.src = e.src || { project: '?', set: '?' };
                e.ts = e.ts || Date.now();
                pf().vault.push(e); n++;
            });
            save(); renderVault();
            stat(`✅ 导入${n}条总库条目`);
        }).catch(err => stat('❌ 读取文件失败: ' + err.message));
    });
    root.querySelector('#pf_vclear').addEventListener('click', () => {
        if (!confirm('清空总库全部条目?(不影响工程内的原子; 已无快照的调整将不可还原)')) return;
        pf().vault = [];
        save(); renderVault(); renderEditorInfo();
        stat('🧹 总库已清空');
    });

    root.querySelectorAll('details.pf-sec').forEach(d => d.addEventListener('toggle', () => {
        if (d.open) { renderSetOpts(); renderVault(); }
    }));
}
