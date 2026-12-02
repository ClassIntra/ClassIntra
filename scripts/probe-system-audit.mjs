// 全站冷启动巡检：逐页真实打开，量「加载完成耗时 / long task / DOM 规模 / 堆内存」。
// 用途：定位「整个系统哪里重」，以及改动前后是否有回归。
// 用法：node scripts/probe-system-audit.mjs [CPU节流倍数] [每页等待ms]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const THROTTLE = Number(process.argv[2] || 4);
const SETTLE = Number(process.argv[3] || 5000);
const CDP_PORT = Number(process.argv[4] || 9461);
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

const PAGES = [
  ['/', '桌面'],
  ['/chat', '聊天'],
  ['/community', '社区'],
  ['/music', '音乐'],
  ['/wallet', '钱包'],
  ['/timetable', '课程表'],
  ['/weather', '天气'],
  ['/settings', '设置'],
  ['/market', '应用市场'],
  ['/browser', '浏览器'],
  ['/announcements', '公告']
];

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-sys-audit-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let page = null;
for (let i = 0; i < 60; i++) { try { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; } catch {} await sleep(400); }
if (!page) { console.log('浏览器未就绪'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map();
const pageErrors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') {
    const d = (m.params.exceptionDetails && m.params.exceptionDetails.exception) || {};
    pageErrors.push(String(d.description || '').split('\n')[0].slice(0, 120));
  }
};
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
const evalJS = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

// 每个新文档都装一次探针：long task 采样 + 首个应用节点出现时间
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}
    try { if (!document.documentElement.getAttribute('data-perf')) document.documentElement.setAttribute('data-perf','high'); } catch(e) {}
    window.__audit = { lt: [], firstPaintApp: null, t0: performance.now() };
    try {
      new PerformanceObserver(function(list){
        list.getEntries().forEach(function(e){ window.__audit.lt.push(Math.round(e.duration)); });
      }).observe({ entryTypes: ['longtask'] });
    } catch(e) {}
    // 应用根节点出现的时刻（比 load 更接近「用户看到界面」）
    var _tick = setInterval(function(){
      var el = document.querySelector('#app > *');
      if (el) { window.__audit.firstPaintApp = Math.round(performance.now()); clearInterval(_tick); }
    }, 30);`
});

const collect = `(function(){
  var a = window.__audit || { lt: [] };
  var nav = performance.getEntriesByType('navigation')[0] || {};
  var lt = a.lt || [];
  var ltTotal = lt.reduce(function(s, v){ return s + v; }, 0);
  var mem = performance.memory || {};
  return {
    appMs: a.firstPaintApp,
    domReady: Math.round(nav.domContentLoadedEventEnd || 0),
    loadEnd: Math.round(nav.loadEventEnd || 0),
    nodes: document.querySelectorAll('*').length,
    longTasks: lt.length,
    longTaskMs: ltTotal,
    worstTask: lt.length ? Math.max.apply(null, lt) : 0,
    heapMB: mem.usedJSHeapSize ? +(mem.usedJSHeapSize / 1048576).toFixed(1) : null,
    title: document.title
  };
})()`;

console.log(`全站冷启动巡检 · CPU 节流 ${THROTTLE}x · 每页等待 ${SETTLE}ms\n`);
console.log('页面'.padEnd(12) + '首屏ms'.padStart(8) + 'DOM就绪'.padStart(9) + 'load'.padStart(8) +
  '节点'.padStart(8) + '长任务'.padStart(8) + '长任务ms'.padStart(10) + '最长'.padStart(8) + '堆MB'.padStart(8));
console.log('-'.repeat(80));

const rows = [];
for (const [path, label] of PAGES) {
  pageErrors.length = 0;
  await send('Page.navigate', { url: BASE + path });
  await sleep(SETTLE);
  let r;
  try { r = await evalJS(collect); } catch (e) { r = { error: e.message.slice(0, 80) }; }
  if (r.error) { console.log(label.padEnd(12) + '  采集失败: ' + r.error); continue; }
  rows.push({ path, label, ...r, errors: pageErrors.slice(0, 3) });
  console.log(
    label.padEnd(12) +
    String(r.appMs === null ? '-' : r.appMs).padStart(8) +
    String(r.domReady).padStart(9) +
    String(r.loadEnd).padStart(8) +
    String(r.nodes).padStart(8) +
    String(r.longTasks).padStart(8) +
    String(r.longTaskMs).padStart(10) +
    String(r.worstTask).padStart(8) +
    String(r.heapMB === null ? '-' : r.heapMB).padStart(8)
  );
}

// 汇总：最重的三页
const heavy = rows.slice().sort((a, b) => b.longTaskMs - a.longTaskMs).slice(0, 3);
console.log('\n长任务总耗时 top3:');
heavy.forEach(r => console.log('  ' + r.label + ' ' + r.longTaskMs + 'ms / ' + r.longTasks + ' 次 / 节点 ' + r.nodes));

const errPages = rows.filter(r => r.errors.length);
if (errPages.length) {
  console.log('\n页面异常:');
  errPages.forEach(r => console.log('  ' + r.label + ': ' + r.errors.join(' | ')));
}

ws.close();
chrome.kill();
process.exit(0);
