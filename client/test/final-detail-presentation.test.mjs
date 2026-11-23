import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url),compiler=require('vue/compiler-sfc'),postcss=require('postcss');
function component(name){const source=readFileSync(new URL('../src/components/'+name+'.vue',import.meta.url),'utf8'),parts=compiler.parse({source,filename:name+'.vue'});return{parts,css:postcss.parse(parts.styles[0].content)};}
function declarations(css,selector){const values={};css.walkRules(rule=>{if(rule.parent.type==='root'&&rule.selectors.includes(selector))rule.walkDecls(d=>values[d.prop]=d.value);});return values;}
const confirm=component('ConfirmDialog'),modal=component('ModalDialog');

test('确认框接收空说明时仍可渲染，不因长文案样式判断抛错',()=>{
 const Vue=require('vue'),compiled=compiler.compileTemplate({source:confirm.parts.template.content,filename:'ConfirmDialog.vue'});
 const rendered=Function(compiled.code+';return {render:render,staticRenderFns:staticRenderFns};')();
 const options=Function('focusDialog',confirm.parts.script.content.replace(/^import .*;\s*$/gm,'').replace('export default','return'))(()=>()=>{});
 const errors=[],previous=Vue.config.errorHandler;Vue.config.errorHandler=error=>errors.push(error);
 const vm=new Vue({...options,...rendered,propsData:{visible:true,message:null}});
 try{vm._render();assert.deepEqual(errors,[]);}finally{vm.$destroy();Vue.config.errorHandler=previous;}
});

test('长确认说明仅在正文滚动，标题与操作保留，不能整块裁掉按钮',()=>{
 const panel=declarations(confirm.css,'.confirm-box');
 assert.equal(panel.display,'flex');assert.equal(panel['flex-direction'],'column');assert.equal(panel.outline,'none');
 for(const selector of ['.confirm-message','.confirm-html']){
  assert.equal(declarations(confirm.css,selector)['overflow-y'],'auto');
  assert.equal(declarations(confirm.css,selector)['min-height'],'0');
 }
 assert.equal(declarations(confirm.css,'.confirm-actions')['flex-shrink'],'0');
});

test('真实确认组件接入Regular，不能因旧类名漏掉信息面板材质',()=>{
 const css=postcss.parse(readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8').replace(/^[ \t]*\/\/.*$/gm,''));
 assert.equal(declarations(css,'#app .confirm-overlay > .confirm-box').background,'var(--ci-panel-fill)');
 assert.match(declarations(css,'#app .confirm-overlay > .confirm-box')['backdrop-filter'],/var\(--ci-panel-blur\)/);
});

test('确认按钮悬停不能变成白字浅色底；危险按钮使用独立高对比填色',()=>{
 assert.equal(declarations(confirm.css,'.btn-danger').background,'var(--ci-destructive-fill)');
 assert.equal(declarations(confirm.css,'.btn-danger:hover').background,'var(--ci-destructive-pressed)');
 assert.equal(declarations(confirm.css,'.btn-primary-confirm:hover').background,'var(--ci-action-fill)');
 assert.equal(declarations(modal.css,'.modal-btn-alert:hover').background,'var(--ci-action-fill)');
 assert.equal(declarations(modal.css,'.modal-btn-confirm.modal-btn-confirm:hover').background,'var(--ci-action-fill)');
 assert.equal(declarations(modal.css,'.modal-btn-cancel').color,'var(--text-primary)');
 const source=readFileSync(new URL('../src/styles/_system-ui.scss',import.meta.url),'utf8');
 for(const name of ['--ci-destructive-fill','--ci-destructive-pressed']){
  const color=source.match(new RegExp(name+':\\s*(#[\\da-f]{6})','i'))?.[1];assert.ok(color,name);
  const c=color.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4));
  assert.ok(1.05/(.2126*c[0]+.7152*c[1]+.0722*c[2]+.05)>=4.5,color+'白字对比不足');
 }
});

test('两种玻璃弹窗只过渡遮罩背景和面板位移，不淡化整层玻璃',()=>{
 for(const page of [confirm,modal]){
  for(const selector of ['.modal-fade-enter','.modal-fade-leave-to']){
   assert.equal(declarations(page.css,selector).opacity,'1','需要覆盖全局旧淡化规则');
   assert.equal(declarations(page.css,selector).transform,'none','遮罩不能整屏缩放');
  }
  page.css.walkAtRules('keyframes',rule=>rule.walkDecls('opacity',()=>assert.fail('玻璃面板不能用opacity关键帧')));
  assert.deepEqual(compiler.compileTemplate({source:page.parts.template.content,filename:'dialog.vue'}).errors,[]);
  assert.deepEqual(compiler.compileStyle({source:page.parts.styles[0].content,filename:'dialog.vue',id:'dialog-final',scoped:true}).errors,[]);
  let reduced=false;
  page.css.walkAtRules('media',rule=>{if(rule.params==='(prefers-reduced-motion: reduce)')rule.walkDecls('transform',d=>{if(d.value==='none')reduced=true;});});
  assert.ok(reduced,'减动态应直接取消空间变形，而不是只缩短时长');
 }
});

test('浏览器滚动工具区给每个独立圆钮的阴影留出内边，不得裁成方边',()=>{
 const source=readFileSync(new URL('../src/views/Browser.vue',import.meta.url),'utf8'),parts=compiler.parse({source,filename:'Browser.vue'}),css=postcss.parse(parts.styles[0].content);
 assert.equal(declarations(css,'.browser-tools-scroll').padding,'16px');
 assert.equal(declarations(css,'.browser-tools-scroll').margin,'-16px');
 assert.equal(declarations(css,'.browser-tools-scroll')['overflow-x'],'auto');
 assert.equal(declarations(css,'.browser-tools').background,'transparent');
});

test('帖子详情沿用44px纯箭头返回与独立玻璃操作，不保留旧返回字样和整条底板',()=>{
 const source=readFileSync(new URL('../../apps/community/frontend/Community.vue',import.meta.url),'utf8'),parts=compiler.parse({source,filename:'Community.vue'}),css=postcss.parse(parts.styles[0].content);
 const tree=compiler.compileTemplate({source:parts.template.content,filename:'Community.vue'}).ast;
 function find(node){if(node.attrsMap?.class==='full-detail-back')return node;for(const c of node.children||[]){const found=find(c);if(found)return found;}}
 const back=find(tree);assert.ok(back);assert.ok(Object.hasOwn(back.attrsMap,'v-optical-glass'));
 assert.equal(back.attrsMap['aria-label'],'返回帖子列表');assert.ok(!back.children.some(c=>c.tag==='span'));
 assert.equal(declarations(css,'.full-detail-back').width,'44px');assert.equal(declarations(css,'.full-detail-header').background,'transparent');
 assert.equal(declarations(css,'.full-detail-header')['backdrop-filter'],'none');
});
