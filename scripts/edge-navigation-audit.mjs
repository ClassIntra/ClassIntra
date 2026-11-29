// 隔离浏览器加载真实组件+明确标记的本地夹具；不伪造认证、不写服务器数据。
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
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
const cases=[
 ['calculator','Calculator','/calculator','.calc-page','.tab-bar'],['calendar','Calendar','/calendar','.calendar-page','.calendar-toolbar'],
 ['timetable','Timetable','/timetable','.timetable-page','.timetable-toolbar'],['weather','Weather','/weather','.weather-page','.weather-main'],
 ['wallet','Wallet','/wallet','.wallet-page','.wallet-scroll'],['countdown','Countdown','/countdown','.countdown-page','.countdown-body'],
 ['resource','Resource','/resource','.resource-page','.resource-body'],['resource','CloudDrive','/cloud','.cloud-drive','.cloud-content'],
 ['resource','CloudFilePicker','/cloud/pick','.cloud-file-picker','.picker-search-bar'],['community','Community','/community','.community-page','.community-body'],
 ['market','Market','/market','.market-page','.market-content'],['profile','Profile','/profile/student','.profile-page','.profile-body'],
 ['music','Music','/music','.music-page','.list-layout'],['settings','Settings','/settings','.settings-page','.settings-body'],
 ['admin','Admin','/admin','.admin-page','.admin-content'],['integration','Integration','/integration','.integration-page','.integration-scroll'],
 ['cluss','Cluss','/cluss','.cluss-page','.cluss-content'],['system','Announcements','/announcements','.announcements-page','.ann-list'],
 ['system','DesktopSettingsPanel','/','.desktop-settings-panel','.settings-panel-body'],['system','Browser','/browser','.browser-page','.browser-page']
];
const report=[];
if(process.env.CI_UI_EXTENDED) {
 const requested={
  Settings:['profile','security','notifications','level','customize','data','about'],
  Admin:['users','permissions','announcements','broadcast','big_text','resources','weather','app_control','logs'],
  Countdown:['populated'],Community:['populated'],Profile:['long-profile']
 };
 const extended=[];
 for(const [name,states]of Object.entries(requested))for(const state of states)extended.push([...cases.find(c=>c[1]===name),state]);
 cases.splice(0,cases.length,...extended);
}
if(process.env.CI_UI_MARKET) {
 cases.splice(0,cases.length,...['gomoku','chess','weiqi','stock'].map(name=>['market-shell',name,'/'+name,'.app-shell','.app-shell-body']));
}

async function renderMarket(name) {
 const base=resolve('market-apps',name);
 const source=readFileSync(resolve(base,'frontend/entry.js'),'utf8');
 const styles=readFileSync(resolve(base,'frontend/style.css'),'utf8');
 await evaluate(`import('/src/components/MarketRuntime.vue').then(function(m){window.__edge.marketScope=m.default._scopeId;return true;})`);
 if(name==='weiqi')await evaluate(readFileSync(resolve(base,'core/go-core.js'),'utf8'));
 await evaluate(`import('/src/components/AppShell.vue').then(function(module){var f=window.__edge,Vue=f.Vue;var vm=new Vue({store:f.store,router:f.router,errorCaptured:function(error){f.errors.push(error.stack||String(error));return false;},render:function(h){return h('div',{attrs:{id:'edge-fixture'},style:{position:'fixed',top:'0',left:'0',right:'0',bottom:'0',zIndex:'20000'}},[h(module.default,{ref:'page',props:{appName:${JSON.stringify(name)},title:'本地视觉夹具'},scopedSlots:{'nav-center':function(){return h('span',{attrs:{class:'runtime-nav-status'}});},'nav-right':function(){return h('div',{attrs:{class:'runtime-nav-host-slot'}});}}},[h('div',{ref:'marketHost',style:{height:'100%'}})])]);}});vm.$mount();document.getElementById('app').appendChild(vm.$el);f.vm=vm;var s=document.createElement('style');s.textContent=${JSON.stringify(styles)};vm.$el.appendChild(s);return true;})`);
 await evaluate(`(function(){var f=window.__edge;f.vm.$el.querySelectorAll('.runtime-nav-status,.runtime-nav-host-slot').forEach(function(e){e.classList.add('ci-host-navbar');if(f.marketScope)e.setAttribute(f.marketScope,'');});return true;})()`);
 await evaluate(source);
 await evaluate(`(function(){var f=window.__edge,name=${JSON.stringify(name)},host=f.vm.$refs.marketHost,clean=[];var nav=f.vm.$el.querySelector('.anb-root');var api={get:function(){return Promise.resolve({data:{rooms:[],room:null}});},post:function(){return Promise.reject(new Error('本地夹具禁止服务器写操作'));}};var store={get:function(){return null;},set:function(){},remove:function(){}};var user={user_id:'visual-fixture',net_name:'本地视觉夹具'};var ctx={user:user,route:{params:{},query:{}},data:{api:api,storage:store},theme:{current:f.store.state.settings.theme,subscribe:function(){return function(){};}},system:{user:user,goDesktop:function(){},router:{push:function(){}}},router:{push:function(){}},app:{onDestroy:function(fn){clean.push(fn);},assetUrl:function(path){return '/@fs/D:/NetWork/Integration/ClassIntra/market-apps/'+name+'/'+path;}},ui:{hostNavbar:{setTitle:function(){},setStatus:function(e){if(e)nav.querySelector('.runtime-nav-status').appendChild(e);},setActions:function(actions){var target=nav.querySelector('.runtime-nav-host-slot');actions.forEach(function(a){if(a.element)target.appendChild(a.element);});},clear:function(){}}}};var definition=window.ClassIntraMarket.apps[name];definition.mount(host,ctx);f.marketCleanup=function(){clean.forEach(function(fn){fn();});definition.unmount(host);};return true;})()`);
 await pause(400);
 if(name!=='stock') {
  const selector=name==='weiqi'?'.weiqi-entry [data-action="start-local"]':'.'+name+'-entry [data-action="local"]';
  await click('#edge-fixture '+selector);
  await pause(400);
 }
}
async function setup(){await evaluate(`(function(){var a=document.getElementById('app').__vue__,Vue=a.$options._base,Store=a.$store.constructor,Router=a.$router.constructor;
 function clone(m){var o=Object.assign({},m);o.state=JSON.parse(JSON.stringify(typeof m.state==='function'?m.state():m.state||{}));o.modules={};Object.keys(m.modules||{}).forEach(function(k){o.modules[k]=clone(m.modules[k]);});return o;}
 var store=new Store(clone(a.$store._modules.root._rawModule));store.state.auth.user={user_id:'visual-fixture',net_name:'本地视觉夹具',is_admin:1,is_class_admin:true,info:{}};store.dispatch=function(){return Promise.resolve(0);};
 var router=new Router({mode:'abstract',routes:[{path:'*',component:{render:function(h){return h('div');}}}]});router.push('/');
 window.__edge={store:store,router:router,Vue:Vue,modules:{},vm:null,errors:[]};return true;})()`);}
async function renderPage(c){const [folder,name,path]=c;await evaluate(`(function(){var f=window.__edge;if(f.marketCleanup){f.marketCleanup();f.marketCleanup=null;}if(f.vm){f.vm.$destroy();if(f.vm.$el.parentNode)f.vm.$el.parentNode.removeChild(f.vm.$el);f.vm=null;}return true;})()`);
if(folder==='market-shell'){await renderMarket(name);return;}
const modulePath=folder==='system'?name==='DesktopSettingsPanel'?'/src/components/'+name+'.vue':'/src/views/'+name+'.vue':'/@fs/D:/NetWork/Integration/ClassIntra/apps/'+folder+'/frontend/'+name+'.vue';
await evaluate(`import(${JSON.stringify(modulePath)}).then(function(module){var f=window.__edge,Vue=f.Vue;var src=module.default;function safe(o){var c=Object.assign({},o);delete c._Ctor;delete c.parent;delete c._parentVnode;c.created=[];c.mounted=[];c.beforeDestroy=[];c.watch={};if(c.mixins)c.mixins=c.mixins.map(safe);c.components=Object.assign({},c.components);['UserAvatar','Avatar'].forEach(function(n){var av=c.components[n];if(av){av=Object.assign({},typeof av==='function'?av.options:av);delete av._Ctor;av.created=[];av.mounted=[];av.beforeDestroy=[];av.watch={};c.components[n]=av;}});return c;}var C=safe(src),name=${JSON.stringify(name)},variant=${JSON.stringify(c[5]||'')};var old=src.data;
 C.data=function(){var d=old?old.call(this):{};d.loading=false;d.songsLoading=false;if(name==='Profile'){d.profile={net_name:'林同学',signature:'向前走，记录生活里的好天气。'};d.posts=Array.from({length:12},function(_,i){return{id:i+1,title:'校园记录 '+(i+1),content:'本文为本地测试内容。',type:'forum'};});d.coverBoxH=180;}
 if(name==='Resource')d.files=Array.from({length:24},function(_,i){return{name:'课堂资料 '+(i+1),path:'fixture-'+i,is_dir:true,fileType:'folder',sizeFormatted:'本地夹具'};});
 if(name==='CloudDrive'||name==='CloudFilePicker'){d.files=[];d.folders=[];d.codeLoading=false;}
 if(name==='Weather'){d.cityName='庐江';d.current={temp:'18',text:'多云',icon:'101',humidity:'65',feelsLike:'17',windScale:'2',windDir:'东北风',obsTime:new Date().toISOString()};d.daily=Array.from({length:7},function(_,i){return{fxDate:'2026-11-'+(22+i),tempMin:'12',tempMax:'21',iconDay:'101',textDay:'多云',sunrise:'06:42',sunset:'17:13'};});d.hourly=Array.from({length:18},function(_,i){return{fxTime:'2026-11-22T'+String(i+1).padStart(2,'0')+':00:00+08:00',temp:'18',icon:'101'};});}
 if(name==='Announcements')d.announcements=Array.from({length:10},function(_,i){return{id:i+1,title:'校园公告 '+(i+1),content:'请留意校园的最新活动与通知。这是本地渲染夹具，不会发布。',created_at:'2026-11-22T08:00:00Z',type:'notice',author_name:'管理员'};});
 if(name==='Admin'){
  d.activeTab=variant||'users';d.usersLoading=false;
  if(variant){d.users=Array.from({length:12},function(_,i){return{user_id:'fixture-user-'+i,net_name:i===0?'本地很长的用户昵称用于排版检查与换行验证':'本地测试用户 '+(i+1),real_name:'测试同学',role:'user',status:'active',level:3};});d.allUsersFetched=d.users;d.usersTotal=d.users.length;d.adminAnnouncements=[{id:1,title:'本地公告长标题：检查管理列表与编辑按钮的布局',content:'本地视觉夹具，不会发布。',type:'notice',created_at:'2026-11-23T08:00:00Z'}];}
 }
 if(name==='Settings'&&variant){d.activeNav=variant;Object.assign(d.profileForm,{net_name:'本地视觉检查昵称',real_name:'测试同学',gender:'未设置'});}
 if(name==='Countdown'&&variant)d.events=Array.from({length:8},function(_,i){return{id:i+1,title:i===0?'期末复习计划与学习成果整理：长标题换行检查':'校园日程 '+(i+1),target_date:'2026-12-'+String(i+10).padStart(2,'0'),category:'study',pinned:i===0,note:'本地测试内容，不保存到服务器。',repeat_type:'none',_countdown:{status:'future',days:17+i}};});
 if(name==='Community'&&variant){f.store.state.community.posts=Array.from({length:6},function(_,i){return{id:i+1,user_id:'fixture-author-'+i,net_name:'本地视觉夹具',title:i===0?'校园生活记录：长标题、作者、标签与操作的间距检查':'校园记录 '+(i+1),content:'本地排版检查，不会发布到社区。记录生活中的片段，让正文、评论和操作各自拥有清晰空间。',type:'forum',created_at:'2026-11-23T08:00:00Z',tags:['校园生活'],images:[],likes_count:4,comments_count:2};});f.store.state.community.postsTotal=6;}
 if(name==='Profile'&&variant){d.profile.net_name='本地长昵称：检查个人资料排版与操作区域';d.profile.real_name='测试同学';d.profile.signature='本地视觉夹具：较长的个人签名应自然换行，不遮挡关注、点赞和发消息操作，也不能撑出屏幕。';}
 return d;};f.router.push(${JSON.stringify(path)}).catch(function(){});var vm=new Vue({store:f.store,router:f.router,errorCaptured:function(error){f.errors.push(error.stack||String(error));return false;},render:function(h){return h('div',{attrs:{id:'edge-fixture'},style:{position:'fixed',top:'0',left:'0',right:'0',bottom:'0',zIndex:'20000',background:'var(--bg-color)'}},[h(C,{ref:'page',props:name==='DesktopSettingsPanel'?{visible:true}:undefined})]);}});vm.$mount();document.getElementById('app').appendChild(vm.$el);f.vm=vm;return true;})`);
// 与 App.vue 的 ErrorBoundary 一致；遗漏该祖先会漏测真实字号、按钮尺寸与材质覆盖。
if(name!=='DesktopSettingsPanel')await evaluate(`window.__edge.vm.$el.classList.add('ci-system-app');true`);
await pause(500);}
async function capture(c,prefix,scrolled=false){await wait(`!document.querySelector('.global-toast')&&!document.getElementById('app-loading')`);await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});const[name,root,content]=[c[1],c[3],c[4]];const metrics=await evaluate(`(function(){var f=document.getElementById('edge-fixture'),page=f.querySelector(${JSON.stringify(root)}),e=f.querySelector(${JSON.stringify(content)}),nav=f.querySelector('.anb-root')||f.querySelector('.browser-toolbar');if(!e||!nav||!page)throw new Error('缺少真实内容容器 '+JSON.stringify(window.__edge.errors)+' '+f.innerHTML.slice(0,1800));var r=e.getBoundingClientRect(),p=page.getBoundingClientRect(),n=nav.getBoundingClientRect();var b=nav.querySelector('.anb-back')||nav.querySelector('.browser-navigation button');var br=b&&b.getBoundingClientRect();var y=br?br.y+br.height/2:26;var x=innerWidth/2;var hit=document.elementFromPoint(x,y);var behind=hit&&!nav.contains(hit);var overlay=getComputedStyle(nav).position==='absolute';return {root:[p.x,p.y,p.width,p.height],content:[r.x,r.y,r.width,r.height],nav:[n.x,n.y,n.width,n.height],overlay:overlay,gapHit:hit&&hit.className,gapPass:behind,topDifference:r.top-p.top,overflow:document.documentElement.scrollWidth>innerWidth,loading:!!f.querySelector('.error-boundary'),backHit:!b||b.contains(document.elementFromPoint(br.x+br.width/2,br.y+br.height/2)),scroll:!!${scrolled},pointer:getComputedStyle(nav).pointerEvents};})()`);
const glass=await evaluate(`(function(){var f=document.getElementById('edge-fixture'),nav=f.querySelector('.anb-root,.browser-toolbar');var escaped=Array.from(f.querySelectorAll('.ci-optical-backdrop')).filter(function(e){var r=e.getBoundingClientRect(),p=e.parentNode.getBoundingClientRect();return r.width>p.width+1||r.height>p.height+1||r.left<p.left-1||r.top<p.top-1;}).map(function(e){return e.parentNode.className;});var group=nav.querySelector('.anb-actions-float,.browser-navigation');var input=f.querySelector('.browser-address');var gap=false,y=26;for(var x=4;x<innerWidth-4;x+=8){var hit=document.elementFromPoint(x,y);if(hit&&f.contains(hit)&&!nav.contains(hit)){gap=true;break;}}return{escapedGlass:escaped,groupHasGlass:!!(group&&group.classList.contains('ci-optical-surface')),addressWidth:input?input.getBoundingClientRect().width:null,gapPassAny:gap};})()`);
const market=await evaluate(`(function(){var f=document.getElementById('edge-fixture'),nav=f.querySelector('.app-shell-nav');if(!nav)return{};var board=f.querySelector('.gomoku-board,.chess-board,.weiqi-board');var r=board&&board.getBoundingClientRect();function overlaps(a,b){return Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1;}var blockers=Array.from(nav.querySelectorAll('button,.gomoku-nav-status,.chess-nav-status,.weiqi-nav-status')).filter(function(e){var b=e.getBoundingClientRect();return b.width&&b.height;});return{boardTop:r&&r.top,boardBottom:r&&r.bottom,boardNavigationOverlap:!!r&&blockers.some(function(e){return overlaps(r,e.getBoundingClientRect());}),missingControlGlass:blockers.filter(function(e){return e.tagName==='BUTTON'&&!e.querySelector('.ci-optical-backdrop');}).map(function(e){return e.className;})};})()`);
metrics.renderErrors=await evaluate(`window.__edge.errors.slice()`);
if(name==='Admin'&&c[5]==='users'&&!scrolled)metrics.usersTable=await evaluate(`(function(){var table=document.querySelector('#edge-fixture .data-table'),row=table.querySelector('tbody tr'),box=row.getBoundingClientRect(),check=row.querySelector('input[type="checkbox"]'),cb=check.getBoundingClientRect(),mobile=innerWidth<=768;var actions=row.querySelector('.action-cell');var wrapped=Array.from(table.querySelectorAll('.table-btn,.status-badge,.role-badge')).filter(function(e){var walker=document.createTreeWalker(e,4),node;while(node=walker.nextNode()){if(!node.textContent.trim())continue;var range=document.createRange();range.selectNodeContents(node);var rects=Array.from(range.getClientRects()).filter(function(r){return r.width>1&&r.height>1;});if(rects.some(function(r){return Math.abs(r.top-rects[0].top)>2;}))return true;}return false;}).map(function(e){return e.textContent.trim();});return{mobile:mobile,width:table.getBoundingClientRect().width,containerWidth:table.parentElement.clientWidth,checkboxInRow:cb.left>=box.left&&cb.right<=box.right&&cb.top>=box.top&&cb.bottom<=box.bottom,checkboxHit:check.contains(document.elementFromPoint(cb.x+cb.width/2,cb.y+cb.height/2)),labels:Array.from(row.querySelectorAll('td:not(.col-checkbox)')).map(function(e){return getComputedStyle(e,'::before').content;}),actionsDisplay:getComputedStyle(actions).display,wrapped:wrapped};})()`);
if(process.env.CI_UI_DEBUG)console.log(await evaluate(`Array.from(document.querySelectorAll('#edge-fixture .runtime-nav-host-slot,#edge-fixture .chess-actions,#edge-fixture .chess-conn')).map(function(e){var r=e.getBoundingClientRect(),s=getComputedStyle(e);return {class:e.className,box:[r.x,r.y,r.width,r.height],wrap:s.flexWrap,display:s.display,minWidth:s.minWidth,flex:s.flex,css:s.cssText};})`));
if(!scrolled)metrics.initialTextCollisions=await evaluate(`(function(){var f=document.getElementById('edge-fixture'),nav=f.querySelector('.anb-root,.browser-toolbar'),bottom=nav.getBoundingClientRect().bottom,buttons=Array.from(nav.querySelectorAll('button')).map(function(e){return e.getBoundingClientRect();}).filter(function(r){return r.width&&r.height;}),walker=document.createTreeWalker(f,4),collisions=[],node;while(node=walker.nextNode()){var text=node.textContent.trim();if(!text||nav.contains(node)||node.parentElement.closest('style,script,[aria-hidden="true"]'))continue;var parentStyle=getComputedStyle(node.parentElement);if(parentStyle.clip!=='auto'&&node.parentElement.clientWidth<=1&&node.parentElement.clientHeight<=1)continue;var range=document.createRange();range.selectNodeContents(node);if(Array.from(range.getClientRects()).some(function(r){return r.top>=0&&r.top<bottom&&r.left>=0&&r.width>2&&r.height>2&&buttons.some(function(b){return Math.min(r.right,b.right)>Math.max(r.left,b.left)+2&&Math.min(r.bottom,b.bottom)>Math.max(r.top,b.top)+2;});}))collisions.push(text.slice(0,50));}return collisions;})()`);
if(!scrolled)metrics.initialControlCollisions=await evaluate(`(function(){var f=document.getElementById('edge-fixture'),nav=f.querySelector('.anb-root,.browser-toolbar'),buttons=Array.from(nav.querySelectorAll('button')).map(function(e){return e.getBoundingClientRect();}).filter(function(r){return r.width&&r.height;});return Array.from(f.querySelectorAll('button,input,select,[role="tab"],[role="button"]')).filter(function(e){if(nav.contains(e))return false;var r=e.getBoundingClientRect();return r.width&&r.height&&r.top>=0&&buttons.some(function(b){return Math.min(r.right,b.right)>Math.max(r.left,b.left)+2&&Math.min(r.bottom,b.bottom)>Math.max(r.top,b.top)+2;});}).map(function(e){return {class:e.className,label:e.getAttribute('aria-label')||e.textContent.trim().slice(0,30),centerHit:(function(){var r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()};});})()`);
const image=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});const file=prefix+'-'+name+(c[5]?'-'+c[5]:'')+(scrolled?'-scrolled':'')+'.png';writeFileSync(resolve(out,file),Buffer.from(image.data,'base64'));report.push({name,file,...metrics,...glass,...market});writeFileSync(resolve(out,'edge-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report.at(-1)));}
async function verifyUsersSelection(){
 const selector='#edge-fixture .users-table tbody tr .users-select';
 const normalShadow=await evaluate(`getComputedStyle(document.querySelector(${JSON.stringify(selector+' input')})).boxShadow`);
 for(const expected of [1,0]){
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'});true`);
  await click(selector);
  const focus=await evaluate(`(function(){var e=document.querySelector(${JSON.stringify(selector+' input')}),s=getComputedStyle(e);return{active:document.activeElement===e,mode:e.getAttribute('data-ci-focus'),outline:s.outlineStyle,shadow:s.boxShadow};})()`);
  console.log('User checkbox focus '+JSON.stringify(focus));
  assert.equal(focus.active,true,'不能靠blur隐藏复选框光晕');
  assert.equal(focus.mode,'pointer','复选框未采用输入方式追踪');
  assert.equal(focus.outline,'none','点击复选框残留外框');
  assert.equal(focus.shadow,normalShadow,'点击复选框残留文字输入框的蓝色光晕');
  assert.equal(await evaluate(`window.__edge.vm.$refs.page.selectedUsers.length`),expected,'用户选择/取消选择未响应');
  assert.ok(!await evaluate(`window.__edge.vm.$refs.page.expandedUserId`),'点击复选框错误地展开了用户详情');
 }
 await evaluate(`document.querySelector('#edge-fixture .admin-content').scrollTop=0;true`);
 await pause(100);
 const start=await evaluate(`document.querySelector('#edge-fixture .admin-content').scrollTop`);
 const point=await evaluate(`var r=document.querySelector('#edge-fixture .users-table').getBoundingClientRect();({x:r.x+r.width/2,y:innerHeight-48})`);
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]});await pause(60);
 for(let i=1;i<=12;i++){await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x,y:point.y-i*16,id:1}]});await pause(20);}
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(400);
 await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 const end=await evaluate(`document.querySelector('#edge-fixture .admin-content').scrollTop`);
 if(end<=start+20)console.log(await evaluate(`(function(){var e=document.elementFromPoint(${point.x},${point.y}),chain=[];while(e){var s=getComputedStyle(e);chain.push({class:e.className,scroll:e.scrollTop,client:e.clientHeight,total:e.scrollHeight,overflow:s.overflow,touch:s.touchAction,overscroll:s.overscrollBehaviorY});e=e.parentElement;}return{point:${JSON.stringify(point)},start:${start},end:${end},chain:chain};})()`));
 assert.ok(end>start+20,'手指落在用户表上时无法纵向滚动');
 console.log('PASS: users local checkbox toggle / no accidental expansion / touch scroll '+Math.round(end-start)+'px');
}
try{const {targetInfos}=await send('Target.getTargets',{},false);const t=targetInfos.find(t=>t.type==='page'&&t.url.startsWith('http://127.0.0.1:20001/'));if(!t)throw new Error('找不到本地开发页');session=(await send('Target.attachToTarget',{targetId:t.targetId,flatten:true},false)).sessionId;
 // Cloned Vue options are not registered HMR instances. Reload before importing
 // fixtures so a second audit cannot reuse an earlier component's render/CSS.
 await send('Page.reload',{ignoreCache:true});await pause(1000);
 await wait(`!!document.getElementById('app').__vue__&&!document.getElementById('app-loading')`);await setup();
 const profiles=process.env.CI_UI_QUICK?[['light',960,600]]:[['light',960,600],['dark',960,600],['light',375,812],['light',960,360]];
 for(const [theme,w,h]of profiles){await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:false});await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(theme)});window.__edge.store.state.settings.theme=${JSON.stringify(theme)};true`);for(const c of cases){if(process.env.CI_UI_CASES&&!process.env.CI_UI_CASES.split(',').includes(c[1]))continue;await renderPage(c);await capture(c,theme+'-'+w+'x'+h);if(c[1]==='Admin'&&c[5]==='users'){await verifyUsersSelection();await capture(c,theme+'-'+w+'x'+h,true);}if(['Resource','Profile','DesktopSettingsPanel','Announcements'].includes(c[1])){await evaluate(`var e=document.querySelector('#edge-fixture '+${JSON.stringify(c[4])});e.scrollTop=160;true`);await capture(c,theme+'-'+w+'x'+h,true);}}}
}finally{if(session){await evaluate(`var f=window.__edge;if(f&&f.marketCleanup)f.marketCleanup();if(f&&f.vm){f.vm.$destroy();if(f.vm.$el.parentNode)f.vm.$el.parentNode.removeChild(f.vm.$el);}delete window.__edge;true`).catch(()=>{});await send('Target.detachFromTarget',{sessionId:session},false).catch(()=>{});}ws.close();}

for(const row of report){
 assert.deepEqual(row.renderErrors,[],row.file+': Vue组件渲染异常');
 if(row.usersTable){
  const users=row.usersTable;
  assert.equal(users.checkboxInRow,true,row.file+': 复选框脱离所属用户卡片');
  assert.equal(users.checkboxHit,true,row.file+': 复选框不能命中');
  assert.deepEqual(users.wrapped,[],row.file+': 用户操作或徽章被挤成竖排');
  if(users.mobile)assert.deepEqual(users.labels,['用户ID','网名','真实姓名','角色','状态','操作'].map(x=>'"'+x+'"'),row.file+': 窄屏字段名称缺失');
  else assert.equal(users.actionsDisplay,'table-cell',row.file+': 操作单元格破坏表格行高');
  assert.ok(users.width<=users.containerWidth+1,row.file+': 主设备用户表需要横向拖动');
 }
 assert.equal(row.overflow,false,row.file+': 横向溢出');
 assert.equal(row.loading,false,row.file+': 组件渲染失败');
 assert.equal(row.backHit,true,row.file+': 返回按钮被遮挡');
 assert.deepEqual(row.escapedGlass,[],row.file+': 玻璃层逃出控件边界');
 assert.equal(row.groupHasGlass,false,row.file+': 操作组不应绘制长条');
 if(row.initialTextCollisions)assert.deepEqual(row.initialTextCollisions,[],row.file+': 首屏正文与悬浮按钮重叠');
 if(row.initialControlCollisions){
  // 全幅封面本来就是可点击背景；必须同时证明封面中心与返回各自能命中。
  const collisions=row.initialControlCollisions.filter(c=>!(row.name==='Profile'&&c.class==='profile-cover-preview'&&c.centerHit&&row.backHit));
  assert.deepEqual(collisions,[],row.file+': 正文操作区与导航按钮重叠');
 }
 if(row.missingControlGlass)assert.deepEqual(row.missingControlGlass,[],row.file+': 原生操作按钮丢失材质');
 if(['gomoku','chess','weiqi'].includes(row.name)){
  assert.ok(row.boardTop>0,row.file+': 未显示真实棋盘');
  assert.equal(row.boardNavigationOverlap,false,row.file+': 导航状态压住棋盘');
 }
 if(!['Settings','Admin'].includes(row.name)){
  assert.equal(row.overlay,true,row.file+': 导航仍占正文高度');
  assert.equal(row.gapPassAny,true,row.file+': 顶部间隙不能触达正文');
 }
 if(['Weather','Wallet','Countdown','Resource','CloudDrive','Community','Market','Profile','Music','Cluss','Announcements','DesktopSettingsPanel','Browser'].includes(row.name))assert.ok(Math.abs(row.topDifference)<1,row.file+': 正文未真正到顶');
 if(row.addressWidth!==null)assert.ok(row.addressWidth<=481,row.file+': 地址输入框不应横跨整屏');
}
console.log('PASS: '+report.length+' real-component screenshots / bounds and pointer checks');
