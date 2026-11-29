// 桌面视觉诊断（只读）：壁纸层、图标资源、Dock、网格几何
//
// 用法：node scripts/diag-desktop-ui.mjs
// 目标：隔离实例 9099

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9362;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = 1043, VH = 787;
const ADMIN = '251800';

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
const { WebSocket } = require('ws');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const adminTok = jwt.sign({ user_id: ADMIN }, SECRET, { expiresIn: '2h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-diag-ui-' + Date.now())}`,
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
await sleep(1800);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(adminTok)}); localStorage.setItem('user', JSON.stringify({user_id:'${ADMIN}',net_name:'Nevino',is_admin:1,role:'user'})); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop')`);
await sleep(2500);

const out = await evalJS(`(function(){
  function cs(sel, props){ var e=document.querySelector(sel); if(!e) return {missing:true}; var s=getComputedStyle(e); var r=e.getBoundingClientRect(); var o={rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}}; props.forEach(function(p){o[p]=s[p];}); return o; }
  var imgs = [].slice.call(document.querySelectorAll('.desktop-slot img, .dock-slot img'));
  var icons = imgs.map(function(im){ var r=im.getBoundingClientRect(); return {src:im.getAttribute('src'), nw:im.naturalWidth, nh:im.naturalHeight, alt:im.alt||'', w:Math.round(r.width), h:Math.round(r.height), complete:im.complete}; });
  var bad = icons.filter(function(i){ return i.nw===0; });
  var dock = document.querySelector('.dock-bar');
  var dockCs = dock ? getComputedStyle(dock) : null;
  var slots = [].slice.call(document.querySelectorAll('.desktop-page:first-child .desktop-slot')).slice(0,12).map(function(s){ var r=s.getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height), label:(s.querySelector('.slot-label,.app-label')||{}).textContent||''}; });
  var grid = document.querySelector('.desktop-grid');
  var gs = grid ? getComputedStyle(grid) : null;
  return {
    wallpaper: { computed: cs('.desktop-static-wallpaper', ['backgroundImage','zIndex','opacity','filter','display','transform']), video: !!document.querySelector('.desktop-video-wallpaper') },
    storeWallpaper: (function(){ try { return window.localStorage.getItem('wallpaper'); } catch(e){ return 'ERR'; } })(),
    desktopBg: cs('.desktop', ['backgroundColor','backgroundImage']),
    iconTotal: icons.length, iconBroken: bad.length, brokenSample: bad.slice(0,6), iconHost: document.querySelectorAll('.desktop-slot').length,
    dock: { exists: !!dock, display: dockCs && dockCs.display, opacity: dockCs && dockCs.opacity, visibility: dockCs && dockCs.visibility, height: dockCs && dockCs.height, bottom: dockCs && dockCs.bottom, transform: dockCs && dockCs.transform, classes: dock ? dock.className : null, slots: document.querySelectorAll('.dock-slot').length },
    grid: { templateColumns: gs && gs.gridTemplateColumns, gap: gs && gs.gap, rows: gs && gs.gridTemplateRows },
    slots: slots,
    pageIndicator: cs('.page-indicator', ['display','bottom','opacity']),
    island: cs('.island', ['width','height','background','backdropFilter','borderRadius','top']),
    fontScale: getComputedStyle(document.documentElement).fontSize,
    theme: document.documentElement.getAttribute('data-theme'),
    glass: document.documentElement.getAttribute('data-glass'),
    noMotion: document.documentElement.getAttribute('data-no-motion')
  };
})()`);
console.log(JSON.stringify(out, null, 2));

ws.close(); chrome.kill();
