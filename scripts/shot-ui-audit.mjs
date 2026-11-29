// 视觉现状采集（只读）：桌面 / Dock / 编辑态 / 文件夹 / 单页应用
//
// 目标实例：隔离实例 http://127.0.0.1:9099（生产库副本）
// 绝不指向 9001 —— 桌面会加载真实公告与头像，在教室大屏上跑等于现场演示。
//
// 用法：node scripts/shot-ui-audit.mjs [tag] [userId]
// 输出：.screenshots/ipados-audit/<tag>/*.png

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9361;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = 1043, VH = 787;
const TAG = process.argv[2] || 'before';
const USER = process.argv[3] || '251804';
const OUT = join(REPO, '.screenshots', 'ipados-audit', TAG);

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');

let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
if (!SECRET) { console.error('✗ 未读到 JWT_SECRET'); process.exit(1); }
const tok = jwt.sign({ user_id: USER }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-shot-audit-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--mute-audio', '--window-size=' + VW + ',' + VH, 'about:blank'
], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let ver = null;
for (let i = 0; i < 60; i++) { try { ver = await getJSON('/json/version'); break; } catch { await sleep(500); } }
if (!ver) { console.error('✗ Chrome 未启动'); process.exit(1); }

let page = null;
for (let i = 0; i < 40; i++) {
  const list = await getJSON('/json/list');
  page = list.find(t => t.type === 'page');
  if (page) break; await sleep(400);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id); pending.delete(m.id);
    m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++msgId; pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});

async function evalJS(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r && r.exceptionDetails) {
    throw new Error('页面内异常: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
  }
  return r && r.result ? r.result.value : undefined;
}
async function waitFor(expr, timeoutMs = 12000, interval = 250) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if (await evalJS(expr)) return true; } catch (e) { /* 切换中 */ }
    await sleep(interval);
  }
  return false;
}
async function shot(name, clip) {
  const params = { format: 'png' };
  if (clip) params.clip = { ...clip, scale: 1 };
  const r = await send('Page.captureScreenshot', params);
  mkdirSync(OUT, { recursive: true });
  const f = join(OUT, name + '.png');
  writeFileSync(f, Buffer.from(r.data, 'base64'));
  console.log('  shot →', f);
}
async function boxOf(sel) {
  return await evalJS(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;var r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()`);
}
// 锁屏兜底：右上角连点 10 次静默解锁
async function unlockIfLocked() {
  const locked = await evalJS(`!!document.querySelector('.lock-screen')`);
  if (!locked) return false;
  await evalJS(`(function(){
    var el=document.querySelector('.lock-screen');
    for(var i=0;i<11;i++){
      var ev=new MouseEvent('click',{bubbles:true,cancelable:true,clientX:window.innerWidth-40,clientY:40});
      el.dispatchEvent(ev);
    }
    return true;
  })()`);
  await sleep(1200);
  return true;
}

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });

console.log('视觉采集 → ' + APP + ' (user ' + USER + ')');
await send('Page.navigate', { url: APP + '/' });
await sleep(2000);
await evalJS(`(function(){
  localStorage.setItem('token', ${JSON.stringify(tok)});
  localStorage.setItem('user', JSON.stringify({ user_id: '${USER}', net_name: '视觉审计', is_admin: 0, role: 'user' }));
  return true;
})()`);
await send('Page.navigate', { url: APP + '/' });

const ready = await waitFor(`!!document.querySelector('.desktop') && !!document.querySelector('.dock-bar')`, 30000);
console.log('  desktop ready =', ready);
await unlockIfLocked();
await sleep(2200);

// headless 不带 H.264，视频壁纸必然黑屏 —— 强制切到渐变壁纸，只看排版与材质
await evalJS(`(function(){
  try {
    var app = document.querySelector('#app');
    var vm = app && app.__vue__;
    if (vm && vm.$store) vm.$store.commit('settings/SET_WALLPAPER', 'default');
    return true;
  } catch(e) { return String(e); }
})()`);
await sleep(900);

await shot('01-desktop');

const dock = await boxOf('.dock-bar');
if (dock && dock.height > 4) {
  const pad = 30;
  await shot('02-dock', {
    x: Math.max(0, dock.x - pad), y: Math.max(0, dock.y - pad),
    width: Math.min(VW, dock.width + pad * 2), height: Math.min(VH - Math.max(0, dock.y - pad), dock.height + pad * 2)
  });
}

// 编辑态：直接置 Vue 状态，避免长按触发锁屏手势
const editOn = await evalJS(`(function(){
  var el = document.querySelector('.desktop');
  var vm = el && el.__vue__;
  if (vm && vm.isEditMode !== undefined) { vm.isEditMode = true; return 'vm'; }
  return null;
})()`);
console.log('  edit mode via', editOn);
await sleep(1000);
await shot('03-edit-mode');
await evalJS(`(function(){ var el=document.querySelector('.desktop'); var vm=el&&el.__vue__; if(vm) vm.isEditMode=false; return true; })()`);
await sleep(700);

// 文件夹（若第一页有）
const opened = await evalJS(`(function(){
  var el=document.querySelector('.desktop'); var vm=el&&el.__vue__;
  if(!vm) return null;
  var list = vm.pages && vm.pages[0] && vm.pages[0].slots || [];
  for (var i=0;i<list.length;i++){ if(list[i] && list[i].type==='folder'){ vm.openFolder(list[i].id); return list[i].id; } }
  return null;
})()`);
console.log('  open folder =', opened);
if (opened) { await sleep(1200); await shot('04-folder'); await evalJS(`(function(){var el=document.querySelector('.desktop');var vm=el&&el.__vue__;if(vm)vm.closeFolder();return true;})()`); await sleep(600); }

// 第二页
await evalJS(`(function(){ var el=document.querySelector('.desktop'); var vm=el&&el.__vue__; if(vm&&vm.setCurrentPage) vm.setCurrentPage(1); return true; })()`);
await sleep(900);
await shot('05-page2');
await evalJS(`(function(){ var el=document.querySelector('.desktop'); var vm=el&&el.__vue__; if(vm&&vm.setCurrentPage) vm.setCurrentPage(0); return true; })()`);
await sleep(700);

// 应用内页（设置）
const launched = await evalJS(`(function(){
  var el=document.querySelector('.desktop'); var vm=el&&el.__vue__;
  if(vm && vm.launchAppByName){ vm.launchAppByName('settings'); return 'settings'; }
  return null;
})()`);
console.log('  launch settings =', launched);
await sleep(2600);
await shot('06-settings');

// 返回桌面并截灵动岛
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop')`, 20000);
await unlockIfLocked();
await sleep(2200);
await evalJS(`(function(){ try{var vm=document.querySelector('#app').__vue__; if(vm&&vm.$store) vm.$store.commit('settings/SET_WALLPAPER','default');}catch(e){} return true; })()`);
await sleep(600);
const island = await boxOf('.island');
if (island) {
  const pad = 18;
  await shot('07-island', {
    x: Math.max(0, island.x - pad), y: Math.max(0, island.y - pad),
    width: Math.min(VW, island.width + pad * 2), height: island.height + pad * 2
  });
}

console.log('\n完成 → ' + OUT);
ws.close();
chrome.kill();
