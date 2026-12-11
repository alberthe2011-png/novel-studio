import { project, save, bus, download } from './core.js';
import { maskText } from './mask.js';

export const id = 'injector';
export const title = 'I·剧情注入（往NSFW场景织入新行为）';

function cfg() {
    const p = project();
    p.artifacts.inject ??= { hits: [], curHit: -1, plain: '', masked: '' };
    return p.artifacts.inject;
}
function getPool() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
function charList() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }
function stateText(name) { let o = ''; bus.emit('characters:stateText', { name, set: v => { o = v; } }); return o; }
function speech(name) { let o = ''; bus.emit('characters:speech', { name, set: v => { o = v; } }); return o; }
function getIR() { let o = {}; bus.emit('extract:ir', { set: v => { o = v || {}; } }); return o; }

export function html() {
    return `
    <div class="ne-status">本步做什么：从已载入的全文里定位一段NSFW场景（或直接粘贴），定义要织入的新行为（如坐腿摩擦中插入舌吻/爱抚），生成一份"改写素材包"。复制给你自己的LLM，它会按原文风格把新行为无缝织进场景。程序本身不生成正文。</div>
    <label>第一步：定位原文片段（在已载入全文中搜索关键词，如"坐在他腿上"）</label>
    <div class="ns-row">
        <span>搜索关键词<input id="ij_kw" type="text" placeholder="如: 坐在他的腿上"></span>
        <span>向前取<input id="ij_pre" type="number" value="600">字</span>
        <span>向后取<input id="ij_post" type="number" value="200">字</span>
    </div>
    <div class="ne-buttons"><button id="ij_search" class="menu_button">🔍 搜索定位</button></div>
    <div id="ij_hits" class="ne-status"></div>
    <label>待改写片段（这段会被整体改写；也可直接手动粘贴任意片段）</label>
    <textarea id="ij_frag" class="text_pole textarea_compact" rows="8"></textarea>
    <label>第二步：定义要织入的新行为（玩法原子和自由描述可叠加）</label>
    <label>从玩法库选原子</label>
    <select id="ij_atom"><option value="">（不选，纯自由描述）</option></select>
    <label>自由描述（每行一个行为: 名称: 简述）</label>
    <textarea id="ij_actions" class="text_pole textarea_compact" rows="5" placeholder="舌吻: 由男方率先，从耳后游走到唇上
胸部爱抚: 隔着布料渐进到探入"></textarea>
    <label>织入方式</label>
    <select id="ij_mode">
        <option value="during">动作进行中织入（原有动作不停顿）</option>
        <option value="before">前置铺垫（由现有互动自然升级）</option>
        <option value="after">收尾延续（原动作结束后继续）</option>
    </select>
    <label>前后文锚字数（提供原文风格参照）</label>
    <input id="ij_anch" type="number" value="300">
    <div class="ne-buttons"><button id="ij_build" class="menu_button">📨 生成改写素材包（明文+掩码双版）</button></div>
    <label>明文版</label>
    <textarea id="ij_plain" class="text_pole textarea_compact" rows="10"></textarea>
    <label>掩码版（低拦截）</label>
    <textarea id="ij_masked" class="text_pole textarea_compact" rows="10"></textarea>
    <div class="ne-buttons">
        <button id="ij_copy1" class="menu_button">📋 复制明文</button>
        <button id="ij_copy2" class="menu_button">📋 复制掩码</button>
        <button id="ij_dl" class="menu_button">⬇ 下载双版</button>
    </div>`;
}

export function mount(root) {
    const p = project();
    const st = m => { root.querySelector('#ij_hits').textContent = m; };
    const pool = getPool();
    root.querySelector('#ij_atom').innerHTML = '<option value="">（不选，纯自由描述）</option>' +
        pool.map((a, i) => `<option value="${i}">${a.name || i}</option>`).join('');
    bus.on('lexicon:updated', () => {
        const pl = getPool();
        root.querySelector('#ij_atom').innerHTML = '<option value="">（不选，纯自由描述）</option>' +
            pl.map((a, i) => `<option value="${i}">${a.name || i}</option>`).join('');
    });

    root.querySelector('#ij_search').addEventListener('click', () => {
        const kw = root.querySelector('#ij_kw').value.trim();
        if (!kw) { st('请先填搜索关键词'); return; }
        const t = p.artifacts.s1_text || '';
        if (!t) { st('全文未载入：先在A面板导入文件，或直接把片段粘贴到"待改写片段"框'); return; }
        const pre = Number(root.querySelector('#ij_pre').value) || 600;
        const post = Number(root.querySelector('#ij_post').value) || 200;
        const hits = []; let i = -1;
        while ((i = t.indexOf(kw, i + 1)) !== -1) { hits.push(i); if (hits.length >= 20) break; }
        if (!hits.length) { st(`未找到"${kw}"，换个关键词`); cfg().hits = []; return; }
        cfg().hits = hits; cfg().kw = kw; cfg().pre = pre; cfg().post = post; save();
        st(`命中 ${hits.length} 处，点击下方条目选择要改写的那一处`);
        const el = root.querySelector('#ij_hits');
        el.innerHTML = hits.map((pos, n) => {
            const s = Math.max(0, pos - 20);
            const snip = t.slice(s, pos + kw.length + 20).replace(/\n/g, ' ');
            return `<div style="cursor:pointer" data-n="${n}">命中${n + 1}: …${snip}…</div>`;
        }).join('');
        el.querySelectorAll('[data-n]').forEach(dv => dv.addEventListener('click', () => {
            fillFrag(root, Number(dv.dataset.n));
        }));
    });
    [ '#ij_pre', '#ij_post' ].forEach(sel => root.querySelector(sel).addEventListener('change', () => {
        const c = cfg();
        if (c.curHit >= 0) fillFrag(root, c.curHit);
    }));
    root.querySelector('#ij_build').addEventListener('click', () => build(root));
    root.querySelector('#ij_copy1').addEventListener('click', async () => { await navigator.clipboard.writeText(root.querySelector('#ij_plain').value); });
    root.querySelector('#ij_copy2').addEventListener('click', async () => { await navigator.clipboard.writeText(root.querySelector('#ij_masked').value); });
    root.querySelector('#ij_dl').addEventListener('click', () => {
        const n = project().meta.name;
        download(`${n}_注入包_明文.txt`, root.querySelector('#ij_plain').value, 'text/plain');
        download(`${n}_注入包_掩码.txt`, root.querySelector('#ij_masked').value, 'text/plain');
    });
}

function fillFrag(root, n) {
    const p = project();
    const c = p.artifacts.inject;
    const t = p.artifacts.s1_text || '';
    const pos = c.hits[n];
    const kw = c.kw;
    const s = Math.max(0, pos - (c.pre || 600));
    const e = Math.min(t.length, pos + kw.length + (c.post || 200));
    root.querySelector('#ij_frag').value = t.slice(s, e);
    c.curHit = n; save();
    st = null;
    root.querySelector('#ij_hits').querySelectorAll('[data-n]').forEach(dv => {
        dv.style.color = Number(dv.dataset.n) === n ? '#e2a35f' : '';
    });
}

function build(root) {
    const p = project();
    const FRAG = root.querySelector('#ij_frag').value.trim();
    if (!FRAG) { root.querySelector('#ij_hits').textContent = '请先定位或粘贴待改写片段'; return; }
    const acts = [];
    const pool = getPool();
    const ai = root.querySelector('#ij_atom').value;
    if (ai !== '') {
        const a = pool[Number(ai)];
        if (a) acts.push({ name: a.name, detail: a });
    }
    root.querySelector('#ij_actions').value.split('\n').forEach(line => {
        const t = line.trim(); if (!t) return;
        const c1 = t.indexOf(':'), c2 = t.indexOf('：');
        let cut = -1;
        if (c1 >= 0 && (c2 === -1 || c1 < c2)) cut = c1;
        else if (c2 >= 0) cut = c2;
        if (cut >= 0) acts.push({ name: t.slice(0, cut).trim(), desc: t.slice(cut + 1).trim() });
        else acts.push({ name: t, desc: '' });
    });
    if (!acts.length) { root.querySelector('#ij_hits').textContent = '至少定义一个要织入的行为'; return; }
    const mode = root.querySelector('#ij_mode').value;
    const MODE_RULE = {
        during: '织入规则: 在原文动作进行到一半时自然织入，原有动作不停顿、不倒退，新行为与原动作并行展开',
        before: '织入规则: 注入行为作为原动作的前置铺垫，由片段开头的互动自然升级过渡到原动作',
        after: '织入规则: 注入行为在原文动作收尾后延续发生，情绪与身体状态承接收尾时的状态'
    };
    const MODE_LABEL = { during: '动作进行中织入', before: '前置铺垫', after: '收尾延续' };
    const anchorN = Math.max(0, Number(root.querySelector('#ij_anch').value) || 300);
    const t = p.artifacts.s1_text || '';
    const pos = t.indexOf(FRAG);
    let preA = '', postA = '';
    if (pos >= 0) {
        preA = t.slice(Math.max(0, pos - anchorN), pos);
        postA = t.slice(pos + FRAG.length, pos + FRAG.length + anchorN);
    }
    const IR = getIR();
    const L1 = IR.L1 || {};
    const list = charList();
    const hero = list[0] || { name: '女主' };
    const actText = acts.map((a, i) => `${i + 1}. ${a.name}${a.desc ? ': ' + a.desc : ''}`).join('\n');
    const atomDetail = (ai !== '' && pool[Number(ai)]) ? JSON.stringify(pool[Number(ai)], null, 2) : '';
    const packet = `【任务】把【注入行为】自然织入【待改写片段】的指定位置，输出改写后的完整片段。
【铁律】
- 织入而非插入：新行为必须由片段内既有动作/状态自然引出（体温、呼吸、眼神都可以当引子），禁止突兀切入
- 不改动原片段的情节顺序与既有对话含义，新行为只做增量
- 角色反应延续前后文的反应模式（对照【语感库】【前文锚】【后文锚】），新行为的语言触发贴合角色说话习惯
- 文风逐句对齐【前文锚】【后文锚】与【文风锚】例句
- 输出=改写后的完整片段（原文内容+织入内容一体），除织入外不做其他改写
${MODE_RULE[mode]}
【注入位置】${MODE_LABEL[mode]}
【注入行为】
${actText}
${atomDetail ? '【注入行为·结构化】\n' + atomDetail + '\n' : ''}【待改写片段·原句】
${FRAG}
${preA ? '【前文锚·原句】\n' + preA + '\n' : ''}${postA ? '【后文锚·原句】\n' + postA + '\n' : ''}【状态卡】
${stateText(hero.name) || '（无）'}
【语感库】
${speech(hero.name) || '（无）'}
【文风锚】
POV: ${(L1.pov) || '第三人称'}｜标签: ${(L1.tags || []).join('/')}
例句:
${(L1.samples || []).map(s => '- ' + s).join('\n') || '（无）'}
【输出要求】
字数≈原片段字数+注入扩写；NSFW细节保真（动作序列/身体反应/语言触发全展开，衣物装饰除外）；衣物状态学保留；结尾自然衔接【后文锚】。`;
    const m = maskText(packet, p.mask.level, p.mask.customWords);
    const c = p.artifacts.inject;
    c.plain = packet;
    c.masked = '【代号对照】' + m.legend + '\n\n' + m.text;
    save();
    root.querySelector('#ij_plain').value = c.plain;
    root.querySelector('#ij_masked').value = c.masked;
}

export function mount_done() {}
