/* I4·模块·源文本 — 载入S1/载入文件/粘贴同步/自动解析
 * 校验锚点: 本文件最后一行是 init 内 return 块的收尾 "};"
 */
import { readSmart } from './core.js';

export function init(通) {
    const NEED = ['读槽', '写槽', '刷新', '反馈', '报错', '发布', '取S1文本', '取根'];
    for (const k of NEED) if (!通[k]) throw new Error('通道缺少: ' + k);

    /* 【修复】readSmart 是异步函数, 之前没 await → 载入文件时 sourceText 是 Promise,
     * 写槽校验直接报 "sourceText应为字符串"。改为 async + await, 并把读文件异常接入报错通道 */
    async function 载入(d) {
        const s = 通.读槽();
        let t = '';
        if (d.kind === 's1') {
            t = 通.取S1文本();
            if (!t) { 通.报错('源文本·载入S1', '前提', new Error('工程里没有S1全文(A·解析未导入)')); return; }
        } else {
            通.反馈('📂 读文件中…');
            try { t = await readSmart(d.file); }
            catch (e) { 通.报错('源文本·读文件', '执行', e); return; }
        }
        通.写槽({ sourceText: t, tags: [], lastParse: '', results: {}, assembled: '', range: { from: 1, to: 0 } });
        通.反馈(`✅ 已载入${t.length}字, 自动解析中…`);
        通.发布('解析请求', {});
    }
    /* 【修复】载入现在是 async, 原 try/catch 捕不到异步异常, 改用 .catch 走报错通道 */
    通.订阅('载入请求', (d) => { 载入(d).catch(e => 通.报错('源文本·载入', '执行', e)); });
    return {};
}
