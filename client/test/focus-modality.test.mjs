import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const path=new URL('../src/utils/focus-modality.js',import.meta.url);
function load(){assert.ok(existsSync(path),'需要兼容Chrome80的输入方式追踪，不能只删除outline');return Function(readFileSync(path,'utf8').replace(/export /g,'')+';return installFocusModality;')();}
function fixture(){const listeners={},root={contains:e=>e.inside!==false},doc={activeElement:null,getElementById:()=>root,addEventListener:(type,fn)=>listeners[type]=fn,removeEventListener:(type,fn)=>{if(listeners[type]===fn)delete listeners[type];}};function element(options={}){const attrs={};return{inside:options.inside,attrs,isContentEditable:!!options.editable,matches:selector=>!!options.input&&!(options.type&&selector.includes(':not([type="'+options.type+'"])')),closest:()=>options.protected?{}:null,setAttribute:(n,v)=>attrs[n]=v,removeAttribute:n=>delete attrs[n]};}return{doc,listeners,element,fire:(type,event={})=>listeners[type]?.(event),focus(e){doc.activeElement=e;listeners.focusin?.({target:e});}};}
const noFocusSource = () => readFileSync(new URL('../src/styles/_no-focus-ring.scss',import.meta.url),'utf8');

test('鼠标与触摸聚焦不留环，键盘导航有提示，再次点击即时取消提示',()=>{const f=fixture(),dispose=load()(f.doc),b=f.element();f.fire('mousedown');f.focus(b);assert.equal(b.attrs['data-ci-focus'],'pointer');f.fire('keydown',{key:'Tab'});assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('pointerdown');assert.equal(b.attrs['data-ci-focus'],'pointer');f.fire('keydown',{key:'ArrowRight'});assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('touchstart');assert.equal(b.attrs['data-ci-focus'],'pointer');dispose();});
test('聚焦新按钮和程序弹层沿用当前输入方式，不blur或吞键盘事件',()=>{const f=fixture(),dispose=load()(f.doc),a=f.element(),b=f.element();f.fire('keydown',{key:'Tab'});f.focus(a);assert.equal(a.attrs['data-ci-focus'],'keyboard');f.focus(b);assert.equal(a.attrs['data-ci-focus'],undefined);assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('keydown',{key:'a'});assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('mousedown');assert.equal(b.attrs['data-ci-focus'],'pointer');dispose();assert.equal(b.attrs['data-ci-focus'],undefined);assert.deepEqual(f.listeners,{});dispose();});
test('受保护游戏/锁屏及应用外控件不被重绘',()=>{const f=fixture(),dispose=load()(f.doc);for(const options of [{protected:true},{inside:false}]){const e=f.element(options);f.focus(e);f.fire('keydown',{key:'Tab'});assert.deepEqual(e.attrs,{});}dispose();});
test('组合输入和带修饰键的快捷键不误切键盘提示；失焦释放标记',()=>{const f=fixture(),dispose=load()(f.doc),b=f.element();f.focus(b);for(const e of [{key:'Tab',isComposing:true},{key:'ArrowLeft',altKey:true},{key:'Tab',metaKey:true}])f.fire('keydown',e);assert.equal(b.attrs['data-ci-focus'],'pointer');f.fire('focusout',{target:b});assert.equal(b.attrs['data-ci-focus'],undefined);dispose();});
test('指针不留环、键盘必须画环，且用设计令牌而不写死颜色',()=>{
  const require=createRequire(import.meta.url),postcss=require('postcss');
  const css=postcss.parse(readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8').replace(/^[ \t]*\/\/.*$/gm,''));
  function rule(selector){const v={};css.walkRules(r=>{if(r.selectors.includes(selector))r.walkDecls(d=>v[d.prop]=d.value);});return v;}
  assert.equal(rule("#app [data-ci-focus='pointer']:focus").outline,'none');
  const source=noFocusSource();
  assert.match(source,/#app :focus-visible:not\(\[data-ci-focus='pointer'\]\)/,'键盘焦点必须有可见环');
  assert.match(source,/outline:\s*var\(--ios27-focus-ring-width[^;]*solid[\s\S]*?--ios27-focus-ring-color/,'焦点环宽度/颜色必须来自令牌');
  assert.match(source,/outline-offset:\s*var\(--ios27-focus-ring-offset/);
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
  assert.match(main,/installFocusModality\(document\)/);
  assert.match(main,/import '\.\/styles\/_no-focus-ring\.scss';?\s*$/m,'焦点样式必须最后导入');
});
test('暗色沉浸页的键盘焦点保持浅色描边',()=>{const source=readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8');assert.match(source,/#app \.island\s*\{\s*--ci-focus-ink: var\(--island-black-text, #f5f5f7\)/);assert.match(source,/#app \.player-page\s*\{\s*--ci-focus-ink: var\(--player-chrome-text, #f8f8fa\)/);});
test('复选与单选属于操作控件而非编辑框，鼠标无环、键盘仍有环',()=>{
 const f=fixture(),dispose=load()(f.doc);
 for(const type of ['checkbox','radio']){
  const e=f.element({input:true,type});f.fire('mousedown');f.focus(e);
  assert.equal(e.attrs['data-ci-focus'],'pointer');f.fire('keydown',{key:'Tab'});
  assert.equal(e.attrs['data-ci-focus'],'keyboard');
 }
 const protectedToggle=f.element({input:true,type:'checkbox',protected:true});f.focus(protectedToggle);assert.deepEqual(protectedToggle.attrs,{});dispose();
});
test('文本编辑框也追踪输入方式：鼠标静默、键盘有环',()=>{
 const f=fixture(),dispose=load()(f.doc);
 for(const options of [{input:true},{editable:true}]){const e=f.element(options);f.fire('mousedown');f.focus(e);assert.equal(e.attrs['data-ci-focus'],'pointer');f.fire('keydown',{key:'Tab'});assert.equal(e.attrs['data-ci-focus'],'keyboard');}
 dispose();
 assert.match(noFocusSource(),/#app input:focus-visible:not\(\[data-ci-focus='pointer'\]\)/,'编辑框键盘聚焦要有可见反馈');
});
test('搜索容器自身不画环，避免与内层控件焦点环叠加',()=>{
 const source=noFocusSource();
 assert.match(source,/\[class\*='search'\]:not\(input\)[^\n]*:focus-within/,'搜索容器自身不画环，但不能连输入控件的键盘环一起抹掉');
 assert.match(source,/outline:\s*none\s*!important/);
});
test('校验错误态的红色提示不被键盘焦点辉光覆盖',()=>{
 const source=noFocusSource();
 assert.match(source,/:not\(\.input-error\)/,'输入辉光必须排除 .input-error');
});
test('防回归：除焦点环本身外，任何 :focus 规则都不得改边框/背景',()=>{
 const { readdirSync, statSync } = createRequire(import.meta.url)('node:fs');
 const base=new URL('../../',import.meta.url);
 const bad=[];
 function walk(url){
  for(const entry of readdirSync(url,{withFileTypes:true})){
   const child=new URL(entry.name,url);
   if(['node_modules','dist','build-dist','.git','logs'].includes(entry.name))continue;
   if(statSync(child).isDirectory()){walk(new URL(entry.name+'/',url));continue;}
   if(!/\.(vue|scss|css)$/.test(entry.name))continue;
   if(entry.name==='_no-focus-ring.scss')continue;
   let text=readFileSync(child,'utf8');
   if(entry.name.endsWith('.vue')){const i=text.indexOf('<style');if(i<0)continue;text=text.slice(i);}
   const re=/([^{}]*:(?:focus|focus-within|focus-visible)[^{}]*)\{([^{}]*)\}/g;
   let m;
   while((m=re.exec(text))){
    const sel=m[1].trim().split(/\s*\n\s*/).pop().trim();
    if(/:hover|input-error|autofill|:focus-visible|data-ci-focus='keyboard'/.test(sel))continue;
    if(/(border-color|box-shadow|background(?:-color)?)\s*:/.test(m[2]))bad.push(entry.name+' :: '+sel.slice(0,70));
   }
  }
 }
 walk(new URL('apps/',base));walk(new URL('client/src/',base));
 assert.deepEqual(bad,[],'焦点提示又回到了边框/背景/阴影：'+bad.join(' | '));
});
