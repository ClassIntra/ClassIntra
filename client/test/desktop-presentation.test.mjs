import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(import.meta.url);
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var esbuild = createRequire(require.resolve('vite'))('esbuild');
var originalWindow = globalThis.window;
globalThis.window = { innerWidth: 960, innerHeight: 600, devicePixelRatio: 1 };
test.after(function() { globalThis.window = originalWindow; });
var files = ['views/Desktop', 'components/AppIcon', 'components/DesktopContextMenu', 'components/DesktopFolderTile', 'components/DesktopFolderExpanded', 'components/DesktopPageIndicator'];
var modules = {};
var apps = {
  chat: { name: 'chat', label: '消息', icon: '/resources/public/icons/Chat.png', route: '/chat' },
  calendar: { name: 'calendar', label: '日历', icon: '/resources/public/icons/Calendar.png', route: '/calendar' }
};
var iconSource = readFileSync(new URL('../src/utils/icon-resolver.js', import.meta.url), 'utf8');
var iconModule = Function(iconSource.replace(/^import .*;\s*$/gm, '').replace(/^export /gm, '') + '; return { resolveAppIcon: resolveAppIcon, preloadIconUrls: preloadIconUrls };')();
var resolveAppIcon = iconModule.resolveAppIcon;
var wallpaperSource = readFileSync(new URL('../src/utils/wallpaper-bg.js', import.meta.url), 'utf8');
var wallpaperModule = Function(wallpaperSource.replace(/^export default[\s\S]*$/m, '').replace(/^export /gm, '') + '; return { isVideoWallpaper: isVideoWallpaper, resolveVideoWallpaperUrl: resolveVideoWallpaperUrl };')();
var dependencies = {
  resolveAppIcon: resolveAppIcon, api: {}, readState: {}, updateChecker: {},
  AppIcon: {}, DesktopFolderTile: {}, DesktopFolderExpanded: {}, DesktopPageIndicator: {},
  DesktopSettingsPanel: {}, DesktopContextMenu: {}, BirthdayCelebration: {},
  desktopDrag: {}, desktopGestures: {}, APP_REGISTRY: Object.values(apps),
  mergeMarketApps: function() {}, marketRegistry: {},
  getWidget: function() { return { component: { name: 'CalendarWidget' }, configSchema: { fields: [{ key: 'title', type: 'text', label: '标题' }] } }; },
  appOpenTransition: {}, prefetchRoutes: function() {}, ROUTE_APP_MAP: {},
  isVideoWallpaper: function(value) { return /\.mp4$/.test(value); },
  resolveVideoWallpaperUrl: wallpaperModule.resolveVideoWallpaperUrl,
  resolveStaticWallpaper: function(value) { return { backgroundImage: 'url(' + value + ')' }; },
  focusDialog: function() { return function() {}; }
};
files.forEach(function(file) {
  var filename = file + '.vue';
  var source = readFileSync(new URL('../src/' + filename, import.meta.url), 'utf8');
  var descriptor = compiler.parse({ source: source, filename: filename });
  var compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: filename });
  var options = Function.apply(null, Object.keys(dependencies).concat(descriptor.script.content.replace(/^import .*;\s*$/gm, '').replace('export default', 'return'))).apply(null, Object.values(dependencies));
  var render = Function(compiled.code.replace(/export \{ render, staticRenderFns \}/, '') + '; return { render: render, staticRenderFns: staticRenderFns };')();
  modules[file.split('/').pop()] = { filename: filename, descriptor: descriptor, compiled: compiled, options: options, render: render, css: postcss.parse(descriptor.styles[0].content) };
});

function storeFor(editing) {
  return {
    state: {
      auth: { user: {} },
      settings: { wallpaper: '/my-wallpaper.jpg', iconSize: 'large', showIconLabels: true },
      desktop: { currentPage: 0, widgetRefreshKey: 0, appBadges: {}, layout: {
        pages: [{ id: 'page-1', slots: [{ type: 'app', name: 'chat' }, { type: 'folder', id: 'study' }] }],
        folders: { study: { id: 'study', name: '学习', apps: ['calendar'], size: '1x1' } }
      } }
    },
    getters: {
      'desktop/appByName': function(name) { return apps[name]; },
      'desktop/isAppEnabled': function() { return true; },
      'desktop/widgetsByPage': function() { return [{ id: 'today', type: 'calendar', w: 2, h: 2 }]; },
      'desktop/folderById': function(id) { return this.state.desktop.layout.folders[id]; },
      'desktop/isLoaded': true, 'desktop/isEditMode': !!editing, 'desktop/isDragging': false,
      'desktop/gridRows': 4, 'desktop/dockApps': ['chat'], 'desktop/pinnedApps': [],
      'desktop/totalPages': 1, 'desktop/openFolderId': '', 'desktop/settingsPanelOpen': false,
      'settings/desktopLayout': 'grid', 'chat/unreadTotal': 0
    },
    calls: [],
    commit: function() { this.calls.push(['commit'].concat(Array.from(arguments))); },
    dispatch: function() { this.calls.push(['dispatch'].concat(Array.from(arguments))); return Promise.resolve(); }
  };
}
function harness(name, props, data, store) {
  var entry = modules[name];
  var options = entry.options;
  store = store || storeFor(false);
  store.getters['desktop/folderById'] = function(id) { return store.state.desktop.layout.folders[id]; };
  return new Vue({
    props: options.props, propsData: props || {}, components: options.components,
    data: function() { return Object.assign({}, options.data ? options.data.call(this) : {}, data || {}); },
    computed: options.computed,
    methods: Object.assign({ isDropTarget: function() { return false; }, onDesktopWheel: function() {} }, options.methods),
    watch: name === 'AppIcon' ? options.watch : {},
    render: entry.render.render, staticRenderFns: entry.render.staticRenderFns,
    beforeCreate: function() { this.$store = store; this.$route = { query: {} }; this.$router = {}; }
  });
}
function walk(node, predicate) {
  if (!node) return [];
  var children = node.componentOptions ? node.componentOptions.children : node.children;
  return (predicate(node) ? [node] : []).concat((children || []).flatMap(function(child) { return walk(child, predicate); }));
}
function classes(node) { return node.data && node.data.staticClass || ''; }
function hasClass(node, name) { return classes(node).split(' ').indexOf(name) !== -1; }
function find(tree, name) {
  var node = walk(tree, function(item) { return hasClass(item, name); })[0];
  assert.ok(node, name);
  return node;
}
function textOf(node) { return (node.text || '') + (node.children || []).map(textOf).join(''); }
function event() { return { stopPropagation: function() {}, preventDefault: function() {}, target: {}, currentTarget: {} }; }
function rule(component, selector) {
  var declarations = {};
  modules[component].css.walkRules(function(item) {
    if (item.parent.type === 'root' && item.selectors.indexOf(selector) !== -1) item.walkDecls(function(decl) { declarations[decl.prop] = decl.value; });
  });
  return declarations;
}
function noNestedControls(tree) {
  walk(tree, function(node) { return node.tag === 'button' || node.data && node.data.attrs && node.data.attrs.role === 'button'; }).forEach(function(control) {
    assert.equal(walk(control, function(child) { return child !== control && (child.tag === 'button' || child.data && child.data.attrs && child.data.attrs.role === 'button'); }).length, 0, '交互入口不能嵌套');
  });
}

test('六个真实 Vue2 模板、脚本与 scoped CSS 编译，并保持 Chrome80 语法范围', function() {
  Object.values(modules).forEach(function(entry) {
    assert.deepEqual(entry.compiled.errors, [], entry.filename);
    var style = compiler.compileStyle({ source: entry.descriptor.styles[0].content, filename: entry.filename, id: 'desktop-test', scoped: true });
    assert.deepEqual(style.errors, [], entry.filename);
    [entry.descriptor.script.content, entry.compiled.code].forEach(function(code) { assert.doesNotThrow(function() { esbuild.transformSync(code, { target: 'chrome80', loader: 'js' }); }); });
    assert.doesNotMatch(entry.descriptor.styles[0].content, /:has\(|(?:^|[;{\s])(?:inset|aspect-ratio)\s*:|\d+dvh\b/);
  });
});

test('动态壁纸地址解析支持文件名、绝对地址与 ?v= 版本参数', function() {
  assert.equal(wallpaperModule.isVideoWallpaper('爱丽丝.mp4'), true);
  assert.equal(wallpaperModule.isVideoWallpaper('/resources/public/wallpaper/a.mp4?v=123'), true);
  assert.equal(wallpaperModule.isVideoWallpaper('ocean'), false);
  assert.equal(wallpaperModule.resolveVideoWallpaperUrl('爱丽丝.mp4'), '/resources/public/wallpaper/爱丽丝.mp4');
  assert.equal(wallpaperModule.resolveVideoWallpaperUrl('/x/a.webm?v=1'), '/x/a.webm?v=1');
  assert.equal(wallpaperModule.resolveVideoWallpaperUrl('ocean'), '');
});

test('图标预加载限并发、同 URL 去重，失败静默不阻塞', async function() {
  var OriginalImage = globalThis.Image;
  var requested = [];
  globalThis.Image = function() {
    var self = this;
    self.decode = function() { return Promise.resolve(); };
    self.onload = null;
    self.onerror = null;
    Object.defineProperty(self, 'src', {
      set: function(value) {
        requested.push(value);
        setTimeout(function() { if (self.onload) self.onload(); }, 0);
      }
    });
  };
  try {
    await iconModule.preloadIconUrls(['/icons/a.png', '/icons/a.png', '/icons/b.png', '/icons/c.png'], { concurrency: 2 });
    assert.deepEqual(requested, ['/icons/a.png', '/icons/b.png', '/icons/c.png'], '重复地址只请求一次，且按并发窗口依次发出');
  } finally {
    globalThis.Image = OriginalImage;
  }
});

test('日历图标跟随当天日期，不再停在静态旧日期', function() {
  var icon = resolveAppIcon(apps.calendar);
  assert.match(icon, /^data:image\/svg\+xml/);
  var decoded = decodeURIComponent(icon);
  var months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  var now = new Date();
  assert.ok(decoded.indexOf('>' + months[now.getMonth()] + '<') !== -1, '月份应为当前月');
  assert.ok(decoded.indexOf('>' + now.getDate() + '<') !== -1, '日期应为今天');
  assert.doesNotMatch(resolveAppIcon(apps.chat), /^data:/, '其它应用仍走常规图标解析');
});

test('图标加载中显示中性占位（不再露字标），缩略图失败尝试原图，最终失败才回退字标', async function() {
  var vm = harness('AppIcon', { app: apps.chat });
  try {
    assert.ok(find(vm._render(), 'app-icon-placeholder'), '首帧是中性占位块');
    assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'app-icon-fallback'); }).length, 0, '加载中不露文字');
    var image = walk(vm._render(), function(node) { return node.tag === 'img'; })[0];
    assert.notEqual(image.data.attrs.src, apps.chat.icon);
    image.data.on.error(event());
    image = walk(vm._render(), function(node) { return node.tag === 'img'; })[0];
    assert.equal(image.data.attrs.src, apps.chat.icon);
    assert.ok(find(vm._render(), 'app-icon-placeholder'), '回退原图期间仍用占位');
    image.data.on.error(event());
    assert.equal(walk(vm._render(), function(node) { return node.tag === 'img'; }).length, 0);
    assert.equal(textOf(find(vm._render(), 'app-icon-fallback')), '消');
    assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'app-icon-placeholder'); }).length, 0, '最终失败不再显示占位');
    vm.app = apps.calendar;
    await Vue.nextTick();
    image = walk(vm._render(), function(node) { return node.tag === 'img'; })[0];
    assert.ok(image);
    image.data.on.load(event());
    var placeholder = find(vm._render(), 'app-icon-placeholder');
    assert.ok(placeholder.data.class && placeholder.data.class['app-icon-placeholder--hidden'], '加载完成后占位淡出');
  } finally { vm.$destroy(); }
});

test('隐藏标签仍有启动名称，编辑移除是独立原生 44px 按钮且固定应用不能移除', function() {
  var vm = harness('AppIcon', { app: apps.chat, showLabel: false, editing: true });
  var launched = 0;
  var removed = 0;
  vm.$on('launch', function() { launched++; });
  vm.$on('remove', function() { removed++; });
  try {
    var tree = vm._render();
    noNestedControls(tree);
    var launch = find(tree, 'app-icon-launch');
    var remove = find(tree, 'app-icon-remove');
    assert.equal(launch.tag, 'button');
    assert.equal(launch.data.attrs.type, 'button');
    assert.equal(launch.data.attrs['aria-label'], '打开消息');
    assert.equal(remove.tag, 'button');
    assert.equal(remove.data.attrs.type, 'button');
    assert.equal(rule('AppIcon', '.app-icon-remove').width, '44px');
    assert.equal(walk(tree, function(node) { return hasClass(node, 'app-icon-label'); }).length, 0);
    launch.data.on.click(event());
    remove.data.on.click(event());
    assert.equal(launched, 0);
    assert.equal(removed, 1);
    vm.editing = false;
    find(vm._render(), 'app-icon-launch').data.on.click(event());
    assert.equal(launched, 1);
    vm.editing = true;
    vm.pinned = true;
    assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'app-icon-remove'); }).length, 0);
  } finally { vm.$destroy(); }
});

test('文件夹标题遵循标签开关，打开与编辑入口独立，预览失败仍保留应用字标', function() {
  var folder = { id: 'study', name: '学习', apps: ['chat'], size: '1x1' };
  var vm = harness('DesktopFolderTile', { folder: folder, editing: true, showLabel: true });
  var actions = [];
  ['open', 'resize', 'remove', 'launch-app'].forEach(function(name) { vm.$on(name, function(value) { actions.push([name, value]); }); });
  try {
    var tree = vm._render();
    noNestedControls(tree);
    assert.equal(textOf(find(tree, 'folder-tile-label')), '学习');
    ['folder-tile-open', 'folder-tile-size', 'folder-tile-remove'].forEach(function(name) { assert.equal(find(tree, name).tag, 'button'); });
    find(tree, 'folder-tile-size').data.on.click(event());
    find(tree, 'folder-tile-remove').data.on.click(event());
    assert.deepEqual(actions.map(function(action) { return action[0]; }), ['resize', 'remove']);
    var image = walk(tree, function(node) { return node.tag === 'img'; })[0];
    image.data.on.error(event());
    image = walk(vm._render(), function(node) { return node.tag === 'img'; })[0];
    assert.equal(image.data.attrs.src, apps.chat.icon);
    image.data.on.error(event());
    assert.equal(walk(vm._render(), function(node) { return node.tag === 'img'; }).length, 0);
    assert.equal(textOf(find(vm._render(), 'folder-tile-fallback')), '消');
    vm.editing = false;
    find(vm._render(), 'folder-tile-open').data.on.click(event());
    assert.equal(actions[2][0], 'open');
    vm.showLabel = false;
    assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'folder-tile-label'); }).length, 0);
  } finally { vm.$destroy(); }
});

test('大文件夹 mini 应用可由原生按钮启动，几何跨度为 2×2 或 4×2 并保留原始槽位', function() {
  var store = storeFor(false);
  var folder = store.state.desktop.layout.folders.study;
  folder.size = '2x4';
  store.state.desktop.layout.pages[0].slots = [{ type: 'folder', id: 'study' }];
  var before = JSON.stringify(store.state);
  var vm = harness('DesktopFolderTile', { folder: folder });
  var desktop = harness('Desktop', {}, {}, store);
  var launched;
  vm.$on('launch-app', function(name) { launched = name; });
  try {
    var tree = vm._render();
    noNestedControls(tree);
    assert.equal(textOf(find(tree, 'folder-tile-label')), '学习');
    assert.equal(rule('DesktopFolderTile', '.folder-tile--large .folder-tile-app img')['object-fit'], 'contain');
    var mini = find(tree, 'folder-tile-app');
    assert.equal(mini.tag, 'button');
    assert.equal(mini.data.attrs.type, 'button');
    mini.data.on.click(event());
    assert.equal(launched, 'calendar');
    assert.deepEqual(desktop.slotExtraStyle(0, 0, { type: 'folder', id: 'study' }), { gridColumn: 'span 4', gridRow: 'span 2' });
    assert.equal(desktop.slotRenderList(0)[0].index, 0);
    assert.equal(JSON.stringify(store.state), before);
  } finally { vm.$destroy(); desktop.$destroy(); }
});

test('桌面传递用户壁纸、标签、尺寸和 Dock 内容，网格可滚动而不硬裁剪固定行高', function() {
  var store = storeFor(false);
  var before = JSON.stringify(store.state);
  var vm = harness('Desktop', {}, {}, store);
  try {
    var tree = vm._render();
    assert.deepEqual(vm.staticWallpaperStyle, { backgroundImage: 'url(/my-wallpaper.jpg)' });
    assert.equal(tree.data.attrs['data-icon-size'], 'large');
    assert.deepEqual(vm.effectiveDockApps, ['chat']);
    var tile = walk(tree, function(node) { return node.componentOptions && node.componentOptions.tag === 'DesktopFolderTile'; })[0];
    assert.equal(tile.data.attrs['show-label'], true);
    var grid = find(tree, 'desktop-grid');
    assert.match(grid.data.style.gridTemplateRows, /repeat\(4, minmax\(/);
    assert.match(grid.data.style.minHeight, /--app-icon-size/);
    assert.equal(rule('Desktop', '.desktop-page')['overflow-y'], 'auto');
    assert.equal(rule('Desktop', '.desktop-page')['scrollbar-width'], 'none');
    assert.equal(rule('Desktop', '.desktop-page::-webkit-scrollbar')['display'], 'none');
    assert.equal(JSON.stringify(store.state), before);
    assert.equal(store.calls.length, 0);
    assert.ok(Number.parseInt(rule('AppIcon', '.app-icon-label')['line-height']) >= 18);
    assert.doesNotMatch(modules.AppIcon.descriptor.styles[0].content, /width:\s*52px/);
  } finally { vm.$destroy(); }
});

test('短屏可视行数不足时网格收窄到可视行数，溢出图标由分页承接', function() {
  var store = storeFor(false);
  var vm = harness('Desktop', {}, {}, store);
  try {
    vm.viewRows = 3;
    assert.equal(vm.renderRows, 3);
    var grid = find(vm._render(), 'desktop-grid');
    assert.match(grid.data.style.gridTemplateRows, /repeat\(3, minmax\(/);
    assert.match(vm.widgetStyle({ w: 2, h: 2, col: 5, row: 4 }).gridRow, /^2 \/ span 2$/);
    assert.match(vm.widgetStyle({ w: 2, h: 2, col: 5, row: 4 }).gridColumn, /^5 \/ span 2$/);
  } finally { vm.$destroy(); }
});

test('Dock 保留 Clear、内部滚动、原生启动与所有拖拽标识，失败图标有原图和字标兜底', function() {
  var vm = harness('Desktop');
  try {
    var tree = vm._render();
    var dock = find(tree, 'dock-bar');
    assert.equal(dock.data.directives[0].value.variant, 'clear');
    assert.equal(dock.data.attrs['data-dst-dock'], 'append');
    var slot = find(tree, 'dock-slot');
    ['data-dst-type', 'data-dst-dock', 'data-src-type', 'data-src-dock', 'data-src-app', 'data-flip-key'].forEach(function(key) { assert.ok(Object.prototype.hasOwnProperty.call(slot.data.attrs, key), key); });
    assert.equal(find(tree, 'dock-launch').tag, 'button');
    assert.equal(rule('Desktop', '.dock-items')['overflow-x'], 'auto');
    assert.ok(find(tree, 'dock-icon-placeholder'), 'Dock 图标加载中先用中性占位');
    assert.equal(walk(tree, function(node) { return hasClass(node, 'dock-icon-fallback'); }).length, 0, '加载中不露文字');
    var image = walk(find(tree, 'dock-icon'), function(node) { return node.tag === 'img'; })[0];
    image.data.on.error(event());
    image = walk(find(vm._render(), 'dock-icon'), function(node) { return node.tag === 'img'; })[0];
    assert.equal(image.data.attrs.src, apps.chat.icon);
    image.data.on.error(event());
    assert.equal(walk(find(vm._render(), 'dock-icon'), function(node) { return node.tag === 'img'; }).length, 0);
    assert.equal(textOf(find(vm._render(), 'dock-icon-fallback')), '消');
    assert.equal(walk(find(vm._render(), 'dock-icon'), function(node) { return hasClass(node, 'dock-icon-placeholder'); }).length, 0, '最终失败不再显示占位');
  } finally { vm.$destroy(); }
});

test('小组件编辑动作是具名原生 44px 控制，仍发送实际移除、宽度与刷新动作', function() {
  var store = storeFor(true);
  var vm = harness('Desktop', {}, {}, store);
  try {
    var tree = vm._render();
    ['widget-remove-btn', 'widget-resize-minus', 'widget-resize-plus', 'widget-config-btn', 'widget-refresh-btn'].forEach(function(name) {
      var control = find(tree, name);
      assert.equal(control.tag, 'button');
      assert.equal(control.data.attrs.type, 'button');
      assert.ok(control.data.attrs['aria-label']);
    });
    assert.equal(rule('Desktop', '.widget-ctrl-btn').width, '44px');
    assert.equal(rule('Desktop', '.widget-remove-btn').height, '44px');
    find(tree, 'widget-resize-minus').data.on.click(event());
    find(tree, 'widget-remove-btn').data.on.click(event());
    find(tree, 'widget-refresh-btn').data.on.click(event());
    assert.deepEqual(store.calls, [
      ['dispatch', 'desktop/resizeWidget', { pageId: 'page-1', widgetId: 'today', dw: -1, dh: 0 }],
      ['dispatch', 'desktop/removeWidget', { pageId: 'page-1', widgetId: 'today' }],
      ['dispatch', 'desktop/refreshAllWidgets']
    ]);
    find(tree, 'widget-config-btn').data.on.click(event());
    assert.equal(vm.widgetConfigEditor.open, true);
    assert.equal(vm.widgetConfigEditor.widgetId, 'today');
    assert.ok(find(vm._render(), 'wc-input').data.attrs.id);
    vm.widgetConfigEditor.form.title = '课表';
    find(vm._render(), 'wc-btn-save').data.on.click(event());
    assert.deepEqual(store.calls[3], ['dispatch', 'desktop/updateWidgetConfig', { pageId: 'page-1', widgetId: 'today', config: { title: '课表' } }]);
    assert.equal(vm.widgetConfigEditor.open, false);
  } finally { vm.$destroy(); }
});

test('溢出桌面的竖向滚轮保留原生滚动，内容未溢出时仍支持滚轮翻页', function() {
  var store = storeFor(false);
  store.getters['desktop/totalPages'] = 2;
  var vm = harness('Desktop', {}, {}, store);
  var page = { scrollHeight: 500, clientHeight: 300 };
  var input = { deltaY: 100, deltaX: 0, deltaMode: 0, target: { closest: function(selector) { return selector === '.desktop-page' ? page : null; } } };
  try {
    vm.onDesktopWheel(input);
    assert.equal(store.calls.length, 0, '长页滚动不能被横向翻页截走');
    page.scrollHeight = 300;
    vm.onDesktopWheel(input);
    assert.deepEqual(store.calls, [['commit', 'desktop/SET_CURRENT_PAGE', 1]]);
  } finally { vm.$destroy(); }
});

test('首行图标与 Dock 移除按钮的 44px 命中区不被滚动容器上缘裁掉', function() {
  var pagePadding = Number.parseFloat(rule('Desktop', '.desktop-page').padding);
  assert.ok(pagePadding + Number.parseFloat(rule('AppIcon', '.app-icon-remove').top) >= 0);
  assert.ok(pagePadding + Number.parseFloat(rule('DesktopFolderTile', '.folder-tile-remove').top) >= 0);
  var dockPadding = Number.parseFloat(rule('Desktop', '.dock-items').padding);
  assert.ok(dockPadding + Number.parseFloat(rule('Desktop', '.dock-remove-btn').top) >= 0);
});

test('右键菜单打开后焦点进入原生操作，关闭时返回原入口', async function() {
  var previousDocument = globalThis.document;
  var input = { focus: function() { globalThis.document.activeElement = input; } };
  var first = { focus: function() { globalThis.document.activeElement = first; } };
  globalThis.document = { activeElement: input, documentElement: { contains: function(node) { return node === input; } } };
  var vm = harness('DesktopContextMenu', { visible: true, items: [{ label: '打开' }] });
  vm.$refs.menu = { offsetHeight: 62, querySelector: function() { return first; }, contains: function(node) { return node === first; } };
  try {
    modules.DesktopContextMenu.options.watch.visible.call(vm, true);
    await Vue.nextTick();
    assert.equal(globalThis.document.activeElement, first);
    assert.equal(vm.menuHeight, 62);
    modules.DesktopContextMenu.options.watch.visible.call(vm, false);
    assert.equal(globalThis.document.activeElement, input);
  } finally { vm.$destroy(); globalThis.document = previousDocument; }
});

test('右键菜单为 Regular 单层，长标签自然增高，边缘定位与选择/关闭事件保留', function() {
  var previous = globalThis.window;
  globalThis.window = { innerWidth: 375, innerHeight: 360 };
  var vm = harness('DesktopContextMenu', { visible: true, x: 374, y: 359, items: [{ label: '打开应用', icon: 'fa-solid fa-arrow-up-right-from-square' }, { label: '从桌面移除', danger: true }] });
  var selected;
  var closed = 0;
  vm.$on('select', function(index) { selected = index; });
  vm.$on('close', function() { closed++; });
  try {
    var tree = vm._render();
    var menu = find(tree, 'desktop-ctx-menu');
    assert.ok((menu.data.directives || []).some(function(directive) { return directive.name === 'optical-glass' && directive.value.variant === 'regular'; }), '菜单接入 Regular 光学层');
    assert.ok(parseFloat(vm.menuStyle.left) >= 8);
    assert.ok(parseFloat(vm.menuStyle.top) >= 8);
    var controls = walk(tree, function(node) { return node.tag === 'button'; });
    controls[1].data.on.click(event());
    assert.equal(selected, 1);
    [].concat(menu.data.on.keydown).forEach(function(handler) { handler({ type: 'keydown', keyCode: 27, key: 'Escape', stopPropagation: function() {}, preventDefault: function() {} }); });
    assert.equal(closed, 1);
    assert.equal(rule('DesktopContextMenu', '.ctx-item')['min-height'], '44px');
    assert.notEqual(rule('DesktopContextMenu', '.ctx-item').height, '44px');
    assert.equal(rule('DesktopContextMenu', '.ctx-icon').color, 'currentColor');
  } finally { vm.$destroy(); globalThis.window = previous; }
});

test('文件夹展开仅一层 Regular，标签、权限过滤、拖拽标识与改名/启动/关闭保持真实行为', function() {
  var store = storeFor(true);
  store.getters['desktop/isAppEnabled'] = function(name) { return name !== 'chat'; };
  var folder = { id: 'study', name: '学习', apps: ['chat', 'calendar'] };
  var vm = harness('DesktopFolderExpanded', { folder: folder, editing: true }, {}, store);
  var actions = [];
  ['rename', 'launch-app', 'close', 'remove'].forEach(function(name) { vm.$on(name, function(value) { actions.push([name, value]); }); });
  try {
    var tree = vm._render();
    var card = find(tree, 'folder-expanded-card');
    assert.ok((card.data.directives || []).some(function(directive) { return directive.name === 'optical-glass' && directive.value.variant === 'regular'; }), '文件夹接入 Regular 光学层');
    assert.equal(walk(tree, function(node) { return node.data && node.data.directives && node.data.directives.some(function(directive) { return directive.name === 'optical-glass'; }); }).length, 1);
    assert.deepEqual(vm.visibleApps, ['calendar']);
    var item = find(tree, 'folder-item');
    assert.equal(item.data.attrs['data-src-app'], 'calendar');
    assert.equal(item.data.attrs['data-src-folder'], 'study');
    assert.equal(item.data.attrs['data-flip-key'], 'folder-item-calendar');
    vm.renaming = true;
    vm.$refs.nameInput = { value: '  课程  ' };
    vm.commitRename();
    vm.onLaunchApp(apps.calendar, {});
    find(tree, 'folder-close-btn').data.on.click(event());
    find(tree, 'folder-action-btn').data.on.click(event());
    assert.deepEqual(actions.map(function(action) { return action[0]; }), ['rename', 'launch-app', 'close', 'remove']);
    assert.equal(actions[0][1].name, '课程');
    assert.equal(folder.name, '学习');
    assert.equal(rule('DesktopFolderExpanded', '.folder-rename-btn').color, 'var(--text-primary)');
  } finally { vm.$destroy(); }
});

test('三档空文件夹只保留干净容器，不画格子或folder符号，也不改尺寸与标签偏好', function() {
  ['1x1', '2x2', '2x4'].forEach(function(size) {
    var folder = { id: 'empty', name: '资料', apps: [], size: size };
    var before = JSON.stringify(folder);
    var vm = harness('DesktopFolderTile', { folder: folder, showLabel: true });
    var opened;
    vm.$on('open', function(value) { opened = value; });
    try {
      var tree = vm._render();
      assert.equal(walk(tree, function(node) { return hasClass(node, 'folder-tile-empty-mark') || /(?:^|\s)fa-(?:folder|folder-open)(?:\s|$)/.test(classes(node)); }).length, 0);
      var empty = walk(tree, function(node) { return hasClass(node, 'folder-tile-app--empty'); });
      assert.equal(empty.length, 0, size + ' 不画任何虚构空槽');
      empty.forEach(function(node) {
        assert.equal(node.data.attrs['aria-hidden'], 'true');
        assert.notEqual(node.tag, 'button');
      });
      assert.equal(walk(tree, function(node) { return node.tag === 'img'; }).length, 0);
      assert.equal(walk(tree, function(node) { return hasClass(node, 'folder-tile-fallback'); }).length, 0);
      var open = find(tree, 'folder-tile-open');
      assert.equal(open.tag, 'button');
      assert.equal(open.data.attrs.type, 'button');
      open.data.on.click(event());
      assert.equal(opened, folder);
      assert.equal(textOf(find(tree, 'folder-tile-label')), '资料');
      vm.showLabel = false;
      assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'folder-tile-label'); }).length, 0);
      assert.equal(JSON.stringify(folder), before);
    } finally { vm.$destroy(); }
  });
});

test('半透明文件夹只在容器采样一次，深浅色与降透明回退不把每个缩略图包进玻璃', function() {
  var icon = rule('DesktopFolderTile', '.folder-tile-icon');
  assert.equal(icon.background, 'var(--folder-preview-fill)');
  assert.match(rule('DesktopFolderTile', '.desktop-folder-tile')['--folder-preview-fill'], /^rgba\(/);
  assert.match(rule('DesktopFolderTile', '[data-theme="dark"] .desktop-folder-tile')['--folder-preview-fill'], /^rgba\(/);
  assert.match(icon['backdrop-filter'], /blur\(/);
  assert.match(icon['-webkit-backdrop-filter'], /blur\(/);
  assert.doesNotMatch(modules.DesktopFolderTile.descriptor.template.content, /emptySlots|folder-tile-app--empty/);
  ['.folder-tile-grid', '.folder-tile-app', '.folder-tile-fallback'].forEach(function(selector) {
    assert.ok(!rule('DesktopFolderTile', selector)['backdrop-filter']);
    assert.ok(!rule('DesktopFolderTile', selector)['-webkit-backdrop-filter']);
  });
  modules.DesktopFolderTile.css.walkDecls(/backdrop-filter$/, function(decl) {
    assert.match(decl.parent.selector, /\.folder-tile-icon/);
  });
  assert.equal(rule('DesktopFolderTile', '[data-glass="flat"] .folder-tile-icon')['backdrop-filter'], 'none');
  assert.equal(rule('DesktopFolderTile', '[data-perf="low"] .folder-tile-icon').background, 'var(--folder-preview-fill)', '低性能只停模糊，仍保留文件夹半透明着色');
});

test('多应用文件夹预览使用真实图标顺序，容器尺寸继承用户设置，编辑仍只发原事件', function() {
  ['1x1', '2x2', '2x4'].forEach(function(size) {
    var folder = { id: 'study', name: '学习', apps: ['calendar', 'chat'], size: size };
    var before = JSON.stringify(folder);
    var vm = harness('DesktopFolderTile', { folder: folder, editing: true });
    var actions = [];
    ['open', 'launch-app', 'resize', 'remove'].forEach(function(name) { vm.$on(name, function(value) { actions.push([name, value]); }); });
    try {
      var tree = vm._render();
      noNestedControls(tree);
      assert.deepEqual(vm.displayApps, ['calendar', 'chat']);
      var pictures = walk(tree, function(node) { return node.tag === 'img'; });
      assert.deepEqual(pictures.map(function(node) { return node.data.attrs.src; }), [resolveAppIcon(apps.calendar), resolveAppIcon(apps.chat)]);
      pictures.forEach(function(node) { assert.equal(node.data.attrs.draggable, 'false'); });
      find(tree, 'folder-tile-open').data.on.click(event());
      vm.onMiniClick('chat');
      assert.equal(actions.length, 0);
      ['folder-tile-size', 'folder-tile-remove'].forEach(function(name) {
        var control = find(tree, name);
        assert.equal(control.tag, 'button');
        assert.equal(rule('DesktopFolderTile', '.' + name).width, '44px');
        assert.equal(rule('DesktopFolderTile', '.' + name).height, '44px');
        control.data.on.click(event());
      });
      assert.deepEqual(actions.map(function(action) { return action[0]; }), ['resize', 'remove']);
      assert.equal(rule('DesktopFolderTile', '.folder-tile-icon').width, 'var(--app-icon-size, 60px)');
      assert.equal(rule('DesktopFolderTile', '.folder-tile-icon').height, 'var(--app-icon-size, 60px)');
      assert.equal(JSON.stringify(folder), before);
    } finally { vm.$destroy(); }
  });
});

test('展开空文件夹仅用文字空态，不画九宫格，保留单层Regular与可达关闭', function() {
  var vm = harness('DesktopFolderExpanded', { folder: { id: 'empty', name: '资料', apps: [] } });
  try {
    var tree = vm._render();
    var empty = find(tree, 'folder-empty-hint');
    assert.match(textOf(empty), /文件夹为空/);
    assert.equal(walk(empty, function(node) { return hasClass(node, 'folder-empty-preview') || hasClass(node, 'folder-empty-slot'); }).length, 0);
    assert.equal(walk(tree, function(node) { return node.data && node.data.directives && node.data.directives.some(function(directive) { return directive.name === 'optical-glass'; }); }).length, 1);
    assert.equal(rule('DesktopFolderExpanded', '.folder-expanded-body')['overflow-y'], 'auto');
  } finally { vm.$destroy(); }
});

test('减少动态与低性能下文件夹关闭动画也被覆盖，不能被宿主collapse重新启用', function() {
  ['DesktopFolderTile', 'DesktopFolderExpanded'].forEach(function(name) {
    modules[name].css.walkRules(function(node) {
      var flex = node.nodes.some(function(decl) { return decl.prop === 'display' && /flex/.test(decl.value); });
      if (flex) assert.ok(!node.nodes.some(function(decl) { return /^(gap|row-gap|column-gap)$/.test(decl.prop); }), node.selector);
    });
  });
  var reduced;
  modules.DesktopFolderExpanded.css.walkAtRules('media', function(at) {
    if (at.params !== '(prefers-reduced-motion: reduce)') return;
    at.walkDecls('animation', function(decl) {
      if (decl.value === 'none' && decl.important && /folder-expanded-card/.test(decl.parent.selector)) reduced = decl;
    });
  });
  assert.ok(reduced, '组件必须覆盖宿主离场时的animation');
  ['[data-no-motion="true"] .folder-expanded-card', '[data-perf="low"] .folder-expanded-card'].forEach(function(selector) {
    var found;
    modules.DesktopFolderExpanded.css.walkRules(function(node) {
      if (node.selectors.indexOf(selector) !== -1) node.walkDecls('animation', function(decl) { if (decl.value === 'none' && decl.important) found = true; });
    });
    assert.ok(found, selector);
  });
});

test('文件夹开合不淡化玻璃祖先，避免入场时背后壁纸采样消失', function() {
  assert.equal(rule('DesktopFolderExpanded', '.folder-expanded-overlay').animation, undefined);
  assert.equal(rule('DesktopFolderExpanded', '.folder-expanded-card').position, 'relative');
  modules.DesktopFolderExpanded.css.walkAtRules('keyframes', function(at) {
    if (at.params === 'folderExpand') at.walkDecls('opacity', function() { assert.fail('卡片缩放动画不淡化整张玻璃'); });
  });
  assert.notEqual(rule('Desktop', '.folder-expand-enter').opacity, '0');
});

test('窄屏文件夹编辑控件纵向分开，44px命中区不越进相邻六列槽位', function() {
  var media = {};
  modules.DesktopFolderTile.css.walkAtRules('media', function(at) {
    if (at.params !== '(max-width: 640px)') return;
    at.walkRules(function(node) {
      node.selectors.forEach(function(selector) {
        var values = media[selector] || (media[selector] = {});
        node.walkDecls(function(decl) { values[decl.prop] = decl.value; });
      });
    });
  });
  assert.equal(media['.desktop-folder-tile--editing .folder-tile-size'].left, 'calc(50% - 22px)');
  assert.equal(media['.desktop-folder-tile--editing .folder-tile-remove'].left, 'calc(50% - 22px)');
  assert.ok(parseFloat(media['.desktop-folder-tile--editing .folder-tile-size'].top) - parseFloat(media['.desktop-folder-tile--editing .folder-tile-remove'].top) >= 44);
});

test('页点保留 44px 原生按钮与当前页语义，跟手位移按实际 44px 点距且不移动命中区域', function() {
  var vm = harness('DesktopPageIndicator', { total: 4, current: 1, dragProgress: 0.5 });
  var jumps = [];
  vm.$on('jump', function(page) { jumps.push(page); });
  try {
    var tree = vm._render();
    var dots = walk(tree, function(node) { return hasClass(node, 'page-dot'); });
    assert.equal(dots.length, 4);
    assert.equal(dots[1].data.attrs['aria-current'], 'page');
    assert.equal(dots[0].data.attrs.type, 'button');
    assert.ok(!dots[1].data.style);
    dots[2].data.on.click(event());
    assert.deepEqual(jumps, [2]);
    // 分页指示器不带胶囊底；普通页点为正圆，当前页为 18×6 圆角胶囊（不再拉伸成椭圆）
    assert.equal(tree.data.attrs['aria-label'], '桌面分页，第 2 页，共 4 页');
    assert.equal(rule('DesktopPageIndicator', '.page-indicator')['background'], undefined);
    assert.equal(rule('DesktopPageIndicator', '.page-indicator')['box-shadow'], undefined);
    assert.equal(rule('DesktopPageIndicator', '.page-dot-mark')['border-radius'], '50%');
    assert.equal(rule('DesktopPageIndicator', '.page-dot--active .page-dot-mark')['width'], '18px');
    // 圆角改为从 xs 令牌派生，计算值仍是 3px，观感不变
    assert.equal(rule('DesktopPageIndicator', '.page-dot--active .page-dot-mark')['border-radius'], 'calc(var(--radius-xs) - 1px)');
    assert.match(vm.activeDotStyle.transform, /translateX\(22\.0px\)/);
    var marker = { style: {} };
    vm.$el = { querySelector: function(selector) { assert.match(selector, /page-dot-mark/); return marker; } };
    vm.setDragProgress(0.5);
    assert.equal(marker.style.transform, vm.activeDotStyle.transform);
    vm.clearDragProgress();
    assert.equal(marker.style.transform, '');
    vm.current = 0;
    vm.setDragProgress(-1);
    assert.equal(marker.style.transform, '');
    assert.equal(rule('DesktopPageIndicator', '.page-indicator')['overflow-x'], 'auto');
    assert.doesNotMatch(modules.DesktopPageIndicator.descriptor.styles[0].content, /transition:\s*width/);
  } finally { vm.$destroy(); }
});
