// iOS 27 chat 打样验证:导航栏 54/玻璃材质/统一工具栏态 + 侧栏 320/行 44/选中 pill/恒定 tint/分段控件
// 用法: node scripts/ios27-chat-probe.mjs  (需 9001 已跑新构建)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const APP = 'http://127.0.0.1:9001';
const USER = '251801';
const THEME = process.env.THEME || 'dark';
const OUT = join(REPO, '.screenshots', 'ios27-chat');
mkdirSync(OUT, { recursive: true });

const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = '';
for (const line of readEnv()) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
function readEnv() {
  const fs = require('fs');
  return fs.readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/);
}
const token = jwt.sign({ user_id: USER }, SECRET, { expiresIn: '1h' });

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=9356', `--user-data-dir=${join(tmpdir(), 'ci-ios27-profile')}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'
], { stdio: 'ignore' });
const getJSON = async (p) => (await fetch(`http://127.0.0.1:9356${p}`)).json();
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
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: false });
// headless 强制 prefers-reduced-motion(环境坑,见记忆):必须显式覆盖,
// 否则联动 data-no-motion → data-glass=flat,全部模糊被降级,看不到真玻璃
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  try {
    localStorage.setItem('token', ${JSON.stringify(token)});
    var u = JSON.stringify({ user_id: ${USER}, net_name: '探针用户' });
    localStorage.setItem('n', u);
    localStorage.setItem('user', u);
    localStorage.removeItem('app_locked');
    localStorage.setItem('theme', ${JSON.stringify(process.env.THEME || 'dark')});
  } catch(e) {}
` });
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(OUT, n), Buffer.from(s.data, 'base64')); return join(OUT, n); };

await send('Page.navigate', { url: APP + '/chat?cb=' + Date.now() });
await sleep(6000);

// ---- 1. 结构度量(导航栏 / 侧栏 / 分段控件 / 行 / 浮层工具栏) ----
console.log('1 结构:', JSON.stringify(await evalJS(`(function(){
  function css(el, prop){ return el ? getComputedStyle(el)[prop] : null; }
  function num(el, prop){ var v = css(el, prop); return v ? parseFloat(v) : null; }
  var nav = document.querySelector('.app-nav-bar');
  var wrap = document.querySelector('.app-nav-bar-wrapper');
  var sb = document.querySelector('.chat-sidebar');
  var tabs = document.querySelector('.sidebar-tabs');
  var tabActive = document.querySelector('.ios27-segmented-item.is-active');
  var item = document.querySelector('.chat-item');
  var itemActive = document.querySelector('.chat-item.active');
  var icon = document.querySelector('.chat-item-icon');
  var backBtn = document.querySelector('.chat-back-float');
  var titlePill = document.querySelector('.chat-title-float');
  var gearBtn = document.querySelector('.ios27-float-tr');
  var msgs = document.querySelector('.chat-messages');
  var ssearch = document.querySelector('.sidebar-search-field');
  var r = {};
  r.navHeight = nav ? nav.offsetHeight : null;
  r.navBlur = css(wrap, 'backdrop-filter');
  r.navBg = css(wrap, 'background-color');
  r.sidebarWidth = sb ? sb.offsetWidth : null;
  r.sidebarBlur = css(sb, 'backdrop-filter');
  r.sidebarBg = css(sb, 'background-color');
  r.tabsRadius = num(tabs, 'border-top-left-radius');
  r.tabsBg = css(tabs, 'background-color');
  r.tabActiveBg = css(tabActive, 'background-color');
  r.tabActiveWeight = css(tabActive, 'font-weight');
  r.itemHeight = item ? item.offsetHeight : null;
  r.itemRadius = item ? css(item, 'border-top-left-radius') : null;
  r.itemBeforeBlend = itemActive ? getComputedStyle(itemActive, '::before').mixBlendMode : null;
  r.itemBeforeOpacity = itemActive ? getComputedStyle(itemActive, '::before').opacity : null;
  r.itemIconColor = css(icon, 'color');
  r.items = document.querySelectorAll('.chat-item').length;
  /* v3 浮层控件:独立胶囊,无导航栏容器 */
  r.backSize = backBtn ? backBtn.offsetWidth + 'x' + backBtn.offsetHeight : null;
  r.backPos = backBtn ? css(backBtn, 'position') : null;
  r.backTop = backBtn ? num(backBtn, 'top') : null;
  r.backLeft = backBtn ? num(backBtn, 'left') : null;
  r.backRadius = backBtn ? css(backBtn, 'border-top-left-radius') : null;
  r.backBlur = backBtn ? css(backBtn, 'backdrop-filter') : null;
  r.backBorder = backBtn ? css(backBtn, 'border-top-color') : null;
  r.titlePillH = titlePill ? titlePill.offsetHeight : null;
  r.gearSize = gearBtn ? gearBtn.offsetWidth + 'x' + gearBtn.offsetHeight : null;
  r.navbarGone = !document.querySelector('.chat-page .app-nav-bar');
  r.msgPadTop = msgs ? num(msgs, 'padding-top') : null;
  r.searchH = ssearch ? ssearch.offsetHeight : null;
  r.glassAttr = document.documentElement.getAttribute('data-glass');
  return r;
})()`)));

// 探针环境(headless)会被强制 reduced-motion → data-glass=flat。
// 这里摘掉降级标记,让截图展示「动效开启」用户的真实玻璃形态;
// flat 档的观感另由 fully-tinted 强制保证(见 _ios27.scss 降级联动)。
await evalJS(`document.documentElement.removeAttribute('data-glass'); document.documentElement.removeAttribute('data-no-motion'); 1`);
await sleep(400);
await shot(THEME + '-1-chat-top.png');

// ---- 2. 滚动态:消息滚过浮层胶囊(返回钮/标题 pill 不随滚动位移) ----
await evalJS(`(function(){
  var m = document.querySelector('.chat-messages');
  if (m) { m.scrollTop = 300; m.dispatchEvent(new Event('scroll')); }
})()`);
await sleep(800);
await evalJS(`document.documentElement.removeAttribute('data-glass'); document.documentElement.removeAttribute('data-no-motion'); 1`);
console.log('2 滚动态:', JSON.stringify(await evalJS(`(function(){
  var back = document.querySelector('.chat-back-float');
  var m = document.querySelector('.chat-messages');
  return {
    backRectTop: back ? back.getBoundingClientRect().top : null,
    msgScrollTop: m ? m.scrollTop : null,
    msgPadTop: m ? parseFloat(getComputedStyle(m).paddingTop) : null
  };
})()`)));
await shot(THEME + '-2-chat-scrolled.png');
await evalJS(`(function(){ var m = document.querySelector('.chat-messages'); if (m) { m.scrollTop = 0; m.dispatchEvent(new Event('scroll')); } })()`);

// ---- 3. 透明度滑块(fully-tinted 档):浮层胶囊变纯色 chrome ----
await evalJS(`document.documentElement.setAttribute('data-glass-transparency','fully-tinted'); 1`);
await sleep(400);
console.log('3 fully-tinted:', JSON.stringify(await evalJS(`(function(){
  var back = document.querySelector('.chat-back-float');
  return { backBg: back ? getComputedStyle(back).backgroundColor : null, blur: back ? getComputedStyle(back).backdropFilter : null };
})()`)));
await evalJS(`document.documentElement.removeAttribute('data-glass-transparency'); 1`);

ws.close(); chrome.kill();
console.log('截图:', OUT);
