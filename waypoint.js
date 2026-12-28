/* W·路标织入 — 主程序(装载器 + 界面骨架)v3.7
 * 【v3.7·三文件工作台】本文件仅3处小改: ①头注与版本行 ②doClear改为只清当前文件(L.wpAll/L.mkSlot)
 *   三槽/切换条/指令框迁移全部在 waypoint_lib.js(数据层) 与 waypoint_ui.js(界面) 实现;
 *   waypoint_gen.js(生成引擎)零改动 —— 经 通.wp() 自动跟随当前文件
 * 【v3.6】②选路标区统一重构: 六类同款形态(默认折叠·点标题展开·chips分组点击选/取消·描述+➕存入并自动选中)
 *          顶部全局搜索(命中类自动展开); 事件三源(原子/接触单元/自填)合并一组内显示
 * 其余同 v3.5: D接线方案 / E存档 / F素材面板 / B表 / 三档定档 / 还原v2 / 历史+撤销
 */
import { ext, project, save } from './core.js';

export const id = 'waypoint';
export const title = 'W·路标织入(完形填空·独立文本)';

let MROOT = null;

export function html() {
    return `
    <div class="ne-status" style="opacity:.7">W·路标织入 v3.7(三文件工作台) —— 看到本行 = 运行的是本版主程序</div>
    <div class="ns-row" id="wp_errbar" style="display:none;align-items:flex-start">
        <span id="wp_errline" class="ne-status" style="color:#e77;flex:1;margin:0"></span>
        <button id="wp_errclear" class="menu_button" style="flex:0 0 70px">🧹 清错</button>
    </div>
    <div class="ne-status">做什么: 完形填空式织入——定位文本 → 点选路标(六类统一: 点标题展开, 点选项选中→进③总栏目, 描述+➕存入系统词池并自动选中) → (推荐)🧭AI出接线方案→你多轮微调→✅按方案出正文, 或直接📝生成。LLM只生成新增正文, 程序本地拼接原文(逐字保证); 掩码三档定档被拦不自动重发; 代号自动还原+残留扫描; 📎素材增强可查看/勾选/编辑/保存; 结果可⤒写回, 支持↩撤销与🕘历史。</div>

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
        <b>② 选路标(点标题展开该类; 点选项=选中→进③总栏目, 再点=取消; ➕=存入系统词池(跨工程)并自动选中)</b>
        <input id="wp_atom_q" type="text" class="text_pole" placeholder="🔍 搜索全部路标(原子+词池, 留空=全部; 命中类自动展开)">
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:8px;padding:4px 8px;margin:6px 0">
            <b class="cat" id="wp_hd_事件" style="cursor:pointer">▸ 事件 · 做什么 ——至少1个 ▾</b>
            <div id="wp_ch_事件" class="ne-status wp-fold" style="display:none;margin:4px 0 0 0"></div>
            <div class="ns-row" style="margin:4px 0 0 0"><span>描述<input id="wp_addev" type="text" class="text_pole" placeholder="自由事件, 存入系统词池, 跨工程"></span><button id="wp_addevb" class="menu_button" style="flex:0 0 130px">➕ 存入并选中</button></div>
        </div>
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:8px;padding:4px 8px;margin:6px 0">
            <b class="cat" id="wp_hd_契机" style="cursor:pointer">▸ 契机 · 为什么发生 ▾</b>
            <div id="wp_ch_契机" class="ne-status wp-fold" style="display:none;margin:4px 0 0 0"></div>
            <div class="ns-row" style="margin:4px 0 0 0"><span>描述<input id="wp_add_契机" type="text" class="text_pole" placeholder="存入系统词池, 跨工程"></span><button class="menu_button" data-wpadd="契机" style="flex:0 0 130px">➕ 存入并选中</button></div>
        </div>
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:8px;padding:4px 8px;margin:6px 0">
            <b class="cat" id="wp_hd_转折" style="cursor:pointer">▸ 转折 · 中途变量 ▾</b>
            <div id="wp_ch_转折" class="ne-status wp-fold" style="display:none;margin:4px 0 0 0"></div>
            <div class="ns-row" style="margin:4px 0 0 0"><span>描述<input id="wp_add_转折" type="text" class="text_pole" placeholder="存入系统词池, 跨工程"></span><button class="menu_button" data-wpadd="转折" style="flex:0 0 130px">➕ 存入并选中</button></div>
        </div>
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:8px;padding:4px 8px;margin:6px 0">
            <b class="cat" id="wp_hd_口味" style="cursor:pointer">▸ 口味 · 氛围倾向 ▾</b>
            <div id="wp_ch_口味" class="ne-status wp-fold" style="display:none;margin:4px 0 0 0"></div>
            <div class="ns-row" style="margin:4px 0 0 0"><span>描述<input id="wp_add_口味" type="text" class="text_pole" placeholder="存入系统词池, 跨工程"></span><button class="menu_button" data-wpadd="口味" style="flex:0 0 130px">➕ 存入并选中</button></div>
        </div>
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:8px;padding:4px 8px;margin:6px 0">
            <b class="cat" id="wp_hd_事后" style="cursor:pointer">▸ 事后 · 事后处理(决定关系走向) ▾</b>
            <div id="wp_ch_事后" class="ne-status wp-fold" style="display:none;margin:4px 0 0 0"></div>
            <div class="ns-row" style="margin:4px 0 0 0"><span>描述<input id="wp_add_事后" type="text" class="text_pole" placeholder="存入系统词池, 跨工程"></span><button class="menu_button" data-wpadd="事后" style="flex:0 0 130px">➕ 存入并选中</button></div>
        </div>
        <div style="border:1px solid var(--SmartThemeBorderColor,#555);border-radius:8px;padding:4px 8px;margin:6px 0">
            <b class="cat" id="wp_hd_定位" style="cursor:pointer">▸ 定位 · 循环回退装置 ▾</b>
            <div id="wp_ch_定位" class="ne-status wp-fold" style="display:none;margin:4px 0 0 0"></div>
            <div class="ns-row" style="margin:4px 0 0 0"><span>描述<input id="wp_add_定位" type="text" class="text_pole" placeholder="存入系统词池, 跨工程"></span><button class="menu_button" data-wpadd="定位" style="flex:0 0 130px">➕ 存入并选中</button></div>
        </div>
        <div class="ne-buttons"><button id="wp_mgr" class="menu_button" style="flex:0 0 220px">⚙ 管理词池(删除自加词)</button></div>
    </div>

    <div class="wp-sec">
        <b>③ 路标总栏目(已选——在这里等待你排序或取消; ⭐=存档入对应类词池)</b>
        <div class="ne-buttons" style="margin:4px 0"><button id="wp_starall" class="menu_button" style="flex:0 0 220px">⭐ 全部存档入词池(重复跳过)</button></div>
        <div id="wp_nodes" class="ne-status"></div>
        <div id="wp_hint" class="ne-status" style="color:#e2a35f"></div>
        <div class="ns-row">
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input type="radio" name="wp_ord" id="wp_ord_forced" value="forced">按我的顺序</label>
            <label style="font-weight:400;display:flex;gap:4px;align-items:center"><input type="radio" name="wp_ord" id="wp_ord_free" value="free" checked>AI自由排列</label>
        </div>
    </div>

    <div class="wp-sec">
        <b>③′ 接线方案(AI设计路径 → 你多轮微调 → 确认后出正文; 不用方案可直接跳④生成)</b>
        <div class="ne-buttons">
            <button id="wp_plan" class="menu_button">🧭 生成接线方案</button>
            <button id="wp_planopen" class="menu_button" style="flex:0 0 150px">📋 查看/隐藏方案</button>
        </div>
        <div id="wp_planbox" style="display:none;border-top:1px solid var(--SmartThemeBorderColor,#555);padding-top:4px">
            <div class="ne-status" style="margin:0 0 4px 0">方案可直接编辑——「✅按此方案出正文」按编辑后的版本执行; 删去的行, 对应路标本轮不验收; 新写的自由行作为软约束传入。</div>
            <textarea id="wp_plan_tx" class="text_pole textarea_compact" rows="8" placeholder="🧭生成 或 手写, 每行: [类型]路标词 —— 因果/过渡说明; 末行: 收束: ..."></textarea>
            <div class="ne-buttons">
                <button id="wp_plango" class="menu_button">✅ 按此方案出正文</button>
                <button id="wp_plansave" class="menu_button" style="flex:0 0 130px">💾 保存修改</button>
                <button id="wp_planhide" class="menu_button" style="flex:0 0 90px">✕ 收起</button>
            </div>
            <label>方案历史(点击回看, 上限10条)</label>
            <div id="wp_planhist" class="ne-status" style="max-height:140px"></div>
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
        <div class="ne-buttons"><button id="wp_assetbox_tg" class="menu_button" style="flex:0 0 240px">✏ 素材详情(查看/勾选/编辑/保存)</button></div>
        <div id="wp_assetbox" style="display:none;border-top:1px solid var(--SmartThemeBorderColor,#555);padding-top:4px">
            <div class="ne-status" style="margin:0 0 4px 0">每类: 勾选=启用; 编辑框留空=自动抓取并跟随上游更新; 改动后💾保存=覆盖冻结(不再自动跟随); 原子chips点选=该原子细节 带/不带。</div>
            <div id="wp_assetrows"></div>
            <div class="ne-buttons">
                <button id="wp_assetsave" class="menu_button" style="flex:0 0 190px">💾 保存素材配置</button>
                <button id="wp_assetreset" class="menu_button" style="flex:0 0 220px">🗑 清除覆盖(全部恢复自动)</button>
                <button id="wp_assetreload" class="menu_button" style="flex:0 0 130px">🔄 重载</button>
            </div>
            <div id="wp_assetstat" class="ne-status"></div>
        </div>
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
            <button id="wp_go" class="menu_button">📝 织入生成(无方案·直接)</button>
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
        /* 【v3.7】三文件工作台: 清空=只重置当前文件, 其余两个文件原样保留 */
        const box = L.wpAll();
        box.slots[box.cur] = L.mkSlot(box.cur);
        save();
        ['#wp_src', '#wp_frag', '#wp_out', '#wp_plan_tx', '#wp_planreq'].forEach(s2 => { const el = S(s2); if (el) el.value = ''; });
        S('#wp_kw').value = '';
        S('#wp_pre').value = 600;
        S('#wp_post').value = 200;
        const uc = S('#wp_useassets'); if (uc) uc.checked = true;
        const gg = S('#wp_gen'); if (gg) gg.value = 'masked-soft';
        通.全部刷新();
        通.stat('🧹 已清空当前文件, 可以开始新一轮');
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
            S('#wp_gen').value = w.genMode || 'masked-soft';
            const ordEl = S(`#wp_ord_${w.orderMode === 'forced' ? 'forced' : 'free'}`);
            if (ordEl) ordEl.checked = true;
            const uc = S('#wp_useassets');
            if (uc) uc.checked = w.useAssets !== false;
            const pt = S('#wp_plan_tx');
            if (pt) pt.value = w.plan || '';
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
