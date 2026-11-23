// 已登录的独立浏览器中只读验收：真实内容采样 / CSS 模糊对照 / 路由释放。
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const socket = process.env.CI_UI_CDP;
if (!socket) throw new Error('缺少 CI_UI_CDP');
const out = resolve(process.env.CI_UI_SHOTS || '.screenshots/optics');
mkdirSync(out, { recursive: true });
const ws = new WebSocket(socket);
await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; });
let id = 0;
let session;
const waiting = new Map();
ws.onmessage = event => {
  const message = JSON.parse(event.data);
  if (!waiting.has(message.id)) return;
  const { yes, no } = waiting.get(message.id);
  waiting.delete(message.id);
  message.error ? no(new Error(message.error.message)) : yes(message.result);
};
function send(method, params = {}, attach = true) {
  return new Promise((yes, no) => {
    const key = ++id;
    waiting.set(key, { yes, no });
    ws.send(JSON.stringify({ id: key, method, params, ...(attach && session ? { sessionId: session } : {}) }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text + ' ' + result.exceptionDetails.exception?.description);
  return result.result.value;
}
async function shot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(resolve(out, name), Buffer.from(result.data, 'base64'));
}
async function route(path) {
  await evaluate(`document.getElementById('app').__vue__.$router.push(${JSON.stringify(path)}).catch(function(){}).then(function(){return true;})`);
  for (let n = 0; n < 100; n++) {
    const ready = await evaluate(`!!document.querySelector(${JSON.stringify(path === '/community' ? '.forum-panel .content-list' : '.countdown-body')}) && !document.documentElement.hasAttribute('data-page-moving') && !document.querySelector('.app-shell-skeleton')`);
    if (ready && n >= 3) break;
    await pause(120);
  }
  if (await evaluate(`!!document.querySelector('.lock-screen') || document.documentElement.classList.contains('offline-secure')`)) throw new Error('页面锁屏或断网，不能作为视觉通过证据');
  await pause(320);
}
try {
  const { targetInfos } = await send('Target.getTargets', {}, false);
  const target = targetInfos.find(item => item.type === 'page' && item.url.startsWith('http://127.0.0.1:20001/'));
  if (!target) throw new Error('缺少20001独立浏览器');
  session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false)).sessionId;
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1, mobile: false });
  await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME','light')`);
  await route('/community');
  await evaluate(`(async function(){var vm=document.querySelector('.community-page').__vue__;vm.activeTab='forum';vm.forumView='waterfall';await vm.$nextTick();document.querySelector('.forum-panel .content-list').scrollTop=180;return true;})()`);
  await pause(900);
  const region = await evaluate(`(function(){var el=document.querySelector('.search-box'),r=el.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height),svg:getComputedStyle(el.querySelector('.ci-optical-backdrop')).backdropFilter};})()`);
  if (!region.svg.includes('url(')) throw new Error('本浏览器没有启用SVG背景光学，不能冒称折射通过');
  await shot('optical-real-background.png');
  await evaluate(`(function(){var style=document.createElement('style');style.id='ci-optics-audit-only';style.textContent='#app .ci-optical-backdrop {backdrop-filter:blur(6px)!important;-webkit-backdrop-filter:blur(6px)!important}';document.head.appendChild(style);})()`);
  await pause(200);
  await shot('optical-blur-only.png');
  await evaluate(`document.getElementById('ci-optics-audit-only').remove()`);
  const lifetimes = [];
  for (let n = 0; n < 6; n++) {
    const path = n % 2 ? '/community' : '/countdown';
    await route(path);
    const counts = await evaluate(`({surfaces:document.querySelectorAll('.ci-optical-surface').length,filters:document.querySelectorAll('svg > defs > filter[id^="lg"]').length})`);
    lifetimes.push({ path, ...counts });
    if (counts.filters > counts.surfaces) throw new Error('光学资源数量超出当前控件数，疑似未释放');
  }
  writeFileSync(resolve(out, 'optical-report.json'), JSON.stringify({ region, lifetimes }, null, 2));
  // 仅在同一台验收机内存中复用该会话到正式服务，不打印或落盘认证信息。
  if (process.env.CI_UI_PRODUCTION === '1') {
    const auth = await evaluate(`({token:localStorage.getItem('token'),user:localStorage.getItem('user')})`);
    const target = (await send('Target.createTarget', { url: 'http://127.0.0.1:9001/' }, false)).targetId;
    await send('Target.detachFromTarget', { sessionId: session }, false);
    session = (await send('Target.attachToTarget', { targetId: target, flatten: true }, false)).sessionId;
    await send('Runtime.enable');
    await pause(400);
    await evaluate(`(function(auth){if(auth.token)localStorage.setItem('token',auth.token);if(auth.user)localStorage.setItem('user',auth.user);})(${JSON.stringify(auth)})`);
    await send('Page.reload');
    console.log('production audit tab ready; authentication retained only in browser storage');
  }
  console.log(JSON.stringify({ opticalRegion: region, lifetimes }));
} finally {
  if (session) {
    await evaluate(`(function(){var style=document.getElementById('ci-optics-audit-only');if(style)style.remove();})()`).catch(() => {});
    await send('Target.detachFromTarget', { sessionId: session }, false).catch(() => {});
  }
  ws.close();
}
