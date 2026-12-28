/* W·路标织入 — 子程序·界面渲染
 * 职责: 原子chips / 词池chips / 已选路标列表 / 提示 / 规律库编辑 / 接线图框 / 词池管理
 * 数据与工具全部经「通道」取自主程序, 本文件无重复声明
 */
import { save, bus, downloadJSON, safeJSON } from './core.js';

export function init(通) {
    const $ = s => 通.root().querySelector(s);
    const esc = 通.esc, escAttr = 通.escAttr, enc = 通.enc, dec = 通.dec;
    let mgrMode = false;

    function renderAtomChips() {
        const box = $('#wp_atoms');
        if (!box) return;
        const q = $('#wp_atom_q').value.trim().toLowerCase();
        const w = 通.wp();
        const atoms = 通.poolAtoms().filter(a => !q || String(a.name || '').toLowerCase().includes(q));
        box.innerHTML = atoms.map(a => {
            const nm = a.name || '?';
            const sel = w.nodes.some(n => n.type === '事件' && n.text === nm);
            return `<span class="wp-chip${sel ? ' on' : ''}" data-wpa="${escAttr(nm)}">${esc(nm)}·${a.intensity || '?'}</span>`;
        }).join('') || '<span style="opacity:.6">（联合池无原子——B面板导入 / P面板锻造后自动出现）</span>';
        box.querySelectorAll('[data-wpa]').forEach(ch => ch.addEventListener('click', () => toggleNode('事件', ch.dataset.wpa)));
    }

    function renderPools() {
        const P = 通.pools();
        const w = 通.wp();
        通.TYPES.forEach(cat => {
            const box = $('#wp_ch_' + cat);
            if (!box) return;
            const words = 通.catWords(cat);
            box.innerHTML = words.map(word => {
                const sel = w.nodes.some(n => n.type === cat && n.text === word);
                const isCustom = (P[cat] || []).includes(word);
                const del = (mgrMode && isCustom)
                    ? `<button class="menu_button" data-wpdel="${escAttr(enc(cat, word))}" style="flex:0 0 34px;padding:0 4px">✕</button>`
                    : '';
                return `<span class="wp-chip${sel ? ' on' : ''}" data-wpc="${escAttr(enc(cat, word))}">${esc(word)}</span>${del}`;
            }).join('') || '<span style="opacity:.6">（空）</span>';
            box.querySelectorAll('[data-wpc]').forEach(ch => ch.addEventListener('click', () => {
                const { cat: c2, text } = dec(ch.dataset.wpc);
                toggleNode(c2, text);
            }));
            box.querySelectorAll('[data-wpdel]').forEach(b => b.addEventListener('click', () => {
                const { cat: c2, text } = dec(b.dataset.wpdel);
                const PP = 通.pools();
                PP[c2] = (PP[c2] || []).filter(x => x !== text);
                w.nodes = w.nodes.filter(n => !(n.type === c2 && n.text === text));
                save(); renderPools(); renderNodes();
            }));
        });
    }

    function toggleNode(cat, text) {
        const w = 通.wp();
        const i = w.nodes.findIndex(n => n.type === cat && n.text === text);
        if (i >= 0) w.nodes.splice(i, 1);
        else w.nodes.push({ type: cat, text });
        if (w.wantPrev) { w.preview = ''; renderPrev(); }
        save();
        renderPools(); renderAtomChips(); renderNodes();
    }

    function renderNodes() {
        const w = 通.wp();
        const el = $('#wp_nodes');
        const forced = w.orderMode === 'forced';
        el.innerHTML = w.nodes.length
            ? w.nodes.map((n, i) => `<div class="ns-row" style="margin:2px 0"><span style="flex:1;min-width:0">${forced ? (i + 1) + '. ' : '· '}[${n.type}] ${esc(n.text)}</span><button class="menu_button" data-wpn="up" data-i="${i}" style="flex:0 0 40px" ${forced ? '' : 'disabled style="opacity:.4"'}>↑</button><button class="menu_button" data-wpn="dn" data-i="${i}" style="flex:0 0 40px" ${forced ? '' : 'disabled style="opacity:.4"'}>↓</button><button class="menu_button" data-wpn="del" data-i="${i}" style="flex:0 0 40px">✕</button></div>`).join('')
            : '<span style="opacity:.7">（空——在上方点选路标; 至少1个事件类, 3~5个最自然）</span>';
        el.querySelectorAll('button[data-wpn]').forEach(b => b.addEventListener('click', () => {
            const i = Number(b.dataset.i);
            if (b.dataset.wpn === 'del') w.nodes.splice(i, 1);
            if (b.dataset.wpn === 'up' && i > 0) { const t = w.nodes[i - 1]; w.nodes[i - 1] = w.nodes[i]; w.nodes[i] = t; }
            if (b.dataset.wpn === 'dn' && i < w.nodes.length - 1) { const t = w.nodes[i + 1]; w.nodes[i + 1] = w.nodes[i]; w.nodes[i] = t; }
            save(); renderNodes(); renderPools(); renderAtomChips();
        }));
        updateHints();
    }

    function updateHints() {
        const w = 通.wp();
        const el = $('#wp_hint');
        if (!el) return;
        const tips = [];
        if (w.nodes.length && !w.nodes.some(n => n.type === '事件')) tips.push('缺少事件类路标(做什么)——生成会被拒绝');
        if (w.nodes.length && w.nodes.every(n => n.type === '事件')) tips.push('建议加1个契机/口味类路标, 不易平淡');
        if (w.nodes.length > 6) tips.push('路标偏多(>6), 建议精简至3~5');
        el.textContent = tips.join('｜');
    }

    function renderRuleLine() {
        const r = 通.rules();
        const el = $('#wp_ruleline');
        if (el) el.textContent = '当前启用: ' + Object.keys(r).map(k => `${k}${r[k] && r[k].on ? '✅' : '⬜'}`).join(' ');
    }

    function renderRules() {
        const r = 通.rules();
        const box = $('#wp_rules_box');
        box.innerHTML = Object.keys(r).map(k => `
            <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:4px 6px;margin:4px 0">
                <label style="display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" data-wprg="${escAttr(k)}" ${r[k].on ? 'checked' : ''}> ${esc(k)}</label>
                <textarea data-wprt="${escAttr(k)}" class="text_pole textarea_compact" rows="4">${esc(r[k].tx)}</textarea>
            </div>`).join('');
        box.querySelectorAll('[data-wprg]').forEach(cb => cb.addEventListener('change', () => { 通.rules()[cb.dataset.wprg].on = cb.checked; save(); renderRuleLine(); }));
        box.querySelectorAll('[data-wprt]').forEach(ta => ta.addEventListener('change', () => { 通.rules()[ta.dataset.wprt].tx = ta.value; save(); }));
    }

    function renderPrev() {
        const w = 通.wp();
        const box = $('#wp_prevbox');
        if (!box) return;
        box.style.display = w.preview ? '' : 'none';
        if (w.preview) $('#wp_prev_tx').textContent = w.preview;
    }

    /* ---- 绑定 ---- */
    $('#wp_atom_q').addEventListener('input', () => renderAtomChips());
    $('#wp_addevb').addEventListener('click', () => {
        const v = $('#wp_addev').value.trim();
        if (!v) { 通.stat('❌ 先输入自定义事件'); return; }
        toggleNode('事件', v);
        const P = 通.pools();
        if (!P['事件'].includes(v)) { P['事件'].push(v); save(); }
        $('#wp_addev').value = '';
        通.stat(`✅ 自由事件「${v}」已加入`);
    });
    通.root().querySelectorAll('[data-wpadd]').forEach(b => b.addEventListener('click', () => {
        const cat = b.dataset.wpadd;
        const inp = 通.root().querySelector('#wp_add_' + cat);
        const v = (inp.value || '').trim();
        if (!v) { 通.stat('❌ 先输入自定义词'); return; }
        const P = 通.pools();
        if (!P[cat].includes(v)) P[cat].push(v);
        toggleNode(cat, v);
        inp.value = '';
        save();
    }));
    $('#wp_mgr').addEventListener('click', () => {
        mgrMode = !mgrMode;
        $('#wp_mgr').textContent = mgrMode ? '✅ 管理模式(点自加词旁✕删除)' : '⚙ 管理词池(删除自加词)';
        renderPools();
    });
    通.root().querySelectorAll('input[name="wp_ord"]').forEach(r => r.addEventListener('change', () => {
        const chk = 通.root().querySelector('input[name="wp_ord"]:checked');
        通.wp().orderMode = chk ? chk.value : 'free';
        save(); renderNodes();
    }));
    $('#wp_wantprev').addEventListener('change', (ev) => {
        通.wp().wantPrev = ev.target.checked;
        if (!ev.target.checked) { 通.wp().preview = ''; renderPrev(); }
        save();
    });
    $('#wp_ruletg').addEventListener('click', () => {
        const box = $('#wp_rulebox');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        $('#wp_ruletg').textContent = open ? '规·规律库（点开展开）' : '规·收起规律库';
        if (!open) renderRules();
    });
    $('#wp_rdef').addEventListener('click', () => {
        if (!confirm('恢复全部规律为默认文本?')) return;
        通.恢复默认规律(); save(); renderRules(); renderRuleLine();
        通.stat('↺ 规律已恢复默认');
    });
    $('#wp_rexp').addEventListener('click', () => {
        downloadJSON('路标织入_规律配置.json', 通.rules());
        通.stat('✅ 已导出规律配置');
    });
    $('#wp_rimp').addEventListener('change', async (ev) => {
        const f = ev.target.files[0];
        if (!f) return;
        ev.target.value = '';
        try {
            const d = safeJSON(await f.text());
            if (!d || typeof d !== 'object') throw new Error('格式不对');
            const r = 通.rules();
            Object.keys(r).forEach(k => {
                if (d[k] && typeof d[k] === 'object') r[k] = { on: !!d[k].on, tx: String(d[k].tx || '') };
            });
            save(); renderRules(); renderRuleLine();
            通.stat('✅ 已导入规律配置');
        } catch (e) { 通.stat('❌ 导入失败: ' + e.message); }
    });

    bus.on('lexicon:updated', () => renderAtomChips());
    通.root().querySelectorAll('details.wp-sec').forEach(d => d.addEventListener('toggle', () => { if (d.open) renderAtomChips(); }));

    /* 注册到主程序刷新器 */
    通.注册渲染('chips', () => { renderAtomChips(); renderPools(); });
    通.注册渲染('nodes', renderNodes);
    通.注册渲染('rules', () => { renderRules(); renderRuleLine(); });
    通.注册渲染('prev', renderPrev);
    通.全部刷新();
}
