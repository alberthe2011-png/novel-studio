import { project, setStep, save, bus, llm, safeJSON } from './core.js';

export const id = 'planner';
export const title = 'E·章节规划';

function chapters() { const p = project(); p.artifacts.s5_chapters ??= []; return p.artifacts.s5_chapters; }
function getPool() { let o = []; bus.emit('lexicon:pool', { set: v => { o = v || []; } }); return o; }
function getIR() { let o = {}; bus.emit('extract:ir', { set: v => { o = v || {}; } }); return o; }
function getChars() { let o = []; bus.emit('characters:list', { set: v => { o = v || []; } }); return o; }

export function html() {
    return `
    <div class="ns-row">
        <span>单场景字数<input id="pl_scene" type="number" min="300" max="5000" step="100"></span>
        <span>每章字数<input id="pl_chap" type="number" min="500" max="8000" step="100"></span>
        <span>章节上限<input id="pl_cap" type="number" min="3" max="12"></span>
    </div>
    <div class="ne-buttons"><button id="pl_go" class="menu_button">⑤ 热点扫描与章节规划</button></div>
    <div id="pl_status" class="ne-status">就绪</div>
    <label>章节卡JSON(人审编辑后保存)</label>
    <textarea id="pl_edit" class="text_pole textarea_compact" rows="14"></textarea>
    <div class="ne-buttons"><button id="pl_save" class="menu_button">💾 保存章节卡</button></div>`;
}

function buildPrompt(p, ir, pool, chars) {
    const atoms = pool.map(a => `${a.name}｜动作:${(a.six && a.six.动作) || ''}｜姿态:${(a.six && a.six.姿态) || ''}｜张力:${a.tension ?? ''}`).join('\n') || '（空）';
    return `你是章节规划器, 为NSFW小说《${p.meta.name}》规划章节卡(最多${p.settings.chapterCap}章, 每章独立)。
从原文性张力最高的片段/画面/NSFW剧情中选材, 按张力曲线排序。
【文风】${(ir.L1 && ir.L1.pov) || '第三人称'} ${(ir.L1 && ir.L1.tags || []).join('/')}
【节拍】${(ir.L2 && ir.L2.beats || []).join('→') || '（无）'}
【场景池】${(ir.L3 || []).map(s => s.name).join('/') || '（空）'}
【角色】${chars.map(c => c.name).join('/') || '（空）'}
【玩法原子库】
${atoms}
${p.requirements ? '【用户需求·最高优先级】\n' + p.requirements + '\n' : ''}
只输出JSON数组:
[{"no":1,"标题":"","来源":"原文片段定位","张力值":0,"场景":"场景池中的场景名","玩法原子":["玩法名"],"状态目标":{"阶段":0,"温度":0},"NSFW要点":"细节保真要点(动作序列/身体反应/语言触发, 衣物装饰除外)","衔接":"承接上一章"}]
规则: 状态目标按关系阶段递进; 每章独立成篇; 张力曲线有起伏。`;
}

export function mount(root) {
    const p = project();
    root.querySelector('#pl_scene').value = p.settings.sceneWords;
    root.querySelector('#pl_chap').value = p.settings.chapterWords;
    root.querySelector('#pl_cap').value = Math.min(12, p.settings.chapterCap);
    if ((p.artifacts.s5_chapters || []).length)
        root.querySelector('#pl_edit').value = JSON.stringify(p.artifacts.s5_chapters, null, 2);
    const st = m => { root.querySelector('#pl_status').textContent = m; };

    root.querySelector('#pl_go').addEventListener('click', async () => {
        p.settings.sceneWords = Number(root.querySelector('#pl_scene').value) || 1200;
        p.settings.chapterWords = Number(root.querySelector('#pl_chap').value) || 2000;
        p.settings.chapterCap = Math.min(12, Math.max(3, Number(root.querySelector('#pl_cap').value) || 12));
        save();
        const ir = getIR(); const pool = getPool(); const chars = getChars();
        if (!ir.L1 && !ir.L3 && !(ir.atoms_raw || []).length) { st('请先完成A解析'); return; }
        st('热点扫描与规划中…');
        setStep('S5', 'run', '规划中');
        /* 【修复】llm 调用加异常保护: 接口失败时报错并置S5为fail, 不再永久卡在"规划中" */
        let raw;
        try { raw = await llm(buildPrompt(p, ir, pool, chars)); }
        catch (e) { setStep('S5', 'fail', '规划失败'); st('❌ 规划失败: ' + e.message + '（可重试）'); return; }
        let arr = safeJSON(raw);
        if (arr && !Array.isArray(arr) && Array.isArray(arr.chapters)) arr = arr.chapters;
        if (!Array.isArray(arr) || !arr.length) { st('规划输出解析失败, 重试或调整需求注入'); return; }
        p.artifacts.s5_chapters = arr.slice(0, p.settings.chapterCap).map((c, i) => ({ no: i + 1, ...c }));
        save();
        setStep('S5', 'done', `${p.artifacts.s5_chapters.length}章`);
        root.querySelector('#pl_edit').value = JSON.stringify(p.artifacts.s5_chapters, null, 2);
        bus.emit('planner:done');
        st(`章节规划完成: ${p.artifacts.s5_chapters.length}章。请人审编辑后保存。`);
    });
    root.querySelector('#pl_save').addEventListener('click', () => {
        try {
            const arr = JSON.parse(root.querySelector('#pl_edit').value);
            if (!Array.isArray(arr)) throw new Error('应为JSON数组');
            p.artifacts.s5_chapters = arr.map((c, i) => ({ no: i + 1, ...c }));
            save(); setStep('S5', 'done', `${arr.length}章`);
            bus.emit('planner:done');
            st('章节卡已保存');
        } catch (e) { st('JSON错误: ' + e.message); }
    });
}
