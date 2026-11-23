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
  report.push({file,...metrics});writeFileSync(resolve(out,'media-information-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report.at(-1)));
}
let musicSaved=false;
async function restoreMusic(){
  if(!musicSaved)return;
  await evaluate(`(function(){var a=document.getElementById('app').__vue__,s=a.$store,m=window.__ciMusicAudit;if(!m)return;Object.keys(m).forEach(function(k){s.commit('music/'+k,m[k]);});delete window.__ciMusicAudit;return true;})()`);musicSaved=false;
}
async function disposeFixture(){await evaluate(`(function(){var f=window.__ciViewFixture;if(f){f.$destroy();if(f.$el&&f.$el.parentNode)f.$el.parentNode.removeChild(f.$el);delete window.__ciViewFixture;}return true;})()`);}
async function fixture(component, props, data){
  await disposeFixture();
  await evaluate(`import(${JSON.stringify(component)}).then(function(module){var a=document.getElementById('app').__vue__,Vue=a.$options._base;var C=Object.assign({},module.default);if(${JSON.stringify(component)}.indexOf('Banned.vue')!==-1){C.beforeMount=[];C.mounted=[];C.beforeDestroy=[];C.data=function(){return ${JSON.stringify(data||{})};};}var vm=new Vue({store:a.$store,render:function(h){return h(C,{props:${JSON.stringify(props||{})},on:{close:function(){vm.$destroy();if(vm.$el.parentNode)vm.$el.parentNode.removeChild(vm.$el);delete window.__ciViewFixture;}}});}});vm.$mount();vm.$el.setAttribute('data-ci-view-fixture','true');vm.$el.style.position='fixed';vm.$el.style.top='0';vm.$el.style.left='0';vm.$el.style.width='100%';vm.$el.style.height='100%';vm.$el.style.zIndex='1001';document.getElementById('app').appendChild(vm.$el);window.__ciViewFixture=vm;return true;})`);
  await pause(500);
}
try {
 const origin=process.env.CI_UI_ORIGIN||'http://127.0.0.1:20001';
 const {targetInfos}=await send('Target.getTargets',{},false);const target=targetInfos.find(t=>t.type==='page'&&t.url.startsWith(origin+'/'));if(!target)throw new Error('找不到验收页');
 session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},false)).sessionId;
 oldTheme=await evaluate(`document.getElementById('app').__vue__.$store.state.settings.theme`);
 const profiles=process.env.CI_UI_MEDIUM?[['light',960,450]]:process.env.CI_UI_QUICK?[['light',960,600]]:[['light',960,600],['dark',960,600],['light',375,812],['light',960,450],['light',960,360],['dark',960,360]];
 for(const [theme,width,height] of profiles){
   const prefix=`${theme}-${width}x${height}`;
   await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
   await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(theme)});true`);
   await route('/music','.music-page');
   await wait(`document.getElementById('app').__vue__.$store.state.music.songs.length>0`);
   await evaluate(`(function(){var s=document.getElementById('app').__vue__.$store,m=s.state.music;if(m.isPlaying)throw new Error('不可覆盖正在播放的音频');window.__ciMusicAudit={SET_CURRENT_SONG:m.currentSong,SET_PLAY_QUEUE:m.playQueue,SET_DURATION:m.duration,SET_SHOW_PLAYER:m.showPlayer,SET_LYRICS:m.lyrics};var song=m.songs.filter(function(x){return x.coverUrl;})[0]||m.songs[0];s.commit('music/SET_CURRENT_SONG',song);s.commit('music/SET_PLAY_QUEUE',m.songs.slice(0,10));s.commit('music/SET_DURATION',210);s.commit('music/SET_SHOW_PLAYER',false);return true;})()`);musicSaved=true;
   await wait(`!!document.querySelector('[aria-label=\"打开正在播放\"]')`);
   await pause(450);
   await click('[aria-label=\"打开正在播放\"]');
   await pause(600);
   if(!await evaluate(`document.querySelector('.player-page').contains(document.activeElement)`))throw new Error('播放器打开后焦点未进入');
   await shot(prefix+'-music-player-paused-fixture','.player-page');
   for(let t=0;t<24;t++){await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});if(!await evaluate(`document.querySelector('.player-page').contains(document.activeElement)`))throw new Error('Tab逃入底层曲库');}
   const titleRestored=await evaluate(`(function(){var p=document.querySelector('.player-left');p.scrollTop=0;var r=document.querySelector('.song-meta-title').getBoundingClientRect(),q=p.getBoundingClientRect();return r.top>=q.top-1&&r.bottom<=q.bottom+1;})()`);
   if(!titleRestored)throw new Error('播放信息滚回顶部后曲名仍裁切');
   const artwork=await evaluate(`(function(){var e=document.querySelector('.album-art-box'),r=e.getBoundingClientRect(),c=document.querySelector('.player-content').getBoundingClientRect();return {square:Math.abs(r.width-r.height)<1,inside:r.top>=c.top-1&&r.bottom<=c.bottom+1};})()`);
   if(width>700&&(!artwork.square||!artwork.inside))throw new Error('横屏封面被裁切');
   await click('.player-view-btn[data-panel="lyrics"]');
   await shot(prefix+'-music-lyrics-paused-fixture','.player-right');
   await click('.player-reader-close');
   await click('.player-view-btn[data-panel="queue"]');
   await shot(prefix+'-music-queue-paused-fixture','.player-right');
   await click('.player-reader-close');
   await click('.player-sleep-btn');
   await shot(prefix+'-music-sleep-fixture','.sleep-menu');
   await click('.player-sleep-btn');
   await click('[aria-label=\"收起播放器\"]');
   await pause(260);
   if(!await evaluate(`document.activeElement===document.querySelector('[aria-label=\"打开正在播放\"]')`))throw new Error('收起播放器未恢复新建的迷你入口焦点');
   await restoreMusic();
   if(origin.indexOf(':20001')!==-1){
     await route('/','.desktop');
     await fixture('/src/components/DesktopFolderExpanded.vue',{folder:{id:'__ui_only__',name:'学习',apps:['calendar','chat','music']},editing:false});
     await shot(prefix+'-folder-view-fixture','.folder-expanded-card');
     await click('.folder-close-btn');
     await route('/announcements','.announcements-page');
     await fixture('/src/views/Banned.vue',{}, {banInfo:{ban_reason:'测试夹具：账号使用情况需要管理员核实',ban_expires_at:'2026-11-23T08:00:00+08:00'},remainingTime:'1 天',checking:false,entered:true,countdownTimer:null});
     await shot(prefix+'-banned-template-fixture','.banned-page');
     await disposeFixture();
   }
 }
} finally {
 if(session){
  await restoreMusic().catch(()=>{});await disposeFixture().catch(()=>{});
  if(oldTheme)await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(oldTheme)});true`).catch(()=>{});
  await send('Target.detachFromTarget',{sessionId:session},false).catch(()=>{});
 } ws.close();
}
if(report.some(row=>!row.within||row.overflowX||row.clippedControls||row.escapedGlassLayers||row.error))process.exitCode=1;
