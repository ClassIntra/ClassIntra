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
 var router=new Router({mode:'abstract',routes:[{path:'/',component:{render:function(h){return h('div');}}}]});router.push('/');
 var Island=safe(modules[1].default);Island.mounted=function(){this.installGestureMotionPolicy();};Island.beforeDestroy=function(){this.cleanupGestureTimers();};Island.data=function(){return Object.assign(modules[1].default.data.call(this),{browserEnabled:true,broadcastText:'保持安静',latestBroadcast:null});};
 var Desktop=safe(modules[0].default);Desktop.data=function(){return Object.assign(modules[0].default.data.call(this),{entered:true});};
 var vm=new Vue({store:store,router:router,data:function(){return{show:true};},render:function(h){return h('div',{attrs:{id:'ci-finish-fixture'},style:{position:'fixed',top:'0',right:'0',bottom:'0',left:'0',zIndex:'12000'}},[h(Desktop,{ref:'desktop'}),this.show?h(Island,{ref:'island'}):null]);}});vm.$mount();document.getElementById('app').appendChild(vm.$el);window.__ciFinishFixture=vm;return true;})`);
 await wait(`!!document.querySelector('#ci-finish-fixture .island')`);await pause(600);
}
async function capture(name){
 await pause(420);
 await wait(`!document.querySelector('.global-toast')&&!document.getElementById('app-loading')`);
 const metrics=await evaluate(`(function(){var root=document.getElementById('ci-finish-fixture'),island=root.querySelector('.island'),r=island.getBoundingClientRect(),t=root.querySelector('.compact-text')||root.querySelector('.notif-body');var q=t&&t.getBoundingClientRect();var icons=Array.from(root.querySelectorAll('.action-symbol')).map(function(e){var r=e.getBoundingClientRect();return {w:r.width,h:r.height,stroke:getComputedStyle(e).strokeWidth};});return {black:getComputedStyle(island).backgroundColor,rect:[r.x,r.y,r.width,r.height],within:r.left>=-1&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,textCenterError:q?Math.abs((q.left+q.right-r.left-r.right)/2):null,icons:icons,folderGlyph:!!root.querySelector('.folder-tile-empty-mark'),horizontalOverflow:document.documentElement.scrollWidth>innerWidth,escapedGlass:Array.from(root.querySelectorAll('.ci-optical-surface')).filter(function(e){var b=e.querySelector('.ci-optical-backdrop');if(!b)return false;var q=e.getBoundingClientRect(),s=b.getBoundingClientRect();return q.width&&q.height&&(s.left<q.left-1||s.right>q.right+1||s.top<q.top-1||s.bottom>q.bottom+1);}).length};})()`);
 const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,name+'.png'),Buffer.from(image.data,'base64'));report.push({name,...metrics});console.log(JSON.stringify(report.at(-1)));writeFileSync(resolve(out,'finish-report.json'),JSON.stringify(report,null,2));
}
try{
 const {targetInfos}=await send('Target.getTargets',{},false);const t=targetInfos.find(t=>t.type==='page'&&t.url.startsWith(origin+'/'));if(!t)throw new Error('没有本地夹具页');session=(await send('Target.attachToTarget',{targetId:t.targetId,flatten:true},false)).sessionId;
 originalTheme=await evaluate(`document.getElementById('app').__vue__.$store.state.settings.theme`);
 policy=await evaluate(`({motion:document.documentElement.getAttribute('data-no-motion'),perf:document.documentElement.getAttribute('data-perf'),reduced:matchMedia('(prefers-reduced-motion: reduce)').matches})`);
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await evaluate(`document.documentElement.removeAttribute('data-no-motion');document.documentElement.setAttribute('data-perf','high');true`);
 await wait(`!document.getElementById('app-loading')&&!document.querySelector('.lock-screen')`);
 await pause(1200);
 await setup();
 // 逐帧记录黑色岛由胶囊到菜单的真实变形；不更改实际广播或用户设置。
 await send('Emulation.setDeviceMetricsOverride',{width:960,height:600,deviceScaleFactor:1,mobile:false});
 const frames=[];
 await evaluate(`window.__ciFinishFixture.$refs.island.islandMode='actions';true`);
 await wait(`!document.querySelector('.global-toast')&&!document.getElementById('app-loading')`);
 for(const delay of [0,60,90,210]){
   await pause(delay);
   const m=await evaluate(`(function(){var e=document.querySelector('#ci-finish-fixture .island'),r=e.getBoundingClientRect();return {w:r.width,h:r.height,running:e.getAnimations().filter(function(a){return a.playState==='running';}).length,mode:window.__ciFinishFixture.$refs.island.islandMode};})()`);
   const i=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const file='island-transition-'+frames.length+'.png';writeFileSync(resolve(out,file),Buffer.from(i.data,'base64'));frames.push({file,...m});
 }
 if(frames.at(-1).running||Math.abs(frames.at(-1).w-280)>1||Math.abs(frames.at(-1).h-204)>1)throw new Error('岛形变没有落定');
 writeFileSync(resolve(out,'island-transition-report.json'),JSON.stringify(frames,null,2));
 for(const gate of ['no-motion','low','reduced']){
   if(gate==='no-motion')await evaluate(`document.documentElement.setAttribute('data-no-motion','true');true`);
   if(gate==='low')await evaluate(`document.documentElement.removeAttribute('data-no-motion');document.documentElement.setAttribute('data-perf','low');true`);
   if(gate==='reduced'){await evaluate(`document.documentElement.setAttribute('data-perf','high');true`);await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});}
   await evaluate(`window.__ciFinishFixture.$refs.island.islandMode='compact';true`);await pause(25);await evaluate(`window.__ciFinishFixture.$refs.island.islandMode='actions';true`);await pause(25);
   const n=await evaluate(`document.querySelector('#ci-finish-fixture .island').getAnimations().filter(function(a){return a.playState==='running';}).length`);if(n){var detail=await evaluate(`document.querySelector('#ci-finish-fixture .island').getAnimations().map(function(a){return {type:a.constructor.name,state:a.playState,frames:a.effect.getKeyframes(),attrs:[document.documentElement.getAttribute('data-no-motion'),document.documentElement.getAttribute('data-perf')]};})`);throw new Error(gate+'仍有岛尺寸动画 '+JSON.stringify(detail));}
 }
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});await evaluate(`document.documentElement.removeAttribute('data-no-motion');document.documentElement.setAttribute('data-perf','high');true`);
 const profiles=process.env.CI_UI_QUICK?[['light',960,600]]:[['light',960,600],['dark',960,600],['light',375,812],['light',960,360],['dark',960,360]];
 for(const [theme,width,height]of profiles){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(theme)});window.__ciFinishFixture.$store.state.settings.theme=${JSON.stringify(theme)};window.__ciFinishFixture.$refs.island.islandMode='compact';true`);
  await capture(`${theme}-${width}x${height}-broadcast-short`);
  await evaluate(`window.__ciFinishFixture.$refs.island.broadcastText='校园广播：请在课间保持安静，爱护公共设施。';true`);
  await capture(`${theme}-${width}x${height}-broadcast-long`);
  await click('#ci-finish-fixture .island');await wait(`!!document.querySelector('#ci-finish-fixture .action-grid')`);
  await capture(`${theme}-${width}x${height}-actions`);
  await click('#ci-finish-fixture .panel-close');
  await evaluate(`var i=window.__ciFinishFixture.$refs.island;i.notification={type:'broadcast',title:'校园广播',text:'请在课间保持安静，爱护公共设施。'};i.islandMode='notification';true`);
  await capture(`${theme}-${width}x${height}-broadcast-expanded`);
  await evaluate(`window.__ciFinishFixture.$refs.island.islandMode='compact';window.__ciFinishFixture.$refs.island.broadcastText='保持安静';true`);
  await click('#ci-finish-fixture [aria-label="打开文件夹学习"]');
  await capture(`${theme}-${width}x${height}-folder-open`);
  await click('#ci-finish-fixture .folder-close-btn');
  for(let n=0;n<16;n++){await evaluate(`window.__ciFinishFixture.$refs.island.islandMode=${JSON.stringify(n%2?'actions':'compact')};true`);await pause(35);}
  await pause(500);
  await capture(`${theme}-${width}x${height}-rapid-toggle-settled`);
  await evaluate(`window.__ciFinishFixture.$refs.island.islandMode='compact';true`);
 }
}finally{if(session){if(policy){await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:policy.reduced?'reduce':'no-preference'}]}).catch(()=>{});await evaluate(`(function(){var p=${JSON.stringify(policy)};['motion','perf'].forEach(function(k){var n=k==='motion'?'data-no-motion':'data-perf';if(p[k]===null)document.documentElement.removeAttribute(n);else document.documentElement.setAttribute(n,p[k]);});})()`).catch(()=>{});}if(originalTheme)await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(originalTheme)});true`).catch(()=>{});await evaluate(`var v=window.__ciFinishFixture;if(v){v.$destroy();if(v.$el.parentNode)v.$el.parentNode.removeChild(v.$el);delete window.__ciFinishFixture;}true`).catch(()=>{});await send('Target.detachFromTarget',{sessionId:session},false).catch(()=>{});}ws.close();}
if(report.some(r=>!r.within||r.horizontalOverflow||r.escapedGlass||r.folderGlyph||r.textCenterError>1))process.exitCode=1;
