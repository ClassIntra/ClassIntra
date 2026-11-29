import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),postcss=require('postcss');
const load=async()=>import('data:text/javascript;base64,'+readFileSync(new URL('../src/core/page-motion.js',import.meta.url)).toString('base64'));
const css=postcss.parse(readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8').replace(/^[ \t]*\/\/.*$/gm,''));
function rule(selector){const values={};css.walkRules(r=>{if(r.parent.type==='root'&&r.selectors.includes(selector))r.walkDecls(d=>values[d.prop]=d.value);});return values;}

test('应用展开具有连续阻尼采样，不再两帧突放，也不超出屏幕目标',async()=>{
 const {pageMotionSpec}=await load(),s=pageMotionSpec('open',{x:64,y:400,w:48,h:48},960,600);
 assert.ok(s.frames.length>=16);assert.ok(s.options.duration>=320&&s.options.duration<=400);
 assert.equal(s.frames[0].offset,0);assert.equal(s.frames.at(-1).offset,1);assert.equal(s.frames.at(-1).transform,'none');
 let previous=0;
 for(const f of s.frames){const scale=f.transform==='none'?1:Number(f.transform.match(/scale\(([^)]+)\)/)[1]);assert.ok(scale>=previous&&scale<=1,'页面不能反向缩小或过冲放大');assert.equal(f.opacity,undefined);assert.equal(f.transformOrigin,'88px 424px');previous=scale;}
});

test('相同元素被连续操作时从当前画面衔接，不能重置到初始位置',async()=>{
 const {createPageMotion}=await load(),calls=[],marks=[];
 const e={ownerDocument:{defaultView:{getComputedStyle(){return{transform:'matrix(0.68, 0, 0, 0.68, 0, 0)',transformOrigin:'88px 424px'};}}},animate(frames,options){const a={frames,options,cancel(){this.canceled=true;}};calls.push(a);return a;}};
 const m=createPageMotion(v=>marks.push(v));m.play(e,'open',{x:64,y:400,w:48,h:48},960,600);const old=calls[0].onfinish;m.play(e,'pop');
 assert.equal(calls[0].canceled,true);assert.equal(calls[1].frames[0].transform,'matrix(0.68, 0, 0, 0.68, 0, 0)');assert.equal(calls[1].frames[0].transformOrigin,'88px 424px');
 old();assert.equal(marks.at(-1),true);calls[1].onfinish();assert.equal(marks.at(-1),false);
});

test('系统按压与释放有明确节奏，不通过淡化玻璃制造反馈',()=>{
 assert.equal(rule(':root')['--duration-press'],'80ms');assert.equal(rule(':root')['--duration-release'],'220ms');
 for(const selector of ['#app .ci-floating-control','#app .anb-back','#app .confirm-actions > button','#app .modal-btn'])assert.match(rule(selector).transition,/transform var\(--duration-release\) var\(--ease-control-release\)/);
 assert.equal(rule('#app .ci-floating-control:active:not(:disabled)').opacity,'1');
 assert.equal(rule('#app .ci-floating-control:active:not(:disabled)').transform,'scale(0.96)');
});

test('控件的减动态和低性能规则确实取消空间反馈，不污染游戏控件',()=>{
 for(const gate of ["[data-no-motion='true']","[data-perf='low']"]){
  assert.equal(rule(gate+' #app .ci-floating-control').transform,'none');
  assert.equal(rule(gate+' #app .ci-floating-control').transition,'none');
 }
 const source=readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8');
 assert.doesNotMatch(source,/#app\s+button:active\b/,'不能全局改写游戏、键盘与拖拽控件');
});
