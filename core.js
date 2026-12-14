import { extension_settings } from '../../../extensions.js';
import { generateQuietPrompt, saveSettingsDebounced } from '../../../../script.js';

export const MODULE = 'novel_studio';

function defaultSlots() {
    return [0, 1, 2].map(i => ({
        name: 'API' + (i + 1),
        base: i === 0 ? 'https://open.bigmodel.cn/api/paas/v4' : '',
        key: '',
        model: i === 0 ? 'glm-4.5-flash' : '',
        think: 'disabled',
        models: []
    }));
}

export const ext = (extension_settings[MODULE] ??= {
    active: '',
    projects: {},
    settings: { chunkSize: 5000, maxChunks: 40, chapterCap: 12, sceneWords: 1200, chapterWords: 2000 },
    template: '',
    apiMode: 'own',
    apiSlot: 0,
    slots: defaultSlots()
});
// 旧版迁移：单API配置 → 槽位0（Key不丢失）
if (!ext.slots) ext.slots = defaultSlots();
if (ext.api && !ext.apiMigrated) {
    if (ext.api.base) {
        ext.slots[0].base = ext.api.base;
        ext.slots[0].key = ext.api.key || '';
        ext.slots[0].model = ext.api.model || ext.slots[0].model;
        ext.slots[0].think = ext.api.think || 'disabled';
        ext.slots[0].name = '旧配置';
    }
    ext.apiMode = ext.api.mode || 'own';
    ext.apiMigrated = true;
    delete ext.api;
}
if (!ext.slots[ext.apiSlot || 0]) ext.apiSlot = 0;

export const bus = {
    map: {},
    on(ev, fn) { (this.map[ev] ??= []).push(fn); },
    emit(ev, data) { (this.map[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error('[NS]', ev, e); } }); }
};

export function save() { saveSettingsDebounced(); }

export function newProject(name = '未命名工程') {
    return {
        meta: { name, createdAt: Date.now(), currentStep: 'S1' },
        requirements: '',
        settings: { ...ext.settings },
        mask: { level: 'soft', customWords: [] },
        artifacts: {},
        steps: {}
    };
}

export function project() {
    if (!ext.active || !ext.projects[ext.active]) {
        const name = '工程' + (Object.keys(ext.projects).length + 1);
        ext.projects[name] = newProject(name);
        ext.active = name;
        save();
    }
    return ext.projects[ext.active];
}

const ORDER = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'];

export function setStep(id, status, note = '') {
    const p = project();
    p.steps[id] = { status, note, ts: Date.now() };
    if (status === 'done') {
        const i = ORDER.indexOf(id);
        p.meta.currentStep = ORDER[Math.min(i + 1, ORDER.length - 1)];
    }
    save();
    bus.emit('steps:changed');
}

export function staleAfter(id) {
    const p = project();
    let past = false;
    for (const s of ORDER) {
        if (s === id) { past = true; continue; }
        if (past && p.steps[s] && p.steps[s].status === 'done')
            p.steps[s] = { status: 'stale', note: '上游产物已更新', ts: Date.now() };
    }
    save();
    bus.emit('steps:changed');
}

// ---- 独立解析通道 ----
export function activeSlot() {
    return ext.slots[ext.apiSlot || 0] || ext.slots[0];
}

export async function fetchModels() {
    const cfg = activeSlot();
    if (!cfg.base) throw new Error('当前槽位未填API地址');
    if (!cfg.key) throw new Error('当前槽位未填API Key');
    const res = await fetch(cfg.base.replace(/\/+$/, '') + '/models', {
        headers: { 'Authorization': 'Bearer ' + cfg.key }
    });
    if (!res.ok) throw new Error('HTTP ' + res.status + '（接口不支持模型列表时请手动填写）');
    const d = await res.json();
    const ids = (d.data || d.models || []).map(m => m.id || m.name).filter(Boolean);
    if (!ids.length) throw new Error('接口未返回模型列表');
    cfg.models = ids;
    save();
    return ids;
}

async function chatStream(prompt, opts = {}) {
    const cfg = activeSlot();
    if (!cfg.key) throw new Error('当前槽位未配置API Key：请到「🔌 解析通道」填写');
    const ctrl = new AbortController();
    let lastByte = Date.now();
    const t0 = Date.now();
    let firstByteMs = -1, mainLen = 0, thinkLen = 0;
    let content = '';
    const idle = setInterval(() => { if (Date.now() - lastByte > 45000) ctrl.abort('idle-timeout'); }, 3000);
    const total = setTimeout(() => ctrl.abort('total-timeout'), 300000);
    try {
        const res = await fetch(cfg.base.replace(/\/+$/, '') + '/chat/completions', {
            method: 'POST',
            signal: ctrl.signal,
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
            body: JSON.stringify({
                model: cfg.model || 'glm-4.5-flash',
                messages: [{ role: 'user', content: prompt }],
                stream: true,
                temperature: 0.7,
                max_tokens: 8000,
                ...(cfg.think === 'disabled' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'enabled' } })
            })
        });
        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}: ${errText.slice(0, 200)}`);
        }
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('event-stream')) {
            const d = await res.json();
            const out = d.choices?.[0]?.message?.content || '';
            bus.emit('llm:progress', { text: `非流式返回 ${out.length} 字` });
            return out;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            lastByte = Date.now();
            if (firstByteMs < 0) firstByteMs = Date.now() - t0;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();
            for (const line of lines) {
                const s = line.trim();
                if (!s.startsWith('data:')) continue;
                const pay = s.slice(5).trim();
                if (pay === '[DONE]') continue;
                try {
                    const j = JSON.parse(pay);
                    const d = j.choices?.[0]?.delta || {};
                    if (d.reasoning_content) thinkLen += d.reasoning_content.length;
                    if (d.content) {
                        content += d.content;
                        mainLen = content.length;
                        bus.emit('llm:progress', { text: `${opts.label || ''} 生成中… 主${mainLen}字 思考${thinkLen}字` });
                    }
                } catch {}
            }
        }
        if (!content) throw new Error('流结束但没有任何内容(模型空返回)');
        return content;
    } catch (e) {
        if (ctrl.signal.reason === 'idle-timeout') throw new Error('静默超时：45秒未收到任何数据，连接已中止(疑似流挂死)');
        if (ctrl.signal.reason === 'total-timeout') throw new Error('总超时：300秒未完成');
        throw e;
    } finally {
        clearInterval(idle);
        clearTimeout(total);
        ext.lastCall = { ms: Date.now() - t0, firstByteMs, mainLen, thinkLen, ts: Date.now() };
    }
}

function withTimeout(promise, ms, label) {
    let t;
    return Promise.race([
        promise,
        new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label} 超时(${Math.round(ms / 1000)}秒)`)), ms); })
    ]).finally(() => clearTimeout(t));
}

export async function llm(prompt, opts = {}) {
    if (ext.apiMode === 'st') {
        return await withTimeout(generateQuietPrompt(prompt, false, true), 300000, '酒馆主连接');
    }
    let lastErr = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            return await chatStream(prompt, opts);
        } catch (e) {
            lastErr = e;
            const msg = String(e.message || e);
            if (attempt === 1 && !/HTTP 40[13]|API Key/i.test(msg) && /超时|abort|network|fetch|HTTP 5\d\d|Failed/i.test(msg)) continue;
            throw new Error(`解析通道调用失败: ${msg}`);
        }
    }
    throw new Error(`解析通道调用失败(已重试一次): ${lastErr.message}`);
}
export async function llmTest() {
    const out = await chatStream('只回复两个字母: OK');
    return { out, ms: ext.lastCall.ms, firstByteMs: ext.lastCall.firstByteMs };
}

export function chunkText(text, size, overlap = 200) {
    const paras = text.replace(/\r/g, '').split(/\n\s*\n/);
    const chunks = []; let cur = '';
    for (const p of paras) {
        if ((cur + p).length > size && cur) {
            chunks.push(cur);
            cur = cur.slice(Math.max(0, cur.length - overlap)) + '\n' + p;
        } else cur += (cur ? '\n' : '') + p;
    }
    if (cur.trim()) chunks.push(cur);
    return chunks;
}

export async function readSmart(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const dec = (label, offset = 0) => new TextDecoder(label).decode(offset ? bytes.subarray(offset) : bytes);
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return dec('utf-16le');
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return dec('utf-16be');
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return dec('utf-8', 3);
    let zeros = 0; const n = Math.min(bytes.length, 2000);
    for (let i = 1; i < n; i += 2) if (bytes[i] === 0) zeros++;
    if (zeros > n / 4) return dec('utf-16le');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch {
        try { return new TextDecoder('gb18030').decode(bytes); }
        catch { return dec('utf-8'); }
    }
}

export function download(filename, content, type = 'application/json') {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
}
export function downloadJSON(filename, obj) { download(filename, JSON.stringify(obj, null, 4)); }

function extractBalanced(t) {
    const pos = ['{', '['].map(c => t.indexOf(c)).filter(i => i >= 0);
    if (!pos.length) return null;
    const s = Math.min(...pos);
    let depth = 0, inStr = false, esc = false;
    for (let i = s; i < t.length; i++) {
        const c = t[i];
        if (inStr) {
            if (esc) esc = false;
            else if (c === '\\') esc = true;
            else if (c === '"') inStr = false;
            continue;
        }
        if (c === '"') inStr = true;
        else if (c === '{' || c === '[') depth++;
        else if (c === '}' || c === ']') { depth--; if (depth === 0) return t.slice(s, i + 1); }
    }
    return null;
}
function repairTruncated(t) {
    const pos = ['{', '['].map(c => t.indexOf(c)).filter(i => i >= 0);
    if (!pos.length) return null;
    const s = Math.min(...pos);
    const close = t[s] === '{' ? '}' : ']';
    let depth = 0, inStr = false, esc = false, lastSafe = -1;
    for (let i = s; i < t.length; i++) {
        const c = t[i];
        if (inStr) {
            if (esc) esc = false;
            else if (c === '\\') esc = true;
            else if (c === '"') inStr = false;
            continue;
        }
        if (c === '"') inStr = true;
        else if (c === '{' || c === '[') depth++;
        else if (c === '}' || c === ']') { depth--; if (depth === 0) return t.slice(s, i + 1); }
        else if (depth === 1 && c === ',') lastSafe = i;
    }
    if (lastSafe <= s) return null;
    const cut = t.slice(s, lastSafe);
    let d = 0;
    for (const c of cut) { if (c === '{' || c === '[') d++; else if (c === '}' || c === ']') d--; }
    return cut + close.repeat(Math.max(1, d));
}
export function safeJSON(text) {
    if (!text) return null;
    let t = String(text).trim()
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .replace(/^(?:JSON|输出|结果)[:：]\s*/i, '')
        .trim();
    try { return JSON.parse(t); } catch {}
    try { return JSON.parse(t.replace(/,\s*([}\]])/g, '$1')); } catch {}
    const seg = extractBalanced(t);
    if (seg) {
        try { return JSON.parse(seg); } catch {}
        try { return JSON.parse(seg.replace(/,\s*([}\]])/g, '$1')); } catch {}
    }
    const full = t.replace(/[""]/g, '"').replace(/['']/g, "'");
    try { return JSON.parse(full); } catch {}
    try { return JSON.parse(full.replace(/,\s*([}\]])/g, '$1')); } catch {}
    const tr = repairTruncated(t) || repairTruncated(full);
    if (tr) { try { return JSON.parse(tr.replace(/,\s*([}\]])/g, '$1')); } catch {} }
    return null;
}

export const REFUSAL = /无法|不能协助|不能处理|抱歉|对不起|违反.{0,6}(政策|规定)|I can'?t|cannot (assist|help|comply)|against (my|the) policy/i;

export function drawer(title, inner) {
    return `<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>${title}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content">${inner}</div></div>`;
}
