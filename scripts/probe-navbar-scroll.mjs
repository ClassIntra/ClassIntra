// 导航栏滚动分隔线探针
//
// iOS 语义：内容在顶部时导航区无分隔线；内容滚上去之后才浮出 0.5px hairline。
// 验证三个状态：初始透明 → 滚动后出现 → 回到顶部再消失。
//
// 用法：node scripts/probe-navbar-scroll.mjs

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9377;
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
  `--user-data-dir=${join(tmpdir(), 'ci-navbar-' + Date.now())}`, '--no-first-run',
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
async function waitFor(expr, t = 25000) { const d = Date.now() + t; while (Date.now() < d) { try { if (await evalJS(expr)) return true; } catch {} await sleep(200); } return false; }

const navState = () => evalJS(`(function(){
  var w = document.querySelector('.app-nav-bar-wrapper');
  if (!w) return null;
  var cs = getComputedStyle(w);
  return { cls: w.className, color: cs.borderBottomColor, width: cs.borderBottomWidth };
})()`);

// 找页面里可纵向滚动的容器并滚到指定位置
const scrollTo = (top) => evalJS(`(function(){
  var best = null, area = 0;
  var all = document.querySelectorAll('div,section,main');
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    if (el.scrollHeight <= el.clientHeight + 20) continue;
    var cs = getComputedStyle(el);
    if (cs.overflowY !== 'auto' && cs.overflowY !== 'scroll') continue;
    var a = el.clientWidth * el.clientHeight;
    if (a > area) { area = a; best = el; }
  }
  if (!best) return { ok: false };
  best.scrollTop = ${Number(top) || 0};
  best.dispatchEvent(new Event('scroll', { bubbles: false }));
  return { ok: true, h: best.scrollHeight, ch: best.clientHeight, top: best.scrollTop };
})()`);

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.navigate', { url: APP + '/' });
await sleep(1500);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'${USER}',net_name:'导航探针',is_admin:0,role:'user'})); localStorage.setItem('wallpaper','default'); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop')`);
await sleep(2200);

for (const route of ['/community', '/resource']) {
  console.log('\n=== ' + route + ' ===');
  await evalJS(`(function(){ var vm=document.querySelector('#app').__vue__; if(vm&&vm.$router) vm.$router.push(${JSON.stringify(route)}).catch(function(){}); return true; })()`);
  const ready = await waitFor(`!!document.querySelector('.app-nav-bar-wrapper')`);
  ok(ready, '导航栏已渲染');
  if (!ready) continue;
  await sleep(1400);

  const init = await navState();
  console.log('  初始 =', JSON.stringify(init));
  ok(/transparent|rgba\(0, 0, 0, 0\)/.test(init.color), '内容在顶部时无分隔线（' + init.color + '）');

  const scrolled = await scrollTo(120);
  console.log('  滚动 =', JSON.stringify(scrolled));
  if (!scrolled.ok) { console.log('  （页面无可滚区域，跳过滚动断言）'); continue; }
  await sleep(320);
  const mid = await navState();
  console.log('  滚动后 =', JSON.stringify(mid));
  ok(mid.cls.indexOf('nav-scrolled') !== -1, '滚动后挂上 nav-scrolled');
  ok(!/transparent|rgba\(0, 0, 0, 0\)/.test(mid.color), '滚动后分隔线可见（' + mid.color + '）');

  await scrollTo(0);
  await sleep(320);
  const back = await navState();
  console.log('  回顶 =', JSON.stringify(back));
  ok(back.cls.indexOf('nav-scrolled') === -1, '回到顶部后移除 nav-scrolled');
}

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
ws.close(); chrome.kill();
process.exit(fail ? 1 : 0);
