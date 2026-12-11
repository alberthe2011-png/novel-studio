import { project, setStep, save, bus, llm, chunkText, safeJSON, REFUSAL, readSmart } from './core.js';
import { maskText } from './mask.js';

export const id = 'extractor';
export const title = 'A·解析';

export function html() {
    return `
    <label>小说文件 (txt/md, 自动识别编码)</label>
    <button id="ex_file_btn" class="menu_button" style="width:100%">📂 选择小说文件</button>
    <input id="ex_file" type="file" accept=".txt,.md" multiple style="display:none" />
    <label>或直接粘贴文本</label>
    <textarea id="ex_text" class="text_pole textarea_compact" rows="4" placeholder="粘贴小说文本"></textarea>
    <div class="ns-row">
        <span>片段长度<input id="ex_chunk" type="number" min="1500" max="12000" step="500"></span>
        <span>最大片段数<input id="ex_max" type="number" min="5" max="200"></span>
    </div>
    <label>需求注入(最高优先级: 用户需求 > 程序设定 > 文本内容)</label>
    <textarea id="ex_req" class="text_pole textarea_compact" rows="5" placeholder="[喜好]…
[禁忌]…
[玩法变更]…
[其他]…"></textarea>
    <div class="ne-buttons">
        <button id="ex_start" class="menu_button">② 开始解析</button>
        <button id="ex_abort" class="menu_button" disabled>中止</button>
    </div>
    <div class="ne-progress"><div id="ex_bar" class="ne-progress-bar"></div></div>
    <div id="ex_status" class="ne-status">就绪</div>`;
}

let aborted = false, running = false;

async function run(root, st, bar) {
    if (running) return;
    const p = project();
    const text = p.artifacts.s1_text || '';
    if (!text) { st('请先导入文件或粘贴文本'); return; }
    p.settings.chunkSize = Math.max(1500, Number(root.querySelector('#ex_chunk').value) || 5000);
    p.settings.maxChunks = Math.max(5, Number(root.querySelector('#ex_max').value) || 40);
    p.requirements = root.querySelector('#ex_req').value;
    save();
    const chunks = chunkText(text, p.settings.chunkSize).slice(0, p.settings.maxChunks);
    p.artifacts.s2_chunks = [];
    setStep('S2', 'run', `0/${chunks.length}`);
    running = true; aborted = false;
    root.querySelector('#ex_start').disabled = true;
    root.querySelector('#ex_abort').disabled = false;
    let refused = 0;
    for (let i = 0; i < chunks.length; i++) {
        if (aborted) break;
        st(`解析片段 ${i + 1}/${chunks.length}…`);
        const m = maskText(chunks[i], p.mask.level, p.mask.customWords);
        if (m.blocked) {
            p.artifacts.s2_chunks.push({ blocked: true });
            st(`片段${i + 1}含未成年相关内容, 已拒处理并跳过`);
            bar(i + 1, chunks.length);
            continue;
        }
        let raw = await llm(buildChunkPrompt(m, i + 1, chunks.length, p.meta.name, p.requirements, false));
        if (REFUSAL.test(raw)) {
            st(`片段${i + 1}被拒, hard降级重试…`);
            const m2 = maskText(chunks[i], 'hard', p.mask.customWords);
            raw = await llm(buildChunkPrompt(m2, i + 1, chunks.length, p.meta.name, p.requirements, true));
        }
        if (REFUSAL.test(raw)) {
            refused++;
            p.artifacts.s2_chunks.push({ refused: true, note: '两次提取均被拒' });
        } else {
            const j = safeJSON(raw);
            p.artifacts.s2_chunks.push(j || { parseFail: true, raw });
        }
        save();
        bar(i + 1, chunks.length);
    }
    running = false;
    root.querySelector('#ex_start').disabled = false;
    root.querySelector('#ex_abort').disabled = true;
    if (aborted) { st('已中止'); return; }
    st('合并档案中…');
    p.artifacts.s2_ir = await mergeIR(p.artifacts.s2_chunks, p.meta.name, p.requirements);
    setStep('S2', 'done', `${chunks.length}块, 拒绝${refused}`);
    bus.emit('extract:done');
    st(`解析完成: IR已生成(原子${(p.artifacts.s2_ir.atoms_raw || []).length}个)。可前往B/C面板编辑, 或直接E规划。`);
}

function buildChunkPrompt(m, i, total, book, req, abstract) {
    return `你是小说解析引擎, 对《${book}》第${i}/${total}个片段做内容标注。只输出JSON(不带markdown, 不带解释):
{"events":["一句事件, ≤6"],"characters":[{"name":"","appearance":"外貌要点","personality":"表面/内里","speech":"说话风格","quote":"台词摘录1句","relation":"与主角关系","tension":"性张力加注"}],"scenes":[{"name":"地点·时段","props":["道具"],"mood":"氛围","tension":0}],"atoms":[{"name":"玩法名","six":{"接触面":"","动作":"","姿态":"","位置":"","衣物状态":"","权力情绪":""},"steps":["起手:…","发展:…","升级:…","收尾:…"],"reactions":[{"部位":"","反应":"","时机":""}],"verbal":[{"触发":"","回应":""}],"arc":{"铺垫":"","加速":"","高潮":"","失败态":""},"endState":"","tension":0,"tags":{"场景":[],"部位":[]}}],"style_samples":["文风代表原句≤3"],"notes":""}
规则: 只输出本片段新增信息; NSFW细节保真——动作序列/身体反应/语言触发全展开, 衣物装饰除外; atoms≤3个; 文中[代号]为敏感词占位, 原样保留不解读; 某板块无内容给空数组。
${abstract ? '当前为降级模式: 隐去具体细节, 只输出抽象要点。\n' : ''}${req ? '【用户需求·最高优先级】\n' + req + '\n' : ''}【代号对照】
${m.legend}
【片段开始】
${m.text}
【片段结束】`;
}

async function mergeIR(chunks, book, req) {
    const ok = chunks.filter(c => c && !c.blocked && !c.refused && !c.parseFail);
    const uniq = a => [...new Set(a)];
    const atoms = []; const seenA = new Set();
    ok.flatMap(c => c.atoms || []).forEach(a => {
        if (a && a.name && !seenA.has(a.name)) { seenA.add(a.name); atoms.push(a); }
    });
    const scenes = []; const seenS = new Set();
    ok.flatMap(c => c.scenes || []).forEach(s => {
        if (s && s.name && !seenS.has(s.name)) { seenS.add(s.name); scenes.push(s); }
    });
    const chars = {};
    ok.flatMap(c => c.characters || []).forEach(ch => {
        if (!ch || !ch.name) return;
        if (!chars[ch.name]) chars[ch.name] = ch;
        else ['appearance', 'personality', 'speech', 'relation', 'tension'].forEach(k => { if (ch[k] && !chars[ch.name][k]) chars[ch.name][k] = ch[k]; });
    });
    const samples = uniq(ok.flatMap(c => c.style_samples || [])).slice(0, 6);
    const events = uniq(ok.flatMap(c => c.events || [])).slice(0, 50);
    const notes = uniq(ok.map(c => c.notes).filter(Boolean)).join('；').slice(0, 1200);
    const headRaw = await llm(`以下是小说《${book}》的事件流水与文风例句。只输出JSON:
{"L1":{"pov":"叙述人称","tags":["文风标签≤5"]},"L2":{"beats":["节奏节拍≤8"],"contrastRule":"端庄面/放荡面切换规则","pacing":"节奏描述"}}
事件流水:
${events.join('\n')}
文风例句:
${samples.join('\n') || '(无)'}
${req ? '【用户需求·最高优先级】\n' + req + '\n' : ''}${notes ? '备注: ' + notes : ''}`);
    const head = safeJSON(headRaw) || {};
    return {
        L1: { pov: (head.L1 && head.L1.pov) || '第三人称', tags: (head.L1 && head.L1.tags) || [], samples },
        L2: head.L2 || { beats: [], contrastRule: '', pacing: '' },
        L3: scenes.slice(0, 20),
        L5: Object.values(chars),
        atoms_raw: atoms
    };
}

export function mount(root) {
    const p = project();
    root.querySelector('#ex_chunk').value = p.settings.chunkSize;
    root.querySelector('#ex_max').value = p.settings.maxChunks;
    root.querySelector('#ex_req').value = p.requirements;
    const st = m => { root.querySelector('#ex_status').textContent = m; };
    const bar = (d, t) => { root.querySelector('#ex_bar').style.width = (t ? Math.round(d / t * 100) : 0) + '%'; };

    root.querySelector('#ex_file_btn').addEventListener('click', () => root.querySelector('#ex_file').click());
    root.querySelector('#ex_file').addEventListener('change', async (ev) => {
        const files = Array.from(ev.target.files || []);
        if (!files.length) return;
        const texts = [];
        for (const f of files) texts.push(await readSmart(f));
        const joined = texts.join('\n\n');
        p.artifacts.s1_text = joined;
        save();
        setStep('S1', 'done', `共${joined.length}字`);
        root.querySelector('#ex_text').value = joined.slice(0, 3000) + (joined.length > 3000 ? `\n…(共${joined.length}字)` : '');
        st(`已导入 ${files.length} 个文件, 共${joined.length}字 (S1完成)`);
    });
    root.querySelector('#ex_text').addEventListener('change', () => {
        const v = root.querySelector('#ex_text').value.trim();
        if (v) { p.artifacts.s1_text = v; save(); setStep('S1', 'done', `共${v.length}字`); }
    });
    root.querySelector('#ex_req').addEventListener('change', () => {
        p.requirements = root.querySelector('#ex_req').value; save();
    });
    root.querySelector('#ex_start').addEventListener('click', () => run(root, st, bar));
    root.querySelector('#ex_abort').addEventListener('click', () => { aborted = true; });
}

bus.on('extract:ir', ({ set }) => set(project().artifacts.s2_ir || {}));
