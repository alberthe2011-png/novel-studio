/* W·路标织入 — 主程序（装载器 + 界面骨架）
 * 逻辑全在子文件: waypoint_lib.js(共享库) / waypoint_ui.js(界面) / waypoint_gen.js(生成引擎) / mask2.js(B表掩码)
 * 主程序顶层只声明: id / title / MROOT / errMsg / escH / html / mount —— 无任何逻辑函数
 * mount 分段守卫: 每段接线独立保护, 出错显示在面板顶部错误行, 不再静默死亡
 */
import { ext, project, save, readSmart } from './core.js';

export const id = 'waypoint';
export const title = 'W·路标织入（完形填空·独立文本）';

let MROOT = null;
function errMsg(e) { return String((e && e.message) || e); }
const escH = x => String(x ?? '').replace(/</g, '&lt;');

export function html() {
    return `
    <div class="ne-status">做什么: 完形填空式织入——定位一段文本(独立读文件/粘贴/S1借入, 不碰主程序) → 点选3~5个路标(六类) → LLM只生成新增正文 → 程序本地拼接原文(逐字保证)。全程掩码; 生成后逐路标验收, 缺失自动补写; 结果可⤒写回源文本连续加工。输入范围三档可选; 创作规律在「规·规律库」可调教; 掩码A表(mask.js·不动)+B表(mask2·路标用字)可开关叠加, 自加词全局跨工程。</div>

    <div class="ns-row">
        <button id="wp_ruletg" class="menu_button" style="flex:0 0 auto">规·规律库（点开展开）</button>
        <span id="wp_ruleline" style="font-size:12px;opacity:.85;align-self:center"></span>
    </div>
    <div id="wp_rulebox" style="display:none;border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:4px 0">
        <div class="ne-status">规律=每次生成自动注入的写法规则。直接改文本、拨开关即调教写法; 全局生效(跨工程)。</div>
        <div id="wp_rules_box"></div>
        <div class="ne-buttons">
            <button id="wp_rdef" class="menu_button" style="flex:0 0 140px">↺ 恢复默认规律</button>
            <button id="wp_rexp" class="menu_button" style="flex:0 0 140px">⬇ 导出规律</button>
            <label class="menu_button" style="cursor:pointer;flex:0 0 140px">📂 导入规律<input id="wp_rimp" type="file" accept=".json" style="display:none"></label>
        </div>
        <div class="ns-row">
            <button id="wp_btg" class="menu_button" style="flex:0 0 170px">🅱 B表掩码开关</button>
            <span id="wp_bline" style="font-size:12px;opacity:.85;align-self:center"></span>
        </div>
        <div class="ne-buttons">
            <button id="wp_wmgb" class="menu_button" style="flex:0 0 220px">📝 自加词管理(点开展开)</button>
        </div>
        <div id="wp_words_box" style="display:none;border-top:1px solid var(--SmartThemeBorderColor,#555);padding-top:4px">
            <div class="ns-row">
                <span>新词<input id="wp_wadd_w" type="text" class="text_pole" placeholder="例: 隔门听声"></span>
                <span>备注<input id="wp_wadd_n" type="text" class="text_pole" placeholder="可选"></span>
            </div>
            <div class="ne-buttons"><button id="wp_wadd" class="menu_button" style="flex:0 0 120px">➕ 添加(代号自动分配)</button></div>
        </div>
    </div>

    <div class="wp-sec">
        <b>① 文本（独立·不依赖主程序载入）</b>
        <div class="ne-buttons">
            <label class="menu_button" style="cursor:pointer">📂 读文件<input id="wp_file" type="file" accept=".txt,.md" style="display:none"></label>
            <button id="wp_pastebtn" class="menu_button">📋 粘贴长文</button>
            <button id="wp_s1" class="menu_button">📄 从S1借入</button>
        </div>
        <textarea id="wp_src" class="text_pole textarea_compact" rows="8" placeholder="读文件/粘贴/从S1借入——整章或整段都行, 可自由编辑"></textarea>
        <span id="wp_srclen" style="font-size:11px;opacity:.7">源文本: 0字</span>
        <div class="ns-row">
            <span>关键词(=织入点)<input id="wp_kw" type="text" class="text_pole" placeholder="在源文本中定位"></span>
            <span>前<input id="wp_pre" type="number" value="600"></span>
            <span>后<input id="wp_post" type="number" value="200"></span>
        </div>
        <div class="ne-buttons">
            <button id="wp_grab" class="menu_button">🔍 按关键词截取片段</button>
            <button id="wp_takesel" class="menu_button">✂ 取源文本中所选为片段</button>
        </div>
        <label>待改写片段（可编辑/直接粘贴; 关键词位置=织入点, 新内容由程序拼接到此处）</label>
        <textarea id="wp_frag" class="text_pole textarea_compact" rows="6"></textarea>
    </div>

    <div class="wp-sec">
        <b>② 选路标（点一下=选中, 再点=取消; 3~5个最自然; 自定义词支持 组名:词 前缀）</b>
        <b class="cat" id="wp_hd_事件">▸ 事件 · 做什么（玩法原子 + 接触单元 + 自填）——至少1个 ▾</b>
        <input id="wp_atom_q" type="text" class="text_pole" placeholder="🔍 搜原子(留空=全部)">
        <div id="wp_atoms" class="ne-status wp-fold" style="max-height:120px"></div>
        <div class="ns-row">
            <span>自由事件<input id="wp_addev" type="text" class="text_pole" placeholder="例: 车内后座 或 组名:词"></span>
            <button id="wp_addevb" class="menu_button" style="flex:0 0 60px">➕</button>
        </div>
        <div id="wp_ch_事件" class="ne-status wp-fold"></div>
        <b class="cat" id="wp_hd_契机">▸ 契机 · 为什么发生 ▾</b>
        <div id="wp_ch_契机" class="ne-status wp-fold"></div>
        <div class="ns-row"><span>自定义契机<input id="wp_add_契机" type="text" class="text_pole" placeholder="支持 组名:词"></span><button class="menu_button" data-wpadd="契机" style="flex:0 0 60px">➕</button></div>
        <b class="cat" id="wp_hd_转折">▸ 转折 · 中途变量 ▾</b>
        <div id="wp_ch_转折" class="ne-status wp-fold"></div>
        <div class="ns-row"><span>自定义转折<input id="wp_add_转折" type="text" class="text_pole" placeholder="支持 组名:词"></span><button class="menu_button" data-wpadd="转折" style="flex:0 0 60px">➕</button></div>
        <b class="cat">▸ 口味 · 氛围倾向 ▾</b>
        <div id="wp_ch_口味" class="ne-status wp-fold"></div>
        <div class="ns-row"><span>自定义口味<input id="wp_add_口味" type="text" class="text_pole" placeholder="支持 组名:词"></span><button class="menu_button" data-wpadd="口味" style="flex:0 0 60px">➕</button></div>
        <b class="cat">▸ 事后 · 事后处理（决定关系走向） ▾</b>
        <div id="wp_ch_事后" class="ne-status wp-fold"></div>
        <div class="ns-row"><span>自定义事后<input id="wp_add_事后" type="text" class="text_pole" placeholder="支持 组名:词"></span><button class="menu_button" data-wpadd="事后" style="flex:0 0 60px">➕</button></div>
        <b class="cat" id="wp_hd_定位">▸ 定位 · 循环回退装置 ▾</b>
        <div id="wp_ch_定位" class="ne-status wp-fold"></div>
        <div class="ns-row"><span>自定义定位<input id="wp_add_定位" type="text" class="text_pole" placeholder="支持 组名:词"></span><button class="menu_button" data-wpadd="定位" style="flex:0 0 60px">➕</button></div>
        <div class="ne-buttons"><button id="wp_mgr" class="menu_button" style="flex:0 0 220px">⚙ 管理词池(删除自加词)</button></div>
    </div>

    <div class="wp-sec">
        <b>③ 已选路标</b>
        <div id="wp_nodes" class="ne-status"></div>
        <div id="wp_hint" class="ne-status" style="color:#e2a35f"></div>
        <div class="ns-row">
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input type="radio" name="wp_ord" id="wp_ord_forced" value="forced">按我的顺序</label>
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input type="radio" name="wp_ord" id="wp_ord_free" value="free" checked>AI自由排列</label>
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input id="wp_wantprev" type="checkbox">先出接线图</label>
            <button id="wp_prevopen" class="menu_button" style="flex:0 0 150px">📖 查看接线图</button>
        </div>
    </div>

    <details class="wp-sec">
        <summary>参数（默认即可）</summary>
        <div class="ns-row">
            <span>输入范围<select id="wp_scope" class="text_pole"><option value="ctx">织入点上下文(默认·省)</option><option value="frag">所在片段全文</option><option value="full">全文(自动截取)</option></select></span>
            <span>前后文锚<input id="wp_anch" type="number" value="300"></span>
        </div>
        <div class="ns-row">
            <span>目标字数(新增内容)<input id="wp_words" type="number" value="800"></span>
            <span>生成模式<select id="wp_gen" class="text_pole"><option value="masked">掩码直写</option><option value="plain">明文直写</option></select></span>
        </div>
        <div class="ns-row">
            <span>织入方式<select id="wp_mode" class="text_pole"><option value="during">动作进行中织入</option><option value="before">前置铺垫</option><option value="after">收尾延续</option></select></span>
        </div>
    </details>

    <div class="ne-buttons">
        <button id="wp_go" class="menu_button">📝 织入生成（掩码·自动验收补写）</button>
        <button id="wp_clear" class="menu_button" style="flex:0 0 96px;font-size:11px;border-color:#a33;color:#e77">🧹 清空</button>
        <button id="wp_chn" class="menu_button" style="flex:0 0 170px">🔀 通道：独立API</button>
    </div>
    <div id="wp_stat" class="ne-status">就绪</div>

    <label>结果（拼接后的完整片段·可编辑）</label>
    <textarea id="wp_out" class="text_pole textarea_compact" rows="12"></textarea>
    <div class="ne-buttons">
        <button id="wp_back" class="menu_button" style="flex:0 0 240px">⤒ 写回源文本(替换原片段)</button>
        <button id="wp_copy" class="menu_button" style="flex:0 0 120px">📋 复制</button>
        <button id="wp_dlout" class="menu_button" style="flex:0 0 140px">⬇ 下载结果</button>
        <button id="wp_dlsrc" class="menu_button" style="flex:0 0 190px">⬇ 下载源文本全文</button>
    </div>

    <div id="wp_prevbox" style="display:none;position:fixed;left:0;top:0;right:0;bottom:0;background:rgba(0,0,0,.65);z-index:9990;align-items:center;justify-content:center;padding:10px">
        <div style="background:var(--grey30,#262626);border:1px solid var(--SmartThemeBorderColor,#666);border-radius:8px;padding:10px;width:min(94vw,560px);max-height:86vh;overflow:auto">
            <b>接线图（顺序 + 因果）</b>
            <div class="ne-status">可直接编辑——出正文按编辑后的版本执行; 删去的行, 对应路标本轮不验收</div>
            <textarea id="wp_prev_tx" class="text_pole textarea_compact" rows="9"></textarea>
            <div class="ne-buttons">
                <button id="wp_pv_go" class="menu_button" style="flex:0 0 170px">✅ 按此接线出正文</button>
                <button id="wp_pv_reroll" class="menu_button" style="flex:0 0 150px">🔄 重新接线</button>
                <button id="wp_pv_skip" class="menu_button" style="flex:0 0 160px">跳过, 直接生成</button>
            </div>
            <div class="ne-buttons">
                <button id="wp_pv_copy" class="menu_button" style="flex:0 0 170px">⬇ 复制接线图</button>
                <button id="wp_pv_close" class="menu_button" style="flex:0 0 120px">✕ 关闭</button>
            </div>
        </div>
    </div>`;
}

export function mount(root) {
    MROOT = root;
    const S = s => root.querySelector(s);
    /* 错误行: 面板顶部, 手机可见, 不依赖F12 */
    function 报错(m) {
        let d = MROOT.querySelector('#wp_errline');
        if (!d) {
            d = document.createElement('div');
            d.id = 'wp_errline';
            d.className = 'ne-status';
            d.style.color = '#e77';
            MROOT.insertBefore(d, MROOT.firstChild);
        }
        d.textContent = (d.textContent ? d.textContent + '\n' : '') + '❌ ' + m;
    }
    /* 分段守卫接线: 每段独立, 一段失败不影响其他段, 且错误可见 */
    function 接(sel, ev, fn) {
        try { S(sel).addEventListener(ev, fn); }
        catch (e) { 报错(`${sel} 接线失败: ${errMsg(e)}`); }
    }

    /* 共享库装载(失败可见) → 回填 → 通道 → 接线 → 子模块 */
    import('./waypoint_lib.js').then(L => {
        document.head.insertAdjacentHTML('beforeend', `<style>${L.WP_CSS}</style>`);
        const w = L.wp();
        try {
            S('#wp_src').value = w.src || '';
            S('#wp_frag').value = w.frag || '';
            S('#wp_kw').value = w.kw || '';
            S('#wp_pre').value = w.pre || 600;
            S('#wp_post').value = w.post || 200;
            S('#wp_out').value = w.result || '';
            S('#wp_scope').value = w.scope || 'ctx';
            const ordEl = S(`#wp_ord_${w.orderMode === 'forced' ? 'forced' : 'free'}`);
            if (ordEl) ordEl.checked = true;
            S('#wp_wantprev').checked = !!w.wantPrev;
        } catch (e) { 报错('回填失败: ' + errMsg(e)); }

        /* 通道: 子程序经此使用共享库与主界面 */
        const 订阅表 = {};
        const 渲染表 = {};
        const 通 = {
            root: () => MROOT,
            L,
            TYPES: L.TYPES,
            wp: () => L.wp(),
            pools: () => L.pools(),
            catWords: c => L.catWords(c),
            rules: () => L.rules(),
            恢复默认规律: () => L.恢复默认规律(),
            rulesBlockText: () => L.rulesBlockText(),
            maskCfg: () => L.maskCfg(),
            poolAtoms: () => L.poolAtoms(),
            MODE_LINE: L.MODE_LINE,
            grams: L.grams, nodeHit: L.nodeHit,
            esc: L.esc, escAttr: L.escAttr, enc: L.enc, dec: L.dec, copyText: L.copyText,
            updateSrcLen: () => L.updateSrcLen(MROOT),
            stat: m => L.stat(MROOT, m),
            订阅: (ev, fn) => { (订阅表[ev] ??= []).push(fn); },
            发布: (ev, d) => { (订阅表[ev] || []).forEach(fn => { try { fn(d); } catch (e) { console.error('[WP]·' + ev, e); } }); },
            注册渲染: (名, fn) => { 渲染表[名] = fn; },
            全部刷新: () => { Object.entries(渲染表).forEach(([名, fn]) => { try { fn(MROOT); } catch (e) { console.error('[WP]渲染·' + 名, e); } }); }
        };
        通.注册渲染('源字数', () => L.updateSrcLen(MROOT));

        /* 记c: 清空两段式确认 */
        let clearArmed = false, clearTimer = null;
        接('#wp_clear', 'click', () => {
            const b = S('#wp_clear');
            if (!clearArmed) {
                clearArmed = true;
                b.textContent = '⚠ 再点一次确认清空';
                b.style.background = '#7a1f1f';
                clearTimer = setTimeout(() => {
                    clearArmed = false;
                    const b2 = S('#wp_clear');
                    b2.textContent = '🧹 清空';
                    b2.style.background = '';
                }, 5000);
                return;
            }
            clearTimeout(clearTimer); clearArmed = false;
            b.textContent = '🧹 清空'; b.style.background = '';
            delete project().artifacts.waypoint;
            save();
            ['#wp_src', '#wp_frag', '#wp_out'].forEach(s => S(s).value = '');
            S('#wp_kw').value = '';
            S('#wp_pre').value = 600;
            S('#wp_post').value = 200;
            S('#wp_wantprev').checked = false;
            通.全部刷新();
            通.stat('🧹 已清空, 可以开始新一轮');
        });

        /* 记c: 通道切换按钮(与 chswitch 同逻辑·全局生效) */
        function chnLabel() {
            const b = S('#wp_chn');
            if (b) b.textContent = ext.api.mode === 'own' ? '🔀 通道：独立API' : '🔀 通道：酒馆主连接';
        }
        接('#wp_chn', 'click', () => {
            ext.api.mode = ext.api.mode === 'own' ? 'st' : 'own';
            save(); chnLabel();
            通.stat(`🔀 通道已切换: ${ext.api.mode === 'own' ? '独立API' : '酒馆主连接'}`);
        });
        chnLabel();

        /* ① 文本区接线（每条独立守卫） */
        接('#wp_file', 'change', async ev => {
            const f = ev.target.files[0];
            if (!f) return;
            ev.target.value = '';
            try {
                const t = await readSmart(f);
                const ta = S('#wp_src');
                ta.value = ta.value ? ta.value + '\n\n' + t : t;
                L.wp().src = ta.value; save(); 通.updateSrcLen();
                通.stat(`✅ 已读入"${f.name}"(${t.length}字)——源文本独立于主程序`);
            } catch (e) { 通.stat('❌ 读取失败: ' + e.message); }
        });
        接('#wp_pastebtn', 'click', async () => {
            try {
                const t = await navigator.clipboard.readText();
                if (t) {
                    const ta = S('#wp_src');
                    ta.value = ta.value ? ta.value + '\n\n' + t : t;
                    L.wp().src = ta.value; save(); 通.updateSrcLen();
                    通.stat('✅ 已粘贴');
                } else 通.stat('剪贴板为空');
            } catch (e) { 通.stat('⚠ 无法读取剪贴板(手机http限制)——请长按源文本框手动粘贴, 停1~2秒再操作'); }
        });
        接('#wp_s1', 'click', () => {
            const t = project().artifacts.s1_text || '';
            if (!t) { 通.stat('❌ 主程序未载入S1(本面板可不依赖S1: 直接读文件/粘贴)'); return; }
            const ta = S('#wp_src');
            ta.value = ta.value ? ta.value + '\n\n' + t : t;
            L.wp().src = ta.value; save(); 通.updateSrcLen();
            通.stat(`✅ 已借入S1全文(${t.length}字)——副本独立, 主程序不受影响`);
        });
        let srcTimer = null;
        接('#wp_src', 'input', () => {
            if (srcTimer) clearTimeout(srcTimer);
            srcTimer = setTimeout(() => { L.wp().src = S('#wp_src').value; save(); 通.updateSrcLen(); }, 600);
        });
        let fragTimer = null;
        接('#wp_frag', 'input', () => {
            if (fragTimer) clearTimeout(fragTimer);
            fragTimer = setTimeout(() => {
                const x = L.wp();
                x.frag = S('#wp_frag').value;
                x.fs = -1; x.fe = -1; x.origFrag = '';
                save();
            }, 600);
        });
        接('#wp_kw', 'change', () => { L.wp().kw = S('#wp_kw').value; save(); });
        接('#wp_pre', 'change', () => { L.wp().pre = Number(S('#wp_pre').value) || 600; save(); });
        接('#wp_post', 'change', () => { L.wp().post = Number(S('#wp_post').value) || 200; save(); });
        接('#wp_grab', 'click', () => {
            const src = S('#wp_src').value;
            const kw = S('#wp_kw').value.trim();
            if (!src) { 通.stat('❌ 源文本为空——先读文件/粘贴/S1借入'); return; }
            if (!kw) { 通.stat('❌ 先填关键词'); return; }
            const pos = src.indexOf(kw);
            if (pos < 0) { 通.stat(`❌ 源文本中未找到"${kw}"`); return; }
            const pre = Math.max(0, Number(S('#wp_pre').value) || 600);
            const post = Math.max(0, Number(S('#wp_post').value) || 200);
            const x = L.wp();
            x.fs = Math.max(0, pos - pre);
            x.fe = Math.min(src.length, pos + kw.length + post);
            x.frag = src.slice(x.fs, x.fe);
            save();
            S('#wp_frag').value = x.frag;
            通.stat(`✅ 已截取片段(${x.frag.length}字, 位置${x.fs}~${x.fe})——织入点=关键词位置, 可编辑后生成`);
        });
        接('#wp_takesel', 'click', () => {
            const ta = S('#wp_src');
            const s = ta.selectionStart ?? -1, e2 = ta.selectionEnd ?? -1;
            if (s < 0 || e2 <= s) { 通.stat('❌ 先在源文本里选中一段文字, 再点本按钮'); return; }
            const x = L.wp();
            x.fs = s; x.fe = e2;
            x.frag = ta.value.slice(s, e2);
            save();
            S('#wp_frag').value = x.frag;
            通.stat(`✅ 已取所选(${x.frag.length}字)——织入点=所选开头`);
        });

        /* 子模块装载（失败显示在错误行, 不再静默） */
        import('./waypoint_ui.js').then(m => m.init(通)).catch(e => 报错('子模块「界面」加载失败: ' + errMsg(e)));
        import('./waypoint_gen.js').then(m => m.init(通)).catch(e => 报错('子模块「生成引擎」加载失败: ' + errMsg(e)));
        通.全部刷新();
        通.stat('✅ W·路标织入 全部就绪');
    }).catch(e => {
        报错('❌ 共享库 waypoint_lib.js 加载失败: ' + escH(errMsg(e)) + ' —— 请确认 waypoint_lib.js 已上传到本扩展文件夹, 然后刷新');
    });
}
