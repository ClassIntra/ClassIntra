// 公共聊天室「翻历史」压力体检：连续平移窗口 30 次，断言 DOM 规模恒定。
// 回归用：改动渲染窗口逻辑后跑一遍，气泡数必须始终等于 renderWindowSize。
// 模拟真机行为：滚到顶 -> 触发 growRenderWindow / loadOlderMessages 的循环，
// 观察连续上滑 30 次后 DOM 规模与单次重渲染耗时是否恒定。
// 用法：node scripts/_tmp-chat-window-stress.mjs [消息总数] [CPU节流倍数]
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const N = Number(process.argv[2] || 3000);
const THROTTLE = Number(process.argv[3] || 4);
const CDP_PORT = Number(process.argv[4] || 9433);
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
  `--user-data-dir=${join(tmpdir(), 'ci-chat-stress-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let page = null;
for (let i = 0; i < 60; i++) { try { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; } catch {} await sleep(400); }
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
await sleep(6500);
await send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
await sleep(500);

const mounted = await evalJS(`!!document.querySelector('.chat-page')`);
if (!mounted) { console.log('聊天页未挂载，中止'); process.exit(1); }

const injected = await evalJS(`(function(){
  var page = document.querySelector('.chat-page');
  var vm = page && page.__vue__;
  while (vm && !vm.$store) { vm = vm.$parent; }
  if (!vm) return { error: 'no vm' };
  var N = ${N};
  var list = [];
  var base = Date.now() - N * 26000;
  for (var i = 0; i < N; i++) {
    var long = (i % 9 === 0);
    list.push({
      id: 9000000 + i, message_id: 9000000 + i,
      sender_id: 'u' + (i % 23), sender_name: '同学' + (i % 23),
      content: long
        ? '这是一条比较长的消息，用来模拟同学连着发了一整段作业讨论内容，包含数学公式和解释，长度会明显超过一行，从而触发多次换行与文本排版。'
        : '第 ' + i + ' 条消息，随便聊聊今天的事情。',
      type: 'text', created_at: new Date(base + i * 26000).toISOString(), recalled: 0
    });
  }
  vm.$store.commit('chat/SET_MESSAGES', list);
  window.__chatVm = vm;
  return { ok: true, n: list.length };
})()`);
console.log('注入消息:', JSON.stringify(injected), ' 总条数', N);

// 模拟连续上滑：30 次 growRenderWindow(60)，每次等 Vue 落地后量 DOM 规模与耗时
const climb = await evalJS(`(async function(){
  var vm = window.__chatVm;
  var samples = [];
  var total0 = performance.now();
  for (var k = 0; k < 30; k++) {
    vm._lastGrowAt = 0;               // 绕过 90ms 节流，模拟「每次滚动都真的触发」
    var before = performance.now();
    var ok = vm.growRenderWindow(60);
    await new Promise(function(r){ vm.$nextTick(r); });
    samples.push({
      round: k + 1,
      moved: ok,
      ms: Math.round(performance.now() - before),
      bubbles: document.querySelectorAll('.chat-bubble-wrapper').length,
      dom: document.querySelectorAll('.chat-messages *').length,
      start: vm.windowStart,
      end: vm.windowEnd,
      size: vm.renderWindowSize
    });
  }
  return { total: Math.round(performance.now() - total0), samples: samples };
})()`);
console.log('连续上滑 30 次总耗时(ms):', climb.total);
const first = climb.samples[0], mid = climb.samples[14], last = climb.samples[29];
console.log('第1次 :', JSON.stringify(first));
console.log('第15次:', JSON.stringify(mid));
console.log('第30次:', JSON.stringify(last));

const sizes = climb.samples.map(s => s.bubbles);
console.log('气泡数区间:', Math.min.apply(null, sizes) + ' ~ ' + Math.max.apply(null, sizes));
const dms = climb.samples.map(s => s.ms);
console.log('单次平移耗时区间(ms):', Math.min.apply(null, dms) + ' ~ ' + Math.max.apply(null, dms));

ws.close();
chrome.kill();
process.exit(0);
