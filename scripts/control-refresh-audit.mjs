// 只挂载独立本地控件，测量真实光学控制器刷新次数，不操作账号或服务器数据。
import assert from 'node:assert/strict';
import { mkdirSync,writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
if(!process.env.CI_UI_CDP)throw new Error('请指定CI_UI_CDP');
const out=resolve(process.env.CI_UI_SHOTS||'.screenshots/control-refresh');mkdirSync(out,{recursive:true});
const ws=new WebSocket(process.env.CI_UI_CDP),jobs=new Map();let id=0,session;
await new Promise((yes,no)=>{ws.onopen=yes;ws.onerror=no;});
ws.onmessage=e=>{const r=JSON.parse(e.data),j=jobs.get(r.id);if(!j)return;clearTimeout(j.timer);jobs.delete(r.id);r.error?j.no(new Error(r.error.message)):j.yes(r.result);};
function send(method,params={},attach=true){return new Promise((yes,no)=>{const key=++id,timer=setTimeout(()=>{jobs.delete(key);no(new Error(method+'超时'));},20000);jobs.set(key,{yes,no,timer});ws.send(JSON.stringify({id:key,method,params,...(attach&&session?{sessionId:session}:{})}));});}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;}
const report=[];
async function waitForClearFrame(){for(let n=0;n<100;n++){if(await evaluate(`!document.querySelector('.global-toast')&&!document.getElementById('app-loading')`))return;await pause(100);}throw new Error('全局提示未消失，不能截图充当验收');}
try{
 const{targetInfos}=await send('Target.getTargets',{},false),t=targetInfos.find(x=>x.type==='page'&&x.url.startsWith('http://127.0.0.1:20001/'));if(!t)throw new Error('缺少隔离开发页');session=(await send('Target.attachToTarget',{targetId:t.targetId,flatten:true},false)).sessionId;
 await send('Page.reload',{ignoreCache:true});await pause(1700);
 await send('Emulation.setDeviceMetricsOverride',{width:960,height:600,deviceScaleFactor:1,mobile:false});
 await evaluate(`Promise.all([import('/src/utils/floating-controls.js'),import('/src/utils/optical-glass.js')]).then(function(m){var root=document.createElement('section');root.id='ci-refresh-fixture';Object.assign(root.style,{position:'fixed',top:'0',right:'0',left:'0',bottom:'0',zIndex:'22000',background:'var(--bg-color)',padding:'32px'});var title=document.createElement('h1');title.textContent='本地控件刷新检查';root.appendChild(title);var group=document.createElement('div');Object.assign(group.style,{display:'flex',alignItems:'center',marginTop:'24px'});var status=document.createElement('span');status.textContent='0';group.appendChild(status);var buttons=[];for(var n=0;n<8;n++){var b=document.createElement('button');b.textContent=String(n+1);Object.assign(b.style,{width:'44px',height:'44px',marginLeft:'8px',border:'0',background:'transparent'});group.appendChild(b);buttons.push(b);}root.appendChild(group);document.getElementById('app').appendChild(root);var counters={refresh:0,created:0,destroyed:0};var controller=m[0].createFloatingControlsController(group,{createController:function(element,options){counters.created++;var real=m[1].createOpticalGlassController(element,options);return{refresh:function(){counters.refresh++;real.refresh();},destroy:function(){counters.destroyed++;real.destroy();}};}});window.__ciRefresh={root:root,group:group,status:status,buttons:buttons,controller:controller,counters:counters};return true;})`);
 await pause(200);
 for(const action of ['unrelated-status','one-label','one-class','remove-add']){
  const row=await evaluate(`(async function(){var f=window.__ciRefresh;f.counters.refresh=0;var created=f.counters.created,destroyed=f.counters.destroyed;for(var n=0;n<20;n++){if(${JSON.stringify(action)}==='unrelated-status')f.status.textContent=String(n);else if(${JSON.stringify(action)}==='one-label')f.buttons[0].textContent=String(n);else if(${JSON.stringify(action)}==='one-class')f.buttons[0].className='';else{var b=f.buttons[7];f.group.removeChild(b);await new Promise(function(r){setTimeout(r,0);});f.group.appendChild(b);}await new Promise(function(r){setTimeout(r,0);});}return{action:${JSON.stringify(action)},updates:20,refresh:f.counters.refresh,created:f.counters.created-created,destroyed:f.counters.destroyed-destroyed,layers:f.buttons.map(function(b){return b.querySelectorAll('.ci-optical-backdrop').length;}),controls:f.buttons.map(function(b){return b.classList.contains('ci-floating-control')&&b.classList.contains('ci-optical-surface');})};})()`);
  report.push(row);console.log(JSON.stringify(row));writeFileSync(resolve(out,'control-refresh-report.json'),JSON.stringify(report,null,2));
 }
 await evaluate(`window.__ciRefresh.buttons.forEach(function(b){b.style.color='var(--text-primary)';});true`);
 await waitForClearFrame();
 const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(resolve(out,'controls.png'),Buffer.from(shot.data,'base64'));
}finally{if(session){await evaluate(`var f=window.__ciRefresh;if(f){f.controller.destroy();f.root.remove();delete window.__ciRefresh;}true`).catch(()=>{});await send('Target.detachFromTarget',{sessionId:session},false).catch(()=>{});}ws.close();}
if(!process.env.CI_UI_OBSERVE_ONLY){
 const status=report.find(r=>r.action==='unrelated-status');assert.equal(status.refresh,0,'状态文字更新不应测量所有玻璃控件');
 for(const row of report){assert.ok(row.layers.every(n=>n===1),row.action+'材质层重复或丢失');assert.ok(row.controls.every(Boolean),row.action+'材质标记丢失');if(row.action==='one-label'||row.action==='one-class'){assert.equal(row.refresh,20,row.action+'只能刷新目标控件');assert.equal(row.created,0,'不应重建光学引擎');}}
}
console.log(process.env.CI_UI_OBSERVE_ONLY?'OBSERVED: real-controller refresh counts':'PASS: scoped refresh, single material and dynamic controls');
