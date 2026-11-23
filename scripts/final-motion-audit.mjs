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
let fixture;
let policy;
async function setup(){
 await evaluate(`Promise.all([import('/@fs/D:/NetWork/Integration/ClassIntra/apps/chat/frontend/Chat.vue'),import('/src/components/WeatherAnimation.vue'),import('/src/App.vue')]).then(function(modules){
 var a=document.getElementById('app').__vue__,Vue=a.$options._base,Store=a.$store.constructor,Router=a.$router.constructor;
 function safe(m){var o=Object.assign({},m);o.created=[];o.mounted=[];o.beforeDestroy=[];if(o.mixins)o.mixins=o.mixins.map(safe);return o;}
 function clone(m){var o=Object.assign({},m);o.state=JSON.parse(JSON.stringify(typeof m.state==='function'?m.state():m.state||{}));o.modules={};Object.keys(m.modules||{}).forEach(function(k){o.modules[k]=clone(m.modules[k]);});return o;}
 var store=new Store(clone(a.$store._modules.root._rawModule));store.state.auth.user={user_id:'visual-fixture',info:{}};
 var router=new Router({mode:'abstract',routes:['/','/music','/weather','/calendar','/chat'].map(function(p){return {path:p,component:{render:function(h){return h('div');}}};})});router.push('/');
 var App=modules[2].default;
 var Probe={methods:{cancelRouteMotion:App.methods.cancelRouteMotion,scheduleRouteMotion:App.methods.scheduleRouteMotion,installRouteMotionPolicy:App.methods.installRouteMotionPolicy,syncOverlayGate:function(){}},watch:{$route:App.watch.$route},mounted:function(){this.installRouteMotionPolicy();},beforeDestroy:function(){this.cancelRouteMotion();if(this._routePolicyObserver)this._routePolicyObserver.disconnect();if(this._routeMotionMedia&&this._routeMotionMedia.removeListener)this._routeMotionMedia.removeListener(this._routePolicyChanged);},render:function(h){var label=this.$route.path;return h('div',[h('div',{ref:'pageBoundary',refInFor:false},[h('section',{style:{position:'absolute',top:'72px',left:'32px',right:'32px',bottom:'32px',borderRadius:'28px',background:label==='/music'?'#60365c':'#245d8c'}},[h('h1',label),h('button',{directives:[{name:'optical-glass',value:{variant:'regular'}}],style:{width:'120px',minHeight:'44px',borderRadius:'24px'}},'玻璃控件')])])]);}};
 // App用的是组件边界引用，测试边界提供同样的$el形状。
 Probe.updated=function(){if(this.$refs.pageBoundary&&!this.$refs.pageBoundary.$el)this.$refs.pageBoundary={$el:this.$refs.pageBoundary};};
 var Chat=safe(modules[0].default);Chat.components=Object.assign({},Chat.components,{UserAvatar:{render:function(h){return h('span');}}});
 var vm=new Vue({router:router,store:store,data:function(){return{mode:'chat',weatherPaused:true,category:'rain',night:true};},render:function(h){return h('div',{attrs:{id:'ci-motion-fixture'},style:{position:'fixed',top:'0',left:'0',right:'0',bottom:'0',zIndex:'12000',background:this.mode==='weather'?'linear-gradient(#12375c,#5b7b98)':'#f2f2f7'}},[this.mode==='chat'?h(Chat,{ref:'chat'}):this.mode==='weather'?h(modules[1].default,{ref:'weather',props:{category:this.category,isNight:this.night,paused:this.weatherPaused}}):h(Probe,{ref:'probe'})]);}});vm.$mount();document.getElementById('app').appendChild(vm.$el);window.__ciMotionFixture=vm;return true;})`);
 await pause(500);
}
async function screenshot(name){await wait(`!document.querySelector('.global-toast')&&!document.getElementById('app-loading')`);const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,name+'.png'),Buffer.from(r.data,'base64'));}
try{
 const {targetInfos}=await send('Target.getTargets',{},false),target=targetInfos.find(t=>t.type==='page'&&t.url.startsWith('http://127.0.0.1:20001/'));
 if(!target)throw new Error('找不到开发隔离页');session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},false)).sessionId;
 policy=await evaluate(`({motion:document.documentElement.getAttribute('data-no-motion'),perf:document.documentElement.getAttribute('data-perf'),reduced:matchMedia('(prefers-reduced-motion: reduce)').matches})`);
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await evaluate(`document.documentElement.removeAttribute('data-no-motion');document.documentElement.setAttribute('data-perf','high');true`);
 await wait(`!document.getElementById('app-loading')&&!document.querySelector('.lock-screen')`);
 await setup();
 const results=[];
 if(!await evaluate(`!!window.__ciMotionFixture.$options.router`))throw new Error('夹具路由未初始化');
 for(const [width,height]of [[960,360],[375,600],[960,600]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  await evaluate(`var f=window.__ciMotionFixture,c=f.$refs.chat;c.inputText=['多行输入','第二行','第三行','第四行','第五行'].join(String.fromCharCode(10));c.$nextTick(function(){var t=c.$refs.composerInput;t.style.height='120px';c.showEmoji=true;});true`);
  await wait(`!!document.querySelector('#ci-motion-fixture .emoji-picker')`);await pause(300);
  const r=await evaluate(`(function(){var e=document.querySelector('#ci-motion-fixture .emoji-picker'),r=e.getBoundingClientRect(),b=e.querySelector('.emoji-close').getBoundingClientRect(),g=e.querySelector('.emoji-grid');return {width:innerWidth,height:innerHeight,top:r.top,bottom:r.bottom,inside:r.left>=7&&r.right<=innerWidth-7&&r.top>=7&&r.bottom<=innerHeight-7,closeVisible:b.top>=0&&b.bottom<=innerHeight,closeHit:(function(){var c=e.querySelector('.emoji-close'),h=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);return h===c||c.contains(h);})(),gridScroll:g.scrollHeight>g.clientHeight};})()`);
  results.push({case:'multiline-emoji',...r});await screenshot(`${width}x${height}-multiline-emoji`);
  if(!r.inside||!r.closeVisible||!r.closeHit)throw new Error('多行表情仍越界');
  await click('#ci-motion-fixture .emoji-btn');
  if(!await evaluate(`document.activeElement===document.querySelector('#ci-motion-fixture .chat-input')`))throw new Error('表情选择焦点未恢复');
 }
 await evaluate(`window.__ciMotionFixture.mode='weather';true`);await pause(400);
 const weather=()=>evaluate(`(function(){var w=window.__ciMotionFixture.$refs.weather;return {paused:w.animationPaused,runningAnimations:w.weatherAnimations().filter(function(a){return a.playState==='running';}).length,particleFrame:!!(w.particleEngine&&w.particleEngine.raf),shooting:!!w.shootingStarTimer,transition:!!w.transitionTimer};})()`);
 let r=await weather();results.push({case:'initial-paused-weather',...r});if(!r.paused||r.runningAnimations||r.particleFrame)throw new Error('初始暂停天气仍运行');
 await evaluate(`window.__ciMotionFixture.weatherPaused=false;true`);await pause(300);
 r=await weather();results.push({case:'resumed-weather',...r});if(r.paused||!r.runningAnimations||!r.particleFrame)throw new Error('天气没有恢复WAAPI');
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await pause(100);
 r=await weather();results.push({case:'reduced-weather',...r});if(!r.paused||r.runningAnimations||r.particleFrame)throw new Error('减动态没有暂停天气');
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
 await evaluate(`document.documentElement.removeAttribute('data-no-motion');window.__ciMotionFixture.category='sunny';true`);await pause(50);
 await evaluate(`window.__ciMotionFixture.mode='probe';true`);await pause(900);
 const stale=await evaluate(`Array.from(document.querySelectorAll('#ci-motion-fixture .weather-animation')).length`);if(stale)throw new Error('天气销毁后复活');
 // 真实App watcher+methods 绑定到抽象路由，不访问受保护业务数据。
 await evaluate(`var f=window.__ciMotionFixture;f.$router.push('/music').catch(function(){});true`);await pause(20);
 await evaluate(`window.__ciMotionFixture.$router.push('/weather').catch(function(){});true`);await pause(20);
 const started=await evaluate(`document.documentElement.getAttribute('data-page-moving')==='true'`);if(!started)throw new Error('实际App转场未启动，不能只以最终静态通过');
 await evaluate(`window.__ciMotionFixture.$router.push('/calendar').catch(function(){});true`);await pause(500);
 results.push({case:'rapid-routes',...(await evaluate(`(function(){var f=window.__ciMotionFixture;return {route:f.$route.path,moving:document.documentElement.getAttribute('data-page-moving'),animations:f.$el.getAnimations({subtree:true}).filter(function(a){return a.playState==='running';}).length};})()`))});
 writeFileSync(resolve(out,'motion-report.json'),JSON.stringify(results,null,2));results.forEach(r=>console.log(JSON.stringify(r)));
}finally{
 if(session){if(policy)await evaluate(`(function(){var p=${JSON.stringify(policy)};['motion','perf'].forEach(function(k){var n=k==='motion'?'data-no-motion':'data-perf';if(p[k]===null)document.documentElement.removeAttribute(n);else document.documentElement.setAttribute(n,p[k]);});})()`).catch(()=>{});await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:policy&&policy.reduced?'reduce':'no-preference'}]}).catch(()=>{});await evaluate(`var f=window.__ciMotionFixture;if(f){f.$destroy();if(f.$el.parentNode)f.$el.parentNode.removeChild(f.$el);delete window.__ciMotionFixture;}true`).catch(()=>{});await send('Target.detachFromTarget',{sessionId:session},false).catch(()=>{});}ws.close();
}
