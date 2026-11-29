// 首屏网络瀑布诊断（只读）
//
// 采集「打开首页 → 桌面可交互」全过程的每个请求：URL / 状态 / 类型 / 传输字节 /
// 起止时间，输出总字节、按类型分组、体积与耗时 Top N。
// 用于定位「加载慢、网络卡」到底卡在哪一段（HTML / 主 chunk / 接口 / 图片）。
//
// 用法：node scripts/diag-boot-network.mjs [--user=251804]

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = process.env.CI_BASE || 'http://127.0.0.1:9099';
const CDP_PORT = 9371;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = 1043, VH = 787;
const userArg = (process.argv.find(a => a.startsWith('--user=')) || '').split('=')[1] || '251804';

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const tok = jwt.sign({ user_id: userArg }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-net-' + Date.now())}`, '--no-first-run',
  '--disable-extensions', '--mute-audio', '--window-size=' + VW + ',' + VH, 'about:blank'], { stdio: 'ignore' });
const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
for (let i = 0; i < 60; i++) { try { await getJSON('/json/version'); break; } catch { await sleep(500); } }
let page = null;
for (let i = 0; i < 40; i++) { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; await sleep(400); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });

let msgId = 0; const pending = new Map();
const reqs = new Map();   // requestId -> record
let markStart = 0;
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id); pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    return;
  }
  if (m.method === 'Network.requestWillBeSent') {
    const p = m.params;
    reqs.set(p.requestId, { url: p.request.url, type: p.type, start: p.timestamp, reqBytes: (p.request.postData || '').length, initiator: p.initiator && p.initiator.type });
  } else if (m.method === 'Network.responseReceived') {
    const r = reqs.get(m.params.requestId);
    if (r) {
      r.status = m.params.response.status;
      r.mime = m.params.response.mimeType;
      r.ttfb = m.params.response.timing ? (m.params.response.timing.receiveHeadersEnd || 0) : 0;
      r.fromCache = !!m.params.response.fromDiskCache || !!m.params.response.fromMemoryCache;
    }
  } else if (m.method === 'Network.loadingFinished') {
    const r = reqs.get(m.params.requestId);
    if (r) { r.size = m.params.encodedDataLength; r.end = m.params.timestamp; }
  } else if (m.method === 'Network.loadingFailed') {
    const r = reqs.get(m.params.requestId);
    if (r) { r.failed = m.params.errorText; r.end = m.params.timestamp; }
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++msgId; pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
async function evalJS(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r && r.result ? r.result.value : undefined;
}
async function waitFor(expr, t = 30000) { const d = Date.now() + t; while (Date.now() < d) { try { if (await evalJS(expr)) return true; } catch {} await sleep(120); } return false; }
const kb = (n) => (n / 1024).toFixed(1) + 'KB';

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });

console.log('网络瀑布 → ' + APP + ' (user ' + userArg + ')');
// 第一跳只为了拿同源 localStorage 权限
await send('Page.navigate', { url: APP + '/' });
await waitFor(`location.origin === ${JSON.stringify(APP)}`, 15000);
await sleep(600);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'${userArg}',net_name:'网络诊断',is_admin:0,role:'user'})); true`);

// 正式计时：清空记录，重新加载
reqs.clear();
markStart = Date.now();

// 可选弱网注入：CI_THROTTLE="150/1500" = RTT 150ms / 下行 1500kbps（校园 Wi-Fi 的近似）。
// ⚠️ 必须在「拿 localStorage 权限」那一跳之后才开，否则首跳自己就被限速卡死。
if (process.env.CI_THROTTLE) {
  const parts = String(process.env.CI_THROTTLE).split('/');
  const rttMs = Number(parts[0]) || 0;
  const downKbps = Number(parts[1]) || 1500;
  const downBps = Math.round(downKbps * 1024 / 8);
  await send('Network.emulateNetworkConditions', {
    offline: false,
    latency: rttMs,
    downloadThroughput: downBps,
    uploadThroughput: Math.round(downBps / 4)
  });
  console.log('弱网注入：RTT ' + rttMs + 'ms / 下行 ' + downKbps + 'kbps');
}
// 启动屏时长（导航 → #app-loading 从 DOM 移除）：这是用户真正感知的「启动快慢」
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__bootMark={start:Date.now(),gone:0};(function(){var t=setInterval(function(){if(!document.getElementById('app-loading')){window.__bootMark.gone=Date.now()-window.__bootMark.start;clearInterval(t);}},30);})();`
});
await send('Page.navigate', { url: APP + '/' });
const t0 = Date.now();
const ready = await waitFor(`!!document.querySelector('.desktop') && document.querySelectorAll('.desktop-slot img').length > 0`, 30000);
const tReady = Date.now() - t0;
// 再多等 2.5s，把「桌面空闲后才发」的请求也收进来（公告/头像/预取）
await sleep(2500);
const tEnd = Date.now();

const nav = await evalJS(`(function(){
  var n = performance.getEntriesByType('navigation')[0] || {};
  return { ttfb: Math.round(n.responseStart||0), domReady: Math.round(n.domContentLoadedEventEnd||0), load: Math.round(n.loadEventEnd||0), transfer: n.transferSize||0 };
})()`);
const bootMs = await evalJS(`(window.__bootMark && window.__bootMark.gone) || -1`);

const list = [];
for (const [, r] of reqs) {
  if (!r.end) continue;
  list.push({
    url: r.url.replace(APP, ''),
    type: r.type,
    status: r.status || 0,
    size: r.size || 0,
    ms: Math.round((r.end - r.start) * 1000),
    cache: r.fromCache ? 'HIT' : '',
    failed: r.failed || ''
  });
}
list.sort((a, b) => a.start === b.start ? 0 : 0);

const total = list.reduce((a, b) => a + b.size, 0);
const byType = {};
list.forEach(r => { byType[r.type] = byType[r.type] || { n: 0, size: 0 }; byType[r.type].n++; byType[r.type].size += r.size; });

console.log('\n=== 关键时间 ===');
console.log('  启动屏（导航→移除） ' + (bootMs >= 0 ? bootMs + 'ms' : '未捕获'));
console.log('  HTML TTFB        ' + nav.ttfb + 'ms');
console.log('  DOMContentLoaded ' + nav.domReady + 'ms');
console.log('  桌面可交互       ' + tReady + 'ms（.desktop + 首屏图标就绪）');
console.log('  观察窗口         ' + (tEnd - markStart) + 'ms');

console.log('\n=== 传输总量 ===');
console.log('  请求数 ' + list.length + ' 个，合计 ' + kb(total));
Object.keys(byType).sort((a, b) => byType[b].size - byType[a].size).forEach(t => {
  console.log('  ' + t.padEnd(12) + String(byType[t].n).padStart(3) + ' 个  ' + kb(byType[t].size).padStart(10));
});

console.log('\n=== 体积 Top 12 ===');
list.slice().sort((a, b) => b.size - a.size).slice(0, 12).forEach(r => {
  console.log('  ' + kb(r.size).padStart(9) + '  ' + String(r.ms).padStart(5) + 'ms  ' + (r.status + ' ' + r.cache).padEnd(9) + r.type.padEnd(10) + r.url.slice(0, 88));
});

console.log('\n=== 耗时 Top 12 ===');
list.slice().sort((a, b) => b.ms - a.ms).slice(0, 12).forEach(r => {
  console.log('  ' + String(r.ms).padStart(5) + 'ms  ' + kb(r.size).padStart(9) + '  ' + (r.status + '').padEnd(5) + r.type.padEnd(10) + r.url.slice(0, 88));
});

const fails = list.filter(r => r.failed || (r.status >= 400));
if (fails.length) {
  console.log('\n=== 失败 / 4xx+ ===');
  fails.slice(0, 10).forEach(r => console.log('  ' + (r.status || r.failed) + '  ' + r.url.slice(0, 100)));
}

writeFileSync(join(REPO, '.screenshots', 'ipados-audit', 'boot-network.json'), JSON.stringify({ nav, tReady, list }, null, 1));
console.log('\n明细 → .screenshots/ipados-audit/boot-network.json');
ws.close(); chrome.kill();
