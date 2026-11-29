// 应用内页面视觉采集（只读）
//
// 依次打开常用应用并截图，用于评估「应用内页面」与 iPadOS 的差距。
// 用法：node scripts/shot-app-pages.mjs [tag] [user]

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9372;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = 1043, VH = 787;
const TAG = process.argv[2] || 'before-apps';
const USER = process.argv[3] || '251800';
const OUT = join(REPO, '.screenshots', 'ipados-audit', TAG);
const APPS = ['settings', 'community', 'chat', 'notes', 'market', 'resource'];

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const tok = jwt.sign({ user_id: USER }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-apps-' + Date.now())}`, '--no-first-run',
  '--disable-extensions', '--mute-audio', '--window-size=' + VW + ',' + VH, 'about:blank'], { stdio: 'ignore' });
const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
for (let i = 0; i < 60; i++) { try { await getJSON('/json/version'); break; } catch { await sleep(500); } }
let page = null;
for (let i = 0; i < 40; i++) { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; await sleep(400); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let msgId = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function evalJS(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
  return r && r.result ? r.result.value : undefined;
}
async function waitFor(expr, t = 20000) { const d = Date.now() + t; while (Date.now() < d) { try { if (await evalJS(expr)) return true; } catch {} await sleep(200); } return false; }
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, n + '.png'), Buffer.from(r.data, 'base64')); console.log('  shot →', n); }

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.navigate', { url: APP + '/' });
await waitFor(`location.origin === ${JSON.stringify(APP)}`, 15000);
await sleep(400);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'${USER}',net_name:'视觉审计',is_admin:1,role:'user'})); localStorage.setItem('wallpaper','default'); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop')`, 30000);
await sleep(2200);

for (const name of APPS) {
  const ok = await evalJS(`(function(){
    var vm = document.querySelector('#app').__vue__;
    var path = null;
    if (vm && vm.$router) {
      var m = vm.$router.match ? null : null;
      // 用注册表路由直接跳，避免依赖桌面图标是否可见
      var map = window.__ciRouteMap || null;
    }
    var el = document.querySelector('.desktop');
    var dvm = el && el.__vue__;
    if (dvm && dvm.launchAppByName) { var meta = dvm.appMeta ? dvm.appMeta(${JSON.stringify(name)}) : null; if (meta) { dvm.launchAppByName(${JSON.stringify(name)}); return true; } }
    if (vm && vm.$router) {
      var guess = { settings:'/settings', community:'/community', chat:'/chat', notes:'/notes', market:'/market', resource:'/resource' }[${JSON.stringify(name)}];
      if (guess) { vm.$router.push(guess).catch(function(){}); return true; }
    }
    return false;
  })()`);
  await sleep(2600);
  await shot('app-' + name + (ok ? '' : '-fail'));
}

console.log('\n完成 → ' + OUT);
ws.close(); chrome.kill();
