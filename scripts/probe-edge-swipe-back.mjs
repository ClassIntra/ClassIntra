// 左边缘右滑返回手势探针
//
// 覆盖：
//   1. 应用页左边缘右滑 ≥ 阈值 → 回桌面
//   2. 桌面左边缘右滑 → 不动（滑页手势不被打断）
//   3. 应用页边缘纵向滑动 → 不返回（滚动优先）
//   4. 应用页中部横向滑动 → 不返回（只有边缘起手才认）
//
// 用法：node scripts/probe-edge-swipe-back.mjs

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9366;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = 1043, VH = 787;
const USER = '251804';

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const tok = jwt.sign({ user_id: USER }, SECRET, { expiresIn: '2h' });

let pass = 0, fail = 0;
const ok = (c, label, extra) => { if (c) { pass++; console.log('  OK   ' + label); } else { fail++; console.log('  FAIL ' + label + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); } };

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-edge-' + Date.now())}`, '--no-first-run',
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
const path = () => evalJS(`(function(){var vm=document.querySelector('#app').__vue__;return vm&&vm.$route?vm.$route.path:location.pathname;})()`);

// 真实触摸序列（CDP Input domain）：比构造 TouchEvent 更接近硬件
async function swipe(x0, y0, x1, y1, steps = 8, holdMs = 220) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    const x = x0 + (x1 - x0) * i / steps;
    const y = y0 + (y1 - y0) * i / steps;
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x, y: y, id: 1 }] });
    await sleep(holdMs / steps);
  }
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(450);
}

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true, screenWidth: VW, screenHeight: VH });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.navigate', { url: APP + '/' });
await sleep(1600);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'${USER}',net_name:'探针',is_admin:0,role:'user'})); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop') && !!document.querySelector('.dock-bar')`, 30000);
await sleep(2200);

console.log('\n=== 1. 桌面左边缘右滑：不应离开桌面 ===');
const before = await path();
await swipe(6, 400, 200, 402, 8, 160);
const afterDesktop = await path();
console.log('  path ' + before + ' → ' + afterDesktop);
ok(afterDesktop === '/', '桌面边缘滑动不触发返回（仍在 /）');

console.log('\n=== 2. 进入应用 ===');
await evalJS(`(function(){
  var vm = document.querySelector('#app').__vue__;
  if (!vm || !vm.$router) return false;
  vm.$router.push('/settings').catch(function(){});
  return true;
})()`);
await sleep(1400);
const inApp = await path();
ok(inApp.indexOf('settings') >= 0, '已在应用页（' + inApp + '）');

console.log('\n=== 3. 应用内：中部横向滑动不返回 ===');
await swipe(400, 400, 620, 402, 8, 160);
ok((await path()).indexOf('settings') >= 0, '中部滑动不触发边缘返回');

console.log('\n=== 4. 应用内：边缘纵向滑动不返回 ===');
await swipe(8, 500, 10, 240, 8, 160);
ok((await path()).indexOf('settings') >= 0, '纵向滑动让路给滚动');

console.log('\n=== 5. 应用内：左边缘右滑 → 回桌面 ===');
await swipe(8, 420, 190, 422, 10, 200);
const back = await path();
console.log('  返回后 path = ' + back);
ok(back === '/', '边缘右滑返回桌面');

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
ws.close(); chrome.kill();
process.exit(fail ? 1 : 0);
