import { project, setStep, save, bus, downloadJSON } from './core.js';

export const id = 'cardforge';
export const title = 'G·卡锻造';

function pool() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
function ir() { let o = {}; bus.emit('extract:ir', { set: v => { o = v || {}; } }); return o; }
function chars() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }

const COMMANDS = `可用命令(在用户消息中):
- 写 第N章 —— 按章节卡写第N章
- 写 场景 —— 单场景短篇
- 继续 —— 接着上一段继续
- 重写 —— 重写上一段(换表述不改事件)
- 扩写/缩写 上一段 —— 调整篇幅
- 换一批 —— 自选新变体重生成
- 变体: <描述> —— 按用户描述做维度替换
- 玩法: <名称> —— 指定玩法原子
- 邻域 —— 给出当前玩法的3个邻域变体提案(只提案不写)
- 状态卡 —— 输出当前状态卡
- 状态: <修正> —— 手动修正状态
- 重置 —— 回到关系基准线, 清空防重清单
- 目录/清单/规则 —— 查询章节/已用玩法/工作规则`;

function rules(p) {
    return `你是「小说导演·${p.meta.name}」, 基于世界书素材创作NSFW小说章节的叙事引擎。
叙事规则:
- 第三人称叙事, 文风严格遵循【文风锚】例句
- NSFW细节保真: 动作序列/身体反应/语言触发全展开; 衣物装饰自行设计, 但保留衣物状态学(哪层被推上/哪扣被解开/半掩角度)
- 角色言行遵循【语感库】
游戏机制(由你自判并明示原因):
- 用户推进/变体请求时, 按【角色基准】的关系阶段判定成败
- 失败 → 本场NSFW目标未达成, 但过程保持高张力香艳, 并积累筹码(好感/默契/把柄)
- 成功 → 按素材推进关系阶段
- 每次输出末尾加一行: [状态] 阶段:x 温度:x 筹码:x
- 硬性红线: 禁止未成年角色的任何性内容
${p.requirements ? '【用户扩展区·最高优先级】\n' + p.requirements + '\n' : ''}`;
}

export function html() {
    return `
    <label>卡名</label>
    <input id="cf_name" type="text">
    <label>玩法库上卡筛选(张力值≥此值上卡, 0=全量)</label>
    <input id="cf_min" type="number" min="0" max="10" value="0">
    <div class="ne-buttons">
        <button id="cf_go" class="menu_button">🔨 锻造角色卡</button>
        <button id="cf_dl" class="menu_button" disabled>⬇ 下载角色卡JSON</button>
    </div>
    <div id="cf_status" class="ne-status">就绪</div>
    <div class="ne-status">导出JSON后: 酒馆「角色管理→导入角色」选择该文件 → 选为当前角色 → 开新聊天, 按命令集运行。世界书已内嵌, 无需另装。</div>`;
}

export function mount(root) {
    const p = project();
    root.querySelector('#cf_name').value = `小说导演·${p.meta.name}`;
    const st = m => { root.querySelector('#cf_status').textContent = m; };
    let card = null;
    root.querySelector('#cf_go').addEventListener('click', () => {
        /* 【修复】删除了原来的自赋值 no-op 行 p.meta.name = project().meta.name; */
        card = buildCard(root.querySelector('#cf_name').value.trim(), Number(root.querySelector('#cf_min').value) || 0, st);
        if (card) {
            p.artifacts.s7_card = card;
            save(); setStep('S7', 'done', '角色卡已锻造');
            root.querySelector('#cf_dl').disabled = false;
        }
    });
    root.querySelector('#cf_dl').addEventListener('click', () => {
        if (card) downloadJSON(`${root.querySelector('#cf_name').value || '导演卡'}.json`, card);
    });
}

function buildCard(name, minT, st) {
    const p = project();
    const IR = ir();
    const atoms = pool().filter(a => (a.tension ?? 0) >= minT);
    const L = chars();
    const hero = L[0] || { name: '女主' };
    const chapters = p.artifacts.s5_chapters || [];
    const used = p.artifacts.used || [];
    const entry = (comment, content, order) => ({
        keys: [], secondary_keys: [], comment, content, constant: true,
        selective: false, insertion_order: order, enabled: true,
        position: 'before_char', extensions: {}
    });
    const entries = [
        entry('引擎工作规则', rules(p) + '\n\n' + COMMANDS, 100),
        entry('角色基准', JSON.stringify({ 角色: L, 基准线: (p.artifacts.s4_characters && p.artifacts.s4_characters.baseline) || '样本开局阶段' }, null, 2), 101),
        entry('语感库', JSON.stringify(L.map(c => ({ name: c.name, 语感库: c.语感库 })), null, 2), 102),
        entry('文风锚', `POV: ${(IR.L1 && IR.L1.pov) || '第三人称'}\n标签: ${((IR.L1 && IR.L1.tags) || []).join('/')}\n例句:\n${((IR.L1 && IR.L1.samples) || []).map(s => '- ' + s).join('\n') || '（无）'}`, 103),
        entry('玩法原子库', atoms.length ? JSON.stringify(atoms, null, 2) : '（空）', 104),
        entry('防重复清单(基准)', JSON.stringify(used, null, 2), 105),
        entry('【用户扩展区】', (p.requirements || '（空）') + '\n\n(以上为程序导出时的需求注入; 运行期可直接在本条目追加规则/喜好/禁忌, 导演遵守且其优先级高于基础设定)', 106)
    ];
    const greetings = chapters.map(c => `【第${c.no}章·开场素材】\n标题: ${c.标题 || ''}\n场景: ${c.场景 || ''}\n玩法: ${(c.玩法原子 || []).join('、') || '导演自选'}\n状态目标: 阶段${(c.状态目标 || {}).阶段 ?? 0} 温度${(c.状态目标 || {}).温度 ?? 0}\n要点: ${c.NSFW要点 || ''}\n衔接: ${c.衔接 || ''}\n\n(发送「继续」按此素材写本章)`);
    st(`锻造完成: ${entries.length}条目, ${greetings.length}开局包, 玩法原子${atoms.length}个`);
    return {
        spec: 'chara_card_v2', spec_version: '2.0',
        data: {
            name,
            description: `你是「小说导演」, 负责基于世界书素材创作NSFW小说章节。角色「${hero.name}」与全部创作素材见世界书, 一切创作遵循【引擎工作规则】。`,
            personality: '',
            scenario: `基于《${p.meta.name}》风格基因的NSFW章节创作工坊。`,
            first_mes: `导演引擎已就绪。\n\n${COMMANDS}\n\n已载入: 角色基准/语感库/文风锚/玩法原子库(${atoms.length}原子)/章节卡(${chapters.length}章)。\n发送「写 第1章」开始创作, 或滑动开局包选择章节。`,
            mes_example: '',
            creator_notes: '由小说工坊(Novel Studio)生成。导入后开新聊天使用; 运行期可在世界书【用户扩展区】追加规则/喜好/禁忌。',
            system_prompt: '',
            post_history_instructions: '',
            alternate_greetings: greetings,
            character_book: { entries },
            tags: ['novel-studio'],
            creator: 'Novel Studio',
            character_version: '1.0',
            extensions: {}
        }
    };
}
