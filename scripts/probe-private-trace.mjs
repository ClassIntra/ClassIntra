// 私聊主线程活动分解：用 CDP Tracing 抓「打开会话」那一段，按渲染管线阶段聚合耗时。
// 目的：回答「打开私聊的几百毫秒到底花在哪」——解析 HTML？样式计算？布局？绘制？还是 JS？
// 用法：node scripts/probe-private-trace.mjs [userId] [peer] [节流] [port]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const USER = process.argv[2] || '250850';
const PEER = process.argv[3] || '250879';
const THROTTLE = Number(process.argv[4] || 4);
const CDP_PORT = Number(process.argv[5] || 9611);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://127.0.0.1:9001';

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const token = jwt.sign({ user_id: USER }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-trace-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let page = null;
for (let i = 0; i < 60; i++) { try { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; } catch {} await sleep(400); }
if (!page) { console.log('浏览器未就绪'); process.exit(1); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map();
const traceEvents = [];
let traceDone = null;
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id); pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
  } else if (m.method === 'Tracing.dataCollected') {
    if (Array.isArray(m.params.value)) for (const e of m.params.value) traceEvents.push(e);
  } else if (m.method === 'Tracing.tracingComplete') {
    if (traceDone) traceDone();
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
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}
    try { if (!document.documentElement.getAttribute('data-perf')) document.documentElement.setAttribute('data-perf','high'); } catch(e) {}`
});

await send('Page.navigate', { url: BASE + '/chat' });
await sleep(7000);

const ok = await evalJS(`(function(){
  var p = document.querySelector('.chat-page'); var vm = p && p.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  window.__vm = vm; return !!vm;
})()`);
if (!ok) { console.log('组件实例未就绪'); process.exit(1); }

// 先热身一次（换到公共再切回，确保首次的 chunk/样式已就位再采样）
await evalJS(`(async function(){
  var vm = window.__vm;
  vm.selectChat('public');
  await new Promise(function(r){ setTimeout(r, 800); });
  return 1;
})()`);

console.log(`私聊主线程分解 · ${USER} → ${PEER} · 节流 ${THROTTLE}x\n`);

// 选择器参数：第 6 个参数为 cv 时，在采样前注入 content-visibility 实验样式
const MODE = process.argv[6] || '';
if (MODE === 'cv') {
  await evalJS(`(function(){
    var s = document.createElement('style');
    s.id = '__cv_probe';
    s.textContent = '@supports (content-visibility:auto){.msg-list .chat-bubble-wrapper{content-visibility:auto;contain-intrinsic-size:auto 90px;}}';
    document.head.appendChild(s);
    return 1;
  })()`);
  await sleep(300);
  console.log('[实验] 已给气泡注入 content-visibility:auto\n');
}

// 开始 trace，然后打开私聊
const done = new Promise(r => { traceDone = r; });
await send('Tracing.start', {
  categories: 'devtools.timeline,disabled-by-default-devtools.timeline',
  options: 'sampling-frequency=1000'
});

const timing = await evalJS(`(async function(){
  var vm = window.__vm;
  var t0 = performance.now();
  vm.selectChat(${JSON.stringify(PEER)});
  for (var i = 0; i < 240; i++) {
    await new Promise(function(r){ setTimeout(r, 20); });
    if (!vm.chatSessionLoading && vm.currentMessages.length > 0 && document.querySelectorAll('.chat-bubble-wrapper').length > 0) break;
  }
  await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); });
  return { totalMs: Math.round(performance.now() - t0), bubbles: document.querySelectorAll('.chat-bubble-wrapper').length };
})()`);

await send('Tracing.end');
await Promise.race([done, sleep(15000)]);

console.log('总耗时 ' + timing.totalMs + 'ms · 气泡 ' + timing.bubbles + ' · trace 事件 ' + traceEvents.length + '\n');

// 聚合：只取 X（完整）事件，按渲染管线阶段归类
const byName = new Map();
for (const e of traceEvents) {
  if (e.ph !== 'X' || !e.dur) continue;
  const dur = e.dur / 1000;           // µs → ms
  if (dur < 0.05) continue;
  byName.set(e.name, (byName.get(e.name) || 0) + dur);
}
const rows = [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24);
const total = rows.reduce((s, r) => s + r[1], 0);
console.log('主线程活动（按累计时长，含嵌套，仅作相对参考）');
console.log('累计ms    次数占比   活动');
console.log('-'.repeat(72));
for (const [name, ms] of rows) {
  const cnt = traceEvents.filter(e => e.name === name && e.ph === 'X').length;
  console.log(String(ms.toFixed(1)).padStart(8) + String(cnt).padStart(9) + '   ' + name);
}

// 关键分组：把常见管线阶段归成人类能读的几类
const GROUPS = {
  '样式计算': ['UpdateLayoutTree', 'RecalculateStyles', 'ParseAuthorStyleSheet'],
  '布局': ['Layout', 'UpdateLayoutTree', 'PreLayout', 'HitTest'],
  '绘制/合成': ['Paint', 'PaintSetup', 'RasterTask', 'CompositeLayers', 'Layerize', 'UpdateLayer', 'Commit'],
  'HTML 解析': ['ParseHTML'],
  '脚本': ['FunctionCall', 'EvaluateScript', 'v8.compile', 'V8.Execute', 'RunMicrotasks', 'TimerFire'],
  'GC': ['MinorGC', 'MajorGC', 'GCEvent', 'BlinkGC.AtomicPhase'],
  '图片解码': ['Decode Image', 'ImageDecodeTask', 'DecodeImage']
};
console.log('\n分组汇总');
const grouped = {};
for (const [label, names] of Object.entries(GROUPS)) {
  let sum = 0;
  for (const n of names) sum += byName.get(n) || 0;
  grouped[label] = sum;
}
for (const [label, ms] of Object.entries(grouped).sort((a, b) => b[1] - a[1])) {
  console.log('  ' + label.padEnd(10) + String(ms.toFixed(1)).padStart(8) + 'ms');
}

// 布局/样式的逐次时间线：看清这几次全量布局分别发生在什么时候（定位「谁在反复触发」）
const layoutEvts = traceEvents
  .filter(e => (e.name === 'Layout' || e.name === 'UpdateLayoutTree') && e.ph === 'X' && e.dur)
  .sort((a, b) => a.ts - b.ts);
if (layoutEvts.length) {
  const t0 = layoutEvts[0].ts;
  console.log('\n布局 / 样式计算 逐次时间线（相对首帧，µs→ms）');
  for (const e of layoutEvts) {
    const startMs = (e.ts - t0) / 1000;
    const durMs = e.dur / 1000;
    const nodes = e.args && e.args.beginData ? e.args.beginData.dirtyObjects : undefined;
    console.log('  +' + startMs.toFixed(1).padStart(7) + 'ms  ' + String(durMs.toFixed(1)).padStart(6) + 'ms  ' +
      e.name + (nodes !== undefined ? '  (dirty ' + nodes + ')' : ''));
  }
}

ws.close();
chrome.kill();
process.exit(0);
