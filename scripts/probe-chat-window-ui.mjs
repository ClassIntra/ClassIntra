// 聊天渲染窗口 UI 验证：顶部提示条 / 点击展开 / 滚到顶自动扩窗 / 贴底回收 / 搜索跨窗跳转。
// 用法：node scripts/probe-chat-window-ui.mjs
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const OUT = join(tmpdir(), 'ci-chat-window');
mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9421;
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
  `--user-data-dir=${join(tmpdir(), 'ci-chat-window-' + Date.now())}`,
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
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
};
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); const p = join(OUT, n); writeFileSync(p, Buffer.from(s.data, 'base64')); return p; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}` });
await send('Page.navigate', { url: 'http://127.0.0.1:9001/chat' });
await sleep(6000);

const inject = `(function(){
  var page = document.querySelector('.chat-page'); var vm = page && page.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  if (!vm) return { error: 'no vm' };
  var N = 600, list = [], base = Date.now() - N * 37000;
  for (var i = 0; i < N; i++) {
    list.push({ id: 9100000 + i, message_id: 9100000 + i, sender_id: 'u' + (i % 7),
      sender_name: '同学' + (i % 7), content: (i % 23 === 0 ? '**林晞** 这条带 markdown 的消息' : '第 ' + i + ' 条消息，随便聊聊。'),
      type: 'text', created_at: new Date(base + i * 37000).toISOString(), recalled: 0 });
  }
  vm.$store.commit('chat/SET_MESSAGES', list);
  // 用组件自己的默认窗口大小（不要在这里覆盖，否则测的不是线上行为）
  window.__vm = vm;
  return { ok: true };
})()`;
console.log('注入:', JSON.stringify(await evalJS(inject)));
await sleep(1200);

const probe = `(function(){
  var vm = window.__vm;
  var list = document.querySelector('.chat-messages');
  var hint = document.querySelector('.load-older-hint');
  return {
    total: vm.filteredMessages.length,
    rows: vm.renderRows.length,
    domBubbles: document.querySelectorAll('.chat-bubble-wrapper').length,
    firstRowId: vm.renderRows.length ? vm.renderRows[0].key : null,
    lastRowId: vm.renderRows.length ? vm.renderRows[vm.renderRows.length - 1].key : null,
    hintText: hint ? hint.textContent.trim() : '',
    atBottom: Math.abs(list.scrollHeight - list.scrollTop - list.clientHeight) < 4,
    dateSeparators: document.querySelectorAll('.date-separator').length,
    scrollHeight: list.scrollHeight
  };
})()`;
const s1 = await evalJS(probe);
console.log('初始:', JSON.stringify(s1));
console.log('截图:', await shot('01-initial.png'));

// 点顶部提示条 → 窗口扩大 60
await evalJS(`(function(){ var h = document.querySelector('.load-older-hint'); if (h) h.click(); return !!h; })()`);
await sleep(700);
const s2 = await evalJS(probe);
console.log('点提示条后:', JSON.stringify(s2));
console.log('截图:', await shot('02-expanded.png'));

// 滚到顶部 → 继续扩窗（不再发网络请求，纯本地）
await evalJS(`(function(){ var l = document.querySelector('.chat-messages'); l.scrollTop = 0; return l.scrollTop; })()`);
await sleep(900);
const s3 = await evalJS(probe);
console.log('滚到顶:', JSON.stringify(s3));

// 贴底 → 窗口应收回到 80
await evalJS(`(function(){ var l = document.querySelector('.chat-messages'); l.scrollTop = l.scrollHeight; return true; })()`);
await sleep(900);
const s4 = await evalJS(probe);
console.log('回到底部:', JSON.stringify(s4));
console.log('截图:', await shot('03-back-bottom.png'));

// 搜索跨窗口跳转：搜「第 5 条」应跳到很靠前的一条（窗口外）
const s5 = await evalJS(`(function(){
  var vm = window.__vm;
  vm.showSearch = true; vm.searchText = '第 5 条';
  return { matches: vm.searchMatchTotal };
})()`);
await sleep(700);
const s6 = await evalJS(`(function(){
  var vm = window.__vm;
  vm.searchMatchIndex = 0;
  vm._scrollToMatch();
  return new Promise(function(resolve){
    setTimeout(function(){
      var first = vm.renderRows[0];
      var el = document.querySelector('[data-msg-id="' + (vm.filteredMessages[0].id) + '"]');
      resolve({ rows: vm.renderRows.length, windowStart: vm.windowStart,
        targetRendered: !!el, domBubbles: document.querySelectorAll('.chat-bubble-wrapper').length });
    }, 900);
  });
})()`);
console.log('搜索:', JSON.stringify(s5), '跳转:', JSON.stringify(s6));
console.log('截图:', await shot('04-search-jump.png'));

if (errors.length) console.log('页面异常:', errors.slice(0, 5));
ws.close(); chrome.kill();
