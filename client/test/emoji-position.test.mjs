import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(import.meta.url);
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var esbuild = createRequire(require.resolve('vite'))('esbuild');
var emojiSource = readFileSync(new URL('../src/components/EmojiPicker.vue', import.meta.url), 'utf8');
var chatSource = readFileSync(new URL('../../apps/chat/frontend/Chat.vue', import.meta.url), 'utf8');
var emoji = compiler.parse({ source: emojiSource, filename: 'EmojiPicker.vue' });
var chat = compiler.parse({ source: chatSource, filename: 'Chat.vue' });
var emojiTemplate = compiler.compileTemplate({ source: emoji.template.content, filename: 'EmojiPicker.vue' });
var chatTemplate = compiler.compileTemplate({ source: chat.template.content, filename: 'Chat.vue', compilerOptions: { outputSourceRange: true } });
var focusSource = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
var focus = Function(focusSource.replace(/^export /gm, '') + '; return { bindControlledDialog: bindControlledDialog, releaseControlledDialogs: releaseControlledDialogs };')();
var options = Function('filterRenderable', 'bindControlledDialog', 'releaseControlledDialogs', emoji.script.content.replace(/^import .*;\s*$/gm, '').replace('export default', 'return'))(
  function(values) { return values; }, focus.bindControlledDialog, focus.releaseControlledDialogs
);
var render = Function(emojiTemplate.code.replace(/export \{ render, staticRenderFns \}/, '') + '; return { render: render, staticRenderFns: staticRenderFns };')();
var css = postcss.parse(emoji.styles[0].content);

function declarations(selector, height) {
  var result = {};
  css.walkRules(function(rule) {
    if (rule.selectors.indexOf(selector) === -1) return;
    if (rule.parent.type === 'atrule') {
      var max = rule.parent.params.match(/^\(max-height:\s*(\d+)px\)$/);
      if (!max || height > Number(max[1])) return;
    }
    rule.walkDecls(function(decl) { result[decl.prop] = decl.value; });
  });
  return result;
}
function events(target) {
  target.listeners = {};
  target.addEventListener = function(type, handler, capture) { (this.listeners[type] || (this.listeners[type] = [])).push({ handler: handler, capture: capture }); };
  target.removeEventListener = function(type, handler) { this.listeners[type] = (this.listeners[type] || []).filter(function(item) { return item.handler !== handler; }); };
  target.emit = function(type, event) { (this.listeners[type] || []).slice().forEach(function(item) { item.handler(event || { target: target }); }); };
  return target;
}
function numeric(value, viewport, fallback) {
  if (!value) return fallback;
  var calc = String(value).match(/^calc\(100vh - (\d+)px\)$/);
  return calc ? viewport - Number(calc[1]) : parseFloat(value);
}
function environment(t, width, height, bounds) {
  var oldWindow = globalThis.window;
  var oldDocument = globalThis.document;
  var frames = new Map();
  var frameId = 0;
  var observers = [];
  var win = events({ innerWidth: width, innerHeight: height });
  win.visualViewport = events({ width: width, height: height, offsetTop: 0, offsetLeft: 0 });
  win.requestAnimationFrame = function(handler) { frames.set(++frameId, handler); return frameId; };
  win.cancelAnimationFrame = function(id) { frames.delete(id); };
  win.ResizeObserver = function(handler) {
    this.handler = handler;
    this.observed = [];
    this.observe = function(node) { this.observed.push(node); };
    this.disconnect = function() { this.disconnected = true; };
    observers.push(this);
  };
  var anchor = { getBoundingClientRect: function() { return Object.assign({}, bounds); } };
  var doc = events({ defaultView: win, activeElement: null, documentElement: { clientWidth: width, clientHeight: height, contains: function(node) { return node && node.connected !== false; } } });
  var root;
  var vm;
  function control(name) {
    return {
      name: name, connected: true,
      getClientRects: function() { return vm.visible ? [{}] : []; },
      focus: function() { doc.activeElement = this; doc.emit('focusin', { target: this }); }
    };
  }
  var trigger = control('emoji-trigger');
  var close = control('close');
  var tab = control('category');
  var last = control('last-emoji');
  var classNames = new Set();
  root = {
    style: {}, ownerDocument: doc,
    classList: { add: function(name) { classNames.add(name); }, remove: function(name) { classNames.delete(name); }, toggle: function(name, active) { if (active) classNames.add(name); else classNames.delete(name); } },
    contains: function(node) {
      if (node === win || node === win.visualViewport) throw new TypeError('Node.contains只接受DOM节点');
      return node === root || [close, tab, last].indexOf(node) !== -1;
    },
    querySelectorAll: function() { return [close, tab, last]; },
    getClientRects: function() { return vm.visible ? [{}] : []; },
    focus: function() { doc.activeElement = root; doc.emit('focusin', { target: root }); },
    getBoundingClientRect: function() {
      var fallback = declarations('.emoji-picker', win.innerHeight);
      var panelHeight = Math.min(380, numeric(root.style.maxHeight || fallback['max-height'], win.innerHeight, 380));
      var panelWidth = numeric(root.style.width, win.innerWidth, Math.min(352, win.innerWidth - 32));
      var top = root.style.top ? parseFloat(root.style.top) : fallback.position === 'absolute' ? bounds.top - 16 - panelHeight : numeric(fallback.top, win.innerHeight, 8);
      var left = root.style.left ? parseFloat(root.style.left) : bounds.right - 44 - panelWidth;
      return { top: top, bottom: top + panelHeight, left: left, right: left + panelWidth, width: panelWidth, height: panelHeight };
    }
  };
  doc.querySelectorAll = function() { return vm && vm.visible ? [root] : []; };
  win.getComputedStyle = function() { return { paddingTop: '8px', paddingBottom: '12px' }; };
  globalThis.window = win;
  globalThis.document = doc;
  vm = new Vue({ props: options.props, propsData: { visible: true, anchor: function() { return anchor; } }, data: options.data, computed: options.computed, methods: options.methods, watch: options.watch, render: render.render, staticRenderFns: render.staticRenderFns });
  vm.$refs.picker = root;
  vm.$el = root;
  doc.activeElement = trigger;
  function flushFrames() { var pending = Array.from(frames.values()); frames.clear(); pending.forEach(function(handler) { handler(); }); }
  var disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    options.beforeDestroy.call(vm);
    vm.$destroy();
    globalThis.window = oldWindow;
    globalThis.document = oldDocument;
  }
  t.after(dispose);
  return { vm: vm, win: win, doc: doc, root: root, anchor: anchor, bounds: bounds, trigger: trigger, close: close, last: last, observers: observers, frames: frames, flushFrames: flushFrames, dispose: dispose };
}
async function mount(env) { options.mounted.call(env.vm); await Vue.nextTick(); env.flushFrames(); await Vue.nextTick(); }
function within(env) {
  var rect = env.root.getBoundingClientRect();
  var viewport = env.win.visualViewport;
  assert.ok(rect.top >= viewport.offsetTop + 8, '面板顶部 ' + rect.top + ' 超出可视视口');
  assert.ok(rect.bottom <= viewport.offsetTop + viewport.height - 8, '面板底部 ' + rect.bottom + ' 超出可视视口');
  assert.ok(rect.left >= viewport.offsetLeft + 8);
  assert.ok(rect.right <= viewport.offsetLeft + viewport.width - 8);
  return rect;
}
function find(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  for (var child of node.children || []) { var result = find(child, predicate); if (result) return result; }
  return null;
}

test('360px短屏加120px输入框：按真实锚点收拢到8px安全边，分类关闭保持44px且网格滚动', async function(t) {
  var env = environment(t, 960, 360, { left: 320, right: 920, top: 152, bottom: 276, width: 600, height: 124 });
  await mount(env);
  within(env);
  assert.equal(declarations('.emoji-picker', 360).position, 'fixed');
  assert.equal(declarations('.emoji-close', 360)['min-height'], '44px');
  assert.equal(declarations('.emoji-tab', 360)['min-height'], '44px');
  assert.equal(declarations('.emoji-grid', 360)['min-height'], '0');
  assert.equal(declarations('.emoji-grid', 360)['overflow-y'], 'auto');
  assert.match(declarations('.emoji-grid', 360).flex, /1/);
});

test('输入增高、窗口resize、祖先scroll及visualViewport移动后重测锚点而非沿用固定bottom', async function(t) {
  var env = environment(t, 960, 600, { left: 320, right: 920, top: 530, bottom: 578, width: 600, height: 48 });
  await mount(env);
  var first = within(env);
  assert.ok(first.bottom <= env.bounds.top - 8, '有空间时面板应位于输入上方');
  env.bounds.top = 450;
  env.bounds.height = 128;
  assert.ok(env.observers.some(function(observer) { return observer.observed.indexOf(env.anchor) !== -1; }), '实际输入胶囊应被观察');
  env.observers.forEach(function(observer) { observer.handler([]); });
  env.flushFrames();
  assert.ok(within(env).bottom <= env.bounds.top - 8);
  env.win.innerHeight = 360;
  env.win.visualViewport.height = 360;
  env.bounds.top = 152;
  env.win.emit('resize');
  env.flushFrames();
  within(env);
  env.bounds.left = -40;
  env.bounds.right = 280;
  env.doc.emit('scroll', { target: env.doc });
  env.win.emit('scroll', { target: env.doc });
  env.flushFrames();
  within(env);
  env.win.visualViewport.height = 240;
  env.win.visualViewport.width = 375;
  env.win.visualViewport.offsetTop = 44;
  env.win.visualViewport.offsetLeft = 12;
  env.win.visualViewport.emit('resize');
  env.win.visualViewport.emit('scroll');
  env.flushFrames();
  within(env);
  env.win.visualViewport.width = 320;
  env.win.visualViewport.emit('resize'); env.flushFrames();
  var narrow = within(env);
  assert.ok(narrow.width <= 304);
  assert.match(declarations('.emoji-grid', 360)['grid-template-columns'], /repeat\(auto-fit, minmax\(44px, 1fr\)\)/, '列数跟随实际面板宽度，不依赖布局视口媒体查询');
});

test('重定位保留焦点和选择原文，隐藏/销毁释放监听、ResizeObserver及未执行帧', async function(t) {
  var env = environment(t, 375, 360, { left: 20, right: 355, top: 152, bottom: 276, width: 335, height: 124 });
  await mount(env);
  assert.equal(env.doc.activeElement, env.root);
  env.last.focus();
  env.win.emit('resize'); env.flushFrames();
  assert.equal(env.doc.activeElement, env.last, '重定位不能重新绑定或重置模态焦点');
  var selected;
  env.vm.$on('select', function(value) { selected = value; });
  var tree = env.vm._render();
  var emojiButton = find(tree, function(node) { return node.tag === 'button' && node.data.attrs && node.data.attrs['aria-label'] === '😂'; });
  assert.ok(emojiButton);
  emojiButton.data.on.click();
  assert.equal(selected, '😂');
  env.vm.visible = false;
  await Vue.nextTick();
  assert.equal(env.doc.activeElement, env.trigger);
  assert.equal((env.win.listeners.resize || []).length, 0);
  assert.equal((env.win.listeners.scroll || []).length, 0);
  assert.ok(env.observers.every(function(observer) { return observer.disconnected; }));
  env.vm.visible = true;
  await Vue.nextTick(); env.flushFrames(); await Vue.nextTick();
  env.win.emit('resize');
  env.dispose();
  assert.equal(env.frames.size, 0);
  assert.equal((env.win.visualViewport.listeners.resize || []).length, 0);
  assert.equal((env.doc.listeners.keydown || []).length, 0);
  assert.equal((env.doc.listeners.focusin || []).length, 0);
});

test('同一tick重新绑定锚点时迟到定位任务失效，不留下多余ResizeObserver', async function(t) {
  var env = environment(t, 960, 360, { left: 320, right: 920, top: 152, bottom: 276, width: 600, height: 124 });
  options.mounted.call(env.vm);
  assert.equal(typeof env.vm.startPositionTracking, 'function');
  env.vm.startPositionTracking();
  await Vue.nextTick(); env.flushFrames(); await Vue.nextTick();
  assert.equal(env.observers.length, 1);
  assert.equal((env.win.listeners.resize || []).length, 1);
  within(env);
  env.dispose();
  assert.ok(env.observers.every(function(observer) { return observer.disconnected; }));
});

test('Chat传入实际胶囊锚点，120px自动增高后明确重定位，选择仍追加原文并回焦输入', async function() {
  var compiled = chatTemplate.ast;
  var picker = find(compiled, function(node) { return node.tag === 'EmojiPicker'; });
  assert.ok(picker);
  assert.equal(picker.attrsMap[':anchor'], 'emojiAnchor');
  assert.equal(picker.attrsMap.ref, 'emojiPicker');
  var field = find(compiled, function(node) { return node.attrsMap && node.attrsMap.class === 'composer-field'; });
  assert.equal(field.attrsMap.ref, 'composerField');
  function method(name) {
    var match = chat.script.content.match(new RegExp('    ' + name + ': (function\\([^)]*\\) \\{[\\s\\S]*?\\n    \\}),'));
    assert.ok(match, name);
    return Function('return (' + match[1] + ')')();
  }
  var focused = 0;
  var measured = 0;
  var input = { style: {}, scrollHeight: 160, focus: function() { focused++; } };
  var anchor = {};
  var context = {
    inputText: '原消息', showEmoji: true,
    $refs: { composerInput: input, composerField: anchor, emojiPicker: { updatePosition: function() { measured++; } } },
    $el: { querySelector: function() { return input; } },
    $nextTick: function(callback) { callback.call(context); }
  };
  assert.equal(method('emojiAnchor').call(context), anchor);
  method('autoResizeInput').call(context);
  assert.equal(input.style.height, '120px');
  assert.equal(measured, 1);
  method('insertEmoji').call(context, '😂');
  assert.equal(context.inputText, '原消息😂');
  assert.equal(context.showEmoji, false);
  assert.equal(focused, 1);
});

test('真实Vue2模板、handlers、scoped CSS与Chrome80脚本编译不依赖新CSS或新依赖', function() {
  [emoji, chat].forEach(function(descriptor) {
    var compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: 'composer.vue' });
    assert.deepEqual(compiled.errors, []);
    assert.deepEqual(compiler.compileStyle({ source: descriptor.styles[0].content, filename: 'composer.vue', id: 'emoji-position', scoped: true }).errors, []);
    [descriptor.script.content, compiled.code].forEach(function(code) { assert.doesNotThrow(function() { esbuild.transformSync(code, { target: 'chrome80', loader: 'js' }); }); });
  });
  assert.doesNotMatch(emoji.styles[0].content, /:has\(|(?:^|[;{\s])(?:inset|aspect-ratio)\s*:|\d+dvh\b/);
});
