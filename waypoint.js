/* W·路标织入 — 主程序(装载器 + 界面骨架)v3.4b
 * 【v3.4b】A: 恢复 B表开关/自加词管理界面(此前被误摘) ; B: 生成模式改三档定档;
 *          其余同 v3.4: 错误行固定+清空 / mask2容错 / 对账自检 / 📍织入点 / 📎素材 / 预算行 / 历史+撤销
 */
import { ext, project, save } from './core.js';

export const id = 'waypoint';
export const title = 'W·路标织入(完形填空·独立文本)';

let MROOT = null;

export function html() {
    return `
    <div class="ne-status" style="opacity:.7">W·路标织入 v3.4b —— 看到本行 = 运行的是本版主程序</div>
    <div class="ns-row" id="wp_errbar" style="display:none;align-items:flex-start">
        <span id="wp_errline" class="ne-status" style="color:#e77;flex:1;margin:0"></span>
        <button id="wp_errclear" class="menu_button" style="flex:0 0 70px">🧹 清错</button>
    </div>
    <div class="ne-status">做什么: 完形填空式织入——定位一段文本(独立读文件/粘贴/S1借入, 不碰主程序) → 点选3~5个路标(六类, 可用📍在片段里精确指定织入点) → 选定掩码档位 → 生成。LLM只生成新增正文, 程序本地拼接原文(逐字保证); 掩码由你在下方定档(soft/hard/明文, 被拦不自动重发, 省 token); 生成后自动还原代号并扫描残留; 可选📎素材增强; 结果可⤒写回源文本连续加工, 支持↩撤销写回与🕘生成历史。</div>

    <div class="ns-row" id="wp_errbar2" style="display:none"></div>

    <div class="ns-row">
        <button id="wp_ruletg" class="menu_button" style="flex:0 0 auto">规·规律库(点开展开)</button>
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
    </div>

    <div class="wp-sec">
        <b>① 文本(独立·不依赖主程序载入)</b>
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
        <label>待改写片段(可编辑/直接粘贴; 织入点优先级: ‸标记 > 关键词中心 > 片段中点)</label>
        <div class="ne-buttons"><button id="wp_mark" class="menu_button" style="flex:0 0 190px">📍 光标处插织入点(‸)</button></div>
        <textarea id="wp_frag" class="text_pole textarea_compact" rows="6"></textarea>
    </div>

    <div class="wp-sec">
        <b>② 选路标(点一下=选中, 再点=取消; 3~5个最自然; 自定义词支持 组名:词 前缀)</b>
        <b class="cat" id="wp_hd_事件">▸ 事件 · 做什么(玩法原子 + 接触单元 + 自填)——至少1个 ▾</b>
        <input id="wp_atom_q" type="text" class="text_pole" placeholder="🔍 搜路标(原子+词池, 留空=全部)">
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
        <b class="cat" id="wp_hd_口味">▸ 口味 · 氛围倾向 ▾</b>
        <div id="wp_ch_口味" class="ne-status wp-fold"></div>
        <div class="ns-row"><span>自定义口味<input id="wp_add_口味" type="text" class="text_pole" placeholder="支持 组名:词"></span><button class="menu_button" data-wpadd="口味" style="flex:0 0 60px">➕</button></div>
        <b class="cat" id="wp_hd_事后">▸ 事后 · 事后处理(决定关系走向) ▾</b>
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
        </div>
    </div>

    <details class="wp-sec">
        <summary>参数(默认即可)</summary>
        <div class="ns-row">
            <span>输入范围<select id="wp_scope" class="text_pole"><option value="ctx">织入点上下文(默认·省)</option><option value="frag">所在片段全文</option><option value="full">全文(超长自动截取)</option></select></span>
            <span>前后文锚<input id="wp_anch" type="number" value="300"></span>
        </div>
        <div class="ns-row">
            <span>目标字数(新增内容)<input id="wp_words" type="number" value="800"></span>
            <span>掩码档位(定档·被拦不自动重发)<select id="wp_gen" class="text_pole"><option value="masked-soft">掩码soft(推荐)</option><option value="masked-hard">掩码hard</option><option value="plain">明文</option></select></span>
        </div>
        <div class="ns-row">
            <span>织入方式<select id="wp_mode" class="text_pole"><option value="during">动作进行中织入</option><option value="before">前置铺垫</option><option value="after">收尾延续</option></select></span>
            <span style="flex:0 0 auto"><label style="font-weight:400;display:flex;gap:4px;align-items:center">📎素材增强<input id="wp_useassets" type="checkbox" checked></label></span>
        </div>
        <div id="wp_assets_line" class="ne-status" style="margin:2px 0 0 0"></div>
    </details>

    <div class="wp-sec">
        <b>④ 生成</b>
        <div class="ns-row" style="margin:4px 0 0 0">
            <button id="wp_btg" class="menu_button" style="flex:0 0 170px">🅱 B表掩码: ✅</button>
            <span id="wp_bline" style="font-size:11px;opacity:.85;align-self:center;flex:1"></span>
        </div>
        <div class="ne-buttons">
            <button id="wp_wmgb" class="menu_button" style="flex:0 0 240px">📝 自加词管理(点开展开)</button>
        </div>
        <div id="wp_words_box" style="display:none;border-top:1px solid var(--SmartThemeBorderColor,#555);padding-top:4px">
            <div class="ns-row">
                <span>新词<input id="wp_wadd_w" type="text" class="text_pole" placeholder="例: 隔门听声"></span>
                <span>备注<input id="wp_wadd_n" type="text" class="text_pole" placeholder="可选"></span>
            </div>
            <div class="ne-buttons"><button id="wp_wadd" class="menu_button" style="flex:0 0 200px">➕ 添加(代号自动分配)</button></div>
            <div id="wp_wlist" class="ne-status" style="max-height:160px"></div>
        </div>
        <div class="ne-buttons" style="margin-top:8px">
            <button id="wp_go" class="menu_button">📝 织入生成</button>
            <button id="wp_clear" class="menu_button" style="flex:0 0 90px;font-size:11px;border-color:#a33;color:#e77">🧹清空</button>
            <button id="wp_chn" class="menu_button" style="flex:0 0 130px">🔀 通道</button>
        </div>
        <div id="wp_budget" class="ne-status" style="margin:2px 0 0 0"></div>
        <div id="wp_stat" class="ne-status">就绪</div>
    </div>

    <label>结果(拼接后的完整片段·可编辑)</label>
    <textarea id="wp_out" class="text_pole textarea_compact" rows="12"></textarea>
    <div class="ne-buttons">
        <button id="wp_back" class="menu_button" style="flex:0 0 240px">⤒ 写回源文本(替换原片段)</button>
        <button id="wp_undo" class="menu_button" style="flex:0 0 130px">↩ 撤销写回</button>
        <button id="wp_histbtn" class="menu_button" style="flex:0 0 110px">🕘 历史</button>
        <button id="wp_copy" class="menu_button" style="flex:0 0 110px">📋 复制</button>
        <button id="wp_dlout" class="menu_button" style="flex:0 0 140px">⬇ 下载结果</button>
        <button id="wp_dlsrc" class="menu_button" style="flex:0 0 190px">⬇ 下载源文本全文</button>
    </div>
    <div id="wp_histbox" style="display:none;border:1px solid var(--SmartThemeBorderColor,#555);border-radius:6px;padding:6px;margin:6px 0">
        <div class="ne-status" style="margin:0 0 4px 0">点「生成」类条目=回看并填入结果框(不自动写回);「写回」类条目供 ↩撤销写回 定位; 上限10条。</div>
        <div id="wp_hist" class="ne-status" style="max-height:200px"></div>
    </div>`;
}

export function mount(root) {
    MROOT = root;
    const S = s => root.querySelector(s);
    let L = null;
    function 报错(m) {
        const bar = MROOT.querySelector('#wp_errbar');
        const d = MROOT.querySelector('#wp_errline');
        if (bar) bar.style.display = '';
        if (d) d.textContent = (d.textContent ? d.textContent + '\n' : '') + '❌ ' + m;
    }
    const 订阅表 = {};
    const 渲染表 = {};

    const 通 = {
        root: () => MROOT,
        L: () => L,
        TYPES: () => (L && L.TYPES) || [],
        CONTACT_UNITS: () => (L && L.CONTACT_UNITS) || [],
        wp: () => L.wp(),
        pools: () => L.pools(),
        catWords: c => L.catWords(c),
        rules: () => L.rules(),
        恢复默认规律: () => L.恢复默认规律(),
        rulesBlockText: () => L.rulesBlockText(),
        maskCfg: () => L.maskCfg(),
        poolAtoms: () => L.poolAtoms(),
        MODE_LINE: () => L.MODE_LINE,
        grams: (...a) => L.grams(...a),
        nodeHit: (...a) => L.nodeHit(...a),
        esc: x => L.esc(x),
        escAttr: x => L.escAttr(x),
        enc: (c, t) => L.enc(c, t),
        dec: k => L.dec(k),
        copyText: t => L.copyText(t),
        updateSrcLen: () => L.updateSrcLen(MROOT),
        stat: m => L.stat(MROOT, m),
        订阅: (ev, fn) => { (订阅表[ev] ??= []).push(fn); },
        发布: (ev, d) => { (订阅表[ev] || []).forEach(fn => { try { fn(d); } catch (e) { console.error('[WP]·' + ev, e); } }); },
        注册渲染: (名, fn) => { 渲染表[名] = fn; },
        全部刷新: () => { Object.entries(渲染表).forEach(([名, fn]) => { try { fn(MROOT); } catch (e) { console.error('[WP]渲染·' + 名, e); } }); }
    };
    通.注册渲染('源字数', () => L && L.updateSrcLen(MROOT));

    let clearArmed = false, clearTimer = null;
    function doClear() {
        const b = S('#wp_clear');
        if (!clearArmed) {
            clearArmed = true;
            b.textContent = '⚠ 再点一次确认清空';
            b.style.background = '#7a1f1f';
            clearTimer = setTimeout(() => {
                clearArmed = false;
                b.textContent = '🧹 清空';
                b.style.background = '';
            }, 5000);
            return;
        }
        clearTimeout(clearTimer); clearArmed = false;
        b.textContent = '🧹 清空'; b.style.background = '';
        delete project().artifacts.waypoint;
        save();
        ['#wp_src', '#wp_frag', '#wp_out'].forEach(s2 => S(s2).value = '');
        S('#wp_kw').value = '';
        S('#wp_pre').value = 600;
        S('#wp_post').value = 200;
        const uc = S('#wp_useassets'); if (uc) uc.checked = true;
        const gg = S('#wp_gen'); if (gg) gg.value = 'masked-soft';
        通.全部刷新();
        通.stat('🧹 已清空, 可以开始新一轮');
    }
    function chnLabel() {
        const b = S('#wp_chn');
        if (b) b.textContent = ext.api.mode === 'own' ? '🔀 通道:独立API' : '🔀 通道:酒馆主连接';
    }
    function chnToggle() {
        ext.api.mode = ext.api.mode === 'own' ? 'st' : 'own';
        save(); chnLabel();
        通.stat(`🔀 通道已切换: ${ext.api.mode === 'own' ? '独立API' : '酒馆主连接'}`);
    }

    import('./waypoint_lib.js').then(lib => {
        L = lib;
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
            /* 【v3.4b·B】掩码档位回填(旧值 masked → masked-soft 由 lib 兼容) */
            S('#wp_gen').value = w.genMode || 'masked-soft';
            const ordEl = S(`#wp_ord_${w.orderMode === 'forced' ? 'forced' : 'free'}`);
            if (ordEl) ordEl.checked = true;
            const uc = S('#wp_useassets');
            if (uc) uc.checked = w.useAssets !== false;
        } catch (e) { 报错('回填失败: ' + L.errMsg(e)); }
        L.接(MROOT, '#wp_clear', 'click', doClear);
        L.接(MROOT, '#wp_chn', 'click', chnToggle);
        chnLabel();
        return import('./mask2.js')
            .then(m2 => { 通.mask2 = m2; })
            .catch(e => { 通.mask2 = null; 报错('B表掩码不可用(已回退A表): ' + L.errMsg(e)); });
    }).then(() => {
        return import('./waypoint_ui.js').then(m => m.init(通)).catch(e => 报错('子模块「界面」加载失败: ' + (L ? L.errMsg(e) : e)));
    }).then(() => {
        return import('./waypoint_gen.js').then(m => m.init(通)).catch(e => 报错('子模块「生成引擎」加载失败: ' + (L ? L.errMsg(e) : e)));
    }).then(() => {
        const miss = L ? L.对账() : [];
        if (miss.length) 报错('⚠ 接线对账缺口(' + miss.length + '): ' + miss.join('、'));
        通.全部刷新();
        通.stat('✅ W·路标织入 全部就绪');
    }).catch(e => {
        报错('初始化中断: ' + (L ? L.errMsg(e) : String((e && e.message) || e)) + ' —— 请把本行文字发给开发者');
    });
}
