import { ext, project, save, bus, download } from './core.js';
import { maskText } from './mask.js';

export const id = 'packets';
export const title = 'F·素材包发射';

const DEFAULT_TEMPLATE = `【角色状态卡】
{{状态卡}}

【文风锚】
{{文风锚}}

【语感库】
{{语感库}}

【场景卡】
{{场景卡}}

【玩法原子·细节保真】
{{玩法原子}}

【变体指令】
{{变体卡}}

【防重复清单】
{{防重清单}}

【输出要求】
按以上素材写本场景正文: 第三人称, 字数{{字数}}, 细节保真(动作序列/身体反应/语言触发全展开), 衣物装饰自行设计但保留衣物状态学, 结尾留钩子。
{{衔接}}`;

function ir() { let o = {}; bus.emit('extract:ir', { set: v => { o = v || {}; } }); return o; }
function stateText(name) { let o = ''; bus.emit('characters:stateText', { name, set: v => { o = v; } }); return o; }
function speech(name) { let o = ''; bus.emit('characters:speech', { name, set: v => { o = v; } }); return o; }
function pool() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
function charList() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }

export function html() {
    return `
    <label>素材来源</label>
    <select id="pk_src"></select>
    <label>模板(占位符: {{状态卡}} {{文风锚}} {{语感库}} {{场景卡}} {{玩法原子}} {{变体卡}} {{防重清单}} {{字数}} {{衔接}})</label>
    <textarea id="pk_tpl" class="text_pole textarea_compact" rows="10"></textarea>
    <div class="ne-buttons">
        <button id="pk_savetpl" class="menu_button">💾 保存模板</button>
        <button id="pk_reset" class="menu_button">恢复默认模板</button>
    </div>
    <div class="ne-buttons"><button id="pk_go" class="menu_button">📨 生成素材包(明文+掩码双版)</button></div>
    <label>明文版</label>
    <textarea id="pk_plain" class="text_pole textarea_compact" rows="10"></textarea>
    <label>掩码版(低拦截, 含代号对照)</label>
    <textarea id="pk_masked" class="text_pole textarea_compact" rows="10"></textarea>
    <div class="ne-buttons">
        <button id="pk_copy1" class="menu_button">📋 复制明文</button>
        <button id="pk_copy2" class="menu_button">📋 复制掩码</button>
        <button id="pk_dl" class="menu_button">⬇ 下载双版</button>
    </div>`;
}

function buildPacket(src) {
    const p = project();
    const IR = ir(); const atoms = pool();
    const hero = (charList()[0] || {}).name || '女主';
    let 状态卡 = stateText(hero) || `${hero}｜阶段:0｜温度:0｜衣着:基准`;
    let 文风锚 = `${(IR.L1 && IR.L1.pov) || '第三人称'}｜标签: ${(IR.L1 && IR.L1.tags || []).join('/') || '无'}\n例句:\n${((IR.L1 && IR.L1.samples) || []).map(s => '- ' + s).join('\n') || '（无）'}`;
    let 语感库 = speech(hero) || '（无）';
    let 场景卡 = '', atomJSON = '（空）', 变体卡 = '按素材自由执行', 衔接 = '', 字数 = p.settings.sceneWords;
    if (src.startsWith('c:')) {
        const c = (p.artifacts.s5_chapters || [])[Number(src.slice(2))];
        if (!c) return null;
        const scene = (IR.L3 || []).find(s => s.name === c.场景);
        场景卡 = JSON.stringify(scene || { 场景: c.场景 }, null, 2);
        atomJSON = JSON.stringify(atoms.filter(a => (c.玩法原子 || []).includes(a.name)), null, 2) || '（空）';
        变体卡 = '按章节卡执行';
        衔接 = c.衔接 || '';
        字数 = p.settings.chapterWords;
    } else {
        const v = (p.artifacts.s6_variants || [])[Number(src.slice(2))];
        if (!v) return null;
        const atom = atoms.find(a => (a.id || a.name) === v.sourceAtom || a.name === v.atomName);
        场景卡 = v.替换['场景'] ? JSON.stringify({ 场景: v.替换['场景'] }, null, 2) : JSON.stringify((IR.L3 || [])[0] || {}, null, 2);
        atomJSON = JSON.stringify(atom || { name: v.atomName }, null, 2);
        变体卡 = JSON.stringify({ 源玩法: v.atomName, 替换: v.替换 }, null, 2);
    }
    const 防重清单 = (p.artifacts.used || []).join('\n') || '无';
    return (ext.template || DEFAULT_TEMPLATE)
        .split('{{状态卡}}').join(状态卡)
        .split('{{文风锚}}').join(文风锚)
        .split('{{语感库}}').join(语感库)
        .split('{{场景卡}}').join(场景卡)
        .split('{{玩法原子}}').join(atomJSON)
        .split('{{变体卡}}').join(变体卡)
        .split('{{防重清单}}').join(防重清单)
        .split('{{字数}}').join(String(字数))
        .split('{{衔接}}').join(衔接);
}

function renderSrc(root) {
    const p = project();
    const opts = [];
    (p.artifacts.s5_chapters || []).forEach(c => opts.push([`c:${c.no - 1}`, `章节${c.no}·${c.标题 || ''}`]));
    (p.artifacts.s6_variants || []).forEach((v, i) => opts.push([`v:${i}`, `变体${i + 1}·${v.atomName || ''}`]));
    root.querySelector('#pk_src').innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('') || '<option value="">(先完成E规划或D变体)</option>';
}

export function mount(root) {
    const st = m => { root.querySelector('#pk_masked').textContent = m; };
    root.querySelector('#pk_tpl').value = ext.template || DEFAULT_TEMPLATE;
    root.querySelector('#pk_savetpl').addEventListener('click', () => {
        ext.template = root.querySelector('#pk_tpl').value; save(); st('模板已保存');
    });
    root.querySelector('#pk_reset').addEventListener('click', () => {
        ext.template = ''; save();
        root.querySelector('#pk_tpl').value = DEFAULT_TEMPLATE; st('已恢复默认模板');
    });
    renderSrc(root);
    bus.on('planner:done', () => renderSrc(root));
    bus.on('variants:cardReady', () => renderSrc(root));
    root.querySelector('#pk_go').addEventListener('click', () => {
        const src = root.querySelector('#pk_src').value;
        const plain = buildPacket(src);
        if (!plain) { st('素材不存在'); return; }
        const p = project();
        const m = maskText(plain, p.mask.level === 'off' ? 'soft' : p.mask.level, p.mask.customWords);
        root.querySelector('#pk_plain').value = plain;
        root.querySelector('#pk_masked').value = '【代号对照】' + m.legend + '\n\n' + m.text;
        st('双版已生成');
    });
    root.querySelector('#pk_copy1').addEventListener('click', async () => { await navigator.clipboard.writeText(root.querySelector('#pk_plain').value); st('明文已复制'); });
    root.querySelector('#pk_copy2').addEventListener('click', async () => { await navigator.clipboard.writeText(root.querySelector('#pk_masked').value); st('掩码已复制'); });
    root.querySelector('#pk_dl').addEventListener('click', () => {
        const n = project().meta.name;
        download(`${n}_素材包_明文.txt`, root.querySelector('#pk_plain').value, 'text/plain');
        download(`${n}_素材包_掩码.txt`, root.querySelector('#pk_masked').value, 'text/plain');
    });
}
