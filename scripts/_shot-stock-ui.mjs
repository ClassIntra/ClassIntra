// 学元证券 UI 截图（只读）—— 给设计评审看现状，不做任何写操作。
// 用法：node scripts/_shot-stock-ui.mjs [--url=http://127.0.0.1:9001]
// 产物：<tmp>/ci-stock-shots/*.png
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const argUrl = (process.argv.find(a => a.startsWith('--url=')) || '').slice(6);
const APP = argUrl || 'http://127.0.0.1:9001';
const CDP_PORT = 9361;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = Number((process.argv.find(a => a.startsWith('--vw=')) || '').slice(5)) || 1043;
const VH = Number((process.argv.find(a => a.startsWith('--vh=')) || '').slice(5)) || 787;
const SHOTS = join(tmpdir(), 'ci-stock-shots');
mkdirSync(SHOTS, { recursive: true });

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');

let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
if (!SECRET) { console.error('no JWT_SECRET'); process.exit(1); }
const tok = jwt.sign({ user_id: '251800' }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-stock-shot-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--mute-audio', '--window-size=' + VW + ',' + VH, 'about:blank'
], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let ver = null;
for (let i = 0; i < 60; i++) { try { ver = await getJSON('/json/version'); break; } catch { await sleep(500); } }
if (!ver) { console.error('chrome start failed'); process.exit(1); }
let page = null;
for (let i = 0; i < 40; i++) { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; await sleep(400); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pend = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } };
const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
async function evalJS(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) throw new Error('page err: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r?.result?.value;
}
async function waitFor(expr, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { try { if (await evalJS(expr)) return true; } catch {} await sleep(250); }
  return false;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const f = join(SHOTS, name + '.png');
  writeFileSync(f, Buffer.from(r.data, 'base64'));
  console.log('shot:', f);
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });

await send('Page.navigate', { url: APP + '/' });
await sleep(2500);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)});localStorage.setItem('user', JSON.stringify({user_id:'251800',net_name:'探针管理员',is_admin:1,role:'user'}));true`);
await send('Page.navigate', { url: APP + '/stock' });
const ok = await waitFor(`!!document.querySelector('.ci-stock')`, 25000);
console.log('loaded .ci-stock:', ok);
await sleep(2200);
// 跳过新手引导，否则每个页面都被遮罩挡住
await evalJS(`(function(){
  var bs = document.querySelectorAll('button,div');
  for (var i=0;i<bs.length;i++){ if((bs[i].textContent||'').trim()==='跳过'){ bs[i].click(); return true; } }
  return false;
})()`);
await sleep(900);
await shot('01-market');
// 行情表：滚到列表区再截一张，检查表格对齐与密度
await evalJS(`(function(){var m=document.querySelector('.ci-stock .main'); if(m){m.scrollTop=520;} return true;})()`);
await sleep(600);
await shot('01b-market-table');
// 详情页
await evalJS(`(function(){var r=document.querySelector('.ci-stock .qrow'); if(r){r.click();return true;} return false;})()`);
await sleep(1800);
await evalJS(`(function(){var m=document.querySelector('.ci-stock .main'); if(m){m.scrollTop=0;} return true;})()`);
await sleep(500);
await shot('01c-detail');
await evalJS(`(function(){var b=document.querySelector('.ci-stock .back-btn'); if(b){b.click();return true;} return false;})()`);
await sleep(800);
const tabs = ['交易所','持仓','委托','信用','银行','排行','指南','规则'];
for (let i = 0; i < tabs.length; i++) {
  const clicked = await evalJS(`(function(){
    var ns = document.querySelectorAll('.ci-stock .nav-item');
    for (var i=0;i<ns.length;i++){ if((ns[i].textContent||'').trim()==='${tabs[i]}'){ ns[i].click(); return true; } }
    return false;
  })()`);
  await sleep(1600);
  if (clicked) await shot(String(i + 2).padStart(2, '0') + '-' + tabs[i]);
}

// 打印顶部结构 + 各 tab 名称，便于定位重叠
const info = await evalJS(`(function(){
  var root = document.querySelector('.ci-stock');
  if (!root) return null;
  var top = root.querySelector('.top');
  var tabs = Array.prototype.map.call(root.querySelectorAll('[class*="tab"],[class*="seg"] button,[class*="nav"]'), function(e){ return e.className + ' :: ' + (e.textContent||'').trim().slice(0,12); });
  return {
    topHTML: top ? top.outerHTML.slice(0, 1400) : null,
    navish: tabs.slice(0, 40),
    bodyClass: root.className,
    scrollH: document.documentElement.scrollHeight,
    clientH: document.documentElement.clientHeight
  };
})()`);
console.log(JSON.stringify(info, null, 1));

ws.close(); chrome.kill();
