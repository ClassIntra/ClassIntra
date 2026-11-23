import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const chat = readFileSync(new URL('../../apps/chat/frontend/Chat.vue', import.meta.url), 'utf8');
const emoji = readFileSync(new URL('../src/components/EmojiPicker.vue', import.meta.url), 'utf8');
const shared = readFileSync(new URL('../src/styles/_system-ui.scss', import.meta.url), 'utf8');
const parse = (source, filename) => compiler.parse({ source, filename });
const chatParts = parse(chat, 'Chat.vue');
const emojiParts = parse(emoji, 'EmojiPicker.vue');
const calls = [];
const options = Function('filterRenderable', 'bindControlledDialog', 'releaseControlledDialogs',
  emojiParts.script.content.replace(/^import .*;\s*$/gm, '').replace('export default', 'return')
)(value => value, (...args) => calls.push(args), () => {});
const result = compiler.compileTemplate({ source: emojiParts.template.content, filename: 'EmojiPicker.vue' });
const render = Function(result.code.replace(/export \{ render, staticRenderFns \}/, '') + '; return { render, staticRenderFns };')();
function walk(node, predicate) {
  if (!node) return [];
  return (predicate(node) ? [node] : []).concat(...(node.children || node.componentOptions?.children || []).map(child => walk(child, predicate)));
}
function rules(parts, selector) {
  const out = {};
  postcss.parse(parts.styles[0].content).walkRules(rule => {
    if (rule.parent.type === 'atrule' || !rule.selector.split(',').map(s => s.trim()).includes(selector)) return;
    rule.walkDecls(decl => out[decl.prop] = decl.value);
  });
  return out;
}

test('搜索仅一层光学材质，命中导航与输入控件在短屏上可达', () => {
  assert.match(chat, /v-optical-glass[^>]*class="chat-search-bar"/);
  assert.match(chat, /aria-label="搜索此会话消息"/);
  assert.match(chat, /@keydown\.esc\.stop\.prevent="closeSearch"/);
  assert.match(chat, /aria-label="上一条匹配消息"/);
  assert.match(chat, /aria-label="下一条匹配消息"/);
  assert.equal(rules(chatParts, '.search-input-wrap').background, 'transparent');
  assert.equal(rules(chatParts, '.search-nav-btn')['min-height'], '44px');
  assert.equal(rules(chatParts, '.chat-search-bar')['flex-wrap'], 'wrap');
});

test('输入区的光学底板是弹层的兄弟层，不让表情和加号再次叠在 backdrop root 内', () => {
  assert.match(chat, /v-optical-glass[^>]*class="chat-input-surface"/);
  assert.doesNotMatch(shared, /\.chat-input-area[^{}]*\{[^}]*backdrop-filter/s);
  assert.match(chat, /v-optical-glass[^>]*class="plus-menu"[^>]*role="dialog"/);
  assert.match(chat, /@close="showEmoji = false"/);
  assert.match(chat, /composer-popover-dismiss/);
  assert.match(chat, /'chat-input-area--popover': showEmoji \|\| showPlusMenu/);
  assert.ok(parseInt(rules(chatParts, '.chat-input-area--popover')['z-index'], 10) > 100, '短屏弹层覆盖会话悬浮工具，不能只在几何上可见却点不到关闭');
  assert.equal(rules(chatParts, '.plus-menu').position, 'absolute');
  assert.equal(rules(chatParts, '.plus-menu').bottom, '60px');
  assert.ok(parseFloat(rules(chatParts, '.plus-item')['min-height']) >= 44);
  assert.equal(rules(chatParts, '.money-modal').width, '320px', '输入布局修改不能误删既有业务弹层样式');
});

test('表情分类有选中语义、单层材质、44px网格和完整的原始分类内容', () => {
  assert.deepEqual(result.errors, []);
  const vm = new Vue({ ...options, ...render, propsData: { visible: true }, mounted: [], watch: {} });
  const tree = vm._render();
  assert.equal(tree.data.attrs.role, 'dialog');
  assert.ok(tree.data.directives.some(d => d.name === 'optical-glass' && d.value.variant === 'regular'));
  const tabs = walk(tree, n => n.tag === 'button' && n.data?.attrs?.role === 'tab');
  assert.equal(tabs.length, 5);
  assert.equal(tabs[0].data.attrs['aria-selected'], 'true');
  assert.ok(tabs.every(n => n.data.attrs['aria-label']));
  let value;
  vm.$on('select', item => value = item);
  vm.selectEmoji('😂');
  assert.equal(value, '😂');
  vm.activeCategory = 'gestures';
  assert.ok(vm.currentEmojis.includes('👍'));
  vm.activeCategory = 'more';
  assert.ok(vm.currentEmojis.length > 40);
  assert.equal(rules(emojiParts, '.emoji-btn')['min-height'], '44px');
  assert.equal(rules(emojiParts, '.emoji-grid')['overflow-y'], 'auto');
  vm.$destroy();
});

test('表情弹层绑定 Escape / 焦点恢复，关闭不吞选择和原始输入', () => {
  assert.equal(typeof options.methods.syncDialogFocus, 'function');
  const vm = { visible: true, $refs: {} };
  calls.length = 0;
  options.methods.syncDialogFocus.call(vm);
  assert.equal(calls[0][0], vm);
  assert.equal(calls[0][2], true);
  assert.equal(calls[0][3], 'picker');
  assert.match(chat, /showPlusMenu: function\(active\)/);
  assert.match(chat, /bindControlledDialog\(this, 'composerPlus'/);
});

test('表情入口与面板同属输入胶囊，发送改为胶囊内44px上箭头控件而非文字主按钮', () => {
  const compiled = compiler.compileTemplate({ source: chatParts.template.content, filename: 'Chat.vue' });
  function find(node, cls) {
    if (node?.attrsMap?.class?.split(' ').includes(cls)) return node;
    return (node?.children || []).map(child => find(child, cls)).find(Boolean);
  }
  const field = find(compiled.ast, 'composer-field');
  assert.ok(field);
  assert.ok(find(field, 'emoji-toggle'));
  const send = find(field, 'send-btn');
  assert.equal(send.attrsMap['aria-label'], '发送消息');
  assert.ok(send.children.some(n => n.tag === 'span' && n.children.some(s => s.attrsMap?.name === 'arrow-up')));
  assert.doesNotMatch(send.attrsMap.class, /ios27-btn--filled/);
  assert.match(emojiParts.styles[0].content, /right:\s*44px/);
  ['.composer-field', '.chat-search-bar', '.search-input-wrap'].forEach(selector => {
    assert.match(rules(chatParts, selector)['border-radius'], /var\(--(?:ci-)?radius-/);
  });
  assert.match(rules(emojiParts, '.emoji-btn')['border-radius'], /var\(--(?:ci-)?radius-/);
});
