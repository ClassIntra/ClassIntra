// 滚动/滑页帧率探针（真实手势 + rAF 计帧）
//
// 用 CDP Input.dispatchTouchEvent 派发真实滑动手势，同时在页面内用 rAF 记录
// 每一帧时间戳，输出平均帧率、掉帧数（帧间隔 > 33ms 记一次）、最长帧。
//
// 用法：node scripts/probe-scroll-fps.mjs [--user=251804] [--routes=/resource,/settings]

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9376;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = 1043, VH = 787;
const userArg = (process.argv.find(a => a.startsWith('--user=')) || '').split('=')[1] || '251804';
const routesArg = (process.argv.find(a => a.startsWith('--routes=')) || '').split('=')[1] || '/resource,/settings,/community,/weather';

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const tok = jwt.sign({ user_id: userArg }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-fps-' + Date.now())}`, '--no-first-run',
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
async function waitFor(expr, t = 20000) { const d = Date.now() + t; while (Date.now() < d) { try { if (await evalJS(expr)) return true; } catch {} await sleep(150); } return false; }

async function drag(x0, y0, x1, y1, steps = 12, holdMs = 420) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    await send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps, id: 1 }]
    });
    await sleep(holdMs / steps);
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.navigate', { url: APP + '/' });
await sleep(1500);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'${userArg}',net_name:'帧率探针',is_admin:1,role:'user'})); localStorage.setItem('wallpaper','default'); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop')`);
await sleep(2200);

// 帧记录器（一次注入，全程复用）
await evalJS(`(function(){
  window.__f = { rec: false, ts: [] };
  (function loop(t){ if (window.__f.rec) window.__f.ts.push(t); requestAnimationFrame(loop); })(performance.now());
  window.__startRec = function(){ window.__f.ts = []; window.__f.rec = true; };
  window.__stopRec = function(){
    window.__f.rec = false;
    var ts = window.__f.ts, d = [];
    for (var i = 1; i < ts.length; i++) d.push(ts[i] - ts[i-1]);
    if (!d.length) return { frames: 0 };
    var sum = 0, slow = 0, worst = 0;
    for (var j = 0; j < d.length; j++) { sum += d[j]; if (d[j] > 33) slow++; if (d[j] > worst) worst = d[j]; }
    return { frames: d.length, avgFps: Math.round(1000 / (sum / d.length)), slow: slow, worst: Math.round(worst) };
  };
  return true;
})()`);

console.log('滚动帧率 → ' + APP + ' (user ' + userArg + ')');

// 1) 桌面滑页
await evalJS(`window.__startRec(); true`);
await drag(900, 400, 180, 400, 14, 500);
await sleep(200);
const desk = await evalJS(`window.__stopRec()`);
console.log('  桌面滑页  ' + JSON.stringify(desk));

// 2) 各应用内纵向滚动
const routes = routesArg.split(',').map(s => s.trim()).filter(Boolean);
for (const r of routes) {
  await evalJS(`(function(){ var vm=document.querySelector('#app').__vue__; if(vm&&vm.$router) vm.$router.push(${JSON.stringify(r)}).catch(function(){}); return true; })()`);
  await sleep(2600);
  const host = await evalJS(`(function(){
    var cands = ['.desktop','.settings-content','.resource-content','.cloud-main','.community-scroll','.chat-messages','.weather-page','.scroll-area','.main-content'];
    for (var i=0;i<cands.length;i++){ var el=document.querySelector(cands[i]); if(el && el.scrollHeight > el.clientHeight + 20) return { sel: cands[i], h: el.scrollHeight }; }
    // 兜底：找第一个可滚动元素
    var all = document.querySelectorAll('div,section,main');
    for (var k=0;k<all.length;k++){ var e=all[k]; if (e.scrollHeight > e.clientHeight + 60 && e.clientHeight > 200) return { sel: (e.className||'div').toString().split(' ')[0], h: e.scrollHeight }; }
    return null;
  })()`);
  if (!host) { console.log('  ' + r.padEnd(12) + '（无可滚动区域，跳过）'); continue; }
  await evalJS(`window.__startRec(); true`);
  await drag(520, 640, 520, 200, 14, 480);
  await sleep(400);
  await drag(520, 640, 520, 200, 14, 480);
  await sleep(200);
  const st = await evalJS(`window.__stopRec()`);
  console.log('  ' + r.padEnd(12) + JSON.stringify(st) + '  host=' + host.sel);
}

ws.close(); chrome.kill();
