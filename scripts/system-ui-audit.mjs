// 对已登录的独立浏览器页做只读路由验收，不安装/修改应用、不提交业务表单。
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const socketUrl = process.env.CI_UI_CDP;
if (!socketUrl) throw new Error('请通过 CI_UI_CDP 指定 agent-browser 的独立 CDP 会话');
const shotRoot = resolve(process.env.CI_UI_SHOTS || '.screenshots/system-ui');
const out = process.env.CI_UI_SHORT && !/[\\/]short$/.test(shotRoot) ? resolve(shotRoot, 'short') : shotRoot;
mkdirSync(out, { recursive: true });
const ws = new WebSocket(socketUrl);
await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; });
const pending = new Map();
let counter = 0;
let session;
const errors = [];
ws.onmessage = message => {
  const item = JSON.parse(message.data);
  if (item.id && pending.has(item.id)) {
    const { yes, no, timer } = pending.get(item.id);
    clearTimeout(timer);
    pending.delete(item.id);
    item.error ? no(new Error(item.error.message)) : yes(item.result);
  } else if (item.method === 'Runtime.exceptionThrown') {
    errors.push(item.params.exceptionDetails.exception?.description || item.params.exceptionDetails.text);
  } else if (item.method === 'Runtime.consoleAPICalled') {
    const text = item.params.args.map(arg => arg.value || arg.description || '').join(' ');
    if (text.includes('[Vue warn]') && !text.includes('Unknown custom element')) errors.push(text.slice(0, 900));
  }
};
function send(method, params = {}, attached = true) {
  return new Promise((yes, no) => {
    const id = ++counter;
    const timer = setTimeout(() => { pending.delete(id); no(new Error('CDP timeout: ' + method)); }, 15000);
    pending.set(id, { yes, no, timer });
    ws.send(JSON.stringify({ id, method, params, ...(attached && session ? { sessionId: session } : {}) }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
const auditOrigin = process.env.CI_UI_ORIGIN || 'http://127.0.0.1:20001';
const cases = [
  ['/', '.desktop'], ['/chat', '.chat-page'], ['/settings', '.settings-page'],
  ['/admin', '.admin-page'], ['/integration', '.integration-page'],
  ['/calendar', '.calendar-page'], ['/timetable', '.timetable-page'], ['/countdown', '.countdown-page'], ['/calculator', '.calc-page'],
  ['/resource', '.resource-page'], ['/cloud', '.cloud-drive'], ['/cloud-lite', '.cloud-lite'],
  ['/cloud-picker', '.cloud-file-picker'], ['/cloud-upload', '.cloud-upload-page'], ['/guest-upload', '.guest-upload-page'],
  ['/community', '.community-page'], ['/profile/251800', '.profile-page'], ['/wallet', '.wallet-page'],
  ['/market', '.market-page'], ['/music', '.music-page'], ['/weather', '.weather-page'],
  ['/announcements', '.announcements-page'], ['/browser', '.browser-page'], ['/cluss', '.cluss-page'],
  ['/chess', '.app-shell'], ['/gomoku', '.app-shell'], ['/weiqi', '.app-shell'],
  ['/stock', '.app-shell'], ['/pet', '.app-shell'], ['/shiguang', '.app-shell'],
  ['/dev/runtime', '.dev-runtime'], ['/dev/perf', '.dev-perf']
].filter(([path]) => (!process.env.CI_UI_ROUTES || process.env.CI_UI_ROUTES.split(',').includes(path)) && !(auditOrigin === 'http://127.0.0.1:9001' && path === '/dev/perf'));
const report = [];
try {
  const { targetInfos } = await send('Target.getTargets', {}, false);
  const target = targetInfos.find(info => info.type === 'page' && info.url.startsWith(auditOrigin + '/'));
  if (!target) throw new Error('找不到独立验收页：' + auditOrigin);
  session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false)).sessionId;
  await send('Runtime.enable');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  const profiles = process.env.CI_UI_SHORT ? [['light', 960, 360], ['dark', 960, 360]] : process.env.CI_UI_FAST ? [['light', 960, 600]] : [['light', 960, 600], ['dark', 960, 600], ['light', 375, 812]];
  for (const [theme, width, height] of profiles) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await evaluate("document.getElementById('app').__vue__.$children[0].$store.commit('settings/SET_THEME'," + JSON.stringify(theme) + "); true");
    for (const [path, selector] of cases) {
      const beforeErrors = errors.length;
      try {
        await evaluate("(async function(){var app=document.getElementById('app').__vue__.$children[0]; await app.$router.push(" + JSON.stringify(path) + ").catch(function(){}); return true;})()");
        let ready;
        for (let n = 0; n < 100; n++) {
          ready = await evaluate("!!(document.querySelector(" + JSON.stringify(selector) + ") && !document.getElementById('app-loading') && !document.querySelector('.app-shell-skeleton,.market-loading,.weather-page > .loading-state,.admin-page .loading-container,.music-page .list-loading,.profile-skeleton,.profile-post-skeletons') && !document.documentElement.hasAttribute('data-page-moving'))");
          if (ready && n >= 3) break;
          await pause(140);
        }
        await pause(150);
        // 等首屏可见图像解码，不能用空封面 / 加载骨架代替视觉验收；慢网有明确上限。
        for (let imageWait = 0; imageWait < 30; imageWait++) {
          const pendingImages = await evaluate("Array.prototype.filter.call(document.querySelectorAll('.error-boundary-wrap img'),function(img){var r=img.getBoundingClientRect();return r.width>0&&r.height>0&&r.top<innerHeight&&r.bottom>0&&!img.complete;}).length");
          if (!pendingImages) break;
          await pause(180);
        }
        if (!await evaluate("!!localStorage.getItem('token')")) throw new Error('验收会话过期，需要重新登录后重测');
        if (await evaluate("!!document.querySelector('.lock-screen') || document.documentElement.classList.contains('offline-secure')")) throw new Error('验收页处于锁屏或断网遮罩，请恢复网络并通过正常界面解锁后重测');
        const result = await evaluate(`(function(){
          var app=document.getElementById('app').__vue__.$children[0], host=document.querySelector('.error-boundary-wrap'), first=host&&host.firstElementChild;
          var visible=function(el){var r=el.getBoundingClientRect(),s=getComputedStyle(el);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';};
          var wide=Array.prototype.filter.call(host.querySelectorAll('*'),function(el){
            if(!visible(el)||el.closest('.ci-pet,.ci-pet-overlay,.desktop-drag-ghost'))return false;
            var r=el.getBoundingClientRect();if(r.right<=innerWidth+2&&r.left>=-2)return false;
            var parent=el.parentElement;while(parent&&parent!==host){var s=getComputedStyle(parent);if(/auto|scroll|hidden/.test(s.overflowX))return false;parent=parent.parentElement;}
            return true;
          }).slice(0,8).map(function(el){var r=el.getBoundingClientRect();return {tag:el.tagName,cls:String(el.className).slice(0,90),left:Math.round(r.left),right:Math.round(r.right)};});
          var pill=host.querySelector('.anb-title-pill,.chat-title-float'), chromeOverlap=[];
          if(pill&&visible(pill)){var t=pill.getBoundingClientRect();chromeOverlap=Array.prototype.filter.call(host.querySelectorAll('.anb-back,.anb-actions-float button,.chat-back-float,.sidebar-toggle,.chat-tools-float button'),function(e){if(!visible(e))return false;var r=e.getBoundingClientRect();return Math.min(r.right,t.right)-Math.max(r.left,t.left)>1&&Math.min(r.bottom,t.bottom)-Math.max(r.top,t.top)>1;}).map(function(e){return e.getAttribute('aria-label')||e.title||e.innerText;});}
          return {route:app.$route.path,root:first&&first.className,systemSurface:host.classList.contains('ci-system-app'),opticalSurfaces:host.querySelectorAll('.ci-optical-surface').length,title:Array.prototype.map.call(host.querySelectorAll('h1,h2'),function(e){return e.textContent.trim().slice(0,55);}).slice(0,5),pageWidth:document.documentElement.scrollWidth,wide:wide,chromeOverlap:chromeOverlap,error:!!host.querySelector('.error-boundary,.app-shell-error-icon'),island:!!document.querySelector('.island-wrapper'),text:host.innerText.slice(0,110)};
        })()`);
        const name = path.slice(1).replaceAll('/', '-') || 'desktop';
        const file = `${theme}-${width}-${name}.png`;
        const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        writeFileSync(resolve(out, file), Buffer.from(shot.data, 'base64'));
        const row = { path, theme, width, height, ready, selector, file, ...result, errors: errors.slice(beforeErrors) };
        report.push(row);
        console.log(JSON.stringify({ path, theme, width, root: row.root, actual: row.route, wide: row.wide, error: row.error, exceptions: row.errors.length }));
      } catch (error) {
        report.push({ path, theme, width, error: String(error) });
        console.log(JSON.stringify({ path, theme, width, error: String(error) }));
      }
    }
  }
  writeFileSync(resolve(out, process.env.CI_UI_REPORT || 'report.json'), JSON.stringify(report, null, 2));
} finally {
  if (session) await send('Target.detachFromTarget', { sessionId: session }, false).catch(() => {});
  ws.close();
}
