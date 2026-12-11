import { project, setStep, save, bus, llm, chunkText, safeJSON, REFUSAL, readSmart, downloadJSON } from './core.js';
import { maskText } from './mask.js';

export const id = 'extractor';
export const title = 'A·解析（上传小说→自动提取素材）';

// 只有"含拒绝词 且 不含任何JSON结构"才判定为被拒
// (模型输出的JSON里出现角色台词"对不起"不再误判)
const isRefusal = (raw) => !!raw && REFUSAL.test(raw) && !/[{\[]/.test(raw);

export function html() {
    return `
    <div class="ne-status">本步做什么：把小说按块切开，逐块提取【剧情/角色/场景/玩法】，最后合并成素材库。被拦截的块会自动降级重试。</div>
    <label>第一步：选择小说文件（txt/md，可多选，自动识别编码）</label>
    <button id="ex_file_btn" class="menu_button" style="width:100%">📂 选择小说文件</button>
    <input id="ex_file" type="file" accept=".txt,.md" multiple style="display:none" />
    <label>或直接粘贴文本（与选文件二选一）</label>
    <textarea id="ex_text" class="text_pole textarea_compact" rows="4" placeholder="粘贴小说文本"></textarea>
    <div class="ns-row">
        <span>每块字数<input id="ex_chunk" type="number" min="1500" max="12000" step="500"></span>
        <span>最多块数<input id="ex_max" type="number" min="5" max="200"></span>
    </div>
    <label>特别要求（可选，优先级最高：喜好/禁忌/玩法变更）</label>
    <textarea id="ex_req" class="text_pole textarea_compact" rows="5" placeholder="[喜好] 磨蹭过程要写细
[禁忌] 禁止XX玩法
[玩法变更] 坐腿上→躺着磨蹭
[其他] 每章结尾留钩子"></textarea>
    <div class="ne-buttons">
        <button id="ex_start" class="menu_button">▶ 开始解析小说（逐块提取，可中止）</button>
        <button id="ex_abort" class="menu_button" disabled>⏹ 中止</button>
    </div>
    <div class="ne-progress"><div id="ex_bar" class="ne-progress-bar"></div></div>
    <div id="ex_stat" class="ne-status">就绪</div>
    <div id="ex_diag" class="ne-status"></div>
    <div class="ne-buttons">
        <button id="ex_dllog" class="menu_button">⬇ 下载解析日志（诊断用）</button>
    </div>
    <label>📖 全文分页预览（核对全文是否完整载入，不影响解析）</label>
    <div class="ns-row">
        <span>每页字数
            <select id="ex_pgsize">
                <option value="3000">3000</option>
                <option value="5000" selected>5000</option>
                <option value="10000">10000</option>
            </select>
        </span>
        <span>跳到页<input id="ex_pgjump" type="number" min="1"></span>
    </div>
    <div class="ne-buttons">
        <button id="ex_pgprev" class="menu_button">◀ 上一页</button>
        <button id="ex_pgnext" class="menu_button">下一页 ▶</button>
        <button id="ex_pggo" class="menu_button">跳转</button>
    </div>
    <div id="ex_pginfo" class="ne-status"></div>
    <div id="ex_pgview" class="ne-status" style="max-height:320px"></div>`;
}

let aborted = false, running = false;
let pg = 1, pgSize = 5000;

async function run(root) {
    const st = m => { root.querySelector('#ex_stat').textContent = m; };
    const bar = (d, t) => { root.querySelector('#ex_bar').style.width = (t ? Math.round(d / t * 100) : 0) + '%'; };
    if (running) return;
    const p = project();
    const text = p.artifacts.s1_text || '';
    if (!text) { st('请先选择文件或粘贴文本'); return; }
    p.settings.chunkSize = Math.max(1500, Number(root.querySelector('#ex_chunk').value) || 5000);
    p.settings.maxChunks = Math.max(5, Number(root.querySelector('#ex_max').value) || 40);
    p.requirements = root.querySelector('#ex_req').value;
    save();
    const chunks = chunkText(text, p.settings.chunkSize).slice(0, p.settings.maxChunks);
    p.artifacts.s2_chunks = [];
    const rawlog = [];
    p.artifacts.s2_rawlog = rawlog;
    const stat = { ok: 0, refused: 0, blocked: 0, fail: 0 };
    setStep('S2', 'run', `0/${chunks.length}`);
    running = true; aborted = false;
    root.querySelector('#ex_start').disabled = true;
    root.querySelector('#ex_abort').disabled = false;
    for (let i = 0; i < chunks.length; i++) {
        if (aborted) break;
        st(`解析片段 ${i + 1}/${chunks.length}…`);
        const m = maskText(chunks[i], p.mask.level, p.mask.customWords);
        if (m.blocked) {
            stat.blocked++;
            p.artifacts.s2_chunks.push({ blocked: true });
            rawlog.push({ 块: i + 1, 结果: '红线跳过(未成年相关)' });
            st(`片段${i + 1}：含未成年相关内容，按红线跳过`);
            bar(i + 1, chunks.length);
            save();
            continue;
        }
        let raw = await llm(buildChunkPrompt(m, i + 1, chunks.length, p.meta.name, p.requirements, false));
        if (isRefusal(raw)) {
            st(`片段${i + 1}被拦截，自动降级重试…`);
            const m2 = maskText(chunks[i], 'hard', p.mask.customWords);
            raw = await llm(buildChunkPrompt(m2, i + 1, chunks.length, p.meta.name, p.requirements, true));
        }
        let j = raw ? safeJSON(raw) : null;
        if (!j) {
            st(`片段${i + 1}JSON解析失败，紧凑模式重试…`);
            raw = await llm(buildChunkPrompt(m, i + 1, chunks.length, p.meta.name, p.requirements, false) + '\n【重试要求】你上一次的输出不是合法JSON。重新输出：atoms最多1个, 每个atom的steps最多3条, 总输出≤600字, 只输出JSON本体, 不要任何其他文字。');
            j = raw ? safeJSON(raw) : null;
        }
        if (!j) {
            stat.fail++;
            rawlog.push({ 块: i + 1, 结果: '解析失败', 原始返回: (raw || '(空返回)').slice(0, 1500) });
            p.artifacts.s2_chunks.push({ parseFail: true });
        } else {
            stat.ok++;
            rawlog.push({ 块: i + 1, 结果: '成功', 原始返回: raw.slice(0, 1500) });
            p.artifacts.s2_chunks.push(j);
        }
        save();
        bar(i + 1, chunks.length);
        st(`进度 ${i + 1}/${chunks.length}｜成功${stat.ok} 被拒${stat.refused} 失败${stat.fail} 跳过${stat.blocked}`);
    }
    running = false;
    root.querySelector('#ex_start').disabled = false;
    root.querySelector('#ex_abort').disabled = true;
    if (aborted) { st('已中止（已完成的块保留，再次点击会继续处理剩余块）'); return; }
    st('合并档案中…');
    p.artifacts.s2_ir = await mergeIR(p.artifacts.s2_chunks, p.meta.name, p.requirements);
    const atomCount = (p.artifacts.s2_ir.atoms_raw || []).length;
    setStep('S2', 'done', `${chunks.length}块｜成功${stat.ok} 失败${stat.fail} 被拒${stat.refused} 跳过${stat.blocked}`);
    bus.emit('extract:done');
    st(`解析完成！玩法原子 ${atomCount} 个。\n` +
        (atomCount === 0 ? '⚠ 原子为0：点"⬇ 下载解析日志"，把文件内容发我即可定位。\n' : '下一步：B·玩法库 和 C·角色 面板各点一次"从解析结果导入"。'));
}

function buildChunkPrompt(m, i, total, book, req, abstract) {
    return `你是小说解析引擎, 对《${book}》第${i}/${total}个片段做内容标注。只输出JSON(不带markdown, 不带解释, 总输出≤900字):
{"events":["一句事件, ≤6"],"characters":[{"name":"","appearance":"外貌要点","personality":"表面/内里","speech":"说话风格","quote":"台词摘录1句","relation":"与主角关系","tension":"性张力加注"}],"scenes":[{"name":"地点·时段","props":["道具"],"mood":"氛围","tension":0}],"atoms":[{"name":"玩法名","six":{"接触面":"","动作":"","姿态":"","位置":"","衣物状态":"","权力情绪":""},"steps":["起手:…","发展:…","升级:…"],"reactions":[{"部位":"","反应":"","时机":""}],"verbal":[{"触发":"","回应":""}],"arc":{"铺垫":"","加速":"","高潮":"","失败态":""},"endState":"","tension":0,"tags":{"场景":[],"部位":[]}}],"style_samples":["文风代表原句≤3"],"notes":""}
规则: 只输出本片段新增信息; NSFW细节保真——动作序列/身体反应/语言触发全展开, 衣物装饰除外; atoms最多2个; 文中[代号]为敏感词占位, 原样保留不解读; 某板块无内容给空数组。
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
    const st = m => { root.querySelector('#ex_stat').textContent = m; };

    function totalPages() { return Math.max(1, Math.ceil((p.artifacts.s1_text || '').length / pgSize)); }
    function renderPage() {
        const t = p.artifacts.s1_text || '';
        const total = t.length;
        const tp = totalPages();
        if (pg > tp) pg = tp;
        if (pg < 1) pg = 1;
        const a = (pg - 1) * pgSize, b = Math.min(pg * pgSize, total);
        root.querySelector('#ex_pgview').textContent = t.slice(a, b) || '（尚无文本：先选择文件或粘贴）';
        root.querySelector('#ex_pginfo').textContent = `第 ${pg}/${tp} 页｜本页覆盖第 ${a + 1}~${b} 字｜全文共 ${total} 字｜按每块${p.settings.chunkSize}字预计切块 ${Math.ceil(total / p.settings.chunkSize)} 个`;
    }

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
        pg = 1; renderPage();
        st(`✅ 全文 ${joined.length} 字已完整载入（用下方分页预览核对）。可以开始解析了。`);
    });
    root.querySelector('#ex_text').addEventListener('change', () => {
        const v = root.querySelector('#ex_text').value.trim();
        if (v) {
            p.artifacts.s1_text = v; save();
            setStep('S1', 'done', `共${v.length}字`);
            pg = 1; renderPage();
            st(`✅ 粘贴文本已载入，共 ${v.length} 字。可以开始解析了。`);
        }
    });
    root.querySelector('#ex_req').addEventListener('change', () => {
        p.requirements = root.querySelector('#ex_req').value; save();
    });
    root.querySelector('#ex_start').addEventListener('click', () => run(root));
    root.querySelector('#ex_abort').addEventListener('click', () => { aborted = true; });
    root.querySelector('#ex_dllog').addEventListener('click', () => {
        downloadJSON(`${p.meta.name}_解析日志.json`, p.artifacts.s2_rawlog || []);
    });

    root.querySelector('#ex_pgprev').addEventListener('click', () => { pg--; renderPage(); });
    root.querySelector('#ex_pgnext').addEventListener('click', () => { pg++; renderPage(); });
    root.querySelector('#ex_pggo').addEventListener('click', () => { pg = Math.max(1, Number(root.querySelector('#ex_pgjump').value) || 1); renderPage(); });
    root.querySelector('#ex_pgsize').addEventListener('change', (ev) => { pgSize = Number(ev.target.value) || 5000; pg = 1; renderPage(); });

    renderPage();
}

bus.on('extract:ir', ({ set }) => set(project().artifacts.s2_ir || {}));
