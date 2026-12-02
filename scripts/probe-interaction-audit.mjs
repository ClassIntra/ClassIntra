// 交互体验体检：内存稳定性（SPA 反复切页）/ 真实滚动帧率 / 打字延迟。
// 这三项才是用户天天感受到的东西；CPU 火焰图只告诉你哪段代码慢。
// 用法：node scripts/probe-interaction-audit.mjs [CPU节流]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const THROTTLE = Number(process.argv[2] || 4);
const CDP_PORT = Number(process.argv[3] || 9491);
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
  `--user-data-dir=${join(tmpdir(), 'ci-inter-' + Date.now())}`,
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
const heapMB = async () => {
  await send('HeapProfiler.collectGarbage');
  const { metrics } = await send('Performance.getMetrics');
  const m = metrics.find(x => x.name === 'JSHeapUsedSize');
  return m ? +(m.value / 1048576).toFixed(2) : null;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Performance.enable');
await send('HeapProfiler.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}
    try { if (!document.documentElement.getAttribute('data-perf')) document.documentElement.setAttribute('data-perf','high'); } catch(e) {}
    window.__lt = [];
    try {
      new PerformanceObserver(function(list){
        list.getEntries().forEach(function(e){ window.__lt.push(Math.round(e.duration)); });
      }).observe({ entryTypes: ['longtask'] });
    } catch(e) {}`
});

await send('Page.navigate', { url: BASE + '/' });
await sleep(6500);

console.log(`交互体验体检 · CPU 节流 ${THROTTLE}x\n`);

// ============ A. SPA 反复切页：内存是否越用越胀 ============
const SEQ = ['/chat', '/community', '/music', '/wallet', '/timetable', '/market', '/'];
const ROUNDS = 4;
const base = await heapMB();
const heapSeries = [base];
for (let r = 0; r < ROUNDS; r++) {
  await evalJS(`(async function(){
    var r = window.__router;
    if (!r) return 'no router';
    var seq = ${JSON.stringify(SEQ)};
    for (var i = 0; i < seq.length; i++) {
      try { await r.push(seq[i]); } catch (e) {}
      await new Promise(function(res){ setTimeout(res, 620); });
    }
    return 'ok';
  })()`);
  heapSeries.push(await heapMB());
}
const growth = heapSeries[heapSeries.length - 1] - heapSeries[0];
console.log('A. 内存稳定性（SPA 切页 ' + (ROUNDS * SEQ.length) + ' 次，每轮 GC 后）');
console.log('   堆序列(MB): ' + heapSeries.join(' → '));
console.log('   净增长: ' + growth.toFixed(2) + 'MB' + (growth > 12 ? '   ⚠️ 疑似泄漏' : '   ✓ 稳定'));

// 监听器残留：统计 window/document 上的事件监听数（靠 addEventListener 包装计数）
const listenerStats = await evalJS(`(function(){
  var res = { timers: 0 };
  try { res.timers = (window.__ciTimerCount || 0); } catch(e) {}
  return res;
})()`);
if (listenerStats && listenerStats.timers) console.log('   活跃定时器(内核统计): ' + listenerStats.timers);

// ============ B. 真实滚动帧率 ============
async function scrollFps(path, label, ms) {
  await send('Page.navigate', { url: BASE + path });
  await sleep(5200);
  return await evalJS(`new Promise(function(resolve){
    // 找一个真的可滚动的容器
    var best = null, bestH = 0;
    var all = document.querySelectorAll('div,main,section');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.scrollHeight - el.clientHeight > bestH && el.clientHeight > 200) { best = el; bestH = el.scrollHeight - el.clientHeight; }
    }
      if (!best) { resolve({ label: ${JSON.stringify(label)}, error: '无可滚动容器' }); return; }
      best.scrollTop = best.scrollHeight;
      var frames = []; var last = performance.now(); var running = true;
      function tick(){ var now = performance.now(); frames.push(now - last); last = now; if (running) requestAnimationFrame(tick); }
      requestAnimationFrame(tick);
      var dir = -1;
      var iv = setInterval(function(){
        best.scrollTop += dir * 320;
        if (best.scrollTop <= 0) dir = 1;
        if (best.scrollTop >= best.scrollHeight - best.clientHeight) dir = -1;
      }, 16);
      setTimeout(function(){
        running = false; clearInterval(iv);
        frames.sort(function(a,b){ return a - b; });
        var sum = frames.reduce(function(a,b){ return a + b; }, 0);
        resolve({
          label: ${JSON.stringify(label)},
          fps: Math.round(1000 / (sum / frames.length) * 10) / 10,
          p95: Math.round(frames[Math.floor(frames.length * 0.95)] * 10) / 10,
          worst: Math.round(frames[frames.length - 1] * 10) / 10,
          over50: frames.filter(function(f){ return f > 50; }).length,
          container: (best.className || best.tagName || '').toString().slice(0, 60),
          scrollable: Math.round(best.scrollHeight - best.clientHeight)
        });
      }, ${ms});
  })`);
}

console.log('\nB. 真实滚动帧率（3 秒来回滚）');
const MODE = process.argv[4] || '';
const NO_GLASS = MODE === 'noglass';
const CV = MODE === 'cv';
if (NO_GLASS) console.log('   [实验] 滚动前临时禁用 backdrop-filter，验证毛玻璃是否为掉帧主因');
if (CV) console.log('   [实验] 给长列表项加 content-visibility:auto，验证视口外渲染是否为掉帧主因');
for (const [p, l] of [['/community', '社区'], ['/wallet', '钱包'], ['/music', '音乐']]) {
  if (NO_GLASS || CV) {
    await send('Page.navigate', { url: BASE + p });
    await sleep(4200);
    await evalJS(`(function(){
      var s = document.createElement('style');
      s.id = '__probe_style';
      s.textContent = ${JSON.stringify(NO_GLASS
        ? '*{backdrop-filter:none !important;-webkit-backdrop-filter:none !important;}'
        : '@supports (content-visibility:auto){.post-item,.list-item,.song-item,.track-item{content-visibility:auto;contain-intrinsic-size:auto 120px;}}')};
      document.head.appendChild(s);
      return 1;
    })()`);
    await sleep(400);
    const r = await evalJS(`new Promise(function(resolve){
      var best = null, bestH = 0;
      var all = document.querySelectorAll('div,main,section');
      for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.scrollHeight - el.clientHeight > bestH && el.clientHeight > 200) { best = el; bestH = el.scrollHeight - el.clientHeight; }
      }
      if (!best) { resolve({ label: ${JSON.stringify(l)}, error: '无可滚动容器' }); return; }
      best.scrollTop = best.scrollHeight;
      var frames = [], last = performance.now(), running = true;
      function tick(){ var now = performance.now(); frames.push(now - last); last = now; if (running) requestAnimationFrame(tick); }
      requestAnimationFrame(tick);
      var dir = -1;
      var iv = setInterval(function(){
        best.scrollTop += dir * 320;
        if (best.scrollTop <= 0) dir = 1;
        if (best.scrollTop >= best.scrollHeight - best.clientHeight) dir = -1;
      }, 16);
      setTimeout(function(){
        running = false; clearInterval(iv);
        frames.sort(function(a,b){ return a - b; });
        var sum = frames.reduce(function(a,b){ return a + b; }, 0);
        resolve({ label: ${JSON.stringify(l)}, fps: Math.round(1000 / (sum / frames.length) * 10) / 10,
          p95: Math.round(frames[Math.floor(frames.length * 0.95)] * 10) / 10,
          worst: Math.round(frames[frames.length - 1] * 10) / 10,
          over50: frames.filter(function(f){ return f > 50; }).length });
      }, 3000);
    })`);
    console.log('   ' + l.padEnd(4) + ' fps ' + String(r.fps).padStart(5) + ' · p95 ' + String(r.p95).padStart(6) +
      'ms · 最差 ' + String(r.worst).padStart(6) + 'ms · 掉帧(>50ms) ' + r.over50 + ' · 容器 ' + (r.container||'-') + ' (可滚 ' + (r.scrollable||0) + 'px)');
    continue;
  }
  const r = await scrollFps(p, l, 3000);
  if (r.error) console.log('   ' + l + ': ' + r.error);
  else console.log('   ' + l.padEnd(4) + ' fps ' + String(r.fps).padStart(5) + ' · p95 ' + String(r.p95).padStart(6) +
    'ms · 最差 ' + String(r.worst).padStart(6) + 'ms · 掉帧(>50ms) ' + r.over50 + ' · 容器 ' + (r.container||'-') + ' (可滚 ' + (r.scrollable||0) + 'px)');
}

// ============ C. 打字延迟 ============
await send('Page.navigate', { url: BASE + '/chat' });
await sleep(5500);
await evalJS(`(function(){
  var el = document.querySelector('.chat-input') ||
           document.querySelector('.chat-input-area textarea') ||
           document.querySelector('.chat-input-area input');
  if (el) { el.focus(); el.value = ''; }
  window.__lt = [];
  window.__typingEl = el;
  return !!el;
})()`);
const focused = await evalJS(`!!window.__typingEl`);
if (focused) {
  const t0 = Date.now();
  for (let i = 0; i < 40; i++) {
    await send('Input.insertText', { text: '测' });
    await sleep(22);
  }
  const wall = Date.now() - t0;
  await sleep(600);
  const typing = await evalJS(`(function(){
    var lt = window.__lt || [];
    var el = window.__typingEl;
    return {
      valueLen: el ? el.value.length : -1,
      height: el ? el.clientHeight : -1,
      longTasks: lt.length,
      longTaskMs: lt.reduce(function(a,b){ return a + b; }, 0),
      worst: lt.length ? Math.max.apply(null, lt) : 0
    };
  })()`);
  console.log('\nC. 打字延迟（连打 40 字，间隔 22ms）');
  console.log('   墙钟 ' + wall + 'ms · 上屏字符 ' + typing.valueLen + ' · 输入框高 ' + typing.height + 'px');
  console.log('   期间长任务 ' + typing.longTasks + ' 次 / 合计 ' + typing.longTaskMs + 'ms / 最长 ' + typing.worst + 'ms' +
    (typing.worst > 60 ? '   ⚠️ 打字有卡顿' : '   ✓ 流畅'));
} else {
  console.log('\nC. 打字延迟：未找到输入框，跳过');
}

ws.close();
chrome.kill();
process.exit(0);
