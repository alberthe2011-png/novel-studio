/* W·路标织入 — 子程序·界面渲染 v3.7
 * 【v3.7·三工作区】双切换条(面板顶部+方案栏目内, 联动) / 切换守卫(生成中拦截) /
 *          切槽回填渲染器(fields) / src·frag输入防抖写槽 / anch·words·mode随槽 /
 *          useAssets·assetChar 走 wg 全局访问器(跨槽一致)
 * 其余同 v3.6c: 六类统一折叠 / ➕存入并自动选中 / ⭐存档 / 角色包+下拉 / 方案盒 / B表 / 历史+撤销
 */
import { save, bus, downloadJSON, safeJSON, project, readSmart } from './core.js';
import { 接, esc, escAttr, enc, dec, WEAVE_MARK, assetBlocks, wg, RUN, wpMeta } from './waypoint_lib.js';

export function init(通) {
    const S = s => 通.root().querySelector(s);
    let mgrMode = false;
    const catOpen = {};
    let assetBoxBuilt = false;
    let srcTimer = null, fragTimer = null;

    /* ================= 角色数据 ================= */
    function getChars() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }
    function pickChar(w) {
        const chars = getChars();
        return chars.find(c => c.name === wg('assetChar')) || chars[0] || null;
    }
    function charPackText(role, cap = 600) {
        if (!role) return '';
        const segs = [];
        const add = (head, v) => {
            if (v === undefined || v === null) return;
            const t = typeof v === 'string' ? v.trim() : JSON.stringify(v);
            if (t) segs.push(head + t);
        };
        segs.push('【角色】' + (role.name || ''));
        add('【语感库】', role.语感库);
        add('【性格】', role.personality ?? role.性格);
        add('【说话风格】', role.speech ?? role.说话风格);
        add('【关系】', role.relation ?? role.关系动力学);
        add('【台词摘录】', role.quote);
        add('【外貌】', role.appearance ?? role.外貌);
        let out = '';
        for (const s of segs) {
            if (!s.trim()) continue;
            if (out.length + s.length + 1 > cap) break;
            out += (out ? '\n' : '') + s;
        }
        if (!out && segs.length) out = segs.find(s => s.trim()).slice(0, cap);
        return out;
    }
    function roleStateText(role) {
        if (!role) return '';
        const s = role.状态卡 || {};
        return `${role.name || ''}｜关系阶段:${s.阶段 ?? 0}｜温度:${s.温度 ?? 0}｜衣着状态:${s.衣着状态 || '基准'}｜已用玩法:${(s.已用玩法 || []).join('、') || '无'}`;
    }

    /* ================= v3.7 三工作区切换条 ================= */
    function insertWsBars() {
        const rootEl = R();
        if (!rootEl.querySelector('#wp_wsbar_top')) {
            const firstSec = rootEl.querySelector('.wp-sec');
            const d = document.createElement('div');
            d.id = 'wp_wsbar_top'; d.className = 'ne-buttons'; d.style.margin = '4px 0';
            if (firstSec) firstSec.insertAdjacentElement('beforebegin', d);
            else rootEl.insertAdjacentHTML('afterbegin', '<div id="wp_wsbar_top" class="ne-buttons"></div>');
        }
        if (!rootEl.querySelector('#wp_wsbar_plan')) {
            const pb = rootEl.querySelector('#wp_planbox');
            if (pb) {
                const d = document.createElement('div');
                d.id = 'wp_wsbar_plan'; d.className = 'ne-buttons'; d.style.margin = '4px 0';
                pb.insertAdjacentElement('beforebegin', d);
            }
        }
    }
    function renderWsBar() {
        const meta = wpMeta();
        const html = meta.slots.map((s, i) => {
            const cur = i === meta.cur;
            const used = ((s.history || []).length || (s.result || '').length) ? '●' : '○';
            const nm = s.name || ('工作区' + (i + 1));
            return `<button class="menu_button" data-wsw="${i}" style="flex:0 0 auto;white-space:nowrap;${cur ? 'background:#7c3aed;border-color:#7c3aed;color:#fff' : ''}">${i + 1} ${esc(nm)} ${used}</button>`;
        }).join('') + `<button class="menu_button" data-wsren="1" style="flex:0 0 auto;white-space:nowrap" title="重命名当前工作区">✏ 重命名</button>`;
        ['wp_wsbar_top', 'wp_wsbar_plan'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.innerHTML = html;
        });
        R().querySelectorAll('[data-wsw]').forEach(b => b.addEventListener('click', () => switchWs(Number(b.dataset.wsw))));
        R().querySelectorAll('[data-wsren]').forEach(b => b.addEventListener('click', () => renameWs()));
    }
    function switchWs(i) {
        if (RUN.busy) { 通.stat('⏳ 生成运行中, 请等待完成后再切换工作区'); return; }
        const meta = wpMeta();
        if (i === meta.cur) return;
        clearTimeout(srcTimer); clearTimeout(fragTimer);   /* 防旧防抖写入新槽 */
        meta.cur = i;
        save();
        通.全部刷新();
        通.stat(`🔀 已切换到「${meta.slots[i].name || ('工作区' + (i + 1))}」(词池/规律/素材互通)`);
    }
    function renameWs() {
        const meta = wpMeta();
        const s = meta.slots[meta.cur];
        const n = prompt('重命名当前工作区:', s.name || ('工作区' + (meta.cur + 1)));
        if (n === null) return;
        s.name = (n || '').trim() || ('工作区' + (meta.cur + 1));
        save(); renderWsBar();
        通.stat(`✏ 已重命名为「${s.name}」`);
    }

    /* ================= ② 六类统一渲染 ================= */
    function renderPools() {
        const P = 通.pools();
        const w = 通.wp();
        const qEl = S('#wp_atom_q');
        const q = qEl ? qEl.value.trim().toLowerCase() : '';
        const CU = 通.CONTACT_UNITS();
        通.TYPES().forEach(cat => {
            const box = S('#wp_ch_' + cat);
            if (!box) return;
            const groups = [];
            if (cat === '事件') {
                const atoms = 通.poolAtoms()
                    .filter(a => !q || String(a.name || '').toLowerCase().includes(q))
                    .map(a => ({ full: a.name || '?', t: a.name || '?', atom: true, intensity: a.intensity || '?' }));
                if (atoms.length) groups.push({ g: '原子', items: atoms });
            }
            const words = 通.catWords(cat).filter(word => !q || word.toLowerCase().includes(q));
            const gm = {}; const order = [];
            words.forEach(word => {
                const isCustom = (P[cat] || []).includes(word);
                let g = cat === '事件' ? (CU.includes(word) ? '接触单元' : '自填') : '预置';
                let t = word;
                if (isCustom && word.indexOf(':') > 0) {
                    g = word.slice(0, word.indexOf(':'));
                    t = word.slice(word.indexOf(':') + 1);
                } else if (isCustom) {
                    g = '自填';
                }
                if (!gm[g]) { gm[g] = []; order.push(g); }
                gm[g].push({ full: word, t });
            });
            order.forEach(g => groups.push({ g, items: gm[g] }));
            if (q && !groups.length) {
                box.style.display = 'none';
                box.innerHTML = '';
                setArrow(cat, false);
                return;
            }
            const hits = groups.map(grp => grp.items.map(x => {
                const sel = w.nodes.some(n => n.type === cat && n.text === x.full);
                const isCustom = (P[cat] || []).includes(x.full);
                const del = (mgrMode && isCustom)
                    ? `<button class="menu_button" data-wpdel="${escAttr(enc(cat, x.full))}" style="flex:0 0 30px;padding:0 4px">✕</button>`
                    : '';
                const tip = x.atom ? `·${escAttr(x.intensity)}` : '';
                return `<span class="wp-chip${sel ? ' on' : ''} wp-c-${cat}" data-wpc="${escAttr(enc(cat, x.full))}">${esc(x.t)}${tip}</span>${del}`;
            }).join(''));
            box.innerHTML = groups.map((grp, gi) =>
                `<div style="margin:2px 0"><b style="font-size:11px;opacity:.75">${esc(grp.g)}</b><div class="wp-fold">${hits[gi]}</div></div>`
            ).join('') || '<span style="opacity:.6">(空)</span>';
            const isOpen = q ? true : !!catOpen[cat];
            box.style.display = isOpen ? '' : 'none';
            setArrow(cat, isOpen);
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
        通.TYPES().forEach(cat => {
            const head = S('#wp_hd_' + cat);
            if (!head || head.dataset.bound) return;
            head.dataset.bound = '1';
            head.addEventListener('click', () => {
                catOpen[cat] = !catOpen[cat];
                renderPools();
            });
        });
    }
    function setArrow(cat, open) {
        const head = S('#wp_hd_' + cat);
        if (head) head.textContent = head.textContent.replace(/^[▾▸]/, open ? '▾' : '▸');
    }

    function toggleNode(cat, text) {
        const w = 通.wp();
        const i = w.nodes.findIndex(n => n.type === cat && n.text === text);
        if (i >= 0) w.nodes.splice(i, 1);
        else w.nodes.push({ type: cat, text });
        save();
        renderPools(); renderNodes();
        if (wg('useAssets') !== false) renderAssets();
    }

    function starNode(i) {
        const w = 通.wp();
        const n = w.nodes[i];
        if (!n) return;
        const P = 通.pools();
        if (P[n.type].includes(n.text)) { 通.stat(`「${n.text}」已在${n.type}词池中, 无需重复存档`); return; }
        P[n.type].push(n.text);
        save();
        renderPools();
        通.stat(`⭐ 已存档「${n.text}」到${n.type}词池——该分类标题下可见, 跨工程可用`);
    }

    function renderNodes() {
        const w = 通.wp();
        const el = S('#wp_nodes');
        const forced = w.orderMode === 'forced';
        el.innerHTML = w.nodes.length
            ? w.nodes.map((n, i) => `<div class="ns-row" style="margin:2px 0"><span style="flex:1;min-width:0">${forced ? (i + 1) + '. ' : '· '}[${n.type}] ${esc(n.text)}</span><button class="menu_button" data-wstar="${i}" style="flex:0 0 44px" title="存档入对应类词池(跨工程)">⭐</button><button class="menu_button" data-wpn="up" data-i="${i}" style="flex:0 0 40px" ${forced ? '' : 'disabled style="opacity:.4"'}>↑</button><button class="menu_button" data-wpn="dn" data-i="${i}" style="flex:0 0 40px" ${forced ? '' : 'disabled style="opacity:.4"'}>↓</button><button class="menu_button" data-wpn="del" data-i="${i}" style="flex:0 0 40px">✕</button></div>`).join('')
            : '<span style="opacity:.7">(空——在上方点选路标; 至少1个事件类, 3~5个最自然)</span>';
        el.querySelectorAll('[data-wstar]').forEach(b => b.addEventListener('click', (ev) => {
            ev.stopPropagation();
            starNode(Number(b.dataset.wstar));
        }));
        el.querySelectorAll('button[data-wpn]').forEach(b => b.addEventListener('click', () => {
            const i = Number(b.dataset.i);
            if (b.dataset.wpn === 'del') w.nodes.splice(i, 1);
            if (b.dataset.wpn === 'up' && i > 0) { const t = w.nodes[i - 1]; w.nodes[i - 1] = w.nodes[i]; w.nodes[i] = t; }
            if (b.dataset.wpn === 'dn' && i < w.nodes.length - 1) { const t = w.nodes[i + 1]; w.nodes[i + 1] = w.nodes[i]; w.nodes[i] = t; }
            save(); renderNodes(); renderPools();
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

    /* 【B】B表 */
    function renderB() {
        const btn = S('#wp_btg');
        if (btn) btn.textContent = 通.mask2 ? `🅱 B表掩码: ${通.mask2.bOn() ? '✅' : '⬜'}` : '🅱 B表掩码: 不可用';
        const line = S('#wp_bline');
        if (line) line.textContent = 通.mask2
            ? `B表叠加${通.mask2.bOn() ? '生效中' : '已关闭'}｜自加词 ${通.mask2.wayWords().length} 个｜预置19词`
            : 'mask2 未加载, 已回退A表';
    }
    function renderWList() {
        const el = S('#wp_wlist');
        if (!el) return;
        const arr = 通.mask2 ? 通.mask2.wayWords() : [];
        el.innerHTML = arr.length
            ? arr.map(x => `<div class="wp-hrow" style="cursor:default"><span style="flex:1;min-width:0">${esc(x.w)} <span style="opacity:.6">${escAttr(x.c)}${x.note ? ' · ' + esc(x.note) : ''}</span></span><button class="menu_button" data-wxdel="${escAttr(x.c)}" style="flex:0 0 40px">✕</button></div>`).join('')
            : '(无自加词)';
        el.querySelectorAll('[data-wxdel]').forEach(b => b.addEventListener('click', () => {
            if (!通.mask2) return;
            try { 通.mask2.delWayWord(b.dataset.wxdel); renderWList(); renderB(); 通.stat('🗑 已删除自加词'); }
            catch (e) { 通.stat('❌ ' + e.message); }
        }));
    }

    /* 【F】素材状态行 */
    function renderAssets() {
        const el = S('#wp_assets_line');
        if (!el) return;
        const w = 通.wp();
        if (wg('useAssets') === false) { el.textContent = '📎素材增强: 关(纯路标+上下文模式)'; return; }
        const A = assetBlocks(w.nodes || []);
        const cfg = w.assetCfg || {};
        const role = pickChar(w);
        const onN = ['style', 'speech', 'state', 'atoms'].filter(k => cfg[k] !== false).length;
        el.textContent = `📎素材增强: 开｜角色:${role ? role.name : '(无)'}｜启用${onN}/4类｜文风${A.style.text ? '✓' : '✗'} 角色包${charPackText(role) ? '✓' : '✗'} 状态${roleStateText(role) ? '✓' : '✗'} 原子${A.atoms.names.length}个｜✏可查看/编辑`;
    }

    /* 【F】素材详情面板 */
    function buildAssetRows() {
        const box = S('#wp_assetrows');
        if (!box) return;
        const w = 通.wp();
        const A = assetBlocks(w.nodes || []);
        const cfg = w.assetCfg || {};
        const ov = w.assetOv || {};
        const sel = w.atomSel || {};
        const role = pickChar(w);
        const autoSpeech = charPackText(role);
        const autoState = roleStateText(role);
        const chars = getChars();
        const curChar = wg('assetChar') || (chars[0] || {}).name || '';
        const charSelHtml = `<select data-achar class="text_pole" style="max-width:170px">${chars.length
            ? chars.map(c => `<option value="${escAttr(c.name)}" ${curChar === c.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')
            : '<option>(无角色——先到C·角色导入)</option>'}</select>`;
        const defs = [
            ['style', '文风锚', A.style.text],
            ['speech', '角色包', autoSpeech],
            ['state', '状态卡', autoState],
            ['atoms', '事件原子细节', A.atoms.text]
        ];
        box.innerHTML = defs.map(([k, nm, auto]) => {
            const on = cfg[k] !== false;
            const ovt = String(ov[k] || '');
            const shown = ovt || auto;
            const statTxt = ovt ? '已改(不再自动跟随)' : (auto ? `自动 ${auto.length}字` : '(无内容)');
            const atomsExtra = (k === 'atoms')
                ? (A.atoms.names.length
                    ? `<div style="margin:3px 0">${A.atoms.names.map(nm2 => `<span class="wp-chip${sel[nm2] !== false ? ' on' : ''}" data-asel="${escAttr(nm2)}">${esc(nm2)}</span>`).join('')}<span style="font-size:11px;opacity:.6;margin-left:4px">点选=带/不带该原子细节</span></div>`
                    : '<div style="opacity:.6;font-size:11px;margin:3px 0">(无命中原子——事件路标需与联合池原子同名)</div>')
                : '';
            const charSel = (k === 'speech')
                ? `<span style="display:flex;gap:6px;align-items:center">角色 ${charSelHtml}</span>`
                : '';
            return `<div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:4px 6px;margin:4px 0">
                <label style="display:flex;gap:6px;align-items:center;font-weight:600;flex-wrap:wrap"><input type="checkbox" data-acfg="${k}" ${on ? 'checked' : ''}> ${esc(nm)} ${charSel} <span data-astat="${k}" style="font-size:11px;opacity:.7;font-weight:400">${statTxt}</span></label>
                ${atomsExtra}
                <textarea data-aov="${k}" class="text_pole textarea_compact" rows="3" placeholder="留空=自动抓取; 改动后点💾保存即覆盖冻结">${esc(shown)}</textarea>
            </div>`;
        }).join('');
        box.querySelectorAll('[data-acfg]').forEach(cb => cb.addEventListener('change', () => {
            const w2 = 通.wp();
            (w2.assetCfg ??= {})[cb.dataset.acfg] = cb.checked;
            save();
            renderAssets();
        }));
        box.querySelectorAll('[data-achar]').forEach(sel => sel.addEventListener('change', () => {
            wg('assetChar', sel.value);
            const role = getChars().find(c => c.name === sel.value) || null;
            const w2 = 通.wp();
            (w2.assetOv ??= {});
            w2.assetOv.speech = charPackText(role);
            w2.assetOv.state = roleStateText(role);
            save();
            const taS = box.querySelector('[data-aov="speech"]');
            if (taS) taS.value = w2.assetOv.speech;
            const stS = box.querySelector('[data-astat="speech"]');
            if (stS) stS.textContent = '已改(角色包·所选角色)';
            const taT = box.querySelector('[data-aov="state"]');
            if (taT) taT.value = w2.assetOv.state;
            const stT = box.querySelector('[data-astat="state"]');
            if (stT) stT.textContent = '已改(状态卡·所选角色)';
            renderAssets();
            通.stat(`🎭 角色包/状态卡已切换为「${sel.value}」——下织入立即生效(三工作区共用)`);
        }));
        box.querySelectorAll('[data-asel]').forEach(ch => ch.addEventListener('click', () => {
            const w2 = 通.wp();
            (w2.atomSel ??= {})[ch.dataset.asel] = (w2.atomSel[ch.dataset.asel] === false) ? true : false;
            ch.classList.toggle('on', w2.atomSel[ch.dataset.asel] !== false);
            save();
        }));
    }
    function reloadAssetRows() { buildAssetRows(); }

    /* 【D】方案历史 */
    function renderPlanHist() {
        const el = S('#wp_planhist');
        if (!el) return;
        const w = 通.wp();
        const arr = w.planHist || [];
        el.innerHTML = arr.length
            ? arr.slice().reverse().map((h, ri) => {
                const i = arr.length - 1 - ri;
                return `<div class="wp-hrow" data-phi="${i}">🧭 ${new Date(h.ts).toLocaleTimeString()}｜${esc(String(h.text || '').slice(0, 40))}…｜点击回看</div>`;
            }).join('')
            : '(暂无方案历史——🧭生成的每版方案自动入档)';
        el.querySelectorAll('[data-phi]').forEach(row => row.addEventListener('click', () => {
            const h = ((通.wp().planHist) || [])[Number(row.dataset.phi)];
            if (!h) return;
            const tx = S('#wp_plan_tx');
            if (tx) tx.value = h.text;
            通.wp().plan = h.text; save();
            通.stat('👁 已回看历史方案(可继续编辑微调)');
        }));
    }

    /* 【项7】生成/写回历史 */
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

    /* ---- 绑定 ---- */
    const R = () => 通.root();

    /* 【v3.7】双切换条插入 + 初始渲染 */
    insertWsBars();

    /* 【v3.6c·接线指令】动态插入🧭按钮下方 */
    (function insertPlanReq() {
        const planBtn = S('#wp_plan');
        if (!planBtn || S('#wp_planreq')) return;
        const wrap = document.createElement('div');
        wrap.innerHTML = `
            <label>接线指令(可选·生成方案时随路标交给AI: 重点/注意事项/如何调整)</label>
            <textarea id="wp_planreq" class="text_pole textarea_compact" rows="3" placeholder="例: 深夜浴室场景, 重点写羞耻感; 中途安排一次差点被发现的转折; 结尾收快一点; 避免道具与第三人登场"></textarea>`;
        const btnRow = planBtn.closest('.ne-buttons');
        if (btnRow) btnRow.insertAdjacentElement('afterend', wrap);
        else planBtn.insertAdjacentElement('afterend', wrap);
    })();
    const reqTa = S('#wp_planreq');
    if (reqTa) {
        reqTa.value = 通.wp().planReq || '';
        reqTa.addEventListener('change', () => {
            通.wp().planReq = reqTa.value;
            save();
            通.stat('📝 接线指令已保存——下次🧭生成方案时随路标交给AI');
        });
    }

    /* 【v3.7】输入防抖写槽(手编内容不再依赖载入按钮) */
    接(R(), '#wp_src', 'input', () => {
        clearTimeout(srcTimer);
        srcTimer = setTimeout(() => { 通.wp().src = S('#wp_src').value; save(); 通.updateSrcLen(); }, 500);
    });
    接(R(), '#wp_frag', 'input', () => {
        clearTimeout(fragTimer);
        fragTimer = setTimeout(() => { 通.wp().frag = S('#wp_frag').value; save(); }, 500);
    });
    /* 【v3.7】参数随槽 */
    [['#wp_anch', 'anch', 300], ['#wp_words', 'words', 800]].forEach(([sel, key, dft]) => {
        接(R(), sel, 'change', (ev) => { 通.wp()[key] = Number(ev.target.value) || dft; save(); });
    });
    接(R(), '#wp_mode', 'change', (ev) => { 通.wp().mode = ev.target.value; save(); });

    接(R(), '#wp_atom_q', 'input', () => renderPools());
    ['事件', '契机', '转折', '口味', '事后', '定位'].forEach(cat => {
        const btnSel = cat === '事件' ? '#wp_addevb' : `[data-wpadd="${cat}"]`;
        const inpSel = cat === '事件' ? '#wp_addev' : '#wp_add_' + cat;
        接(R(), btnSel, 'click', () => {
            const inp = R().querySelector(inpSel);
            const v = ((inp && inp.value) || '').trim();
            if (!v) { 通.stat('❌ 先输入描述'); return; }
            const w = 通.wp();
            const P = 通.pools();
            if (!P[cat].includes(v)) P[cat].push(v);
            if (!w.nodes.some(n => n.type === cat && n.text === v)) w.nodes.push({ type: cat, text: v });
            save();
            if (inp) inp.value = '';
            catOpen[cat] = true;
            renderPools(); renderNodes();
            if (wg('useAssets') !== false) renderAssets();
            通.stat(`➕ 「${v}」已存入${cat}词池并选中——③总栏目可见, 跨工程可用`);
        });
    });
    接(R(), '#wp_mgr', 'click', () => {
        mgrMode = !mgrMode;
        S('#wp_mgr').textContent = mgrMode ? '✅ 管理模式(点自加词旁✕删除)' : '⚙ 管理词池(删除自加词)';
        renderPools();
    });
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
    /* 文本五件套 */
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
    接(R(), '#wp_mark', 'click', () => {
        const ta = S('#wp_frag');
        const pos = ta.selectionStart ?? ta.value.length;
        ta.value = ta.value.slice(0, pos) + WEAVE_MARK + ta.value.slice(pos);
        ta.focus();
        try { ta.setSelectionRange(pos + 1, pos + 1); } catch (e) {}
        通.stat('📍 已插入织入点标记 ‸(生成时新内容将拼接在此处; 写回/入库内容不含标记)');
    });
    /* 掩码档位存档 */
    接(R(), '#wp_gen', 'change', (ev) => {
        通.wp().genMode = ev.target.value;
        save();
        通.stat(`掩码档位: ${{ 'masked-soft': '掩码soft', 'masked-hard': '掩码hard', 'plain': '明文' }[ev.target.value] || ev.target.value}`);
    });
    /* 素材增强总开关(全局·跨槽) */
    接(R(), '#wp_useassets', 'change', (ev) => {
        wg('useAssets', ev.target.checked);
        renderAssets();
    });
    /* B表开关 / 自加词 */
    接(R(), '#wp_btg', 'click', () => {
        if (!通.mask2) { 通.stat('❌ mask2 未加载, B表不可用'); return; }
        通.mask2.bSet(!通.mask2.bOn());
        renderB();
        通.stat(`🅱 B表掩码已${通.mask2.bOn() ? '开启(身体部位词叠加)' : '关闭(仅A表)'}`);
    });
    接(R(), '#wp_wmgb', 'click', () => {
        const box = S('#wp_words_box');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        if (!open) { renderWList(); renderB(); }
    });
    接(R(), '#wp_wadd', 'click', () => {
        if (!通.mask2) { 通.stat('❌ mask2 未加载'); return; }
        const wv = (S('#wp_wadd_w').value || '').trim();
        const nv = (S('#wp_wadd_n').value || '').trim();
        if (!wv) { 通.stat('❌ 先输入新词'); return; }
        try {
            const e = 通.mask2.addWayWord(wv, 通.mask2.nextWayCode(), 'B', nv);
            S('#wp_wadd_w').value = '';
            S('#wp_wadd_n').value = '';
            renderWList(); renderB();
            通.stat(`✅ 已添加「${e.w}」→ 代号 ${e.c}(织入掩码立即生效)`);
        } catch (e2) { 通.stat('❌ 添加失败: ' + e2.message); }
    });
    /* 【E】全部存档 */
    接(R(), '#wp_starall', 'click', () => {
        const w = 通.wp();
        if (!w.nodes.length) { 通.stat('❌ 没有已选路标'); return; }
        const P = 通.pools();
        let n = 0;
        w.nodes.forEach(nd => { if (!P[nd.type].includes(nd.text)) { P[nd.type].push(nd.text); n++; } });
        save(); renderPools();
        通.stat(`⭐ 已存档${n}个新词入词池(${w.nodes.length - n}个重复跳过)——各分类标题下可见`);
    });
    /* 【D】接线方案 */
    接(R(), '#wp_plan', 'click', () => 通.发布('方案请求', {}));
    接(R(), '#wp_planopen', 'click', () => {
        const box = S('#wp_planbox');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        if (!open) {
            const w = 通.wp();
            const tx = S('#wp_plan_tx');
            if (tx && document.activeElement !== tx) tx.value = w.plan || '';
            renderPlanHist();
        }
    });
    接(R(), '#wp_plansave', 'click', () => {
        const tx = S('#wp_plan_tx');
        const w = 通.wp();
        w.plan = (tx && tx.value || '').trim();
        save();
        通.stat(`💾 方案已保存(${w.plan.length}字)——「✅按此方案出正文」将按此版本执行`);
    });
    接(R(), '#wp_plango', 'click', () => {
        const tx = S('#wp_plan_tx');
        const w = 通.wp();
        w.plan = (tx && tx.value || '').trim();
        if (!w.plan) { 通.stat('❌ 方案为空——先🧭生成或在方案框手写'); return; }
        save();
        通.发布('方案出正文请求', {});
    });
    接(R(), '#wp_planhide', 'click', () => {
        const box = S('#wp_planbox');
        if (box) box.style.display = 'none';
    });
    /* 【F】素材详情面板 */
    接(R(), '#wp_assetbox_tg', 'click', () => {
        const box = S('#wp_assetbox');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        if (!open && !assetBoxBuilt) { buildAssetRows(); assetBoxBuilt = true; }
    });
    接(R(), '#wp_assetsave', 'click', () => {
        const w = 通.wp();
        const box = R().querySelector('#wp_assetrows');
        if (!box) return;
        const role = pickChar(w);
        const A = assetBlocks(w.nodes || []);
        const autoOf = {
            style: A.style.text,
            speech: charPackText(role),
            state: roleStateText(role),
            atoms: A.atoms.text
        };
        (w.assetOv ??= {});
        box.querySelectorAll('[data-aov]').forEach(ta => {
            const k = ta.dataset.aov;
            const v = ta.value.trim();
            w.assetOv[k] = (v === String(autoOf[k] || '').trim() || !v) ? '' : ta.value;
        });
        save();
        const st = S('#wp_assetstat');
        if (st) st.textContent = '✅ 素材配置已保存(角色包/状态卡基准=所选角色; 留空或与基准相同则恢复自动跟随)';
        renderAssets();
    });
    接(R(), '#wp_assetreset', 'click', () => {
        const w = 通.wp();
        w.assetOv = { style: '', speech: '', state: '', atoms: '' };
        save(); reloadAssetRows(); renderAssets();
        const st = S('#wp_assetstat');
        if (st) st.textContent = '🗑 已清除覆盖(角色包回落为第一个角色的语感库; 重选下拉即恢复角色包)';
    });
    接(R(), '#wp_assetreload', 'click', () => {
        reloadAssetRows();
        const st = S('#wp_assetstat');
        if (st) st.textContent = '🔄 已重载(编辑框=覆盖版或最新自动内容; 未保存的改动已丢弃)';
    });
    /* 【项7】历史 + 撤销 */
    接(R(), '#wp_histbtn', 'click', () => {
        const box = S('#wp_histbox');
        const open = box.style.display !== 'none';
        box.style.display = open ? 'none' : '';
        if (!open) renderHistory();
    });
    接(R(), '#wp_undo', 'click', () => 通.发布('撤销写回请求', {}));
    接(R(), '#wp_errclear', 'click', () => {
        const line = S('#wp_errline');
        if (line) line.textContent = '';
        const bar = S('#wp_errbar');
        if (bar) bar.style.display = 'none';
    });

    bus.on('lexicon:updated', () => { renderPools(); renderAssets(); });
    R().querySelectorAll('details.wp-sec').forEach(d => d.addEventListener('toggle', () => { if (d.open) renderPools(); }));

    /* 注册到主程序刷新器 */
    通.注册渲染('chips', () => { renderPools(); });
    通.注册渲染('nodes', renderNodes);
    通.注册渲染('rules', () => { renderRules(); renderRuleLine(); });
    通.注册渲染('assets', renderAssets);
    通.注册渲染('history', renderHistory);
    通.注册渲染('planhist', renderPlanHist);
    通.注册渲染('bmask', () => { renderB(); });
    通.注册渲染('wsbar', renderWsBar);
    /* 【v3.7】切槽回填渲染器: 把当前槽的全部字段刷回界面控件 */
    通.注册渲染('fields', () => {
        const w = 通.wp();
        const set = (sel, v) => { const el = S(sel); if (el) el.value = v; };
        set('#wp_src', w.src || '');
        set('#wp_frag', w.frag || '');
        set('#wp_kw', w.kw || '');
        set('#wp_pre', w.pre || 600);
        set('#wp_post', w.post || 200);
        set('#wp_out', w.result || '');
        set('#wp_scope', w.scope || 'ctx');
        set('#wp_gen', w.genMode || 'masked-soft');
        set('#wp_anch', w.anch || 300);
        set('#wp_words', w.words || 800);
        set('#wp_mode', w.mode || 'during');
        set('#wp_plan_tx', w.plan || '');
        const ordEl = S(`#wp_ord_${w.orderMode === 'forced' ? 'forced' : 'free'}`);
        if (ordEl) ordEl.checked = true;
        const uc = S('#wp_useassets');
        if (uc) uc.checked = wg('useAssets') !== false;
        通.updateSrcLen();
    });
    通.全部刷新();
}
