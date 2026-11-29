// 转场录帧（慢放）：验证容器缩放动画的中间态确实从图标位置展开
// 用法：node scripts/_diag-transition-frames.mjs
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9365;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = join(REPO, '.screenshots', 'ipados-audit', 'frames');
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const tok = jwt.sign({ user_id: '251804' }, SECRET, { expiresIn: '2h' });
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-frames-' + Date.now())}`, '--no-first-run',
  '--disable-extensions', '--mute-audio', '--window-size=1043,787', 'about:blank'], { stdio: 'ignore' });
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
async function shot(n) { const r = await send('Page.captureScreenshot', { format: 'png' }); mkdirSync(OUT, { recursive: true }); writeFileSync(join(OUT, n + '.png'), Buffer.from(r.data, 'base64')); }

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.navigate', { url: APP + '/' });
await sleep(1600);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'251804',net_name:'探针',is_admin:0,role:'user'})); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop') && !!document.querySelector('.dock-bar')`, 30000);
await sleep(2400);

// 慢放 10x
try { await send('Animation.enable'); await send('Animation.setPlaybackRate', { playbackRate: 0.1 }); } catch (e) { console.log('slowmo fail', e.message); }

await evalJS(`(function(){
  var slots = document.querySelectorAll('.dock-slot');
  for (var i=0;i<slots.length;i++){ var img=slots[i].querySelector('img'); if(img && /设置|settings/i.test(img.alt||'')){ slots[i].click(); return true; } }
  return false;
})()`);
await sleep(150); await shot('f1-150ms');
await sleep(450); await shot('f2-600ms');
await sleep(700); await shot('f3-1300ms');
await sleep(1200); await shot('f4-2500ms');
try { await send('Animation.setPlaybackRate', { playbackRate: 1 }); } catch (e) {}
await sleep(400); await shot('f5-settled');
console.log('frames →', OUT);
ws.close(); chrome.kill();
