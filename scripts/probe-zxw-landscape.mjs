// /zxw 强制横屏探针（CDP + 真实 Chromium）
//
// 目标：http://127.0.0.1:9001（classintra-server）
// 用法：node scripts/probe-zxw-landscape.mjs
//
// 验证对象：
//   1. 负载页 classintra.html 在竖屏窗口里整页旋转 90°，且「强制横屏」开关可关可开
//   2. 旋转后真实触摸事件全部能命中：齿轮、数字键盘、图案点；上滑解锁 = 物理右滑；
//      键盘弹出时页面仍保持旋转，坐标换算不变
//   3. /zxw/frame 在竖屏窗口里把应用放进旋转 iframe，应用内部按横屏尺寸排版；
//      键盘弹出时保持横屏，只沿视觉横轴平移；触摸滚动穿过旋转 iframe 仍然落在正确的轴上
//   4. /zxw/frame 在横屏窗口里直接 location.replace 进入应用，不再套 iframe
//
// 背景：智学网 WebView 的宿主 Activity 是 screenOrientation=behind，网页无法
// 自己锁横屏；这里用「页面内旋转」模拟横屏，主站必须用 iframe 才能让自身
// 的媒体查询 / window.innerWidth 按横屏生效。

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9001';
const CDP_PORT = 9351;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const require = createRequire(REPO + '/server/node_modules/');
const { WebSocket } = require('ws');

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  ✅ ' + label); }
  else { fail++; console.log('  ❌ ' + label + (extra !== undefined ? '  →  ' + JSON.stringify(extra) : '')); }
}
function section(s) { console.log('\n=== ' + s + ' ==='); }

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-zxw-landscape-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--mute-audio', '--window-size=600,1024', 'about:blank'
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
async function waitFor(expr, timeoutMs = 20000, interval = 250) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { if (await evalJS(expr)) return true; } catch (e) {}
    await sleep(interval);
  }
  return false;
}
async function metrics(w, h, sw, sh) {
  const p = { width: w, height: h, deviceScaleFactor: 1, mobile: true };
  if (sw !== undefined && sh !== undefined) { p.screenWidth = sw; p.screenHeight = sh; }
  await send('Emulation.setDeviceMetricsOverride', p);
}
async function goto(url) {
  await send('Page.navigate', { url });
  await sleep(800);
}
async function center(sel) {
  return await evalJS(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;var r=e.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),w:Math.round(r.width),h:Math.round(r.height)}})()`);
}
async function tap(sel) {
  const p = await center(sel);
  if (!p) return null;
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
  await sleep(50);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(250);
  return p;
}
async function touchDrag(points, { end = true } = {}) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: points[0].x, y: points[0].y, id: 1 }] });
  for (let i = 1; i < points.length; i++) {
    await sleep(45);
    await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: points[i].x, y: points[i].y, id: 1 }] });
  }
  await sleep(80);
  if (end) await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });

  section('1. 负载页竖屏旋转');
  await metrics(600, 1024);
  await goto(APP + '/zxw/classintra.html');
  ok(await waitFor('typeof window.toggleLand === "function"'), 'toggleLand 已导出到 window');
  ok(await evalJS('document.documentElement.classList.contains("land")'), '默认开启强制横屏（html.land）');
  ok(await evalJS('window.innerWidth === 600 && window.innerHeight === 1024'), '宿主窗口是竖屏 600×1024');
  const bodyBox = await evalJS('(function(){var s=getComputedStyle(document.body);return {w:parseFloat(s.width),h:parseFloat(s.height),t:s.transform}})()');
  ok(bodyBox && Math.round(bodyBox.w) === 1024 && Math.round(bodyBox.h) === 600, 'body 排版为横屏 1024×600', bodyBox);
  ok(bodyBox && bodyBox.t !== 'none' && bodyBox.t !== '', 'body 已应用旋转 transform', bodyBox && bodyBox.t);

  await evalJS('window.toggleLand()');
  ok(!(await evalJS('document.documentElement.classList.contains("land")')), '关闭后 html.land 移除');
  ok(await evalJS('getComputedStyle(document.body).transform === "none"'), '关闭后 body 不再旋转');
  await evalJS('window.toggleLand()');
  ok(await evalJS('document.documentElement.classList.contains("land")'), '再次开启恢复旋转');

  section('1b. 键盘弹出时不翻回竖屏');
  await metrics(600, 624);
  await sleep(300);
  ok(!(await evalJS('document.documentElement.classList.contains("kb")')), '不再切 .kb 摆正');
  ok(await evalJS('getComputedStyle(document.body).transform !== "none"'), '窗口变矮后仍然保持旋转（横屏）');
  const bodyShrunk = await evalJS('(function(){var s=getComputedStyle(document.body);return {w:Math.round(parseFloat(s.width)),h:Math.round(parseFloat(s.height))}})()');
  ok(bodyShrunk && bodyShrunk.h === 600, '内容高度仍是 600（横屏高度不变）', bodyShrunk);
  await metrics(600, 1024);
  await sleep(300);
  ok(await evalJS('getComputedStyle(document.body).transform !== "none"'), '键盘收起后仍是旋转态');

  section('1c. 旋转后触摸命中与手势方向');
  const gear = await tap('.dock-btn');
  ok(!!gear, '取到设置按钮的物理位置', gear);
  ok(await evalJS('document.getElementById("ov").classList.contains("show")'), '点齿轮能打开设置面板（旋转后命中测试正确）');
  await evalJS('closeSettings()');
  await sleep(250);

  /* PIN：直接写 localStorage 切到密码模式，避免走「验证原密码」流程 */
  await evalJS("localStorage.setItem('cn_launch',JSON.stringify({mode:'pin',url:location.origin,path:'/',theme:'dark',land:1}));localStorage.setItem('cn_pin','246813')");
  await send('Page.reload');
  await waitFor('!document.getElementById("pinView").classList.contains("hidden")');
  const k2 = await tap('#pinP .pv-k[data-k="2"]');
  const k4 = await tap('#pinP .pv-k[data-k="4"]');
  ok(!!k2 && !!k4, '取到数字键位置', { k2, k4 });
  const pinOn = await evalJS('document.querySelectorAll("#pinD .pv-dot.on").length');
  ok(pinOn === 2, '点按数字键 2、4 后点亮两个圆点', pinOn);

  /* 图案：存一个 0→1→2→5→8 的图案，按视觉位置滑一遍，必须点亮同一组点 */
  await evalJS("localStorage.setItem('cn_launch',JSON.stringify({mode:'pattern',url:location.origin,path:'/',theme:'dark',land:1}));localStorage.setItem('cn_pattern',JSON.stringify([0,1,2,5,8]))");
  await send('Page.reload');
  await waitFor('!document.getElementById("patView").classList.contains("hidden")');
  const patPts = [];
  for (const i of [0, 1, 2, 5, 8]) patPts.push(await center('#patG .ptv-dot[data-i="' + i + '"]'));
  ok(patPts.every(Boolean), '取到 5 个图案点的物理位置', patPts);
  await touchDrag(patPts, { end: false });
  const patIdx = await evalJS('(function(){var a=[];document.querySelectorAll("#patG .ptv-dot").forEach(function(d,i){if(d.classList.contains("on"))a.push(i)});return a})()');
  ok(JSON.stringify(patIdx.slice().sort((a, b) => a - b)) === JSON.stringify([0, 1, 2, 5, 8]), '视觉上沿 0→1→2→5→8 滑动，点亮的正是这 5 个点', patIdx);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  ok(await waitFor('location.pathname.indexOf("/zxw/frame") === 0', 6000), '图案正确后跳转 /zxw/frame', await evalJS('location.pathname + location.search'));

  /* 上滑解锁：视觉上的「上」是物理右滑 */
  await goto(APP + '/zxw/classintra.html');
  await evalJS("localStorage.setItem('cn_launch',JSON.stringify({mode:'slide',url:location.origin,path:'/',theme:'dark',land:1}))");
  await send('Page.reload');
  await waitFor('document.getElementById("slideView") && !document.getElementById("slideView").classList.contains("hidden")');
  const ring = await center('#swRing');
  ok(!!ring, '取到上滑圆环的物理位置', ring);
  await touchDrag([{ x: ring.x, y: ring.y }, { x: ring.x + 60, y: ring.y }, { x: ring.x + 130, y: ring.y }]);
  ok(await waitFor('location.pathname.indexOf("/zxw/frame") === 0', 6000), '物理右滑（视觉上滑）能解锁并进入 /zxw/frame', await evalJS('location.pathname + location.search'));

  /* 窗口被键盘压矮后仍然旋转，手势坐标不能被“摆正”逻辑带偏 */
  section('1d. 窗口变矮（键盘弹出）时的图案坐标');
  await goto(APP + '/zxw/classintra.html');
  await evalJS("localStorage.setItem('cn_launch',JSON.stringify({mode:'pattern',url:location.origin,path:'/',theme:'dark',land:1}))");
  await send('Page.reload');
  await waitFor('!document.getElementById("patView").classList.contains("hidden")');
  await metrics(600, 624);
  await sleep(450);
  ok(await evalJS('getComputedStyle(document.body).transform !== "none"'), '缩窗口后仍然保持旋转');
  const kbPts = [];
  for (const i of [0, 4, 8, 7, 6]) kbPts.push(await center('#patG .ptv-dot[data-i="' + i + '"]'));
  await touchDrag(kbPts, { end: false });
  const kbIdx = await evalJS('(function(){var a=[];document.querySelectorAll("#patG .ptv-dot").forEach(function(d,i){if(d.classList.contains("on"))a.push(i)});return a})()');
  ok(JSON.stringify(kbIdx.slice().sort((a, b) => a - b)) === JSON.stringify([0, 4, 6, 7, 8]), '窗口变矮时点亮的点仍然正确', kbIdx);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(900);
  await metrics(600, 1024);
  await sleep(300);

  section('1f. 键盘把窗口压到比宽还窄时仍保持横屏');
  await goto(APP + '/zxw/classintra.html');
  await evalJS("localStorage.setItem('cn_launch',JSON.stringify({mode:'slide',url:location.origin,path:'/',theme:'dark',land:1}))");
  await send('Page.reload');
  await waitFor('document.getElementById("slideView") && !document.getElementById("slideView").classList.contains("hidden")');
  /* 关键：只改视口高度，屏幕尺寸仍保持竖屏 600×1024（真实键盘不会改 screen） */
  await metrics(600, 500, 600, 1024);
  await sleep(400);
  ok(await evalJS('document.documentElement.classList.contains("rot")'), '屏幕仍竖屏时 rot 不被撤销');
  ok(await evalJS('getComputedStyle(document.body).transform !== "none"'), '窗口压到 600×500 仍然保持旋转');
  await metrics(600, 1024, 600, 1024);
  await sleep(250);

  section('1e. 宿主顶栏桥（模拟 AppCommonInterface）');
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: 'window.__barCalls=[];window.AppCommonInterface={setToolbarVisibility:function(v){window.__barCalls.push(v)}};'
  });
  await evalJS("localStorage.setItem('cn_launch',JSON.stringify({mode:'slide',url:location.origin,path:'/',theme:'dark',land:1,bar:0}))");
  await send('Page.reload');
  await waitFor('window.__barCalls && window.__barCalls.length > 0 && !!document.getElementById("cfgBar")');
  await sleep(200);
  ok(await evalJS('document.getElementById("cfgBar").classList.contains("on")'), 'bar=0 时开关显示为「隐藏顶栏」');
  ok(JSON.stringify(await evalJS('window.__barCalls')) === '[0]', '初始化按 bar=0 调 setToolbarVisibility(0)', await evalJS('window.__barCalls'));
  await evalJS('toggleBar()');
  ok(JSON.stringify(await evalJS('window.__barCalls')) === '[0,1]', '关掉开关时调 setToolbarVisibility(1) 恢复顶栏', await evalJS('window.__barCalls'));
  ok(!(await evalJS('document.getElementById("cfgBar").classList.contains("on")')), '关掉后开关状态同步');
  const barVal = await evalJS('(function(){var S=JSON.parse(localStorage.getItem("cn_launch"));return S.bar})()');
  ok(barVal === 1, '顶栏开关写入 cn_launch', barVal);

  section('2. /zxw/frame 竖屏容器');
  await goto(APP + '/zxw/frame?to=%2F');
  ok(await waitFor('document.getElementById("app") && document.getElementById("app").contentWindow && document.getElementById("app").contentWindow.document.readyState === "complete"', 25000), 'iframe 内应用加载完成');
  const outer = await evalJS('(function(){return {w:window.innerWidth,h:window.innerHeight,t:document.getElementById("app").style.transform}})()');
  ok(outer.w === 600 && outer.h === 1024, '容器窗口仍是竖屏 600×1024', outer);
  ok(String(outer.t).indexOf('rotate(90deg)') !== -1, 'iframe 应用了 rotate(90deg)', outer.t);
  const inner = await evalJS('(function(){var w=document.getElementById("app").contentWindow;return {w:w.innerWidth,h:w.innerHeight,land:w.matchMedia("(orientation: landscape)").matches}})()');
  ok(inner && inner.w === 1024 && inner.h === 600, 'iframe 内部视口是横屏 1024×600', inner);
  ok(inner && inner.land === true, 'iframe 内部 orientation 媒体查询判定为 landscape', inner);
  ok(await evalJS('!!document.getElementById("direct")'), '竖屏直进兜底链接存在');

  section('2b. 键盘弹出时保持横屏');
  /* 先记录应用里最靠右的输入框，聚焦后模拟键盘把窗口压矮 */
  await evalJS('(function(){try{var d=document.getElementById("app").contentDocument;if(d&&d.activeElement&&d.activeElement.blur)d.activeElement.blur()}catch(e){}})()');
  await metrics(600, 624);
  await sleep(450);
  ok(await evalJS('document.getElementById("app").style.transform.indexOf("rotate(90deg)") !== -1'), '只缩窗口、没在输入时不翻转');
  await metrics(600, 1024);
  await sleep(350);

  const inputs = await evalJS(`(function(){
    var d=document.getElementById("app").contentDocument;
    if(!d)return null;
    var a=d.querySelectorAll('input:not([type=hidden]):not([disabled]),textarea'),out=[];
    for(var i=0;i<a.length;i++){
      var r=a[i].getBoundingClientRect();
      if(r.width>0&&r.height>0)out.push({i:i,left:Math.round(r.left),right:Math.round(r.right)});
    }
    return out;
  })()`);
  ok(!!inputs && inputs.length > 0, '应用里有可聚焦的输入框', inputs);
  let pick = null;
  if (inputs && inputs.length) {
    pick = inputs.slice().sort((a, b) => b.right - a.right)[0];
    await evalJS(`(function(){var d=document.getElementById("app").contentDocument;var a=d.querySelectorAll('input:not([type=hidden]):not([disabled]),textarea');a[${pick.i}].focus();return true})()`);
  }
  await metrics(600, 624);
  await sleep(500);
  const kbState = await evalJS(`(function(){
    var f=document.getElementById("app");
    var m=/translateX\\(-([0-9.]+)px\\)/.exec(f.style.transform||"");
    var d=f.contentDocument,a=d?d.activeElement:null,r=a?a.getBoundingClientRect():null;
    return {t:f.style.transform,w:f.style.width,h:f.style.height,pan:m?parseFloat(m[1]):0,left:r?Math.round(r.left):null,right:r?Math.round(r.right):null};
  })()`);
  ok(kbState && kbState.t.indexOf('rotate(90deg)') !== -1, '输入时仍然旋转（没有翻成竖屏）', kbState);
  ok(kbState && kbState.w === '1024px' && kbState.h === '600px', '应用仍按 1024×600 横屏排版（不重排）', kbState);
  const innerKb = await evalJS('(function(){var w=document.getElementById("app").contentWindow;return {w:w.innerWidth,h:w.innerHeight,land:w.matchMedia("(orientation: landscape)").matches}})()');
  ok(innerKb && innerKb.w === 1024 && innerKb.h === 600 && innerKb.land === true, 'iframe 内仍是横屏 1024×600', innerKb);
  ok(kbState && kbState.pan >= 0, '内容沿视觉横轴平移（让出键盘）', kbState);
  if (kbState && kbState.right != null) {
    ok(kbState.right <= kbState.pan + 624 + 1, '输入框右边缘落在可视区内', kbState);
    ok(kbState.left >= kbState.pan - 1, '输入框左边缘落在可视区内', kbState);
  }
  await metrics(600, 1024);
  await sleep(450);
  const restored = await evalJS('(function(){var f=document.getElementById("app");var m=/translateX\\(-([0-9.]+)px\\)/.exec(f.style.transform||"");return {t:f.style.transform,pan:m?parseFloat(m[1]):0,vh:window.innerHeight}})()');
  ok(restored && restored.t.indexOf("rotate(90deg)") !== -1 && restored.pan === 0, '键盘收起后恢复无平移的横屏', restored);

  section('2c. 旋转 iframe 内的触摸滚动');
  /* 把 iframe 内容换成一张 3000px 高的测试页：手指在物理屏幕上右滑，
     等于在应用坐标系里上滑，页面应当向下滚动 */
  await evalJS(`(function(){
    var f=document.getElementById("app"),d=f.contentDocument;
    d.open();
    d.write('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div style="height:3000px;background:linear-gradient(#102030,#e8e8e8)">scroll test</div></body></html>');
    d.close();
    return true;
  })()`);
  await sleep(300);
  const sc0 = await evalJS('document.getElementById("app").contentWindow.scrollY');
  await touchDrag([{ x: 120, y: 300 }, { x: 220, y: 300 }, { x: 340, y: 300 }]);
  await sleep(600);
  const sc1 = await evalJS('document.getElementById("app").contentWindow.scrollY');
  ok(sc1 > sc0 + 40, '物理右滑 → iframe 内容纵向滚动（手势轴换算正确）', { before: sc0, after: sc1 });

  section('2d. 键盘把容器压到比宽还窄时仍旋转');
  await goto(APP + '/zxw/frame?to=%2F');
  await waitFor('document.getElementById("app") && document.getElementById("app").contentWindow && document.getElementById("app").contentWindow.document.readyState === "complete"', 25000);
  await metrics(600, 500, 600, 1024);
  await sleep(400);
  const cramped = await evalJS('document.getElementById("app").style.transform');
  ok(String(cramped).indexOf('rotate(90deg)') !== -1, '容器不把 600×500 误判成真横屏', cramped);
  const innerCramped = await evalJS('(function(){var w=document.getElementById("app").contentWindow;return {w:w.innerWidth,h:w.innerHeight}})()');
  ok(innerCramped && innerCramped.w === 1024 && innerCramped.h === 600, '应用仍按 1024×600 横屏排版', innerCramped);
  await metrics(600, 1024, 600, 1024);

  section('3. /zxw/frame 横屏直通');
  await metrics(1024, 600);
  await goto(APP + '/zxw/frame?to=%2F');
  await sleep(1500);
  const loc = await evalJS('location.pathname + location.search');
  ok(loc.indexOf('/zxw/frame') === -1, '横屏时已 replace 离开容器', loc);
  ok(!(await evalJS('!!document.getElementById("direct")')), '横屏时不再渲染容器/兜底链接');
  ok(await evalJS('window.innerWidth === 1024 && window.innerHeight === 600'), '横屏窗口 1024×600');

  console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败');
  process.exitCode = fail ? 1 : 0;
} finally {
  try { ws.close(); } catch (e) {}
  try { chrome.kill(); } catch (e) {}
}
