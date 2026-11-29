// 已登录隔离浏览器的系统细节验收：仅点击本地UI，不发消息/转账/发布/删除。
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const socket = process.env.CI_UI_CDP;
if (!socket) throw new Error('请指定 CI_UI_CDP');
const out = resolve(process.env.CI_UI_SHOTS || '.screenshots/board-ui');
mkdirSync(out, { recursive: true });
const ws = new WebSocket(socket);
await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; });
const pending = new Map();
let id = 0;
let session;
ws.onmessage = event => {
  const item = JSON.parse(event.data);
  if (!pending.has(item.id)) return;
  const { yes, no, timer } = pending.get(item.id);
  clearTimeout(timer); pending.delete(item.id);
  item.error ? no(new Error(item.error.message)) : yes(item.result);
};
function send(method, params = {}, attach = true) {
  return new Promise((yes, no) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); no(new Error('CDP 超时：' + method)); }, 20000);
    pending.set(key, { yes, no, timer });
    ws.send(JSON.stringify({ id: key, method, params, ...(attach && session ? { sessionId: session } : {}) }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function wait(expression) {
  for (let n = 0; n < 130; n++) {
    if (await evaluate(expression)) return;
    await pause(120);
  }
  throw new Error('未就绪：' + expression);
}
async function click(selector) {
  const point = await evaluate(`(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('找不到控件 '+${JSON.stringify(selector)});e.scrollIntoView({block:'nearest',inline:'nearest'});var r=e.getBoundingClientRect();var pts=[[.5,.5],[.2,.2],[.8,.2],[.2,.8],[.8,.8]];for(var p of pts){var x=r.x+r.width*p[0],y=r.y+r.height*p[1],hit=document.elementFromPoint(x,y);if(hit&&(hit===e||e.contains(hit)))return{x:x,y:y};}throw new Error('控件被遮挡 '+${JSON.stringify(selector)});})()`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', {type,...point,...(type==='mouseMoved'?{}:{button:'left',clickCount:1})});
  await pause(220);
}
const report=[];
let oldTheme;
async function route(path, selector) {
  await evaluate(`document.getElementById('app').__vue__.$router.push(${JSON.stringify(path)}).catch(function(){}).then(function(){return true;})`);
  await wait(`!!document.querySelector(${JSON.stringify(selector)})&&!document.getElementById('app-loading')&&!document.documentElement.hasAttribute('data-page-moving')&&!document.querySelector('.app-shell-skeleton')`);
  await pause(350);
  if(await evaluate(`!!document.querySelector('.lock-screen')||document.documentElement.classList.contains('offline-secure')`))throw new Error('锁屏/断网，不能据此验收');
}
async function shot(name, selector) {
  await pause(380);
  const metrics=await evaluate(`(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('验收状态未打开');var r=e.getBoundingClientRect(),s=getComputedStyle(e);var bad=Array.from(e.querySelectorAll('button,input,textarea,[role=slider]')).filter(function(x){var q=x.getBoundingClientRect();return q.width>0&&q.height>0&&q.height>=30&&(q.left<-1||q.right>innerWidth+1);});return {viewport:[innerWidth,innerHeight],rect:[r.x,r.y,r.width,r.height],within:r.x>=-1&&r.right<=innerWidth+1&&r.y>=-1&&r.bottom<=innerHeight+1,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,overflowX:document.documentElement.scrollWidth>innerWidth,escapedGlassLayers:Array.from(e.querySelectorAll('.ci-optical-surface')).concat(e.classList.contains('ci-optical-surface')?[e]:[]).filter(function(host){var q=host.getBoundingClientRect(),layer=host.querySelector('.ci-optical-backdrop');if(!layer||!q.width||!q.height)return false;var z=layer.getBoundingClientRect();return z.left<q.left-1||z.right>q.right+1||z.top<q.top-1||z.bottom>q.bottom+1;}).length,clippedControls:bad.length,error:!!document.querySelector('.error-boundary,.vite-error-overlay'),material:s.backgroundColor,filter:s.backdropFilter,focus:document.activeElement&&document.activeElement.getAttribute('aria-label')};})()`);
  const file=name+'.png'; const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,file),Buffer.from(image.data,'base64'));
  report.push({file,...metrics});writeFileSync(resolve(out,'detail-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report.at(-1)));
}
try {
  const origin=process.env.CI_UI_ORIGIN||'http://127.0.0.1:20001';
  const {targetInfos}=await send('Target.getTargets',{},false);
  const target=targetInfos.find(t=>t.type==='page'&&t.url.startsWith(origin+'/'));
  if(!target)throw new Error('找不到独立验收页');
  session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},false)).sessionId;
  oldTheme=await evaluate(`document.getElementById('app').__vue__.$store.state.settings.theme`);
  const profiles=process.env.CI_UI_QUICK?[['light',960,600]]:[['light',960,600],['dark',960,600],['light',375,812],['light',960,360],['dark',960,360]];
  for(const [theme,width,height] of profiles){
    const prefix=`${theme}-${width}x${height}`;
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(theme)});true`);
    await route('/chat','.chat-page');
    // 选择公共会话；窄屏先打开列表。不填写或发送消息。
    if(await evaluate(`getComputedStyle(document.querySelector('.chat-sidebar')).transform!=='none'&&document.querySelector('.chat-sidebar').getBoundingClientRect().right<10`))await click('.sidebar-toggle');
    await click('.chat-item');
    await pause(500);
    await click('[aria-label="搜索消息"]');
    await send('Input.insertText',{text:'的'});
    await pause(180);
    await shot(prefix+'-chat-search','.chat-search-bar');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await click('.emoji-toggle');
    await shot(prefix+'-chat-emoji','.emoji-picker');
    await click('.emoji-btn');
    if(!await evaluate(`document.activeElement===document.querySelector('.chat-input')&&document.querySelector('.chat-input').value.length>0`))throw new Error('表情选择后输入与焦点未恢复');
    await shot(prefix+'-chat-composer-active','.composer-field');
    await evaluate(`document.querySelector('.chat-page').__vue__.inputText='';true`);
    await click('.plus-toggle');
    await shot(prefix+'-chat-plus','.plus-menu');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await route('/weather','.weather-page');
    await wait(`!document.querySelector('.weather-page .loading-state')`);
    await shot(prefix+'-weather','.weather-page');
    await route('/announcements','.announcements-page');
    await wait(`!document.querySelector('.ann-loading')`);
    await shot(prefix+'-announcements','.announcements-page');
    await route('/','.desktop');
    await wait(`!!document.querySelector('.island')`);
    await click('.island');
    await wait(`!!document.querySelector('.island .action-grid')`);
    await shot(prefix+'-island-actions','.island');
    await click('.island .action-btn:nth-child(2)');
    await wait(`!!document.querySelector('.browser-toolbar')`);
    await shot(prefix+'-system-browser','.browser-toolbar');
    if(await evaluate(`!!document.querySelector('.island .browser-input')`))throw new Error('不应在岛内输入网址');
  }
} finally {
  if(session){
    if(oldTheme)await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(oldTheme)});true`).catch(()=>{});
    await send('Target.detachFromTarget',{sessionId:session},false).catch(()=>{});
  }
  ws.close();
}
if(report.some(row=>!row.within||row.overflowX||row.clippedControls||row.escapedGlassLayers||row.error))process.exitCode=1;
