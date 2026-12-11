import { extension_settings } from '../../../extensions.js';
import { generateQuietPrompt, saveSettingsDebounced } from '../../../../script.js';

export const MODULE = 'novel_studio';

export const ext = (extension_settings[MODULE] ??= {
    active: '',
    projects: {},
    settings: { chunkSize: 5000, maxChunks: 40, chapterCap: 12, sceneWords: 1200, chapterWords: 2000 },
    template: ''
});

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

export async function llm(prompt) {
    return (await generateQuietPrompt(prompt, false, true) || '').trim();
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

// ---- 修复式JSON解析(五层兜底) ----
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
    if (tr) {
        try { return JSON.parse(tr.replace(/,\s*([}\]])/g, '$1')); } catch {}
    }
    return null;
}

export const REFUSAL = /无法|不能协助|不能处理|抱歉|对不起|违反.{0,6}(政策|规定)|I can'?t|cannot (assist|help|comply)|against (my|the) policy/i;

export function drawer(title, inner) {
    return `<div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>${title}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content">${inner}</div></div>`;
}
