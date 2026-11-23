// iOS 27 设置页透明度闭环验证:切档 → 属性写入 → 导航栏响应 → 持久化(刷新后仍在)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9001';
const USER = '251801';
const OUT = join(REPO, '.screenshots', 'ios27-chat');
mkdirSync(OUT, { recursive: true });

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = '';
for (const line of require('fs').readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const token = jwt.sign({ user_id: USER }, SECRET, { expiresIn: '1h' });

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=9357', `--user-data-dir=${join(tmpdir(), 'ci-ios27-set-profile')}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'
], { stdio: 'ignore' });
const getJSON = async (p) => (await fetch(`http://127.0.0.1:9357${p}`)).json();
for (let i = 0; i < 60; i++) { try { await getJSON('/json/version'); break; } catch { await sleep(500); } }
let page = null;
for (let i = 0; i < 40; i++) { page = (await getJSON('/json/list')).find(t => t.type === 'page'); if (page) break; await sleep(400); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJS = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value;
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  try {
    localStorage.setItem('token', ${JSON.stringify(token)});
    var u = JSON.stringify({ user_id: ${USER}, net_name: '探针用户' });
    localStorage.setItem('n', u);
    localStorage.setItem('user', u);
    localStorage.removeItem('app_locked');
  } catch(e) {}
` });
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(OUT, n), Buffer.from(s.data, 'base64')); };

// ---- 1. 打开设置-个性化 ----
await send('Page.navigate', { url: APP + '/settings?cb=' + Date.now() });
await sleep(5000);
await evalJS(`(function(){
  var items = document.querySelectorAll('.nav-item');
  for (var i = 0; i < items.length; i++) {
    if (items[i].textContent.indexOf('个性化') !== -1) { items[i].click(); return 'ok'; }
  }
  return 'nav-not-found';
})()`);
await sleep(1500);
const ui = await evalJS(`(function(){
  var labels = document.querySelectorAll('.form-label');
  for (var i = 0; i < labels.length; i++) {
    if (labels[i].textContent.indexOf('玻璃透明度') !== -1) {
      var row = labels[i].closest('.form-row');
      var btns = row.querySelectorAll('.toggle-btn');
      return { found: true, buttons: Array.prototype.map.call(btns, function(b){ return b.textContent.trim(); }) };
    }
  }
  return { found: false };
})()`);
console.log('1 设置UI:', JSON.stringify(ui));
await shot('3-settings-glass.png');

// ---- 2. 点「偏实」(tinted) → 属性 + 导航栏响应 ----
await evalJS(`(function(){
  var labels = document.querySelectorAll('.form-label');
  for (var i = 0; i < labels.length; i++) {
    if (labels[i].textContent.indexOf('玻璃透明度') !== -1) {
      var btns = labels[i].closest('.form-row').querySelectorAll('.toggle-btn');
      for (var j = 0; j < btns.length; j++) {
        if (btns[j].textContent.trim() === '偏实') { btns[j].click(); return; }
      }
    }
  }
})()`);
await sleep(1200);
console.log('2 切档后:', JSON.stringify(await evalJS(`(function(){
  var wrap = document.querySelector('.app-nav-bar-wrapper');
  return {
    attr: document.documentElement.getAttribute('data-glass-transparency'),
    ls: localStorage.getItem('glassTransparency'),
    navBg: wrap ? getComputedStyle(wrap).backgroundColor : null
  };
})()`)));

// ---- 3. 刷新 → 持久化恢复 ----
await send('Page.navigate', { url: APP + '/chat?cb=' + Date.now() });
await sleep(5000);
console.log('3 刷新后:', JSON.stringify(await evalJS(`(function(){
  var wrap = document.querySelector('.app-nav-bar-wrapper');
  return {
    attr: document.documentElement.getAttribute('data-glass-transparency'),
    navBg: wrap ? getComputedStyle(wrap).backgroundColor : null
  };
})()`)));
await shot('4-chat-tinted.png');

ws.close(); chrome.kill();
console.log('截图:', OUT);
