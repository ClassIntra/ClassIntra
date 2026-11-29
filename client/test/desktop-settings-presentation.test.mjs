import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(import.meta.url);
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var esbuild = createRequire(require.resolve('vite'))('esbuild');
var source = readFileSync(new URL('../src/components/DesktopSettingsPanel.vue', import.meta.url), 'utf8');
var descriptor = compiler.parse({ source: source, filename: 'DesktopSettingsPanel.vue' });
var compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: 'DesktopSettingsPanel.vue' });
var css = postcss.parse(descriptor.styles[0].content);
var widgetDefs = [];
['calendar', 'timetable', 'admin'].forEach(function(name) {
  var manifest = JSON.parse(readFileSync(new URL('../../apps/' + name + '/manifest.json', import.meta.url), 'utf8'));
  widgetDefs = widgetDefs.concat(manifest.frontend.widgets);
});
var themes = [{ id: 'light', name: '浅色', type: 'light' }, { id: 'dark', name: '深色', type: 'dark' }];
var focusSource = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
var focus = Function(focusSource.replace(/^export /gm, '') + '; return { bindControlledDialog: bindControlledDialog, releaseControlledDialogs: releaseControlledDialogs };')();
var dependencies = {
  AppNavBar: {}, IOSSwitch: {}, SystemSymbol: {},
  listWidgets: function() { return widgetDefs; },
  getWidgetDef: function(id) { return widgetDefs.filter(function(def) { return def.id === id; })[0]; },
  listThemes: function() { return themes; },
  bindControlledDialog: focus.bindControlledDialog, releaseControlledDialogs: focus.releaseControlledDialogs
};
var options = Function.apply(null, Object.keys(dependencies).concat(descriptor.script.content.replace(/^import .*;\s*$/gm, '').replace('export default', 'return'))).apply(null, Object.values(dependencies));
var render = Function(compiled.code.replace(/export \{ render, staticRenderFns \}/, '') + '; return { render: render, staticRenderFns: staticRenderFns };')();

function storeFor() {
  var store = {
    state: Vue.observable({
      settings: { theme: 'dark', showIconLabels: true, iconSize: 'large', desktopLayout: 'grid' },
      desktop: { rows: 6, layout: { pages: [{ id: 'page-home' }, { id: 'page-study' }] } },
      toast: {}, permissions: { manage_users: false }
    }),
    calls: [], moved: 0,
    getters: {
      'desktop/widgetsByPage': function(id) { return id === 'page-study' ? [{ id: 'widget-clock', type: 'clock', w: 2, h: 1 }] : []; },
      'auth/canManage': function(permission) { return !!store.state.permissions[permission]; }
    },
    commit: function(name, value) { this.calls.push(['commit', name, value]); },
    dispatch: function(name, value) { this.calls.push(['dispatch', name, value]); return Promise.resolve(this.moved); }
  };
  Object.defineProperty(store.getters, 'desktop/gridRows', { get: function() { return store.state.desktop.rows; } });
  return store;
}
function harness(props, data, watchers) {
  var store = storeFor();
  var confirmation = { calls: [], result: false };
  var vm = new Vue({
    props: options.props, propsData: Object.assign({ visible: true, totalPages: 2, currentPage: 1, maxPages: 9 }, props || {}),
    data: function() { return Object.assign(options.data.call(this), data || {}); },
    computed: options.computed, methods: options.methods, components: options.components,
    watch: watchers ? options.watch : {}, render: render.render, staticRenderFns: render.staticRenderFns,
    beforeCreate: function() {
      this.$store = store;
      this.$modal = { confirm: function(value) { confirmation.calls.push(value); return Promise.resolve(confirmation.result); } };
    }
  });
  return { vm: vm, store: store, confirmation: confirmation };
}
function nodes(node, predicate) {
  if (!node) return [];
  var children = node.componentOptions ? node.componentOptions.children : node.children;
  return (predicate(node) ? [node] : []).concat((children || []).flatMap(function(child) { return nodes(child, predicate); }));
}
function cls(node, value) { return (' ' + (node.data && node.data.staticClass || '') + ' ').indexOf(' ' + value + ' ') !== -1; }
function find(tree, value) { var node = nodes(tree, function(item) { return cls(item, value); })[0]; assert.ok(node, value); return node; }
function textOf(node) { return (node.text || '') + ((node.componentOptions ? node.componentOptions.children : node.children) || []).map(textOf).join(''); }
function button(tree, label) {
  var node = nodes(tree, function(item) { return item.tag === 'button' && ((item.data.attrs || {})['aria-label'] === label || textOf(item).replace(/\s+/g, '') === label.replace(/\s+/g, '')); })[0];
  assert.ok(node, label); return node;
}
function click(node) { node.data.on.click({ stopPropagation: function() {}, preventDefault: function() {} }); }
function declarations(selector) {
  var result = {};
  css.walkRules(function(rule) { if (rule.parent.type === 'root' && rule.selectors.indexOf(selector) !== -1) rule.walkDecls(function(decl) { result[decl.prop] = decl.value; }); });
  return result;
}
async function flush() { await Vue.nextTick(); await new Promise(function(resolve) { setImmediate(resolve); }); await Vue.nextTick(); }
function group(tree, label) { var node = nodes(tree, function(item) { return item.data && item.data.attrs && item.data.attrs.role === 'group' && item.data.attrs['aria-label'] === label; })[0]; assert.ok(node, label); return node; }

test('真实Vue2模板、脚本和scoped CSS编译，Chrome80不引入新语法、flex gap和新版CSS', function() {
  assert.deepEqual(compiled.errors, []);
  assert.deepEqual(compiler.compileStyle({ source: descriptor.styles[0].content, filename: 'DesktopSettingsPanel.vue', id: 'desktop-settings-test', scoped: true }).errors, []);
  [descriptor.script.content, compiled.code].forEach(function(code) { assert.doesNotThrow(function() { esbuild.transformSync(code, { loader: 'js', target: 'chrome80' }); }); });
  assert.doesNotMatch(descriptor.styles[0].content, /:has\(|\binset\s*:|\baspect-ratio\s*:|\d+dvh\b/);
  css.walkRules(function(rule) {
    if (rule.nodes.some(function(decl) { return decl.prop === 'display' && /flex/.test(decl.value); })) assert.ok(!rule.nodes.some(function(decl) { return /^(gap|row-gap|column-gap)$/.test(decl.prop); }), rule.selector);
  });
});

test('设置是具名模态、标题显式可见，横屏双列而窄屏顺序阅读，初次渲染绝不写用户配置', function() {
  var env = harness(); var vm = env.vm; var before = JSON.stringify(env.store.state);
  try {
    var tree = vm._render();
    var panel = find(tree, 'desktop-settings-panel');
    assert.equal((panel.data.attrs || {}).role, 'dialog');
    assert.equal((panel.data.attrs || {})['aria-modal'], 'true');
    assert.equal((panel.data.attrs || {})['aria-label'], '桌面设置');
    var nav = nodes(tree, function(node) { return node.componentOptions && node.componentOptions.tag === 'AppNavBar'; })[0];
    assert.notEqual(nav.data.attrs['show-title'], true, '标题属于可滚动正文，不再制造导航占位');
    assert.match(textOf(find(tree, 'desktop-settings-heading')), /桌面设置/);
    assert.equal(nav.data.attrs['show-back'], false);
    assert.equal(declarations('.settings-content').display, 'grid');
    assert.equal(declarations('.settings-panel-body')['overflow-y'], 'auto');
    assert.equal(declarations('.settings-panel-body')['min-height'], '0');
    var narrow;
    css.walkAtRules('media', function(at) { if (at.params === '(max-width: 760px)') at.walkRules(function(rule) { if (rule.selector === '.settings-content') rule.walkDecls('grid-template-columns', function(decl) { narrow = decl.value; }); }); });
    assert.equal(narrow, 'minmax(0, 1fr)');
    assert.equal(JSON.stringify(env.store.state), before);
    assert.deepEqual(env.store.calls, []);
  } finally { vm.$destroy(); }
});

test('布局、全部四档密度和三档尺寸通过真实分段按钮保持原提交，迁移提示保留', async function() {
  var env = harness(); var vm = env.vm; env.store.moved = 3;
  try {
    var tree = vm._render();
    var layout = nodes(group(tree, '布局模式'), function(node) { return node.tag === 'button'; });
    assert.equal(layout.length, 2); click(layout[1]);
    var density = nodes(group(tree, '图标密度'), function(node) { return node.tag === 'button'; });
    assert.deepEqual(density.map(function(node) { return textOf(node); }), ['6×4', '6×5', '6×6', '6×7']);
    density.forEach(click);
    var sizes = nodes(group(tree, '图标大小'), function(node) { return node.tag === 'button'; });
    sizes.forEach(click);
    await flush();
    assert.deepEqual(env.store.calls.filter(function(call) { return call[1] !== 'toast/SHOW_TOAST'; }), [
      ['commit', 'settings/SET_DESKTOP_LAYOUT', 'dock'],
      ['dispatch', 'desktop/setGridRows', 4], ['dispatch', 'desktop/setGridRows', 5], ['dispatch', 'desktop/setGridRows', 6], ['dispatch', 'desktop/setGridRows', 7],
      ['commit', 'settings/SET_ICON_SIZE', 'small'], ['commit', 'settings/SET_ICON_SIZE', 'standard'], ['commit', 'settings/SET_ICON_SIZE', 'large']
    ]);
    assert.equal(env.store.calls.filter(function(call) { return call[1] === 'toast/SHOW_TOAST' && call[2].message.indexOf('3 个图标') !== -1; }).length, 4);
  } finally { vm.$destroy(); }
});

test('标签开关可命名且44px，主题保持真实id与选中语义；普通图形和分段使用单色', function() {
  var env = harness(); var vm = env.vm;
  try {
    var tree = vm._render();
    var labels = button(tree, '显示图标标签');
    assert.equal(labels.data.attrs.role, 'switch');
    assert.equal(labels.data.attrs['aria-checked'], 'true');
    click(labels);
    click(button(tree, '深色'));
    assert.deepEqual(env.store.calls, [['commit', 'settings/SET_SHOW_ICON_LABELS', false], ['dispatch', 'settings/setTheme', 'dark']]);
    assert.equal(button(tree, '深色').data.attrs['aria-pressed'], 'true');
    assert.equal(declarations('.settings-label-switch')['min-height'], '44px');
    assert.equal(declarations('.action-icon').background, 'transparent');
    assert.equal(declarations('.action-icon').color, 'var(--text-primary)');
    assert.doesNotMatch(descriptor.template.content, /fa-solid|fa-regular|<img|<canvas|<iframe/);
  } finally { vm.$destroy(); }
});

test('页增删边界、整理和完成/关闭保持父事件，重置取消不发事件且确认后只重置一次', async function() {
  var env = harness(); var vm = env.vm; var emitted = [];
  ['add-page', 'remove-page', 'tidy', 'done', 'close', 'reset'].forEach(function(name) { vm.$on(name, function() { emitted.push(name); }); });
  try {
    click(button(vm._render(), '添加桌面页')); click(button(vm._render(), '删除当前页')); click(button(vm._render(), '整理当前页'));
    vm.totalPages = 9; vm.onAddPage(); assert.equal(button(vm._render(), '添加桌面页').data.attrs.disabled, true);
    vm.totalPages = 1; vm.onRemovePage(); assert.equal(button(vm._render(), '删除当前页').data.attrs.disabled, true);
    click(button(vm._render(), '完成')); vm.onClose();
    assert.deepEqual(emitted, ['add-page', 'remove-page', 'tidy', 'done', 'close']);
    click(button(vm._render(), '重置桌面布局')); await flush(); assert.equal(emitted.indexOf('reset'), -1);
    assert.equal(env.confirmation.calls[0].cancelText, '取消');
    assert.match(env.confirmation.calls[0].message, /图标位置和文件夹/);
    env.confirmation.result = true;
    click(button(vm._render(), '重置桌面布局')); await flush();
    assert.equal(emitted.filter(function(name) { return name === 'reset'; }).length, 1);
  } finally { vm.$destroy(); }
});

test('小组件选择器按真实manifest权限筛选，默认/加宽为独立原生按钮且只传原pageId/type/w', function() {
  var env = harness({}, { showWidgetPicker: true }); var vm = env.vm;
  try {
    assert.equal(vm.currentPageId, 'page-study');
    assert.ok(!vm.availableWidgets.some(function(def) { return def.id === 'admin-user-ban'; }));
    var tree = vm._render(); var picker = find(tree, 'widget-picker');
    assert.equal((picker.data.attrs || {}).role, 'dialog'); assert.equal((picker.data.attrs || {})['aria-modal'], 'true');
    var select = button(tree, '添加时钟'); var wide = button(tree, '加宽添加时钟');
    [select, wide].forEach(function(control) {
      assert.equal(control.tag, 'button'); assert.equal(control.data.attrs.type, 'button');
      assert.equal(nodes(control, function(node) { return node !== control && node.tag === 'button'; }).length, 0);
    });
    click(select);
    assert.deepEqual(env.store.calls[0], ['dispatch', 'desktop/addWidget', { pageId: 'page-study', type: 'clock' }]);
    assert.equal(vm.showWidgetPicker, false);
    vm.showWidgetPicker = true; click(button(vm._render(), '加宽添加时钟'));
    assert.deepEqual(env.store.calls[1], ['dispatch', 'desktop/addWidget', { pageId: 'page-study', type: 'clock', w: 4 }]);
    click(button(vm._render(), '移除时钟'));
    assert.deepEqual(env.store.calls[2], ['dispatch', 'desktop/removeWidget', { pageId: 'page-study', widgetId: 'widget-clock' }]);
    env.store.state.permissions.manage_users = true;
    assert.ok(vm.availableWidgets.some(function(def) { return def.id === 'admin-user-ban'; }));
    var def = dependencies.getWidgetDef('clock'); var max = def.maxSize.w;
    def.maxSize.w = 3; assert.deepEqual(vm.widenSize(def), { w: 3, h: 1 }); def.maxSize.w = max;
  } finally { vm.$destroy(); }
});

test('再次打开设置和选择器会读取最新真实注册表，不固化首次缓存或写设置', async function() {
  var env = harness(); var vm = env.vm;
  var oldThemes = themes; var oldWidgets = widgetDefs;
  try {
    assert.equal(vm.availableThemes.length, 2);
    assert.ok(vm.availableWidgets.some(function(def) { return def.id === 'clock'; }));
    vm.visible = false;
    themes = oldThemes.slice(0, 1);
    widgetDefs = oldWidgets.filter(function(def) { return def.id !== 'clock'; });
    vm.visible = true; vm.showWidgetPicker = true;
    await flush();
    assert.equal(vm.availableThemes.length, 1, '已注销主题不应仍留在缓存列表');
    assert.ok(!vm.availableWidgets.some(function(def) { return def.id === 'clock'; }), '已注销小组件不应仍可添加');
    assert.deepEqual(env.store.calls, []);
  } finally { themes = oldThemes; widgetDefs = oldWidgets; vm.$destroy(); }
});

test('短屏选择器只滚动真实清单，固定工具可达，玻璃仅在工具层且进出不淡化祖先', function() {
  var env = harness({}, { showWidgetPicker: true });
  try {
    var tree = env.vm._render();
    assert.equal(declarations('.widget-picker')['max-height'], '100%');
    assert.equal(declarations('.widget-picker')['min-height'], '0');
    assert.equal(declarations('.widget-picker-body')['overflow-y'], 'auto');
    assert.equal(declarations('.widget-picker-body')['min-height'], '0');
    assert.equal(declarations('.widget-picker-header')['flex-shrink'], '0');
    assert.equal(declarations('.widget-picker-close')['min-height'], '44px');
    assert.equal(declarations('.widget-picker-select')['min-height'], '44px');
    assert.equal(declarations('.widget-picker-wide')['min-height'], '44px');
    ['desktop-settings-panel', 'settings-card', 'widget-picker', 'widget-picker-item'].forEach(function(value) {
      nodes(tree, function(node) { return cls(node, value); }).forEach(function(node) { assert.ok(!(node.data.directives || []).some(function(d) { return d.name === 'optical-glass'; })); });
    });
    css.walkRules(function(rule) {
      if (!/settings-panel-(?:enter|leave)|picker-slide/.test(rule.selector)) return;
      rule.walkDecls(function(decl) { assert.notEqual(decl.prop, 'opacity'); if (decl.prop === 'transition') assert.doesNotMatch(decl.value, /opacity/); });
    });
    assert.ok(parseFloat(declarations('.widget-picker-overlay')['z-index']) > 0);
  } finally { env.vm.$destroy(); }
});

function focusEnvironment(t, vm) {
  var oldDocument = globalThis.document;
  var listeners = {};
  var dialogs = [];
  var doc = {
    activeElement: null,
    documentElement: { contains: function(node) { return node && node.connected !== false; } },
    querySelectorAll: function() { return dialogs.filter(function(dialog) { return dialog.getClientRects().length; }); },
    addEventListener: function(type, handler) { (listeners[type] || (listeners[type] = [])).push(handler); },
    removeEventListener: function(type, handler) { listeners[type] = (listeners[type] || []).filter(function(value) { return value !== handler; }); }
  };
  function element(name, visible) {
    return { name: name, connected: true, getClientRects: function() { return !visible || visible() ? [{}] : []; }, focus: function() { doc.activeElement = this; (listeners.focusin || []).slice().forEach(function(handler) { handler({ target: doc.activeElement }); }); } };
  }
  var origin = element('origin'); var done = element('done'); var add = element('add'); var reset = element('reset');
  var close = element('close-picker'); var last = element('wide');
  function dialog(name, controls, visible) {
    var node = element(name, visible); node.contains = function(target) { return target === node || controls.indexOf(target) !== -1; }; node.querySelectorAll = function() { return controls; }; dialogs.push(node); return node;
  }
  var settings = dialog('settings', [done, add, reset], function() { return vm.visible; });
  var picker = dialog('picker', [close, last], function() { return vm.visible && vm.showWidgetPicker; });
  vm.$refs.settingsDialog = settings; vm.$refs.widgetPickerDialog = picker;
  globalThis.document = doc; doc.activeElement = origin;
  var disposed = false;
  function dispose() { if (disposed) return; disposed = true; if (options.beforeDestroy) options.beforeDestroy.call(vm); vm.$destroy(); globalThis.document = oldDocument; }
  t.after(dispose);
  function key(value, backwards) {
    var event = { key: value, shiftKey: !!backwards, preventDefault: function() {}, stopImmediatePropagation: function() { this.stopped = true; } };
    for (var handler of (listeners.keydown || []).slice()) { handler(event); if (event.stopped) break; }
  }
  return { doc: doc, origin: origin, add: add, reset: reset, close: close, last: last, settings: settings, picker: picker, key: key, listeners: listeners, dispose: dispose, externalDialog: function() { return dialog('confirm', [], function() { return true; }); } };
}

test('设置与选择器真实焦点循环，Escape先关选择器再关闭设置并按层归还入口', async function(t) {
  var env = harness({}, {}, true); var vm = env.vm; var focusEnv = focusEnvironment(t, vm); var closed = 0;
  vm.$on('close', function() { closed++; vm.visible = false; });
  assert.equal(typeof options.mounted, 'function'); options.mounted.call(vm); await flush();
  assert.equal(focusEnv.doc.activeElement, focusEnv.settings);
  focusEnv.reset.focus(); focusEnv.key('Tab'); assert.equal(focusEnv.doc.activeElement.name, 'done');
  focusEnv.add.focus(); click(button(vm._render(), '添加小组件')); await flush();
  assert.equal(focusEnv.doc.activeElement, focusEnv.picker);
  focusEnv.last.focus(); focusEnv.key('Tab'); assert.equal(focusEnv.doc.activeElement, focusEnv.close);
  focusEnv.key('Escape'); await flush();
  assert.equal(vm.showWidgetPicker, false); assert.equal(closed, 0); assert.equal(focusEnv.doc.activeElement, focusEnv.add);
  focusEnv.key('Escape'); await flush();
  assert.equal(closed, 1); assert.equal(focusEnv.doc.activeElement, focusEnv.origin);
  assert.equal((focusEnv.listeners.keydown || []).length, 0);
});

test('快速开关、父层隐藏和销毁均不留选择器或键盘监听', async function(t) {
  var env = harness({}, {}, true); var vm = env.vm; var focusEnv = focusEnvironment(t, vm);
  assert.equal(typeof options.mounted, 'function'); options.mounted.call(vm); await flush();
  vm.showWidgetPicker = true; vm.showWidgetPicker = false; await flush();
  assert.equal((focusEnv.listeners.keydown || []).length, 1);
  vm.showWidgetPicker = true; await flush();
  vm.visible = false; await flush();
  assert.equal(vm.showWidgetPicker, false);
  assert.equal((focusEnv.listeners.keydown || []).length, 0);
  vm.visible = true; await flush();
  vm.showWidgetPicker = true; await flush();
  focusEnv.dispose();
  assert.equal((focusEnv.listeners.keydown || []).length, 0);
  assert.equal((focusEnv.listeners.focusin || []).length, 0);
});

test('重置确认处于最上层时设置页Escape不会抢先关闭，层级仍低于系统确认', async function(t) {
  var env = harness({}, {}, true); var vm = env.vm; var focusEnv = focusEnvironment(t, vm); var closed = 0;
  vm.$on('close', function() { closed++; });
  assert.equal(typeof options.mounted, 'function'); options.mounted.call(vm); await flush();
  focusEnv.externalDialog().focus();
  focusEnv.key('Escape'); await flush();
  assert.equal(closed, 0);
  assert.ok(Number(declarations('.desktop-settings-overlay')['z-index']) < 10001);
});
