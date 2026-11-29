// 全系统巡检:community / desktop / settings 三页截图 + 关键结构度量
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
  '--headless=new', '--remote-debugging-port=9362', `--user-data-dir=${join(tmpdir(), 'ci-audit-profile')}`,
  '--no-first-run', '--window-size=1043,787', 'about:blank'
], { stdio: 'ignore' });
const getJSON = async (p) => (await fetch(`http://127.0.0.1:9362${p}`)).json();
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
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  try {
    localStorage.setItem('token', ${JSON.stringify(token)});
    var u = JSON.stringify({ user_id: ${USER}, net_name: '巡检' });
    localStorage.setItem('n', u);
    localStorage.setItem('user', u);
    localStorage.removeItem('app_locked');
    localStorage.setItem('theme', 'dark');
  } catch(e) {}
` });
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(OUT, n), Buffer.from(s.data, 'base64')); };

// 1. 桌面
await send('Page.navigate', { url: APP + '/desktop?cb=' + Date.now() });
await sleep(6000);
await evalJS(`document.documentElement.removeAttribute('data-glass'); document.documentElement.removeAttribute('data-no-motion'); 1`);
console.log('1 桌面:', JSON.stringify(await evalJS(`(function(){
  var dock = document.querySelector('.dock');
  var island = document.querySelector('.island, .super-island');
  return {
    dock: !!dock,
    dockBlur: dock ? getComputedStyle(dock).backdropFilter.slice(0, 40) : null,
    island: !!island,
    appGrid: !!document.querySelector('.desktop-grid, .app-grid, .desktop')
  };
})()`)));
await shot('audit-1-desktop.png');

// 2. community
await send('Page.navigate', { url: APP + '/community?cb=' + Date.now() });
await sleep(6000);
await evalJS(`document.documentElement.removeAttribute('data-glass'); document.documentElement.removeAttribute('data-no-motion'); 1`);
console.log('2 community:', JSON.stringify(await evalJS(`(function(){
  var back = document.querySelector('.anb-back');
  var pill = document.querySelector('.anb-title-pill');
  var acts = document.querySelectorAll('.anb-actions-float button');
  var old = document.querySelector('.app-nav-bar');
  var r = { backFloat: !!back, titlePill: !!pill, oldNavbar: !!old, actions: acts.length };
  if (acts.length) {
    var a0 = acts[0];
    var rect = a0.getBoundingClientRect();
    r.a0 = { w: Math.round(rect.width), h: Math.round(rect.height), text: (a0.textContent || '').trim().slice(0, 10) };
  }
  return r;
})()`)));
await shot('audit-2-community.png');

// 3. settings(个性化)
await send('Page.navigate', { url: APP + '/settings?cb=' + Date.now() });
await sleep(5000);
await evalJS(`(function(){
  var items = document.querySelectorAll('.nav-item');
  for (var i = 0; i < items.length; i++) {
    if (items[i].textContent.indexOf('个性化') !== -1) { items[i].click(); return 'ok'; }
  }
})()`);
await sleep(1500);
console.log('3 settings:', JSON.stringify(await evalJS(`(function(){
  var back = document.querySelector('.anb-back');
  var navItems = document.querySelectorAll('.nav-item');
  var overlap = false;
  if (back && navItems.length) {
    var br = back.getBoundingClientRect();
    var ir = navItems[0].getBoundingClientRect();
    overlap = !(br.bottom < ir.top || br.right < ir.left || br.left > ir.right);
  }
  return { backFloat: !!back, navItemCount: navItems.length, backOverlapsFirstNav: overlap };
})()`)));
await shot('audit-3-settings.png');

ws.close(); chrome.kill();
console.log('截图:', OUT);
