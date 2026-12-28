/* W·路标织入 — 子程序·界面渲染
 * 职责: 原子chips / 词池chips(六类·含事件·折叠·分组·限高) / 已选路标 / 提示 / 规律库编辑 / B表开关+自加词管理 / 接线图对话框
 * 数据与工具全部经「通道」取自主程序, 本文件无重复声明
 * 兼容性: 对旧骨架做了空值守卫, 第三批主程序到位后新功能自动激活
 */
import { save, bus, downloadJSON, safeJSON } from './core.js';

export function init(通) {
    const S = s => 通.root().querySelector(s);
    const esc = 通.esc, escAttr = 通.escAttr, enc = 通.enc, dec = 通.dec;
    let mgrMode = false;
    const fold = {};   /* 词池折叠状态(键: 类|组) */

    /* 守卫式接线: 元素缺失时跳过(旧骨架兼容), 不中断后续绑定 */
    function 接(sel, ev, fn) {
        try { const el = S(sel); if (el) el.addEventListener(ev, fn); }
        catch (e) { console.error('[WP-ui]', sel, e); }
    }

    /* ---- 渲染 ---- */
    function renderAtomChips() {
        const box = S('#wp_atoms');
        if (!box) return;
        const q = S('#wp_atom_q').value.trim().toLowerCase();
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
            const box = S('#wp_ch_' + cat);
            if (!box) return;                       /* 事件容器第三批到位后激活 */
            const words = 通.catWords(cat);
            /* 分组: 预置词归'预置'/'接触单元'; 自加词支持 '组名:词' 前缀 */
            const gm = {}; const order = [];
            words.forEach(word => {
                const isCustom = (P[cat] || []).includes(word);
                let g = '预置', t = word;
                if (cat === '事件') {
                    g = (通.L.CONTACT_UNITS || []).includes(word) ? '接触单元' : (isCustom ? (word.indexOf(':') > 0 ? word.slice(0, word.indexOf(':')) : '自填') : '接触单元');
                } else if (isCustom) {
                    if (word.indexOf(':') > 0) { g = word.slice(0, word.indexOf(':')); t = word.slice(word.indexOf(':') + 1); }
                    else g = '自加';
                }
                if (!gm[g]) { gm[g] = []; order.push(g); }
                gm[g].push({ full: word, t });
            });
            box.innerHTML = order.map(g => {
                const hide = fold[cat + '|' + g] ? ' style="display:none"' : '';
                const items = gm[g].map(x => {
                    const sel = w.nodes.some(n => n.type === cat && n.text === x.full);
                    const isCustom = (P[cat] || []).includes(x.full);
                    const del = (mgrMode && isCustom)
                        ? `<button class="menu_button" data-wpdel="${escAttr(enc(cat, x.full))}" style="flex:0 0 30px;padding:0 4px">✕</button>`
                        : '';
                    return `<span class="wp-chip${sel ? ' on' : ''}" data-wpc="${escAttr(enc(cat, x.full))}">${esc(x.t)}</span>${del}`;
                }).join('');
                return `<div style="margin:2px 0"><b style="font-size:11px;opacity:.75">${esc(g)}</b><div class="wp-fold"${hide}>${items}</div></div>`;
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
        /* 类头点击折叠/展开(第三批主程序的头有 id, 旧骨架自动跳过) */
        通.TYPES.forEach(cat => {
            const head = S('#wp_hd_' + cat);
            if (!head || head.dataset.bound) return;
            head.dataset.bound = '1';
            head.addEventListener('click', () => {
                const box = S('#wp_ch_' + cat);
                if (!box) return;
                box.style.display = box.style.display === 'none' ? '' : 'none';
            });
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
        const el = S('#wp_nodes');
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
        const el = S('#wp_hint');
        if (!el) return;
        const tips = [];
        if (w.nodes.length && !w.nodes.some(n => n.type === '事件')) tips.push('缺少事件类路标(做什么)——生成会被拒绝');
        if (w.nodes.length && w.nodes.every(n => n.type === '事件')) tips.push('建议加1个契机/口味类路标, 不易平淡');
        if (w.nodes.length > 6) tips.push('路标偏多(>6), 建议精简至3~5');
        el.textContent = tips.join('｜');
    }

    function renderRuleLine() {
        const r = 通.rules();
        const el = S('#wp_ruleline');
        if (el) el.textContent = '当前启用: ' + Object.keys(r).map(k => `${k}${r[k] && r[k].on ? '✅' : '⬜'}`).join(' ');
    }

    function renderRules() {
        const r = 通.rules();
        const box = S('#wp_rules_box');
        box.innerHTML = Object.keys(r).map(k => `
            <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:4px 6px;margin:4px 0">
                <label style="display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" data-wprg="${escAttr(k)}" ${r[k].on ? 'checked' : ''}> ${esc(k)}</label>
                <textarea data-wprt="${escAttr(k)}" class="text_pole textarea_compact" rows="4">${esc(r[k].tx)}</textarea>
            </div>`).join('');
        box.querySelectorAll('[data-wprg]').forEach(cb => cb.addEventListener('change', () => { 通.rules()[cb.dataset.wprg].on = cb.checked; save(); renderRuleLine(); }));
        box.querySelectorAll('[data-wprt]').forEach(ta => ta.addEventListener('change', () => { 通.rules()[ta.dataset.wprt].tx = ta.value; save(); }));
    }

    /* B表开关行 + 自加词管理 (依赖 mask2/第三批骨架, 缺失自动跳过) */
    function renderBLine() {
        const el = S('#wp_bline');
        if (!el || !通.mask2) return;
        el.textContent = 'B表掩码: ' + (通.mask2.bOn() ? '✅ 开启' : '⬜ 关闭') + '｜自加词 ' + 通.mask2.wayWords().length + ' 个';
    }
    function renderWordsMgr() {
        const box = S('#wp_words_box');
        if (!box || !通.mask2) return;
        const arr = 通.mask2.wayWords();
        box.innerHTML = arr.length ? arr.map(x => `<div class="ns-row" style="margin:2px 0"><span style="flex:1;min-width:0">[${esc(x.t || 'B')}] ${esc(x.w)} → ${esc(x.c)}${x.note ? '｜' + esc(x.note) : ''}</span><button class="menu_button" data-wxdel="${escAttr(x.c)}" style="flex:0 0 40px">✕</button></div>`).join('') : '<span style="opacity:.6">（无自加词——下方添加）</span>';
        box.querySelectorAll('[data-wxdel]').forEach(b => b.addEventListener('click', () => {
            if (!confirm('删除自加词 ' + b.dataset.wxdel + '?')) return;
            try { 通.mask2.delWayWord(b.dataset.wxdel); renderWordsMgr(); renderBLine(); } catch (e) { 通.stat('❌ ' + e.message); }
        }));
    }

    function renderPrev() {
        const w = 通.wp();
        const box = S('#wp_prevbox');
        if (!box) return;
        box.style.display = w.preview ? 'flex' : 'none';
        const tx = S('#wp_prev_tx');
        if (tx && w.preview) {
            if ('value' in tx) tx.value = w.preview; else tx.textContent = w.preview;
        }
    }

    /* ---- 绑定 ---- */
    接('#wp_atom_q', 'input', () => renderAtomChips());
    接('#wp_addevb', 'click', () => {
        const v = S('#wp_addev').value.trim();
        if (!v) { 通.stat('❌ 先输入自由事件'); return; }
        toggleNode('事件', v);
        const P = 通.pools();
        if (!P['事件'].includes(v)) { P['事件'].push(v); save(); }
        S('#wp_addev').value = '';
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
    接('#wp_mgr', 'click', () => {
        mgrMode = !mgrMode;
        S('#wp_mgr').textContent = mgrMode ? '✅ 管理模式(点自加词旁✕删除)' : '⚙ 管理词池(删除自加词)';
        renderPools();
    });
    通.root().querySelectorAll('input[name="wp_ord"]').forEach(r => r.addEventListener('change', () => {
        const chk = 通.root().querySelector('input[name="wp_ord"]:checked');
        通.wp().orderMode = chk ? chk.value : 'free';
        save(); renderNodes();
    }));
    接('#wp_wantprev', 'change', (ev) => {
        通.wp().wantPrev = ev.target.checked;
        if (!ev.target.checked) { 通.wp().preview = ''; renderPrev(); }
        save();
    });
    接('#wp_ruletg', 'click', () => {
        const box = S('#wp_rulebox');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        S('#wp_ruletg').textContent = open ? '规·规律库（点开展开）' : '规·收起规律库';
        if (!open) renderRules();
    });
    接('#wp_rdef', 'click', () => {
        if (!confirm('恢复全部规律为默认文本?')) return;
        通.恢复默认规律(); save(); renderRules(); renderRuleLine();
        通.stat('↺ 规律已恢复默认');
    });
    接('#wp_rexp', 'click', () => {
        downloadJSON('路标织入_规律配置.json', 通.rules());
        通.stat('✅ 已导出规律配置');
    });
    接('#wp_rimp', 'change', async (ev) => {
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
    /* B表开关 + 自加词管理(第三批主程序的容器, 旧骨架自动跳过) */
    接('#wp_btg', 'click', () => {
        if (!通.mask2) { 通.stat('⚠ mask2 未装载'); return; }
        通.mask2.bSet(!通.mask2.bOn()); renderBLine();
        通.stat(通.mask2.bOn() ? '✅ B表掩码已开启' : '⬜ B表掩码已关闭');
    });
    接('#wp_wmgb', 'click', () => {
        if (!通.mask2) { 通.stat('⚠ mask2 未装载'); return; }
        const box = S('#wp_words_box');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        S('#wp_wmgb').textContent = open ? '📝 自加词管理(点开展开)' : '📝 收起自加词管理';
        if (!open) renderWordsMgr();
    });
    接('#wp_wadd', 'click', () => {
        if (!通.mask2) { 通.stat('⚠ mask2 未装载'); return; }
        const w = S('#wp_wadd_w').value.trim();
        const note = S('#wp_wadd_n').value.trim();
        if (!w) { 通.stat('❌ 先输入词'); return; }
        try {
            const c = 通.mask2.nextWayCode();
            通.mask2.addWayWord(w, c, 'B', note);
            renderWordsMgr(); renderBLine();
            通.stat(`✅ 自加词「${w}」→ ${c}`);
        } catch (e) { 通.stat('❌ ' + e.message); }
    });

    bus.on('lexicon:updated', () => renderAtomChips());
    通.root().querySelectorAll('details.wp-sec').forEach(d => d.addEventListener('toggle', () => { if (d.open) renderAtomChips(); }));

    /* 注册到主程序刷新器 */
    通.注册渲染('chips', () => { renderAtomChips(); renderPools(); });
    通.注册渲染('nodes', renderNodes);
    通.注册渲染('rules', () => { renderRules(); renderRuleLine(); });
    通.注册渲染('bline', renderBLine);
    通.注册渲染('prev', renderPrev);
    通.全部刷新();
}
