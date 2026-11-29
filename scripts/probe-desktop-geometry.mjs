// 桌面网格几何探针：在真实短屏视口（默认 960×564）下测量
// 页容器高度、可视行数、Dock / 分页指示器占位，验证「4×6 一页放下」的算术。
//
// 用法：node scripts/probe-desktop-geometry.mjs [宽] [高]
// 目标：http://127.0.0.1:9001（classintra-server）

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9001';
const CDP_PORT = 9366;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = parseInt(process.argv[2], 10) || 960;
const VH = parseInt(process.argv[3], 10) || 564;
const ADMIN = '251800';

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const tok = jwt.sign({ user_id: ADMIN }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-desktop-geo-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=' + VW + ',' + VH, 'about:blank'], { stdio: 'ignore' });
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
async function waitFor(expr, t = 20000) { const d = Date.now() + t; while (Date.now() < d) { try { if (await evalJS(expr)) return true; } catch {} await sleep(250); } return false; }

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.navigate', { url: APP + '/' });
await sleep(1500);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'${ADMIN}',net_name:'Nevino',is_admin:1,role:'user'})); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop-grid')`);
await sleep(2000);

const out = await evalJS(`(function(){
  function box(sel){ var e=document.querySelector(sel); if(!e) return {missing:true}; var r=e.getBoundingClientRect(); var s=getComputedStyle(e); return {top:Math.round(r.top),bottom:Math.round(r.bottom),h:Math.round(r.height),display:s.display}; }
  var de = document.querySelector('.desktop');
  var ds = de ? getComputedStyle(de) : null;
  var pages = document.querySelector('.desktop-pages');
  var pageEl = document.querySelector('.desktop-page');
  var grid = document.querySelector('.desktop-grid');
  var root = document.querySelector('#app') && document.querySelector('#app').__vue__;
  var rowsComputed = null;
  try {
    var names = ['--app-icon-size','--desktop-grid-gap','--desktop-pager-bottom','--desktop-content-bottom'];
    rowsComputed = {};
    names.forEach(function(n){ rowsComputed[n] = ds ? ds.getPropertyValue(n).trim() : null; });
  } catch(e) {}
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
    vars: rowsComputed,
    desktop: box('.desktop'),
    pages: (function(){ var b = box('.desktop-pages'); if (pages) { b.clientH = pages.clientHeight; } return b; })(),
    pagePaddingTop: pageEl ? getComputedStyle(pageEl).paddingTop : null,
    pageScrollH: pageEl ? pageEl.scrollHeight : null,
    grid: (function(){ var b = box('.desktop-grid'); if (grid) { var gs = getComputedStyle(grid); b.templateRows = gs.gridTemplateRows; b.rowCount = (gs.gridTemplateRows.match(/px/g)||[]).length; } return b; })(),
    dock: box('.dock-bar'),
    indicator: box('.page-indicator'),
    firstPageSlots: document.querySelectorAll('.desktop-page').length ? document.querySelectorAll('.desktop-page')[0].querySelectorAll('.desktop-slot').length : 0,
    pageCount: document.querySelectorAll('.desktop-page').length,
    pageChildren: (function(){
      var p = document.querySelector('.desktop-page');
      if (!p) return null;
      return [].slice.call(p.children).map(function(c){ var r=c.getBoundingClientRect(); return { cls:c.className, top:Math.round(r.top), bottom:Math.round(r.bottom), h:Math.round(r.height), scrollH:c.scrollHeight }; });
    })(),
    widgetsBox: box('.desktop-widgets'),
    widgetRects: [].slice.call(document.querySelectorAll('.desktop-widget')).map(function(w){ var r=w.getBoundingClientRect(); return { top:Math.round(r.top), left:Math.round(r.left), w:Math.round(r.width), h:Math.round(r.height), style:w.getAttribute('style') }; }),
    rowTops: (function(){
      var p = document.querySelector('.desktop-page .desktop-grid');
      if (!p) return null;
      var tops = {};
      [].slice.call(p.children).forEach(function(c){
        var r = c.getBoundingClientRect();
        tops[Math.round(r.top)] = (tops[Math.round(r.top)] || 0) + 1;
      });
      return tops;
    })(),
    lastSlotBottom: (function(){
      var s = document.querySelectorAll('.desktop-page .desktop-slot');
      if (!s.length) return null;
      return Math.round(s[s.length - 1].getBoundingClientRect().bottom);
    })(),
    iconRows: (function(){
      var out = [];
      [].slice.call(document.querySelectorAll('.desktop-page .desktop-slot')).forEach(function(s){
        var img = s.querySelector('.app-icon-label') || s.querySelector('.app-icon-fallback');
        if (!img) return;
        var r = s.getBoundingClientRect();
        var st = getComputedStyle(s);
        out.push({ label: (img.textContent || '').slice(0, 8), top: Math.round(r.top), vis: st.visibility, opacity: st.opacity, display: st.display });
      });
      return out;
    })(),
    gridChildren: (function(){
      var g = document.querySelector('.desktop-page .desktop-grid');
      if (!g) return null;
      var map = {};
      [].slice.call(g.children).forEach(function(c){
        var k = c.className || 'empty';
        map[k] = (map[k] || 0) + 1;
      });
      return map;
    })(),
    perPage: [].slice.call(document.querySelectorAll('.desktop-page')).map(function(p, i){
      return {
        page: i + 1,
        slots: p.querySelectorAll('.desktop-slot').length,
        icons: p.querySelectorAll('.app-icon').length,
        folders: p.querySelectorAll('.desktop-folder-tile').length,
        widgets: p.querySelectorAll('.desktop-widget').length
      };
    }),
    rootViewRows: (function(){ try { var root = document.querySelector('#app') && document.querySelector('#app').__vue__; var found = null; (function walk(vm){ if (!vm || found) return; if (vm.$options && vm.$options.name === 'Desktop') { found = vm; return; } (vm.$children||[]).forEach(walk); })(root); return found ? { viewRows: found.viewRows, gridRows: found.gridRows, renderRows: found.renderRows } : 'not-found'; } catch(e) { return 'ERR:' + e.message; } })()
  };
})()`);
console.log(JSON.stringify(out, null, 2));

if (process.env.SHOT) {
  // 隐藏浮层（公告浮窗/灵动岛/桌宠），只看网格几何本身
  await evalJS("(function(){[].forEach.call(document.querySelectorAll('.announcement-float,.island,.ci-pet-body,[class*=\"pet\"],[class*=\"island\"]'),function(e){e.style.display='none'})})()");
  await sleep(300);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync, mkdirSync } = await import('node:fs');
  mkdirSync(REPO + '/backups', { recursive: true });
  writeFileSync(REPO + '/backups/desktop-geo-' + VW + 'x' + VH + '.png', Buffer.from(shot.data, 'base64'));
  console.log('screenshot → backups/desktop-geo-' + VW + 'x' + VH + '.png');
}

ws.close(); chrome.kill();
