// CPU 火焰图采样：打开指定页面，抓取自耗时 top 函数。
// 用法：node scripts/probe-cpu-profile.mjs /market [CPU节流] [采样ms]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
// 路径参数不带前导斜杠（Git Bash 会把 /market 当成本地路径转换掉）；root = 桌面
const RAW = String(process.argv[2] || 'market').replace(/^\/+/, '');
const PATH = RAW === 'root' ? '/' : '/' + RAW;
const THROTTLE = Number(process.argv[3] || 4);
const SETTLE = Number(process.argv[4] || 6000);
const CDP_PORT = Number(process.argv[5] || 9477);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://127.0.0.1:9001';

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const token = jwt.sign({ user_id: '999999', is_admin: 1, is_class_admin: 1, role: 'admin' }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-prof-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let page = null;
for (let i = 0; i < 60; i++) { try { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; } catch {} await sleep(400); }
if (!page) { console.log('浏览器未就绪'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
};
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
const evalJS = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Profiler.enable');
await send('Profiler.setSamplingInterval', { interval: 300 });
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}
    try { if (!document.documentElement.getAttribute('data-perf')) document.documentElement.setAttribute('data-perf','high'); } catch(e) {}`
});

await send('Profiler.start');
await send('Page.navigate', { url: BASE + PATH });
await sleep(SETTLE);

// scroll 模式：在真实滚动过程中采样，抓「滚动为什么掉帧」
const SCROLL_MODE = process.argv[6] === 'scroll';
let scrollInfo = null;
if (SCROLL_MODE) {
  await send('Runtime.evaluate', { expression: 'window.__profStart = performance.now(); 1' });
  scrollInfo = await evalJS(`new Promise(function(resolve){
    var best = null, bestH = 0;
    var all = document.querySelectorAll('div,main,section');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.scrollHeight - el.clientHeight > bestH && el.clientHeight > 200) { best = el; bestH = el.scrollHeight - el.clientHeight; }
    }
    if (!best) { resolve({ error: '无可滚动容器' }); return; }
    best.scrollTop = best.scrollHeight;
    var dir = -1, frames = [], last = performance.now(), running = true;
    function tick(){ var now = performance.now(); frames.push(now - last); last = now; if (running) requestAnimationFrame(tick); }
    requestAnimationFrame(tick);
    var iv = setInterval(function(){
      best.scrollTop += dir * 320;
      if (best.scrollTop <= 0) dir = 1;
      if (best.scrollTop >= best.scrollHeight - best.clientHeight) dir = -1;
    }, 16);
    setTimeout(function(){
      running = false; clearInterval(iv);
      frames.sort(function(a,b){ return a - b; });
      var sum = frames.reduce(function(a,b){ return a + b; }, 0);
      resolve({ fps: Math.round(1000 / (sum / frames.length) * 10) / 10,
        p95: Math.round(frames[Math.floor(frames.length * 0.95)] * 10) / 10,
        worst: Math.round(frames[frames.length - 1] * 10) / 10 });
    }, 2600);
  })`);
}
const { profile } = await send('Profiler.stop');

// 自耗时聚合：timeDeltas[i] 属于 samples[i]
const byId = new Map();
for (const n of profile.nodes) byId.set(n.id, n);
const self = new Map();
for (let i = 0; i < profile.samples.length; i++) {
  const id = profile.samples[i];
  const dt = profile.timeDeltas[i] || 0;
  const n = byId.get(id);
  if (!n) continue;
  const cf = n.callFrame || {};
  let url = cf.url || '';
  if (url.indexOf('127.0.0.1:9001') !== -1) url = url.replace(/^.*9001/, '');
  const key = (cf.functionName || '(anonymous)') + ' @ ' + (url || 'native') + ':' + (cf.lineNumber >= 0 ? cf.lineNumber + 1 : '?');
  self.set(key, (self.get(key) || 0) + dt);
}

const total = [...self.values()].reduce((a, b) => a + b, 0);
const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22);

console.log(`页面 ${PATH} · 节流 ${THROTTLE}x · 采样 ${(total / 1000).toFixed(0)}ms（含采样间隔误差）${SCROLL_MODE ? ' · 滚动模式' : ''}\n`);
if (scrollInfo) console.log('滚动实测:', JSON.stringify(scrollInfo), '\n');
console.log('占比    自耗时ms  函数 @ 文件:行');
console.log('-'.repeat(96));
for (const [k, us] of top) {
  const ms = us / 1000;
  const pct = total ? (us / total * 100) : 0;
  console.log(pct.toFixed(1).padStart(5) + '%' + ms.toFixed(1).padStart(10) + '  ' + k.slice(0, 120));
}

// ---- 调用栈：对自耗时最高的几个「非 idle/program/gc」函数，回溯祖先链 ----
const parentOf = new Map();
for (const n of profile.nodes) {
  for (const c of (n.children || [])) parentOf.set(c, n.id);
}
function label(n) {
  const cf = n.callFrame || {};
  let url = cf.url || '';
  if (url.indexOf('127.0.0.1:9001') !== -1) url = url.replace(/^.*9001/, '');
  return (cf.functionName || '(anonymous)') + ' @ ' + (url || 'native') + ':' + (cf.lineNumber >= 0 ? cf.lineNumber + 1 : '?');
}
const nodeSelf = new Map();
for (let i = 0; i < profile.samples.length; i++) {
  const id = profile.samples[i];
  nodeSelf.set(id, (nodeSelf.get(id) || 0) + (profile.timeDeltas[i] || 0));
}
const hotNodes = [...nodeSelf.entries()]
  .map(([id, us]) => ({ id, us, n: byId.get(id) }))
  .filter(x => x.n && /^[(a-zA-Z_$]/.test((x.n.callFrame || {}).functionName || '') &&
    ['(idle)', '(program)', '(garbage collector)'].indexOf((x.n.callFrame || {}).functionName) === -1)
  .sort((a, b) => b.us - a.us)
  .slice(0, 3);

console.log('\n=== 热点调用栈（自耗时 → 祖先） ===');
for (const h of hotNodes) {
  console.log(`\n[${(h.us / 1000).toFixed(0)}ms]`);
  let cur = h.n;
  let depth = 0;
  while (cur && depth < 7) {
    console.log('  '.repeat(depth) + (depth === 0 ? '▸ ' : '↑ ') + label(cur).slice(0, 110));
    const pid = parentOf.get(cur.id);
    cur = pid ? byId.get(pid) : null;
    depth++;
  }
}

// CI_SHOT=1 时顺带存一张截图，用于改动后的视觉回归
if (process.env.CI_SHOT) {
  try {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const out = join(tmpdir(), 'ci-shot' + PATH.replace(/\//g, '_') + '.png');
    writeFileSync(out, Buffer.from(shot.data, 'base64'));
    console.log('\n截图:', out);
  } catch (e) { console.log('\n截图失败:', e.message); }
}

ws.close();
chrome.kill();
process.exit(0);
