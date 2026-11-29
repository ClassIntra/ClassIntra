// 聊天消息加载/滚动体检：合成 N 条消息，量「首次渲染 / 追加一条 / 滚动帧率 / DOM 规模」。
// 用法：node scripts/probe-chat-perf.mjs [条数] [CPU节流倍数]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const N = Number(process.argv[2] || 600);
const THROTTLE = Number(process.argv[3] || 4);
const CDP_PORT = Number(process.argv[4] || 9411);
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const token = jwt.sign({ user_id: '999999', is_admin: 1, is_class_admin: 1, role: 'admin' }, SECRET, { expiresIn: '1h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-chat-perf-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let page = null;
for (let i = 0; i < 60; i++) { try { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; } catch {} await sleep(400); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map(); const errors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception || {}).description || 'exc');
};
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
const evalJS = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
};

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}
    try { if (!document.documentElement.getAttribute('data-perf')) document.documentElement.setAttribute('data-perf','high'); } catch(e) {}`
});
await send('Page.navigate', { url: 'http://127.0.0.1:9001/chat' });
await sleep(6000);
await send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
await sleep(600);

const mounted = await evalJS(`!!document.querySelector('.chat-page')`);
if (!mounted) { console.log('聊天页未挂载，中止'); process.exit(1); }

// 合成消息：90% 短文本、10% 长文本；模拟真实连发分组
const inject = `(function(){
  var page = document.querySelector('.chat-page');
  var vm = page && page.__vue__;
  while (vm && !vm.$store) { vm = vm.$parent; }
  if (!vm) return { error: 'no vm' };
  var N = ${N};
  var list = [];
  var base = Date.now() - N * 37000;
  for (var i = 0; i < N; i++) {
    var long = (i % 10 === 0);
    list.push({
      id: 9000000 + i,
      message_id: 9000000 + i,
      sender_id: 'u' + (i % 7),
      sender_name: '同学' + (i % 7),
      content: long
        ? '这是一条比较长的消息，用来模拟同学连着发了一整段作业讨论内容，包含数学公式和解释，长度会明显超过一行，从而触发多次换行与文本排版。'
        : '第 ' + i + ' 条消息，随便聊聊今天的事情。',
      type: 'text',
      created_at: new Date(base + i * 37000).toISOString(),
      recalled: 0
    });
  }
  vm.$store.commit('chat/SET_MESSAGES', list);
  window.__chatVm = vm;
  return { ok: true, n: list.length };
})()`;
console.log('注入消息:', JSON.stringify(await evalJS(inject)));

// 1) 首次全量渲染耗时（commit -> nextTick -> 两帧落地）
const firstRender = await evalJS(`new Promise(function(resolve){
  var vm = window.__chatVm;
  var t0 = performance.now();
  vm.$store.commit('chat/SET_MESSAGES', vm.$store.state.chat.messages.slice());
  vm.$nextTick(function(){
    var t1 = performance.now();
    requestAnimationFrame(function(){ requestAnimationFrame(function(){
      resolve({ commitToTick: Math.round(t1 - t0), tickToPaint: Math.round(performance.now() - t1),
                dom: document.querySelectorAll('.chat-messages *').length,
                bubbles: document.querySelectorAll('.chat-bubble-wrapper').length });
    }); });
  });
})`);
console.log('首次渲染:', JSON.stringify(firstRender));

// 2) 追加一条消息到画面落地
const appendOne = await evalJS(`new Promise(function(resolve){
  var vm = window.__chatVm;
  var t0 = performance.now();
  var ids = [];
  for (var k = 0; k < 5; k++) {
    var msg = { id: 9900000 + k, message_id: 9900000 + k, sender_id: 'u3', sender_name: '同学3',
      content: '压测追加消息 ' + k, type: 'text', created_at: new Date().toISOString(), recalled: 0 };
    vm.$store.commit('chat/ADD_MESSAGE', msg);
  }
  vm.$nextTick(function(){
    var t1 = performance.now();
    requestAnimationFrame(function(){ requestAnimationFrame(function(){
      resolve({ commitToTick: Math.round(t1 - t0), tickToPaint: Math.round(performance.now() - t1) });
    }); });
  });
})`);
console.log('追加5条:', JSON.stringify(appendOne));

// 3) 滚动 3 秒：帧间隔采样
const scrollPerf = await evalJS(`new Promise(function(resolve){
  var el = document.querySelector('.chat-messages');
  var frames = [];
  var last = performance.now();
  var running = true;
  var t0 = last;
  function tick(){
    var now = performance.now();
    frames.push(now - last);
    last = now;
    if (running) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  var dir = -1;
  var step = 0;
  var timer = setInterval(function(){
    step++;
    el.scrollTop = el.scrollHeight * (0.5 + 0.45 * Math.sin(step / 12));
    if (step > 180) { clearInterval(timer); running = false;
      var sorted = frames.slice(2).sort(function(a,b){return a-b;});
      var p = function(q){ return sorted[Math.min(sorted.length-1, Math.floor(sorted.length*q))] || 0; };
      var long = frames.filter(function(f){ return f > 50; }).length;
      resolve({ frames: frames.length, dur: Math.round(last - t0), avg: +(frames.reduce(function(a,b){return a+b;},0)/frames.length).toFixed(1),
                p50: +p(0.5).toFixed(1), p95: +p(0.95).toFixed(1), worst: +Math.max.apply(null, frames).toFixed(1), over50: long });
    }
  }, 16);
})`);
console.log('滚动3秒:', JSON.stringify(scrollPerf));

// 4) 内存/长任务
const longtasks = await evalJS(`(function(){
  var e = performance.getEntriesByType('longtask') || [];
  return { count: e.length, total: Math.round(e.reduce(function(a,b){return a+b.duration;},0)) };
})()`).catch(() => ({ note: 'longtask unsupported' }));
console.log('长任务观察(若有):', JSON.stringify(longtasks));
if (errors.length) console.log('页面异常:', errors.slice(0, 3));
ws.close(); chrome.kill();
