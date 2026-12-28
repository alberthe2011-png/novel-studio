/* W·路标织入 — 子程序·界面渲染 v3.4
 * 职责: 原子chips / 词池chips(六类·折叠·分组·限高·全类搜索·色标) / 已选路标 / 提示 /
 *       规律库编辑 / 📎素材状态行 / 🕘历史面板 / 文本载入(读文件/粘贴/S1/截取/取所选) / 📍织入点标记
 * 【v3.4】P0修复(接走lib版, 治愈"接 is not defined"崩溃) / P1: 文本五件套接线 /
 *          全类搜索+色标+限高220px(体验) / renderPrev随接线图域摘除(P2再回)
 */
import { save, bus, downloadJSON, safeJSON, project, readSmart } from './core.js';
import { 接, esc, escAttr, enc, dec, WEAVE_MARK } from './waypoint_lib.js';

export function init(通) {
    const S = s => 通.root().querySelector(s);
    let mgrMode = false;
    const fold = {};

    function renderAtomChips() {
        const box = S('#wp_atoms');
        if (!box) return;
        const qEl = S('#wp_atom_q');
        const q = qEl ? qEl.value.trim().toLowerCase() : '';
        const w = 通.wp();
        const atoms = 通.poolAtoms().filter(a => !q || String(a.name || '').toLowerCase().includes(q));
        box.innerHTML = atoms.map(a => {
            const nm = a.name || '?';
            const sel = w.nodes.some(n => n.type === '事件' && n.text === nm);
            return `<span class="wp-chip${sel ? ' on' : ''} wp-c-事件" data-wpa="${escAttr(nm)}">${esc(nm)}·${a.intensity || '?'}</span>`;
        }).join('') || '<span style="opacity:.6">(联合池无原子——B面板导入 / P面板锻造后自动出现)</span>';
        box.querySelectorAll('[data-wpa]').forEach(ch => ch.addEventListener('click', () => toggleNode('事件', ch.dataset.wpa)));
    }

    function renderPools() {
        const P = 通.pools();
        const w = 通.wp();
        const qEl = S('#wp_atom_q');
        const q = qEl ? qEl.value.trim().toLowerCase() : '';   /* 【体验】全类搜索: 原子+六类词池一并过滤 */
        const CU = 通.CONTACT_UNITS();
        通.TYPES.forEach(cat => {
            const box = S('#wp_ch_' + cat);
            if (!box) return;
            const words = 通.catWords(cat).filter(word => !q || word.toLowerCase().includes(q));
            const gm = {}; const order = [];
            words.forEach(word => {
                const isCustom = (P[cat] || []).includes(word);
                let g = cat === '事件' ? (CU.includes(word) ? '接触单元' : '自填') : '预置';
                let t = word;
                if (isCustom && word.indexOf(':') > 0) {
                    g = word.slice(0, word.indexOf(':'));
                    t = word.slice(word.indexOf(':') + 1);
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
                    /* 【体验】类型色标 wp-c-<类名> */
                    return `<span class="wp-chip${sel ? ' on' : ''} wp-c-${cat}" data-wpc="${escAttr(enc(cat, x.full))}">${esc(x.t)}</span>${del}`;
                }).join('');
                return `<div style="margin:2px 0"><b style="font-size:11px;opacity:.75">${esc(g)}</b><div class="wp-fold"${hide}>${items}</div></div>`;
            }).join('') || '<span style="opacity:.6">(空)</span>';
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
        /* 折叠头(【v3.4】口味/事后已补 id, 六类均可折叠) */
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
        save();
        renderPools(); renderAtomChips(); renderNodes();
        if (w.useAssets !== false) renderAssets();   /* 【项1】事件路标变动 → 原子命中数联动 */
    }

    function renderNodes() {
        const w = 通.wp();
        const el = S('#wp_nodes');
        const forced = w.orderMode === 'forced';
        el.innerHTML = w.nodes.length
            ? w.nodes.map((n, i) => `<div class="ns-row" style="margin:2px 0"><span style="flex:1;min-width:0">${forced ? (i + 1) + '. ' : '· '}[${n.type}] ${esc(n.text)}</span><button class="menu_button" data-wpn="up" data-i="${i}" style="flex:0 0 40px" ${forced ? '' : 'disabled style="opacity:.4"'}>↑</button><button class="menu_button" data-wpn="dn" data-i="${i}" style="flex:0 0 40px" ${forced ? '' : 'disabled style="opacity:.4"'}>↓</button><button class="menu_button" data-wpn="del" data-i="${i}" style="flex:0 0 40px">✕</button></div>`).join('')
            : '<span style="opacity:.7">(空——在上方点选路标; 至少1个事件类, 3~5个最自然)</span>';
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
        if (!box) return;
        box.innerHTML = Object.keys(r).map(k => `
            <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:4px 6px;margin:4px 0">
                <label style="display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" data-wprg="${escAttr(k)}" ${r[k].on ? 'checked' : ''}> ${esc(k)}</label>
                <textarea data-wprt="${escAttr(k)}" class="text_pole textarea_compact" rows="4">${esc(r[k].tx)}</textarea>
            </div>`).join('');
        box.querySelectorAll('[data-wprg]').forEach(cb => cb.addEventListener('change', () => { 通.rules()[cb.dataset.wprg].on = cb.checked; save(); renderRuleLine(); }));
        box.querySelectorAll('[data-wprt]').forEach(ta => ta.addEventListener('change', () => { 通.rules()[ta.dataset.wprt].tx = ta.value; save(); }));
    }

    /* 【项1】素材状态行(只读探测, 不取全文) */
    function renderAssets() {
        const el = S('#wp_assets_line');
        if (!el) return;
        const w = 通.wp();
        if (w.useAssets === false) { el.textContent = '📎素材增强: 关(纯路标+上下文模式)'; return; }
        let ir = {}; bus.emit('extract:ir', { set: v => { ir = v || {}; } });
        let chars = []; bus.emit('characters:list', { set: v => { chars = v || []; } });
        const hero = (chars[0] || {}).name || '';
        let speech = ''; bus.emit('characters:speech', { name: hero, set: v => { speech = v || ''; } });
        let state = ''; bus.emit('characters:stateText', { name: hero, set: v => { state = v || ''; } });
        let pool = []; bus.emit('lexicon:pool', { set: v => { pool = v || []; } });
        const hasStyle = !!(((ir.L1 || {}).samples) || []).length;
        const hasSpeech = !!String(speech || '').trim() && String(speech).trim() !== '{}';
        const hasState = !!String(state || '').trim();
        const evNames = (w.nodes || []).filter(n => n.type === '事件').map(n => n.text);
        const hits = evNames.filter(nm => pool.some(a => a.name === nm)).length;
        const missing = [!hasStyle && '文风', !hasSpeech && '语感', !hasState && '状态'].filter(Boolean);
        el.textContent = `📎素材增强: 开｜文风${hasStyle ? '✓' : '✗'} 语感${hasSpeech ? '✓' : '✗'} 状态${hasState ? '✓' : '✗'}｜事件原子命中${hits}/${evNames.length}${missing.length ? `｜缺${missing.join('/')}的块自动省略` : ''}`;
    }

    /* 【项7】历史面板: 生成条目点击=回看填结果框(不自动写回); 写回条目供↩撤销定位 */
    function renderHistory() {
        const el = S('#wp_hist');
        if (!el) return;
        const w = 通.wp();
        const arr = w.history || [];
        el.innerHTML = arr.length
            ? arr.slice().reverse().map((h, ri) => {
                const i = arr.length - 1 - ri;
                const time = new Date(h.ts).toLocaleTimeString();
                if (h.kind === 'gen') return `<div class="wp-hrow" data-hgen="${i}">🕘 ${time}｜生成 ${(h.result || '').length} 字(${esc(h.label || '?')})｜${esc(h.note || '')}｜点击回看</div>`;
                return `<div class="wp-hrow" style="opacity:.75;cursor:default">⤒ ${time}｜写回 ${(h.out || '').length} 字(源文本位置 ${h.fs})——可↩撤销</div>`;
            }).join('')
            : '(暂无历史)';
        el.querySelectorAll('[data-hgen]').forEach(row => row.addEventListener('click', () => {
            const h = ((通.wp().history) || [])[Number(row.dataset.hgen)];
            if (!h || h.kind !== 'gen') return;
            const out = S('#wp_out');
            if (out) out.value = h.result;
            通.stat('👁 已回看历史生成(结果框内容未写回; 需采用请再点 ⤒ 写回)');
        }));
    }

    /* ---- 绑定(统一走 lib 接, 自动进对账登记) ---- */
    const R = () => 通.root();

    /* ② 全类搜索(原子+词池一并过滤) */
    接(R(), '#wp_atom_q', 'input', () => { renderAtomChips(); renderPools(); });
    /* 自由事件 */
    接(R(), '#wp_addevb', 'click', () => {
        const v = S('#wp_addev').value.trim();
        if (!v) { 通.stat('❌ 先输入自由事件'); return; }
        toggleNode('事件', v);
        const P = 通.pools();
        if (!P['事件'].includes(v)) { P['事件'].push(v); save(); }
        S('#wp_addev').value = '';
        通.stat(`✅ 自由事件「${v}」已加入`);
    });
    /* 自定义词(五类; 支持 组名:词 前缀, 半角冒号) */
    ['契机', '转折', '口味', '事后', '定位'].forEach(cat => {
        接(R(), `[data-wpadd="${cat}"]`, 'click', () => {
            const inp = R().querySelector('#wp_add_' + cat);
            const v = ((inp && inp.value) || '').trim();
            if (!v) { 通.stat('❌ 先输入自定义词'); return; }
            const P = 通.pools();
            if (!P[cat].includes(v)) P[cat].push(v);
            toggleNode(cat, v);
            if (inp) inp.value = '';
            save();
        });
    });
    /* 管理模式(删自加词) */
    接(R(), '#wp_mgr', 'click', () => {
        mgrMode = !mgrMode;
        S('#wp_mgr').textContent = mgrMode ? '✅ 管理模式(点自加词旁✕删除)' : '⚙ 管理词池(删除自加词)';
        renderPools();
    });
    /* 顺序模式 */
    接(R(), 'input[name="wp_ord"]', 'change', () => {
        const chk = R().querySelector('input[name="wp_ord"]:checked');
        通.wp().orderMode = chk ? chk.value : 'free';
        save(); renderNodes();
    });
    /* 规律库 */
    接(R(), '#wp_ruletg', 'click', () => {
        const box = S('#wp_rulebox');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        S('#wp_ruletg').textContent = open ? '规·规律库(点开展开)' : '规·收起规律库';
        if (!open) renderRules();
    });
    接(R(), '#wp_rdef', 'click', () => {
        if (!confirm('恢复全部规律为默认文本?')) return;
        通.恢复默认规律(); save(); renderRules(); renderRuleLine();
        通.stat('↺ 规律已恢复默认');
    });
    接(R(), '#wp_rexp', 'click', () => {
        downloadJSON('路标织入_规律配置.json', 通.rules());
        通.stat('✅ 已导出规律配置');
    });
    接(R(), '#wp_rimp', 'change', async (ev) => {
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
    /* 【P1】① 文本载入五件套(此前全部无绑定=死按钮) */
    接(R(), '#wp_file', 'change', async (ev) => {
        const f = ev.target.files[0];
        if (!f) return;
        ev.target.value = '';
        try {
            const t = await readSmart(f);
            const w = 通.wp();
            w.src = t; save();
            S('#wp_src').value = t;
            通.updateSrcLen();
            通.stat(`✅ 已载入${t.length}字`);
        } catch (e) { 通.stat('❌ 读文件失败: ' + ((e && e.message) || e)); }
    });
    接(R(), '#wp_pastebtn', 'click', () => {
        S('#wp_src').focus();
        通.stat('👇 请把长文直接粘贴进源文本框');
    });
    接(R(), '#wp_s1', 'click', () => {
        const t = project().artifacts.s1_text || project().artifacts.s1_full || '';
        if (!t) { 通.stat('❌ 工程里没有S1文本(先到 A·解析 导入)'); return; }
        const w = 通.wp();
        w.src = t; save();
        S('#wp_src').value = t;
        通.updateSrcLen();
        通.stat(`✅ 已从S1借入${t.length}字`);
    });
    接(R(), '#wp_grab', 'click', () => {
        const w = 通.wp();
        const src = S('#wp_src').value || '';
        const kw = (S('#wp_kw').value || '').trim();
        if (!kw) { 通.stat('❌ 先填关键词'); return; }
        const pos = src.indexOf(kw);
        if (pos < 0) { 通.stat(`❌ 源文本中未找到"${kw}"`); return; }
        const pre = Math.max(0, Number(S('#wp_pre').value) || 600);
        const post = Math.max(0, Number(S('#wp_post').value) || 200);
        const s0 = Math.max(0, pos - pre), e0 = Math.min(src.length, pos + kw.length + post);
        w.kw = kw; w.pre = pre; w.post = post;
        w.frag = src.slice(s0, e0);
        w.fs = s0; w.fe = e0;
        save();
        S('#wp_frag').value = w.frag;
        通.stat(`✅ 已截取片段(${w.frag.length}字, 源文本位置${s0})——织入点默认在"${kw}"中心, 可用📍改`);
    });
    接(R(), '#wp_takesel', 'click', () => {
        const ta = S('#wp_src');
        const a = ta.selectionStart ?? -1, b = ta.selectionEnd ?? -1;
        if (b <= a) { 通.stat('❌ 先在源文本框里选中一段文字'); return; }
        const w = 通.wp();
        w.frag = ta.value.slice(a, b);
        w.fs = a; w.fe = b;
        save();
        S('#wp_frag').value = w.frag;
        通.stat(`✅ 已取所选${w.frag.length}字为片段`);
    });
    /* 【项5】📍在片段光标处插织入点标记 */
    接(R(), '#wp_mark', 'click', () => {
        const ta = S('#wp_frag');
        const pos = ta.selectionStart ?? ta.value.length;
        ta.value = ta.value.slice(0, pos) + WEAVE_MARK + ta.value.slice(pos);
        ta.focus();
        try { ta.setSelectionRange(pos + 1, pos + 1); } catch (e) {}
        通.stat('📍 已插入织入点标记 ‸(生成时新内容将拼接在此处; 写回/入库内容不含标记)');
    });
    /* 【项1】素材增强开关 */
    接(R(), '#wp_useassets', 'change', (ev) => {
        通.wp().useAssets = ev.target.checked;
        save(); renderAssets();
    });
    /* 【项7】历史面板 + 撤销写回 */
    接(R(), '#wp_histbtn', 'click', () => {
        const box = S('#wp_histbox');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        if (!open) renderHistory();
    });
    接(R(), '#wp_undo', 'click', () => 通.发布('撤销写回请求', {}));
    /* 【体验】清空累加的错误行 */
    接(R(), '#wp_errclear', 'click', () => {
        const line = S('#wp_errline');
        if (line) line.textContent = '';
        const bar = S('#wp_errbar');
        if (bar) bar.style.display = 'none';
    });

    bus.on('lexicon:updated', () => { renderAtomChips(); renderAssets(); });
    R().querySelectorAll('details.wp-sec').forEach(d => d.addEventListener('toggle', () => { if (d.open) renderAtomChips(); }));

    /* 注册到主程序刷新器 */
    通.注册渲染('chips', () => { renderAtomChips(); renderPools(); });
    通.注册渲染('nodes', renderNodes);
    通.注册渲染('rules', () => { renderRules(); renderRuleLine(); });
    通.注册渲染('assets', renderAssets);
    通.注册渲染('history', renderHistory);
    通.全部刷新();
}
