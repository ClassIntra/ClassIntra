// iOS 27 一致性验证器 v2:库官方渲染 vs 本工程实现
// 判定 = 逐组件 clip 截图逐像素 diff(跳过 2px 外圈 AA)+ 计算样式逐属性对照
import { spawn } from 'node:child_process';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9001';
const USER = '251801';
const OUT = join(REPO, '.screenshots', 'ios27-chat');
mkdirSync(OUT, { recursive: true });
const LIB = join(REPO, 'client', 'src', 'styles', 'ios27-lib').split('\\').join('/');

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = '';
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const token = jwt.sign({ user_id: USER }, SECRET, { expiresIn: '1h' });

// 官方规范 DOM(与库 TSX 渲染输出一致;harness/injection 共用)
const CHEVRON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M10 3 5 8l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const MAGNIFIER = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="5" stroke="currentColor" stroke-width="1.5"/><line x1="10.8" y1="10.8" x2="14" y2="14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';

function refBody(sizes, boxes) {
  // 每个官方组件绝对定位到"我的实现"bbox 上,透明底 → backdrop 完全一致
  const cell = (key, box, inner) => `
  <div class="cell" data-cell="${key}" style="position:absolute;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px">
    ${inner}
  </div>`;
  return `
  ${cell('btn', boxes.back, `<button class="ios27-btn ios27-liquid-glass-sm" style="width:${boxes.back.width}px;height:${boxes.back.height}px">${CHEVRON}</button>`)}
  ${cell('segmented', boxes.segmented, `<div class="ios27-segmented" role="tablist" style="width:100%;height:100%;display:flex">
      <button class="ios27-segmented-item text-subheadline is-active" role="tab" aria-selected="true">公共</button>
      <button class="ios27-segmented-item text-subheadline" role="tab">私聊</button>
      <button class="ios27-segmented-item text-subheadline" role="tab">群组</button>
    </div>`)}
  ${cell('search', boxes.search, `<div role="search" class="ios27-searchbar" style="width:100%">
      <div class="ios27-searchbar-field" style="width:100%">
        <span class="ios27-searchbar-icon">${MAGNIFIER}</span>
        <input type="search" class="ios27-searchbar-input text-body" placeholder="搜索" />
      </div>
    </div>`)}
  <div class="ios27-liquid-glass-me" style="position:absolute;left:${boxes.pill.x + boxes.pill.width / 2}px;top:${boxes.pill.y}px;transform:translateX(-50%);width:${boxes.pill.width}px;height:${boxes.pill.height}px;display:flex;align-items:center;padding:0 18px;color:var(--label-primary);white-space:nowrap"><span style="font-size:17px;font-weight:600;color:var(--label-primary)">公共聊天室</span></div>
  `;
}

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=9367', `--user-data-dir=${join(tmpdir(), 'ci-conf2')}`,
  '--no-first-run', '--window-size=1043,787', 'about:blank'
], { stdio: 'ignore' });
const getJSON = async (p) => (await fetch(`http://127.0.0.1:9367${p}`)).json();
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
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
async function shotClip(clip) {
  const r = await send('Page.captureScreenshot', { format: 'png', clip: { x: Math.round(clip.x), y: Math.round(clip.y), width: Math.round(clip.width), height: Math.round(clip.height), scale: 1 } });
  if (!r || !r.data) throw new Error('capture failed: ' + JSON.stringify(r).slice(0, 200));
  return Buffer.from(r.data, 'base64');
}

// ---- 1. 真实 chat 页:测量 + 注入官方 DOM ----
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  try {
    localStorage.setItem('token', ${JSON.stringify(token)});
    var u = JSON.stringify({ user_id: ${USER}, net_name: '巡检' });
    localStorage.setItem('n', u); localStorage.setItem('user', u);
    localStorage.setItem('theme', 'dark'); localStorage.removeItem('app_locked');
  } catch(e) {}
` });
await send('Page.navigate', { url: APP + '/chat?cb=' + Date.now() });
await sleep(6000);
await evalJS(`document.documentElement.removeAttribute('data-glass'); document.documentElement.removeAttribute('data-no-motion'); 1`);
await sleep(300);

const sizes = JSON.parse(await evalJS(`JSON.stringify((function(){
  function r(sel){ var el = document.querySelector(sel); if (!el) return {w:80,h:44}; var b = el.getBoundingClientRect(); return {w: Math.max(1, Math.round(b.width)), h: Math.max(1, Math.round(b.height))}; }
  return { back: r('.chat-back-float'), segmented: r('.sidebar-tabs'), search: r('.sidebar-search .ios27-searchbar-field'), pill: r('.chat-title-float') };
})())`));
console.log('1 我的组件几何:', JSON.stringify(sizes));

const boxes = JSON.parse(await evalJS(`JSON.stringify((function(){
  // x/y/w/h 保留原始浮点:注入按同相位定位,避免亚像素栅格化差异(取整仅用于 clip)
  function g(sel){ var el = document.querySelector(sel); if (!el) return {x:0,y:0,width:80,height:44}; var b = el.getBoundingClientRect(); return {x: b.left, y: b.top, width: Math.max(1, b.width), height: Math.max(1, b.height)}; }
  return { back: g('.chat-back-float'), segmented: g('.sidebar-tabs'), search: g('.sidebar-search .ios27-searchbar-field'), pill: g('.chat-title-float') };
})())`));
console.log('2 我的 bbox:', JSON.stringify(boxes));

// 注入官方 DOM 到同坐标(透明底 → backdrop 与我的实现完全一致)
const injectResult = await evalJS(`(function(){
  var oldEl = document.getElementById('conformance-ref');
  if (oldEl) oldEl.remove();
  var d = document.createElement('div');
  d.id = 'conformance-ref';
  d.setAttribute('style', 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:99999;pointer-events:none');
  d.innerHTML = ${JSON.stringify(refBody(sizes, boxes))};
  document.body.appendChild(d);
  return JSON.stringify({ cells: d.querySelectorAll('.cell').length });
})()`);
console.log('3 注入官方 DOM:', injectResult);

const PAIRS = [
  ['btn', '.chat-back-float', '.ios27-btn.ios27-liquid-glass-sm'],
  ['segmented', '.sidebar-tabs', '.ios27-segmented'],
  ['search', '.sidebar-search .ios27-searchbar-field', '.ios27-searchbar-field'],
  ['pill', '.chat-title-float', '.ios27-liquid-glass-me']
];
const PROPS = ['background-color', 'backdrop-filter', 'border-top-color', 'border-top-width', 'border-radius', 'color', 'font-size', 'font-weight', 'line-height', 'padding-top', 'padding-left', 'height', 'box-shadow', 'letter-spacing'];

const results = {};
for (const [name, mineSel, refSel] of PAIRS) {
  const bbox = boxes[name === 'btn' ? 'back' : name];
  // 两遍:先截我的实现(参考隐藏),再截参考(我的隐藏)—— 同坐标同 backdrop。
  // 冻结 JS 执行与 CSS 动画:半透明玻璃透出的是实时内容,两遍间隔里若内容
  // 变化(新消息/桌宠/计时),backdrop 就变了 —— 冻结后才是纯样式对比。
  await send('Emulation.setScriptExecutionDisabled', { value: true });
  await evalJS(`(function(){
    var st = document.createElement('style');
    st.id = 'conf-freeze';
    st.textContent = '*,*::before,*::after{animation-play-state:paused!important;transition:none!important;caret-color:transparent!important}';
    document.head.appendChild(st);
    document.getElementById('conformance-ref').style.visibility = 'hidden';
  })()`);
  await sleep(120);
  const minePng = await shotClip(bbox);
  await evalJS(`document.getElementById('conformance-ref').style.visibility = 'visible';
    var m = document.querySelector('${mineSel}');
    if (m) m.style.visibility = 'hidden'; 1`);
  await sleep(120);
  const refPng = await shotClip(bbox);
  await send('Emulation.setScriptExecutionDisabled', { value: false });
  await evalJS(`(function(){
    var st = document.getElementById('conf-freeze');
    if (st) st.remove();
    var m = document.querySelector('${mineSel}');
    if (m) m.style.visibility = '';
  })()`);
  await evalJS(`var m = document.querySelector('${mineSel}');
    if (m) m.style.visibility = ''; 1`);
  const diff = JSON.parse(await evalJS(`new Promise(function(res){
    var a = new Image(), b = new Image();
    var done = 0;
    a.onload = b.onload = function(){ done++; if (done === 2) run(); };
    a.onerror = b.onerror = function(){ res(JSON.stringify({err: 'img-load'})); };
    a.src = 'data:image/png;base64,${minePng.toString('base64')}';
    b.src = 'data:image/png;base64,${refPng.toString('base64')}';
    function run(){
      var W = ${bbox.width}, H = ${bbox.height};
      var c = document.createElement('canvas'); c.width = W; c.height = H;
      var x = c.getContext('2d');
      x.drawImage(a, 0, 0, a.width, a.height, 0, 0, W, H);
      var A = x.getImageData(0, 0, W, H).data;
      x.clearRect(0, 0, W, H);
      x.drawImage(b, 0, 0, b.width, b.height, 0, 0, W, H);
      var B = x.getImageData(0, 0, W, H).data;
      var n = 0, first = null;
      for (var y = 2; y < H - 2; y++) {
        for (var xx = 2; xx < W - 2; xx++) {
          var i = (y * W + xx) * 4;
          if (Math.abs(A[i]-B[i]) > 8 || Math.abs(A[i+1]-B[i+1]) > 8 || Math.abs(A[i+2]-B[i+2]) > 8) {
            n++;
            if (!first) first = {x: xx, y: y};
          }
        }
      }
      res(JSON.stringify({w: W, h: H, mismatch: n, first: first, total: W * H}));
    }
  })`));
  results[name] = diff;
  writeFileSync(join(OUT, 'conf-' + name + '-mine.png'), Buffer.from(minePng, 'base64'));
  writeFileSync(join(OUT, 'conf-' + name + '-ref.png'), Buffer.from(refPng, 'base64'));
  const cs = JSON.parse(await evalJS(`JSON.stringify((function(){
    function dump(el){ var c = getComputedStyle(el); var o = {}; var P = ${JSON.stringify(PROPS)}; for (var i = 0; i < P.length; i++) o[P[i]] = c[P[i]]; return o; }
    var mine = document.querySelector('${mineSel}');
    var ref = document.querySelector('#conformance-ref ${refSel}');
    return { mine: dump(mine), ref: dump(ref) };
  })())`));
  results[name]._computed = cs;
}
console.log('一致性判定:', JSON.stringify(results, null, 1));
writeFileSync(join(OUT, 'conformance-report.json'), JSON.stringify(results, null, 1));
ws.close(); chrome.kill();
process.exit(0);
