// 私聊专项体检：用真实账号打开指定私聊，量「打开耗时 / 气泡数 / 滚动帧率 / 打字延迟」。
// 私聊和公共聊天室不是同一条路径（SET_PRIVATE_MESSAGES 是合并语义），必须单独量。
// 用法：node scripts/probe-private-chat.mjs [userId] [peer] [节流] [port]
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
const CDP_PORT = Number(process.argv[5] || 9511);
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
  `--user-data-dir=${join(tmpdir(), 'ci-pm-' + Date.now())}`,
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
    try { if (!document.documentElement.getAttribute('data-perf')) document.documentElement.setAttribute('data-perf','high'); } catch(e) {}
    window.__lt = [];
    try { new PerformanceObserver(function(list){ list.getEntries().forEach(function(e){ window.__lt.push(Math.round(e.duration)); }); })
      .observe({ entryTypes: ['longtask'] }); } catch(e) {}`
});

await send('Page.navigate', { url: BASE + '/chat' });
await sleep(7000);

const mounted = await evalJS(`!!document.querySelector('.chat-page')`);
if (!mounted) { console.log('聊天页未挂载（token 可能无效）'); process.exit(1); }

const vmReady = await evalJS(`(function(){
  var p = document.querySelector('.chat-page'); var vm = p && p.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  window.__vm = vm; return !!vm;
})()`);
if (!vmReady) { console.log('拿不到组件实例'); process.exit(1); }

console.log(`私聊体检 · 用户 ${USER} → ${PEER} · CPU 节流 ${THROTTLE}x\n`);

// ---- 打开会话：从 selectChat 到落地（同时采样 CPU）----
// 先确认滚动降级 CSS 真的把毛玻璃关掉了（否则「关掉后 +27%」就是噪声）
const bpCheck = await evalJS(`(function(){
  document.documentElement.classList.add('ci-scrolling');
  var el = document.querySelector('.chat-tools-float') || document.querySelector('.chat-input-area');
  var v = el ? getComputedStyle(el).backdropFilter : 'no-el';
  document.documentElement.classList.remove('ci-scrolling');
  return { sel: el ? String(el.className).slice(0, 40) : '', backdropWhileScrolling: v };
})()`);
console.log('降级 CSS 验证: ' + (bpCheck.backdropWhileScrolling === 'none'
  ? '✓ ' + bpCheck.sel + ' 在滚动标记下 backdrop-filter = none'
  : '✗ 仍是 ' + bpCheck.backdropWhileScrolling) + '\n');

await send('Profiler.start');
const open = await evalJS(`(async function(){
  var vm = window.__vm;
  window.__lt = [];
  var t0 = performance.now();
  vm.selectChat(${JSON.stringify(PEER)});
  // 轮询到「会话加载完 + 有消息 + DOM 已渲染」
  for (var i = 0; i < 200; i++) {
    await new Promise(function(r){ setTimeout(r, 25); });
    if (!vm.chatSessionLoading && vm.currentMessages.length > 0 && document.querySelectorAll('.chat-bubble-wrapper').length > 0) break;
  }
  await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); });
  var t1 = performance.now();
  var lt = window.__lt || [];
  return {
    openMs: Math.round(t1 - t0),
    stored: vm.currentMessages.length,
    bubbles: document.querySelectorAll('.chat-bubble-wrapper').length,
    domNodes: document.querySelectorAll('.chat-messages *').length,
    longTasks: lt.length,
    longTaskMs: lt.reduce(function(a,b){return a+b;},0),
    worst: lt.length ? Math.max.apply(null, lt) : 0,
    windowSize: vm.renderWindowSize,
    windowStart: vm.windowStart,
    windowEnd: vm.windowEnd,
    plainBubbles: document.querySelectorAll('.bubble-plain').length
  };
})()`);
const { profile } = await send('Profiler.stop');
console.log('A. 打开会话');
console.log('   耗时 ' + open.openMs + 'ms · store 内 ' + open.stored + ' 条 · 气泡 ' + open.bubbles +
  ' · DOM ' + open.domNodes + ' · 纯文本快路径 ' + open.plainBubbles + '/' + open.bubbles + ' 条');
console.log('   期间长任务 ' + open.longTasks + ' 次 / 合计 ' + open.longTaskMs + 'ms / 最长 ' + open.worst + 'ms');
const csContain = await evalJS(`(function(){
  var el = document.querySelector('.chat-messages');
  if (!el) return 'no-el';
  var cs = getComputedStyle(el);
  return { contain: cs.contain, willChange: cs.willChange };
})()`);
console.log('   容器 contain = ' + (csContain && csContain.contain !== undefined ? csContain.contain : JSON.stringify(csContain)));

// 打开会话的自耗时 top（含调用栈）
{
  const byId = new Map();
  for (const n of profile.nodes) byId.set(n.id, n);
  const self = new Map();
  const nodeSelf = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i];
    const dt = profile.timeDeltas[i] || 0;
    const n = byId.get(id);
    if (!n) continue;
    nodeSelf.set(id, (nodeSelf.get(id) || 0) + dt);
    const cf = n.callFrame || {};
    let url = cf.url || '';
    if (url.indexOf('127.0.0.1:9001') !== -1) url = url.replace(/^.*9001/, '');
    const key = (cf.functionName || '(anonymous)') + ' @ ' + (url || 'native') + ':' + (cf.lineNumber >= 0 ? cf.lineNumber + 1 : '?');
    self.set(key, (self.get(key) || 0) + dt);
  }
  const parentOf = new Map();
  for (const n of profile.nodes) for (const c of (n.children || [])) parentOf.set(c, n.id);
  const label = (n) => {
    const cf = n.callFrame || {};
    let u = cf.url || '';
    if (u.indexOf('127.0.0.1:9001') !== -1) u = u.replace(/^.*9001/, '');
    return (cf.functionName || '(anonymous)') + ' @ ' + (u || 'native') + ':' + (cf.lineNumber >= 0 ? cf.lineNumber + 1 : '?');
  };
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log('   自耗时 top:');
  for (const [k, us] of top) console.log('     ' + (us / 1000).toFixed(0).padStart(5) + 'ms  ' + k.slice(0, 96));
  const hot = [...nodeSelf.entries()]
    .map(([id, us]) => ({ id, us, n: byId.get(id) }))
    .filter(x => x.n && ['(idle)', '(program)', '(garbage collector)'].indexOf((x.n.callFrame || {}).functionName) === -1)
    .sort((a, b) => b.us - a.us).slice(0, 2);
  for (const h of hot) {
    console.log('   栈 [' + (h.us / 1000).toFixed(0) + 'ms]:');
    let cur = h.n, depth = 0;
    while (cur && depth < 6) {
      console.log('     ' + '  '.repeat(depth) + (depth === 0 ? '▸ ' : '↑ ') + label(cur).slice(0, 100));
      const pid = parentOf.get(cur.id);
      cur = pid ? byId.get(pid) : null;
      depth++;
    }
  }
}

// ---- 滚动（先原样，再临时禁用 backdrop-filter 做 A/B）----
async function scrollTest() {
  return await evalJS(`new Promise(function(resolve){
    var el = document.querySelector('.chat-messages');
    if (!el) { resolve({ error: '无消息容器' }); return; }
    el.scrollTop = el.scrollHeight;
    var frames = [], last = performance.now(), running = true;
    function tick(){ var now = performance.now(); frames.push(now - last); last = now; if (running) requestAnimationFrame(tick); }
    requestAnimationFrame(tick);
    var dir = -1;
    var sawClass = false;
    var iv = setInterval(function(){
      el.scrollTop += dir * 260;
      if (el.scrollTop <= 0) dir = 1;
      if (el.scrollTop >= el.scrollHeight - el.clientHeight) dir = -1;
      if (!sawClass && document.documentElement.classList.contains('ci-scrolling')) sawClass = true;
    }, 16);
    setTimeout(function(){
      running = false; clearInterval(iv);
      frames.sort(function(a,b){ return a - b; });
      var sum = frames.reduce(function(a,b){ return a + b; }, 0);
      resolve({ fps: Math.round(1000 / (sum / frames.length) * 10) / 10,
        p95: Math.round(frames[Math.floor(frames.length * 0.95)] * 10) / 10,
        worst: Math.round(frames[frames.length - 1] * 10) / 10,
        over50: frames.filter(function(f){ return f > 50; }).length, sawScrollingClass: sawClass,
        scrollable: Math.round(el.scrollHeight - el.clientHeight) });
    }, 3000);
  })`);
}
/**
 * 稳定的滚动测量：先热身一次（图片解码、懒加载、合成层建立都发生在第一次），
 * 再连续测 3 次取中位数。
 * ⚠️ 教训：如果只测「第一次原样 → 第二次改动」，第二次永远更快 —— 那是热身效应，
 * 不是优化收益。本项目曾因此得出过 +19% / +27% 的假结论（对照组注入一条无影响
 * 的 CSS 也能"快 25%"）。
 */
async function scrollTestStable() {
  await scrollTest();                    // 热身，结果丢弃
  await sleep(250);
  const runs = [];
  for (let i = 0; i < 3; i++) {
    runs.push(await scrollTest());
    await sleep(200);
  }
  const ok = runs.filter(r => !r.error);
  if (!ok.length) return runs[0];
  const sorted = ok.slice().sort((a, b) => a.fps - b.fps);
  return sorted[Math.floor(sorted.length / 2)];   // 中位数
}

const scroll = await scrollTestStable();
console.log('\nB. 滚动（3 秒 × 3 次，热身一次后取中位数）');
if (scroll.error) console.log('   ' + scroll.error);
else console.log('   原样     fps ' + String(scroll.fps).padStart(5) + ' · p95 ' + String(scroll.p95).padStart(6) +
  'ms · 最差 ' + String(scroll.worst).padStart(6) + 'ms · 掉帧 ' + scroll.over50 + ' · 可滚 ' + scroll.scrollable + 'px');

// 实验：限制消息容器的绘制范围（contain: paint）
await evalJS(`(function(){
  var s = document.createElement('style');
  s.textContent = '.chat-messages{contain:paint !important;}';
  document.head.appendChild(s); return 1;
})()`);
await sleep(300);
const scrollContain = await scrollTestStable();
if (!scrollContain.error) {
  console.log('   contain:paint fps ' + String(scrollContain.fps).padStart(5) + ' · p95 ' + String(scrollContain.p95).padStart(6) +
    'ms · 最差 ' + String(scrollContain.worst).padStart(6) + 'ms · 掉帧 ' + scrollContain.over50);
}

// ---- 连续往上翻 10 页：看耗时是否随「store 内累积条数」线性变差（用久了才卡的典型特征）----
console.log('\nC. 连续往上翻 10 页（私聊历史分支）');
const pages = [];
for (let k = 0; k < 10; k++) {
  const r = await evalJS(`(async function(){
    var vm = window.__vm;
    window.__lt = [];
    var before = vm.currentMessages.length;
    var t0 = performance.now();
    vm.loadOlderMessages();
    for (var i = 0; i < 300; i++) {
      await new Promise(function(r){ setTimeout(r, 20); });
      if (vm.currentMessages.length > before || vm.privateHasMore[vm.currentChat] === false) break;
    }
    await new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(r); }); });
    var lt = window.__lt || [];
    return { ms: Math.round(performance.now() - t0), before: before, after: vm.currentMessages.length,
      bubbles: document.querySelectorAll('.chat-bubble-wrapper').length,
      dom: document.querySelectorAll('.chat-messages *').length,
      longTaskMs: lt.reduce(function(a,b){return a+b;},0), worst: lt.length ? Math.max.apply(null, lt) : 0,
      hasMore: vm.privateHasMore[vm.currentChat] };
  })()`);
  pages.push(r);
  console.log('   第' + String(k + 1).padStart(2) + '页 ' + String(r.ms).padStart(5) + 'ms · store ' +
    String(r.before).padStart(5) + '→' + String(r.after).padStart(5) + ' · 气泡 ' + String(r.bubbles).padStart(3) +
    ' · DOM ' + String(r.dom).padStart(5) + ' · 长任务 ' + String(r.longTaskMs).padStart(4) + 'ms' +
    (r.hasMore === false ? ' · 已到最早' : ''));
  if (r.hasMore === false) break;
}
if (pages.length >= 3) {
  const first = pages[0].ms, last = pages[pages.length - 1].ms;
  console.log('   首尾对比: ' + first + 'ms → ' + last + 'ms（' + (last > first * 2 ? '⚠️ 随累积明显变慢' : '基本持平') + '）');
}

// 可选截图：CI_SHOT=1 时存一张，用于确认「窗口变小后一屏仍能填满」
if (process.env.CI_SHOT) {
  const { writeFileSync } = await import('node:fs');
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const out = join(tmpdir(), 'ci-shot-private.png');
  writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log('\n截图:', out);
}

ws.close();
chrome.kill();
process.exit(0);
