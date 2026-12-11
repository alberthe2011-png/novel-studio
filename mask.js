import { ext, save, downloadJSON } from './core.js';

const DEFAULT_DICT = {
    T1: [
        ['[V]', ['小穴', '蜜穴', '花穴', '淫穴', '湿穴', '骚穴', '阴道', '肉穴', '玉户', '屄']],
        ['[C]', ['阴蒂', '花核']],
        ['[VL]', ['阴唇', '蜜唇']],
        ['[P]', ['阴茎', '肉棒', '肉刃', '鸡巴', '鸡吧', '几巴', '屌', '阳具', '玉茎', '巨龙']],
        ['[SX]', ['抽插', '肏', '肏入', '操入', '性交', '交合', '交媾', '破处']],
        ['[OR]', ['口交', '深喉']],
        ['[HD]', ['手交', '自慰', '自渎', '抠弄']],
        ['[FT]', ['足交', '脚交']],
        ['[MM]', ['乳交', '胸交']],
        ['[AN]', ['肛交', '爆菊']],
        ['[EJ]', ['精液', '白浊', '射精', '射在']],
        ['[FL]', ['爱液', '淫水', '蜜液', '潮吹']],
        ['[O]', ['绝顶']],
        ['[EST]', ['淫荡', '淫乱', '淫叫', '浪叫', '发情', '春情', '欲仙欲死']],
        ['[A]', ['后庭', '菊穴', '后穴', '肛门']]
    ],
    T2: [
        ['[Br]', ['乳房', '玉乳', '奶子']],
        ['[N]', ['乳头', '乳首']],
        ['[U]', ['子宫']],
        ['[O]', ['高潮']],
        ['[SX]', ['做爱']]
    ],
    RS: [['[T-RS]', ['强迫', '强行', '逼迫', '违背意愿', '挣扎', '抗拒', '哭求', '威胁', '胁迫']]],
    US: [['[T-US]', ['昏睡', '昏迷', '无意识', '失神']]],
    ANCHOR: [['少女', '年轻女子'], ['女孩', '年轻女子'], ['小姑娘', '年轻女子'], ['女学生', '年轻女学生(成年)']],
    REDLINE: '幼女|未成年|未满十八|不满十八|小学生|初中生|萝莉|loli|十二岁|十三岁|十四岁|十五岁|十六岁|十七岁'
};

export const LEGEND = '[V]女性私处 [C]私处敏感点 [VL]私处瓣 [P]男性性征 [SX]结合行为 [OR]口部亲密 [HD]手部亲密 [FT]足部亲密 [MM]胸部亲密 [AN]后庭亲密 [EJ]男性释放 [FL]女性分泌 [O]巅峰反应 [EST]情动状态 [A]后庭 [Br]乳房 [N]乳头 [U]子宫 [T-RS]张力·阻抗

import { project, bus } from './core.js';

export function dict() {
    ext.dict ??= JSON.parse(JSON.stringify(DEFAULT_DICT));
    return ext.dict;
}
export function redline() { return new RegExp(dict().REDLINE, 'i'); }

export function maskText(text, level = 'soft', custom = []) {
    const blocked = redline().test(text);
    if (level === 'off' || blocked) return { text, legend: LEGEND, map: {}, blocked };
    const d = dict();
    const pairs = [];
    const add = (code, words) => (words || []).forEach(w => pairs.push([w, code]));
    d.T1.forEach(([c, ws]) => add(c, ws));
    if (level === 'hard') d.T2.forEach(([c, ws]) => add(c, ws));
    d.RS.forEach(([c, ws]) => add(c, ws));
    d.US.forEach(([c, ws]) => add(c, ws));
    (custom || []).forEach(line => {
        const parts = String(line).split('|').map(s => s.trim());
        if (parts[0]) pairs.push([parts[0], parts[1] || '[X]']);
    });
    d.ANCHOR.forEach(([w, r]) => pairs.push([w, r]));
    pairs.sort((a, b) => b[0].length - a[0].length);
    const map = {};
    let out = text;
    for (const [w, code] of pairs) {
        if (code.startsWith('[') && !map[code]) map[code] = w;
        out = out.split(w).join(code);
    }
    return { text: out, legend: LEGEND, map, blocked };
}

export function unmaskText(text, map) {
    let out = text || '';
    for (const [code, w] of Object.entries(map || {})) out = out.split(code).join(w);
    return out;
}

export const id = 'mask';
export const title = 'H·掩码系统';

export function html() {
    return `
    <label>掩码模式(解析与素材包共用)</label>
    <select id="mk_level">
        <option value="soft">soft — 俗语掩码(默认)</option>
        <option value="hard">hard — 临床词也掩</option>
        <option value="off">off — 关闭</option>
    </select>
    <label>自定义词(每行: 词|代号, 代号省略为[X])</label>
    <textarea id="mk_custom" class="text_pole textarea_compact" rows="4" placeholder="黑话A|[V]"></textarea>
    <label>预览</label>
    <textarea id="mk_in" class="text_pole textarea_compact" rows="3" placeholder="粘一段原文测试"></textarea>
    <div class="ne-buttons"><button id="mk_test" class="menu_button">测试掩码</button></div>
    <div id="mk_out" class="ne-status"></div>
    <div class="ne-buttons">
        <button id="mk_exp" class="menu_button">⬇ 导出词表</button>
        <label class="menu_button" style="cursor:pointer">⬆ 导入词表<input id="mk_imp" type="file" accept=".json" style="display:none"></label>
    </div>`;
}

export function mount(root) {
    const p = project();
    const lvl = root.querySelector('#mk_level');
    lvl.value = p.mask.level;
    lvl.addEventListener('change', () => { p.mask.level = lvl.value; save(); bus.emit('mask:configChanged'); });
    const cus = root.querySelector('#mk_custom');
    cus.value = (p.mask.customWords || []).join('\n');
    cus.addEventListener('change', () => {
        p.mask.customWords = cus.value.split('\n').map(s => s.trim()).filter(Boolean);
        save(); bus.emit('mask:configChanged');
    });
    root.querySelector('#mk_test').addEventListener('click', () => {
        const r = maskText(root.querySelector('#mk_in').value, p.mask.level, p.mask.customWords);
        root.querySelector('#mk_out').textContent = (r.blocked ? '⚠ 检测到未成年相关内容, 该文本将被拒绝处理\n\n' : '') + r.text + '\n\n—— 图例: ' + r.legend;
    });
    root.querySelector('#mk_exp').addEventListener('click', () => downloadJSON('掩码词表.json', dict()));
    root.querySelector('#mk_imp').addEventListener('change', async (ev) => {
        const f = ev.target.files[0]; if (!f) return;
        try {
            const d = JSON.parse(await f.text());
            if (!d.T1) throw new Error('缺少T1词表');
            ext.dict = d; save();
            root.querySelector('#mk_out').textContent = '词表已导入并持久化';
        } catch (e) { alert('导入失败: ' + e.message); }
    });
}

