// 应用打开/关闭转场探针（真实浏览器）
//
// 验三件事：
//   1. 点图标到路由切换的耗时（不能因为恢复动画而变慢 —— 动画是后置播放）
//   2. 转场动画真的在播（WAAPI animation 挂在页面根元素上）
//   3. 打开/返回窗口内的长任务（>50ms）数量与总时长（真机流畅性红线）
//
// 用法：node scripts/probe-app-open-transition.mjs
// 目标：隔离实例 9099

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9099';
const CDP_PORT = 9363;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const VW = 1043, VH = 787;
const USER = process.argv[2] || '251804';
const SHOTS = join(REPO, '.screenshots', 'ipados-audit', 'transition');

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
  `--user-data-dir=${join(tmpdir(), 'ci-transition-' + Date.now())}`,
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
async function waitFor(expr, t = 20000, iv = 60) { const d = Date.now() + t; while (Date.now() < d) { try { if (await evalJS(expr)) return true; } catch {} await sleep(iv); } return false; }
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(join(SHOTS, name + '.png'), Buffer.from(r.data, 'base64'));
}

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.navigate', { url: APP + '/' });
await sleep(1800);
await evalJS(`localStorage.setItem('token', ${JSON.stringify(tok)}); localStorage.setItem('user', JSON.stringify({user_id:'${USER}',net_name:'探针',is_admin:0,role:'user'})); true`);
await send('Page.navigate', { url: APP + '/' });
await waitFor(`!!document.querySelector('.desktop') && !!document.querySelector('.dock-bar')`, 30000);
await sleep(2500);

// 长任务观察器（SPA 不刷新，注入一次即可）
await evalJS(`(function(){
  window.__lt = [];
  try {
    new PerformanceObserver(function(list){
      list.getEntries().forEach(function(e){ window.__lt.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) }); });
    }).observe({ entryTypes: ['longtask'] });
  } catch(e) { window.__ltErr = String(e); }
  window.__resetLt = function(){ window.__lt = []; };
  return true;
})()`);

console.log('\n=== 0. 预热（先把 settings chunk 拉进模块缓存）===');
// 不预热的话第一次点开测到的是「chunk 冷加载 585ms」而不是交互延迟。
// 预取命中后的真实交互延迟才是这个探针要守的指标。
await evalJS(`(function(){ var vm=document.querySelector('#app').__vue__; if(vm&&vm.$router) vm.$router.push('/settings').catch(function(){}); return true; })()`);
await sleep(1600);
await evalJS(`(function(){ var vm=document.querySelector('#app').__vue__; if(vm&&vm.$router) vm.$router.push('/').catch(function(){}); return true; })()`);
await sleep(1800);
await evalJS(`window.__resetLt(); true`);
const warm = await evalJS(`(function(){ var vm=document.querySelector('#app').__vue__; return vm && vm.$route ? vm.$route.path : ''; })()`);
ok(warm === '/', '预热完成并回到桌面（' + warm + '）');

console.log('\n=== 1. 打开应用（点击 Dock 图标）===');
const dockClick = await evalJS(`(function(){
  var slots = document.querySelectorAll('.dock-slot');
  if (!slots.length) return null;
  // 优先设置：最轻的应用，测的是转场本身而不是首屏接口
  for (var i=0;i<slots.length;i++){
    var img = slots[i].querySelector('img');
    if (img && /设置|settings/i.test(img.alt||'')) { slots[i].click(); return img.alt; }
  }
  slots[0].click();
  return (slots[0].querySelector('img')||{}).alt || 'first';
})()`);
ok(!!dockClick, '点击 Dock 图标（' + dockClick + '）');

// 导航耗时：点下 → 路由 path 变为非桌面
const navMs = await evalJS(`(function(){
  return new Promise(function(resolve){
    var t0 = performance.now();
    var app = document.querySelector('#app');
    var vm = app && app.__vue__;
    var start = vm && vm.$route ? vm.$route.path : location.pathname;
    var timer = setInterval(function(){
      var cur = vm && vm.$route ? vm.$route.path : location.pathname;
      if (cur !== start) { clearInterval(timer); resolve(Math.round(performance.now() - t0)); }
    }, 8);
    setTimeout(function(){ clearInterval(timer); resolve(-1); }, 6000);
  });
})()`);
console.log('  导航耗时 = ' + navMs + 'ms');
ok(navMs >= 0 && navMs < 400, '点击到路由切换 < 400ms（实际 ' + navMs + 'ms）');

// 动画是否真的挂着（在 120ms 内采样，转场仍在进行）
await sleep(60);
// 动画要等 out-in 的 leave 结束、新页挂载后才开始 → 轮询到 transform-origin 落位
const animState = await evalJS(`(function(){
  return new Promise(function(resolve){
    var t0 = performance.now();
    var timer = setInterval(function(){
      var kids = document.querySelectorAll('#app > *');
      for (var i = 0; i < kids.length; i++) {
        var el = kids[i];
        if (el.style && el.style.transformOrigin) {
          var anims = document.getAnimations ? document.getAnimations() : [];
          var zoom = anims.filter(function(a){
            try { var kf = a.effect && a.effect.getKeyframes ? a.effect.getKeyframes() : []; return kf.some(function(k){ return (k.transform||'').indexOf('scale') === 0; }); } catch(e){ return false; }
          });
          clearInterval(timer);
          resolve({ found: true, origin: el.style.transformOrigin, cls: String(el.className), zoom: zoom.length, ms: Math.round(performance.now()-t0) });
          return;
        }
      }
      if (performance.now() - t0 > 1200) { clearInterval(timer); resolve({ found: false }); }
    }, 16);
  });
})()`);
console.log('  animations =', JSON.stringify(animState));
ok(animState.zoom >= 1, '页面根元素上有缩放转场动画在播');
ok(!!animState.origin, 'transform-origin 已按图标位置写入（' + (animState.origin || '') + '）');

const ltOpen = await evalJS(`(function(){ var l = window.__lt || []; return { n: l.length, total: l.reduce(function(a,b){return a+b.dur;},0), max: l.reduce(function(a,b){return Math.max(a,b.dur);},0), list: l.slice(0,6) }; })()`);
console.log('  打开窗口长任务 =', JSON.stringify(ltOpen));
ok(ltOpen.n <= 3, '打开窗口长任务 ≤ 3 个（实际 ' + ltOpen.n + '）');
shot('open-mid');
await sleep(1200);
await shot('app-settled');

console.log('\n=== 2. 返回桌面（history.back）===');
await evalJS(`window.__resetLt(); true`);
const backMs = await evalJS(`(function(){
  return new Promise(function(resolve){
    var t0 = performance.now();
    history.back();
    var timer = setInterval(function(){
      if (document.querySelector('.desktop')) { clearInterval(timer); resolve(Math.round(performance.now() - t0)); }
    }, 8);
    setTimeout(function(){ clearInterval(timer); resolve(-1); }, 6000);
  });
})()`);
console.log('  返回耗时 = ' + backMs + 'ms');
ok(backMs >= 0 && backMs < 500, '返回桌面 < 500ms（实际 ' + backMs + 'ms）');
await sleep(80);
const backAnim = await evalJS(`(function(){
  var wrap = document.querySelector('#app > .error-boundary-wrap');
  var anims = document.getAnimations ? document.getAnimations() : [];
  var zoom = anims.filter(function(a){ try { var kf=a.effect.getKeyframes(); return kf.some(function(k){ return (k.transform||'').indexOf('scale')===0; }); } catch(e){ return false; } });
  return { total: anims.length, zoom: zoom.length, origin: wrap ? wrap.style.transformOrigin : '' };
})()`);
console.log('  返回 animations =', JSON.stringify(backAnim));
ok(backAnim.zoom >= 1, '返回时桌面同样有缩放转场');
ok(!!backAnim.origin, '返回时 transform-origin 已落位（' + (backAnim.origin || '') + '）');
const ltBack = await evalJS(`(function(){ var l = window.__lt || []; return { n: l.length, total: l.reduce(function(a,b){return a+b.dur;},0), max: l.reduce(function(a,b){return Math.max(a,b.dur);},0), list: l.slice(0,6) }; })()`);
console.log('  返回窗口长任务 =', JSON.stringify(ltBack));
ok(ltBack.n <= 3, '返回窗口长任务 ≤ 3 个（实际 ' + ltBack.n + '）');
await sleep(900);
await shot('back-settled');

console.log('\n=== 2b. 返回桌面不应有逐图标弹入 ===');
const stagger = await evalJS(`(function(){
  var slot = document.querySelector('.desktop-slot');
  return {
    enterClass: !!document.querySelector('.desktop-enter'),
    slotAnim: slot ? getComputedStyle(slot).animationName : null,
    hasStaggerVar: slot ? !!slot.style.getPropertyValue('--stagger') : false
  };
})()`);
console.log('  返回后 =', JSON.stringify(stagger));
ok(!stagger.enterClass, '返回桌面不再挂 desktop-enter（只有本次会话首次进桌面才淡入）');
ok(stagger.slotAnim === 'none' || !stagger.slotAnim, '图标槽位无入场动画（' + stagger.slotAnim + '）');
ok(!stagger.hasStaggerVar, '不再下发 --stagger 延时变量');

console.log('\n=== 3. 状态栏 ===');
const sb = await evalJS(`(function(){
  var el = document.querySelector('.desktop-status-bar');
  if (!el) return { missing: true };
  var s = getComputedStyle(el);
  var r = el.getBoundingClientRect();
  var time = el.querySelector('.status-time');
  return { w: Math.round(r.width), h: Math.round(r.height), pe: s.pointerEvents, text: time ? time.textContent : '', font: time ? getComputedStyle(time).fontSize : '', hasWifi: !!el.querySelector('.fa-wifi'), hasBattery: !!el.querySelector('.fa-battery-full,.fa-battery-three-quarters,.fa-battery-half,.fa-battery-quarter,.fa-bolt') };
})()`);
console.log('  状态栏 =', JSON.stringify(sb));
ok(!sb.missing, '状态栏已渲染');
ok(sb.pe === 'none', '状态栏不吃手势（pointer-events: none）');
ok(/^\d{2}:\d{2}$/.test(sb.text), '时间格式 HH:MM（' + sb.text + '）');
ok(sb.hasWifi, 'Wi-Fi 状态存在');

console.log('\n=== 4. 壁纸兜底（静态层永在）===');
const wp = await evalJS(`(function(){
  var st = document.querySelector('.desktop-static-wallpaper');
  var vd = document.querySelector('.desktop-video-wallpaper');
  return { static: !!st, staticBg: st ? getComputedStyle(st).backgroundImage.slice(0, 60) : '', video: !!vd, videoOpacity: vd ? getComputedStyle(vd).opacity : null };
})()`);
console.log('  壁纸 =', JSON.stringify(wp));
ok(wp.static, '静态壁纸层始终存在（视频失败也不会黑屏）');

console.log('\n=== 5. 滚动条基线 ===');
const sbCss = await evalJS(`(function(){
  var d = document.createElement('div');
  d.style.overflow = 'scroll';
  d.style.height = '40px';
  document.body.appendChild(d);
  var w = d.offsetWidth - d.clientWidth;
  document.body.removeChild(d);
  return w;
})()`);
console.log('  滚动条占位 = ' + sbCss + 'px');
ok(sbCss <= 8, '滚动条压到 ≤ 8px（实际 ' + sbCss + 'px）');

console.log('\n----------------------------------------');
console.log('结果：' + pass + ' 通过 / ' + fail + ' 失败');
ws.close(); chrome.kill();
process.exit(fail ? 1 : 0);
