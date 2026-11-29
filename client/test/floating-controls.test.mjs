import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const path = new URL('../src/utils/floating-controls.js', import.meta.url);
function load(){assert.ok(existsSync(path));return Function('createOpticalGlassController',readFileSync(path,'utf8').replace(/^import .*;\s*$/gm,'').replace(/export /g,'')+';return createFloatingControlsController;')(()=>{throw new Error('inject factory');});}
function fixture(){const buttons=[],created=[],disposed=[],refreshed=[];let callback;const root={querySelectorAll(){return buttons;},ownerDocument:{defaultView:{MutationObserver:class{constructor(fn){callback=fn;}observe(){}disconnect(){this.closed=true;}}}}};function button(){const classes=new Set();return{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},classes};}return{root,buttons,created,disposed,refreshed,button,factory(b){created.push(b);b.classes.add('ci-optical-surface');return{refresh(){refreshed.push(b);b.classes.add('ci-optical-surface');},destroy(){disposed.push(b);}};},mutate(records=[{type:'childList'}]){callback(records);}};}
test('每个真实操作按钮独立采样，布局组不能获得玻璃长条',()=>{const f=fixture(),a=f.button(),b=f.button();f.buttons.push(a,b);const c=load()(f.root,{createController:f.factory});assert.deepEqual(f.created,[a,b]);assert.ok(a.classes.has('ci-floating-control'));c.destroy();assert.deepEqual(f.disposed,[a,b]);});
test('Vue条件与原生SDK新节点增删均更新，移除和销毁完整释放材质',()=>{const f=fixture(),a=f.button(),b=f.button();f.buttons.push(a);const c=load()(f.root,{createController:f.factory});f.buttons.push(b);c.refresh();assert.equal(f.created.length,2);f.buttons.shift();c.refresh();assert.deepEqual(f.disposed,[a]);c.destroy();c.destroy();assert.deepEqual(f.disposed,[a,b]);});

test('原生应用重绘class后恢复独立玻璃，自身材质标记不引发刷新循环',()=>{
  const f=fixture(),a=f.button();f.buttons.push(a);const c=load()(f.root,{createController:f.factory});
  f.mutate([{type:'attributes',target:a}]);assert.equal(f.refreshed.length,0,'自身class写入不能持续刷新');
  a.classes.clear();f.mutate([{type:'attributes',target:a}]);
  assert.ok(a.classes.has('ci-floating-control'));assert.ok(a.classes.has('ci-optical-surface'));
  assert.equal(f.created.length,1,'复用已有光学控制器');
  assert.equal(f.refreshed.length,1);
  f.mutate([{type:'attributes',target:a}]);assert.equal(f.refreshed.length,1);
  c.destroy();
});

test('状态文字变化不重新测量玻璃按钮，单个标签重绘只恢复该按钮',()=>{
  const f=fixture(),a=f.button(),b=f.button();f.buttons.push(a,b);
  const c=load()(f.root,{createController:f.factory});a.parentNode=b.parentNode=f.root;
  const status={parentNode:f.root},text={nodeType:3};
  f.mutate([{type:'childList',target:status,addedNodes:[text],removedNodes:[]}]);
  assert.deepEqual(f.refreshed,[],'旁边的状态不是玻璃变更');
  f.mutate([{type:'childList',target:a,addedNodes:[text],removedNodes:[]},{type:'childList',target:a,addedNodes:[text],removedNodes:[]}]);
  assert.deepEqual(f.refreshed,[a],'同批多条标签变更也只刷新一次目标');
  c.destroy();
});

test('背景层接回产生的自身DOM变更不再触发整组刷新',()=>{
  const f=fixture(),a=f.button(),b=f.button();f.buttons.push(a,b);const c=load()(f.root,{createController:f.factory});
  a.parentNode=f.root;
  const layer={nodeType:1,classList:{contains:name=>name==='ci-optical-backdrop'}};
  f.mutate([{type:'childList',target:a,addedNodes:[layer],removedNodes:[]}]);
  assert.deepEqual(f.refreshed,[]);
  f.mutate([{type:'childList',target:a,addedNodes:[],removedNodes:[layer]}]);
  assert.deepEqual(f.refreshed,[a],'移除背景仍须恢复');
  c.destroy();
});

test('两个按钮的class同时重绘只刷新受影响的控件，不测量第三个',()=>{
  const f=fixture(),a=f.button(),b=f.button(),other=f.button();f.buttons.push(a,b,other);const c=load()(f.root,{createController:f.factory});
  a.classes.clear();b.classes.clear();
  f.mutate([{type:'attributes',target:a},{type:'attributes',target:b}]);
  assert.deepEqual(f.refreshed,[a,b]);
  c.destroy();
});

test('嵌套工具容器增删仍同步真实按钮并释放被移除的控制器',()=>{
  const f=fixture(),a=f.button(),b=f.button();f.buttons.push(a);const c=load()(f.root,{createController:f.factory});
  const wrapper={nodeType:1,querySelector:()=>b};
  f.buttons.push(b);f.mutate([{type:'childList',target:f.root,addedNodes:[wrapper],removedNodes:[]}]);
  assert.deepEqual(f.created,[a,b]);
  f.buttons.splice(0,2);f.mutate([{type:'childList',target:f.root,addedNodes:[],removedNodes:[wrapper]}]);
  assert.deepEqual(f.disposed,[a,b]);
  c.destroy();
});
