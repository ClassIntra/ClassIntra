// 单独渲染真实桌面和岛组件的隔离视觉夹具；无登录令牌、无业务写入、无需绕过认证。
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
let originalTheme;
let policy;
const origin=process.env.CI_UI_ORIGIN||'http://127.0.0.1:20001';
async function setup(){
 await evaluate(`(function(){var assets=${JSON.stringify({js:process.env.CI_UI_DESKTOP_JS,css:process.env.CI_UI_DESKTOP_CSS})};if(assets.js){var l=document.createElement('link');l.rel='stylesheet';l.href=assets.css;l.setAttribute('data-ci-fixture-css','true');document.head.appendChild(l);return import(assets.js).then(function(d){return [d,{default:document.getElementById('app').__vue__.$refs.superIsland.constructor.options},{default:d.default.components.DesktopFolderTile},{default:d.default.components.DesktopFolderExpanded}];});}return Promise.all([import('/src/views/Desktop.vue'),import('/src/components/SuperIsland.vue'),import('/src/components/DesktopFolderTile.vue'),import('/src/components/DesktopFolderExpanded.vue')]);})().then(function(modules){
 var a=document.getElementById('app').__vue__,Vue=a.$options._base,Store=a.$store.constructor,Router=a.$router.constructor;
 function safe(m){var o=Object.assign({},m);delete o._Ctor;delete o.parent;delete o._parentVnode;o.created=[];o.mounted=[];o.beforeDestroy=[];if(o.mixins)o.mixins=o.mixins.map(safe);return o;}
 function clone(m){var o=Object.assign({},m);o.state=JSON.parse(JSON.stringify(typeof m.state==='function'?m.state():m.state||{}));o.modules={};Object.keys(m.modules||{}).forEach(function(k){o.modules[k]=clone(m.modules[k]);});return o;}
 var store=new Store(clone(a.$store._modules.root._rawModule));
 store.state.auth.user=null;store.state.settings.wallpaper='default';store.state.settings.showIconLabels=true;
 store.state.desktop.layout={rows:4,pages:[{id:'fixture',slots:[{type:'app',name:'weather'},{type:'folder',id:'study'},{type:'folder',id:'empty'},{type:'app',name:'settings'},{type:'app',name:'calculator'},{type:'app',name:'community'},{type:'app',name:'calendar'},{type:'app',name:'chat'},{type:'app',name:'music'}]}],dock:['chat','music','resource','settings'],pinnedApps:[],widgets:{},folders:{study:{id:'study',name:'学习',apps:['calendar','chat','music','weather','settings','resource']},empty:{id:'empty',name:'文件夹',apps:[]}}};
 store._uiCalls=[];store.dispatch=function(type,payload){store._uiCalls.push({type:type,payload:payload});return Promise.resolve(0);};
 var router=new Router({mode:'abstract',routes:[{path:'/',component:{render:function(h){return h('div');}}}]});router.push('/');
 var Island=safe(modules[1].default);Island.mounted=function(){this.installGestureMotionPolicy();};Island.beforeDestroy=function(){this.cleanupGestureTimers();};Island.data=function(){return Object.assign(modules[1].default.data.call(this),{browserEnabled:true,broadcastText:'保持安静',latestBroadcast:null});};
 var Desktop=safe(modules[0].default);Desktop.data=function(){return Object.assign(modules[0].default.data.call(this),{entered:true});};
 var vm=new Vue({store:store,router:router,data:function(){return{show:true};},render:function(h){return h('div',{attrs:{id:'ci-finish-fixture'},style:{position:'fixed',top:'0',right:'0',bottom:'0',left:'0',zIndex:'12000'}},[h(Desktop,{ref:'desktop'}),this.show&&!this.$store.state.desktop.settingsPanelOpen?h(Island,{ref:'island'}):null]);}});vm.$mount();document.getElementById('app').appendChild(vm.$el);window.__ciFinishFixture=vm;return true;})`);
 await wait(`!!document.querySelector('#ci-finish-fixture .island')`);await pause(600);
}
async function capture(name){
 await pause(420);
 await wait(`!document.querySelector('.global-toast')&&!document.getElementById('app-loading')`);
 const metrics=await evaluate(`(function(){var root=document.getElementById('ci-finish-fixture'),island=root.querySelector('.island'),r=island.getBoundingClientRect(),t=root.querySelector('.compact-text')||root.querySelector('.notif-body');var q=t&&t.getBoundingClientRect();var icons=Array.from(root.querySelectorAll('.action-symbol')).map(function(e){var r=e.getBoundingClientRect();return {w:r.width,h:r.height,stroke:getComputedStyle(e).strokeWidth};});return {black:getComputedStyle(island).backgroundColor,rect:[r.x,r.y,r.width,r.height],within:r.left>=-1&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,textCenterError:q?Math.abs((q.left+q.right-r.left-r.right)/2):null,icons:icons,folderGlyph:!!root.querySelector('.folder-tile-empty-mark'),horizontalOverflow:document.documentElement.scrollWidth>innerWidth,escapedGlass:Array.from(root.querySelectorAll('.ci-optical-surface')).filter(function(e){var b=e.querySelector('.ci-optical-backdrop');if(!b)return false;var q=e.getBoundingClientRect(),s=b.getBoundingClientRect();return q.width&&q.height&&(s.left<q.left-1||s.right>q.right+1||s.top<q.top-1||s.bottom>q.bottom+1);}).length};})()`);
 const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,name+'.png'),Buffer.from(image.data,'base64'));report.push({name,...metrics});console.log(JSON.stringify(report.at(-1)));writeFileSync(resolve(out,'finish-report.json'),JSON.stringify(report,null,2));
}
const checks=[];
async function shot(name,selector,kind){
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});await pause(420);await wait(`!document.getElementById('app-loading')&&!document.querySelector('.global-toast')`);
 const m=await evaluate(`(function(){var root=document.getElementById('ci-finish-fixture'),e=root.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('缺少目标面板');var r=e.getBoundingClientRect();var metrics={width:innerWidth,height:innerHeight,inside:r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1,rect:[r.x,r.y,r.width,r.height],emptyCells:root.querySelectorAll('.folder-tile-app--empty,.folder-empty-slot,.folder-empty-preview').length};var texts=${JSON.stringify(kind)}==='split'?Array.from(e.querySelectorAll('.split-text')):[e.querySelector('.compact-text,.music-compact-title-text,.iw-scroll-wrap')].filter(Boolean);metrics.texts=texts.map(function(t){var q=document.createRange();q.selectNodeContents(t);var b=q.getBoundingClientRect(),parent=t.classList.contains('split-text')?t.closest('.split-half').getBoundingClientRect():r;var w=t.getBoundingClientRect();return {text:t.textContent.slice(0,40),clipped:b.width>w.width+1,dx:(b.left+b.right-parent.left-parent.right)/2,dy:(b.top+b.bottom-parent.top-parent.bottom)/2,windowDx:(w.left+w.right-parent.left-parent.right)/2};});metrics.focusInside=e.contains(document.activeElement);return metrics;})()`);
 const i=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,name+'.png'),Buffer.from(i.data,'base64'));checks.push({name,kind,...m});writeFileSync(resolve(out,'capsule-settings-report.json'),JSON.stringify(checks,null,2));console.log(JSON.stringify(checks.at(-1)));
 if(m.emptyCells||!m.inside)throw new Error('面板越界或空格子残留');
 if(kind==='weather'&&m.texts.some(t=>Math.abs(t.windowDx)>1||Math.abs(t.dy)>1.5))throw new Error('天气滚动窗口没有居中');
 if(['compact','music','split'].includes(kind)&&m.texts.some(t=>!t.clipped&&(Math.abs(t.dx)>1||Math.abs(t.dy)>1.5)))throw new Error('真实文字双轴偏离中心');
}
async function esc(){await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await pause(280);}
try{
 const {targetInfos}=await send('Target.getTargets',{},false);const t=targetInfos.find(t=>t.type==='page'&&t.url.startsWith(origin+'/'));if(!t)throw new Error('找不到页');session=(await send('Target.attachToTarget',{targetId:t.targetId,flatten:true},false)).sessionId;
 await wait(`!!document.getElementById('app').__vue__&&!document.getElementById('app-loading')`);
 originalTheme=await evaluate(`document.getElementById('app').__vue__.$store.state.settings.theme`);
 await setup();
 const profiles=process.env.CI_UI_QUICK?[['light',960,600]]:[['light',960,600],['dark',960,600],['light',375,812],['light',960,360],['dark',960,360]];
 for(const [theme,width,height]of profiles){
  const p=theme+'-'+width+'x'+height;
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(theme)});window.__ciFinishFixture.$store.state.settings.theme=${JSON.stringify(theme)};true`);
  for(const text of ['保持安静','ClassIntra','Hello, ClassIntra']){
   await evaluate(`var f=window.__ciFinishFixture,i=f.$refs.island;f.$store.state.music.isPlaying=false;f.$store.state.music.currentSong=null;f.$store.state.island.activities=[];i.broadcastText=${JSON.stringify(text)};i.islandMode='compact';true`);
   await shot(p+'-compact-'+(text==='保持安静'?'cn':text==='ClassIntra'?'brand':'en'),'.island','compact');
  }
  for(const playing of [true,false]){
   await evaluate(`var f=window.__ciFinishFixture;f.$store.state.music.currentSong={id:'fixture',title:'晴天',artist:'视觉夹具',coverUrl:''};f.$store.state.music.isPlaying=${playing};f.$refs.island.islandMode='music-compact';true`);
   await shot(p+'-music-'+(playing?'playing':'paused'),'.island','music');
  }
  await evaluate(`var f=window.__ciFinishFixture;f.$store.state.music.isPlaying=false;f.$store.state.island.activities=[{icon:'fa-solid fa-calendar',compactText:'日程'},{icon:'fa-solid fa-bell',compactText:'提醒'}];f.$refs.island.islandMode='split';true`);
  await shot(p+'-split','.island','split');
  for(const known of [true,false]){
   await evaluate(`var f=window.__ciFinishFixture;f.$store.state.island.activities=[];f.$refs.island.currentWeatherAlert={headline:'天气预警',description:'请注意出行安全',eventType:{name:${JSON.stringify(known?'暴雨':'其他')}}};f.$refs.island.islandMode='weather-compact';true`);
   await shot(p+'-weather-'+(known?'icon':'fallback'),'.island','weather');
   await evaluate(`window.__ciFinishFixture.$refs.island.islandMode='compact';true`);await pause(250);
  }
  await evaluate(`var f=window.__ciFinishFixture;f.$store.state.music.currentSong=null;f.$store.state.island.activities=[];f.$refs.island.islandMode='compact';f.$refs.island.broadcastText='保持安静';true`);
  await shot(p+'-folder-previews','.desktop','desktop');
  await click('#ci-finish-fixture [aria-label="打开文件夹文件夹"]');
  await shot(p+'-empty-folder','.folder-expanded-card','folder');
  await click('#ci-finish-fixture .folder-close-btn');
  await evaluate(`window.__ciFinishFixture.$store.commit('desktop/SET_SETTINGS_PANEL',true);true`);
  await wait(`!!document.querySelector('#ci-finish-fixture .desktop-settings-panel')`);
  await shot(p+'-desktop-settings','.desktop-settings-panel','settings');
  await evaluate(`document.querySelector('#ci-finish-fixture .settings-action-btn--danger').scrollIntoView({block:'nearest'});true`);
  await shot(p+'-desktop-settings-bottom','.desktop-settings-panel','settings');
  const reachable=await evaluate(`(function(){var b=document.querySelector('#ci-finish-fixture .settings-action-btn--danger'),r=b.getBoundingClientRect(),e=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return e===b||b.contains(e);})()`);if(!reachable)throw new Error('设置页底部操作不可达');
  await click('#ci-finish-fixture [aria-label="添加小组件"]');
  await wait(`!!document.querySelector('#ci-finish-fixture .widget-picker')`);
  await shot(p+'-widget-picker','.widget-picker','picker');
  await esc();
  if(await evaluate(`!!document.querySelector('#ci-finish-fixture .widget-picker')||!document.querySelector('#ci-finish-fixture .desktop-settings-panel')`))throw new Error('Escape应只关闭选择器');
  await esc();
  if(await evaluate(`!!document.querySelector('#ci-finish-fixture .desktop-settings-panel')`))throw new Error('第二次Escape没有退出桌面设置');
 }
}finally{if(session){if(originalTheme)await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(originalTheme)});true`).catch(()=>{});await evaluate(`var f=window.__ciFinishFixture;if(f){f.$destroy();if(f.$el.parentNode)f.$el.parentNode.removeChild(f.$el);delete window.__ciFinishFixture;}true`).catch(()=>{});await send('Target.detachFromTarget',{sessionId:session},false).catch(()=>{});}ws.close();}
