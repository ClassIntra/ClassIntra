import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
const path=new URL('../src/utils/focus-modality.js',import.meta.url);
function load(){assert.ok(existsSync(path),'需要兼容Chrome80的输入方式追踪，不能只删除outline');return Function(readFileSync(path,'utf8').replace(/export /g,'')+';return installFocusModality;')();}
function fixture(){const listeners={},root={contains:e=>e.inside!==false},doc={activeElement:null,getElementById:()=>root,addEventListener:(type,fn)=>listeners[type]=fn,removeEventListener:(type,fn)=>{if(listeners[type]===fn)delete listeners[type];}};function element(options={}){const attrs={};return{inside:options.inside,attrs,isContentEditable:!!options.editable,matches:selector=>!!options.input&&!(options.type&&selector.includes(':not([type="'+options.type+'"])')),closest:()=>options.protected?{}:null,setAttribute:(n,v)=>attrs[n]=v,removeAttribute:n=>delete attrs[n]};}return{doc,listeners,element,fire:(type,event={})=>listeners[type]?.(event),focus(e){doc.activeElement=e;listeners.focusin?.({target:e});}};}
test('鼠标与触摸聚焦不留蓝框，键盘导航有提示，再次点击即时取消提示',()=>{const f=fixture(),dispose=load()(f.doc),b=f.element();f.fire('mousedown');f.focus(b);assert.equal(b.attrs['data-ci-focus'],'pointer');f.fire('keydown',{key:'Tab'});assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('pointerdown');assert.equal(b.attrs['data-ci-focus'],'pointer');f.fire('keydown',{key:'ArrowRight'});assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('touchstart');assert.equal(b.attrs['data-ci-focus'],'pointer');dispose();});
test('聚焦新按钮和程序弹层沿用当前输入方式，不blur或吞键盘事件',()=>{const f=fixture(),dispose=load()(f.doc),a=f.element(),b=f.element();f.fire('keydown',{key:'Tab'});f.focus(a);assert.equal(a.attrs['data-ci-focus'],'keyboard');f.focus(b);assert.equal(a.attrs['data-ci-focus'],undefined);assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('keydown',{key:'a'});assert.equal(b.attrs['data-ci-focus'],'keyboard');f.fire('mousedown');assert.equal(b.attrs['data-ci-focus'],'pointer');dispose();assert.equal(b.attrs['data-ci-focus'],undefined);assert.deepEqual(f.listeners,{});dispose();});
test('文本编辑与受保护游戏/锁屏及应用外控件不被重绘',()=>{const f=fixture(),dispose=load()(f.doc);for(const options of [{input:true},{editable:true},{protected:true},{inside:false}]){const e=f.element(options);f.focus(e);f.fire('keydown',{key:'Tab'});assert.deepEqual(e.attrs,{});}dispose();});
test('组合输入和带修饰键的快捷键不误切键盘提示；失焦释放标记',()=>{const f=fixture(),dispose=load()(f.doc),b=f.element();f.focus(b);for(const e of [{key:'Tab',isComposing:true},{key:'ArrowLeft',altKey:true},{key:'Tab',metaKey:true}])f.fire('keydown',e);assert.equal(b.attrs['data-ci-focus'],'pointer');f.fire('focusout',{target:b});assert.equal(b.attrs['data-ci-focus'],undefined);dispose();});
test('焦点样式不依赖新伪类，鼠标与键盘都不留环，且不改圆角/阴影',()=>{const require=createRequire(import.meta.url),postcss=require('postcss');const css=postcss.parse(readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8').replace(/^[ \t]*\/\/.*$/gm,''));function rule(selector){const v={};css.walkRules(r=>{if(r.selectors.includes(selector))r.walkDecls(d=>v[d.prop]=d.value);});return v;}assert.equal(rule("#app [data-ci-focus='pointer']:focus").outline,'none');assert.equal(rule("#app [data-ci-focus='keyboard']:focus").outline,'none','全站焦点框已移除，键盘导航也不再画环');for(const mode of ['pointer','keyboard']){const r=rule("#app [data-ci-focus='"+mode+"']:focus");assert.equal(r['box-shadow'],undefined);assert.equal(r['border-radius'],undefined);}const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');assert.match(main,/installFocusModality\(document\)/);const noFocus=readFileSync(new URL('../src/styles/_no-focus-ring.scss',import.meta.url),'utf8');assert.match(noFocus,/#app :focus-visible/,'必须存在全站焦点轮廓压制');assert.match(noFocus,/outline:\s*none\s*!important/);assert.match(main,/import '\.\/styles\/_no-focus-ring\.scss';?\s*$/m,'压制样式必须最后导入');});
test('沉浸深色媒体与黑岛的键盘提示保持可见，不继承浅色页面黑色文字',()=>{const source=readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8');assert.match(source,/#app \.island\s*\{\s*--ci-focus-ink: var\(--island-black-text, #f5f5f7\)/);assert.match(source,/#app \.player-page\s*\{\s*--ci-focus-ink: var\(--player-chrome-text, #f8f8fa\)/);});

test('复选与单选属于操作控件而非编辑框，鼠标无环、键盘仍有单环',()=>{
 const f=fixture(),dispose=load()(f.doc);
 for(const type of ['checkbox','radio']){
  const e=f.element({input:true,type});f.fire('mousedown');f.focus(e);
  assert.equal(e.attrs['data-ci-focus'],'pointer');f.fire('keydown',{key:'Tab'});
  assert.equal(e.attrs['data-ci-focus'],'keyboard');
 }
 const protectedToggle=f.element({input:true,type:'checkbox',protected:true});f.focus(protectedToggle);assert.deepEqual(protectedToggle.attrs,{});dispose();
});
test('编辑框焦点光晕不再逐处声明，统一由全站压制规则取消',()=>{
 const global=readFileSync(new URL('../src/styles/global.scss',import.meta.url),'utf8');
 assert.doesNotMatch(global,/^input:focus:not\(\[data-ci-focus\]\)/m,'不能把文字编辑光晕应用于所有input');
 const noFocus=readFileSync(new URL('../src/styles/_no-focus-ring.scss',import.meta.url),'utf8');
 assert.match(noFocus,/#app input:focus[\s\S]*?box-shadow:\s*none\s*!important/,'输入焦点光晕必须被全局压制');
});
test('搜索框内层输入不再叠焦点框（点击后不应在放大镜旁出现蓝框或边框变色）',()=>{
 const source=readFileSync(new URL('../src/styles/global.scss',import.meta.url),'utf8');
 const block=source.match(/#app \[class\*='search'\] input:focus[\s\S]*?\{([\s\S]*?)\}/);
 assert.ok(block,'需要覆盖 #app 下搜索容器内输入的焦点样式');
 assert.match(block[1],/outline:\s*none/);
 assert.doesNotMatch(block[1],/box-shadow|border-color|background/,'搜索框聚焦时不得改边框、背景或阴影');
 const noFocus=readFileSync(new URL('../src/styles/_no-focus-ring.scss',import.meta.url),'utf8');
 assert.match(noFocus,/\[class\*='search'\]:focus-within/,'搜索容器同样要被全站压制覆盖');
});
test('全站焦点不再使用主题蓝，也不靠边框、背景或阴影变化提示焦点',()=>{
 const source=readFileSync(new URL('../src/styles/global.scss',import.meta.url),'utf8');
 assert.match(source,/#app :focus\s*\{[^}]*outline-color:\s*currentColor\s*!important/);
 const inputBlock=source.match(/#app input:focus,\s*\n#app input:focus-visible[\s\S]*?\{([\s\S]*?)\}/);
 assert.ok(inputBlock,'需要统一重置输入焦点');
 assert.match(inputBlock[1],/outline:\s*none/);
 assert.doesNotMatch(inputBlock[1],/box-shadow|border-color/,'输入焦点不得靠辉光或边框变色提示');
 const noFocus=readFileSync(new URL('../src/styles/_no-focus-ring.scss',import.meta.url),'utf8');
 assert.match(noFocus,/#app :focus,[\s\S]*?outline:\s*none\s*!important/);
 assert.match(noFocus,/#app input:focus[\s\S]*?box-shadow:\s*none\s*!important/);
});
test('防回归：源码中任何 :focus 规则都不得再改边框、背景或阴影',()=>{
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
    if(/:hover|input-error|autofill/.test(sel))continue;
    if(/(border-color|box-shadow|background(?:-color)?)\s*:/.test(m[2]))bad.push(entry.name+' :: '+sel.slice(0,70));
   }
  }
 }
 walk(new URL('apps/',base));walk(new URL('client/src/',base));
 assert.deepEqual(bad,[],'焦点框又回到了源码里：'+bad.join(' | '));
});

