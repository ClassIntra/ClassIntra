import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(new URL('../package.json', import.meta.url));
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var esbuild = createRequire(require.resolve('vite'))('esbuild');
var names = ['SuperIsland', 'IslandActionsPanel', 'IslandBrowserPanel', 'IslandMusicPanel', 'IslandVideoPanel', 'IslandWeatherPanel', 'IslandNotificationPanel', 'IslandShareCapsulePanel'];
var gesturesSource = readFileSync(new URL('../src/mixins/island-gestures.js', import.meta.url), 'utf8');
var gestures = Function(gesturesSource.replace('export default', 'return'))();

function loadComponent(name) {
  var path = '../src/components/' + (name === 'SuperIsland' ? '' : 'island/') + name + '.vue';
  var source = readFileSync(new URL(path, import.meta.url), 'utf8');
  var descriptor = compiler.parse({ source: source, filename: name + '.vue' });
  assert.deepEqual(descriptor.errors, []);
  var script = descriptor.script.content.replace(/^import .+;\s*$/gm, '').replace('export default', 'return');
  var options = Function('audioManager', 'islandNotificationsMixin', 'islandGesturesMixin', 'IslandNotificationPanel', 'IslandActionsPanel', 'IslandBrowserPanel', 'IslandMusicPanel', 'IslandWeatherPanel', 'IslandShareCapsulePanel', 'WeatherIcon', script)(
    {}, {}, gestures, {}, {}, {}, {}, {}, {}, {}
  );
  var template = compiler.compileTemplate({ source: descriptor.template.content, filename: name + '.vue', id: 'island-presentation' });
  assert.deepEqual(template.errors, [], name + ' 模板编译');
  var render = Function(template.code + '\nreturn { render: render, staticRenderFns: staticRenderFns };')();
  return { source: source, descriptor: descriptor, options: options, render: render, template: template };
}

var components = {};
names.forEach(function(name) { components[name] = loadComponent(name); });

function createPanel(name, props, data) {
  var component = components[name];
  return new Vue(Object.assign({}, component.options, component.render, {
    propsData: props || {},
    data: function() { return Object.assign(component.options.data ? component.options.data.call(this) : {}, data); },
    // 主组件的生命周期连接真实网络；呈现测试直接运行模板、计算属性与方法。
    created: [], mounted: [], beforeDestroy: [], watch: {},
    beforeCreate: function() {
      this.$route = { path: '/' };
      this.$store = { state: { chat: {}, island: { activities: [] }, music: { lyrics: { lines: [] } }, auth: {} } };
    }
  }));
}

function nodes(node, predicate) {
  var found = [];
  function walk(current) {
    if (!current) return;
    if (predicate(current)) found.push(current);
    (current.children || (current.componentOptions && current.componentOptions.children) || []).forEach(walk);
  }
  walk(node);
  return found;
}

function byClass(tree, name) {
  return nodes(tree, function(node) { return (' ' + ((node.data || {}).staticClass || '') + ' ').indexOf(' ' + name + ' ') !== -1; });
}

function textOf(node) {
  return (node.text || '') + (node.children || (node.componentOptions && node.componentOptions.children) || []).map(textOf).join('');
}

function styleOf(name, selector) {
  var rules = postcss.parse(components[name].descriptor.styles[0].content);
  var result = {};
  rules.walkRules(function(rule) {
    if (rule.parent.type === 'atrule' || rule.selector.split(',').map(function(value) { return value.trim(); }).indexOf(selector) === -1) return;
    rule.walkDecls(function(decl) { result[decl.prop] = decl.value; });
  });
  return result;
}

function keyboard(key, target) {
  return { type: 'keydown', key: key, target: target, currentTarget: target, preventDefault: function() {}, stopPropagation: function() {} };
}

test('黑色专属令牌在岛体本地声明，浅色全局令牌不能改变文字和表面', function() {
  var style = styleOf('SuperIsland', '.island');
  assert.equal(style['--island-black-bg'], '#000000');
  assert.equal(style['--island-black-text'], '#f5f5f7');
  assert.equal(style['--island-black-secondary'], '#b8b8bf');
  assert.equal(style.background, 'var(--island-black-bg)');
  assert.equal(style.color, 'var(--island-black-text)');
  names.forEach(function(name) {
    assert.doesNotMatch(components[name].descriptor.styles[0].content, /var\(--(?:island-text|primary-color|primary-light|text-tertiary|bg-color|card-bg)\b/, name + ' 不继承全局浅色语义');
    assert.doesNotMatch(components[name].source, /v-optical-glass|backdrop-filter\s*:\s*blur/, name + ' 不叠加玻璃');
  });
});

test('黑色快捷菜单用两项并排轻量操作而非旧列表，保留公告、浏览器事件和明确关闭', function() {
  assert.equal(styleOf('IslandActionsPanel', '.action-grid').display, 'grid');
  assert.equal(styleOf('IslandActionsPanel', '.action-grid')['grid-template-columns'], 'repeat(2, minmax(0, 1fr))');
  assert.equal(styleOf('IslandActionsPanel', '.action-grid').background, 'transparent');
  var vm = createPanel('IslandActionsPanel');
  var events = [];
  vm.$emit = function() { events.push(Array.prototype.slice.call(arguments)); };
  var tree = vm._render();
  var buttons = byClass(tree, 'action-btn');
  assert.equal(buttons.length, 2);
  assert.ok(buttons.every(function(node) { return node.tag === 'button'; }));
  buttons[0].data.on.click({ stopPropagation: function() {} });
  buttons[1].data.on.click({ stopPropagation: function() {} });
  var close = byClass(tree, 'panel-close')[0];
  assert.ok(close, '键盘和触控均可收起菜单');
  close.data.on.click({ stopPropagation: function() {} });
  assert.deepEqual(events, [['navigate', '/announcements'], ['open-browser'], ['cancel']]);
  assert.doesNotMatch(components.IslandActionsPanel.descriptor.template.content, /--primary|--warning|background:/);
});

test('广播收起文案使用等宽两翼，文字中心与岛体中心一致而非被左图标推偏', function() {
  assert.equal(styleOf('SuperIsland', '.compact-content').display, 'grid');
  assert.equal(styleOf('SuperIsland', '.compact-content')['grid-template-columns'], '22px minmax(0, 1fr) 22px');
  assert.equal(styleOf('SuperIsland', '.compact-content')['width'], '100%');
  assert.equal(styleOf('SuperIsland', '.compact-text')['text-align'], 'center');
  assert.equal(styleOf('SuperIsland', '.compact-icon')['margin-right'], undefined);
  var vm = createPanel('SuperIsland', {}, { broadcastText: '保持安静', latestBroadcast: { id: 'test', content: '保持安静' } });
  assert.equal(vm.compactDisplayText, '保持安静');
  assert.match(textOf(byClass(vm._render(), 'compact-text')[0]), /保持安静/);
  assert.equal(byClass(vm._render(), 'compact-icon').length, 0, '无活动广播为独立文字，不用单侧图形/空白造成视觉偏重');
  assert.equal(styleOf('SuperIsland', '.compact-content--text-only')['grid-template-columns'], 'minmax(0, 1fr)');
});

test('音乐与天气收起态的左右区域等宽，标题不受播放/暂停状态挤偏', function() {
  assert.equal(styleOf('SuperIsland', '.island-mode-music-compact').padding, '0 8px');
  assert.equal(styleOf('IslandMusicPanel', '.music-compact-content')['grid-template-columns'], '30px minmax(0, 1fr) 30px');
  assert.equal(styleOf('IslandMusicPanel', '.music-compact-title-text')['text-align'], 'center');
  var vm = createPanel('IslandMusicPanel', { mode: 'compact', song: { title: '测试歌曲' }, isPlaying: false });
  assert.equal(byClass(vm._render(), 'music-compact-state').length, 1);
  assert.equal(styleOf('IslandWeatherPanel', '.weather-compact-content')['grid-template-columns'], '20px minmax(0, 1fr) 20px');
  assert.equal(styleOf('IslandWeatherPanel', '.weather-compact-content').height, '44px');
  assert.equal(styleOf('SuperIsland', '.split-half')['grid-template-columns'], '20px minmax(0, 1fr) 20px');
  assert.equal(styleOf('SuperIsland', '.split-text')['text-align'], 'center');
});

test('广播展开正文居中且可换行，普通聊天通知继续保持原有信息对齐', function() {
  var vm = createPanel('IslandNotificationPanel', { notification: { type: 'broadcast', title: '校园广播', text: '请大家保持安静' } });
  assert.equal(vm._render().data.class['notif-broadcast'], true, '仅广播启用居中版式');
  assert.equal(styleOf('IslandNotificationPanel', '.notif-broadcast .notif-body')['text-align'], 'center');
  assert.equal(styleOf('IslandNotificationPanel', '.notif-broadcast .notif-text')['white-space'], 'normal');
  vm.notification = { type: 'chat', title: '同学', text: '收到消息' };
  assert.equal(vm._render().data.class['notif-broadcast'], false);
});

test('菜单两枚图形共用同画布同笔画的显式SVG，不能混合字体图标和被缩放的mask', function() {
  var tree = createPanel('IslandActionsPanel')._render();
  var icons = byClass(tree, 'action-icon').map(function(icon) { return nodes(icon, function(node) { return node.tag === 'svg'; })[0]; });
  assert.equal(icons.filter(Boolean).length, 2);
  icons.forEach(function(icon) {
    assert.equal(icon.data.attrs.viewBox, '0 0 24 24');
    assert.equal(icon.data.attrs['stroke-width'], '1.75');
  });
  assert.equal(styleOf('IslandActionsPanel', '.action-symbol').width, '28px');
  assert.equal(styleOf('IslandActionsPanel', '.action-symbol').height, '28px');
  assert.doesNotMatch(components.IslandActionsPanel.descriptor.template.content, /fa-bullhorn|fa-globe/);
});

test('浏览器输入有名称、44px前往和关闭入口，空白禁用、输入与提交契约保留', function() {
  var vm = createPanel('IslandBrowserPanel', { url: '   ' });
  var events = [];
  vm.$emit = function() { events.push(Array.prototype.slice.call(arguments)); };
  var tree = vm._render();
  var input = byClass(tree, 'browser-input')[0];
  assert.equal(input.data.attrs['aria-label'], '输入网址');
  assert.equal(byClass(tree, 'browser-go')[0].data.attrs.disabled, true);
  input.data.on.input({ target: { value: 'example.com' } });
  assert.deepEqual(events.shift(), ['update:url', 'example.com']);
  vm.url = 'example.com';
  tree = vm._render();
  assert.equal(byClass(tree, 'browser-go')[0].data.attrs.disabled, false);
  byClass(tree, 'browser-go')[0].data.on.click({ stopPropagation: function() {} });
  byClass(tree, 'panel-close')[0].data.on.click({ stopPropagation: function() {} });
  assert.deepEqual(events, [['submit'], ['cancel']]);
  assert.equal(styleOf('IslandBrowserPanel', '.browser-go')['min-height'], '44px');
  assert.equal(styleOf('IslandBrowserPanel', '.browser-go')['min-width'], '44px');
});

test('浏览器快捷操作直接打开系统浏览器，不在黑色超能岛内输入网址', async function() {
  var routes = [];
  var focused = 0;
  var context = { islandMode: 'actions', $router: { push: function(value) { routes.push(value); return Promise.resolve(); } }, $refs: { browserPanel: { focus: function() { focused++; } } }, $nextTick: function(fn) { fn.call(this); } };
  components.SuperIsland.options.methods.openBrowserMode.call(context);
  assert.equal(context.islandMode, 'compact');
  assert.equal(focused, 0);
  assert.deepEqual(routes, [{ name: 'Browser' }]);
});

test('浏览器优先聚焦网址，输入框确认与取消各触发一次，焦点不出现全局蓝光', function() {
  var calls = [];
  var input = { focus: function() { calls.push('input'); } };
  var button = { focus: function() { calls.push('button'); } };
  components.SuperIsland.options.methods.focusIslandControl.call({
    $refs: { islandSurface: { querySelector: function(selector) { return selector === 'input' ? input : button; } } }
  });
  assert.deepEqual(calls, ['input']);
  var vm = createPanel('IslandBrowserPanel', { url: 'example.test' });
  var events = [];
  vm.$emit = function(value) { events.push(value); };
  var handlers = byClass(vm._render(), 'browser-input')[0].data.on.keydown;
  ['Enter', 'Escape'].forEach(function(key) {
    handlers.forEach(function(handler) { handler(keyboard(key, {})); });
  });
  assert.deepEqual(events, ['submit', 'cancel']);
  assert.equal(styleOf('IslandBrowserPanel', '.browser-input:focus')['box-shadow'], 'none');
  assert.equal(styleOf('IslandBrowserPanel', '.browser-input:focus').outline, 'none', '网址只在圆角外框显示单一焦点环');
});

test('岛体键盘只激活自身，Escape收起后恢复焦点，不抢内部控件按键', async function() {
  var methods = components.SuperIsland.options.methods;
  assert.equal(typeof methods.onIslandKeydown, 'function');
  var target = {};
  var calls = [];
  var context = {
    islandMode: 'compact', islandIsButton: true,
    handleClick: function() { calls.push('activate'); },
    focusIslandControl: function() { calls.push('focus-control'); },
    closeIslandPanel: function() { calls.push('close'); },
    $nextTick: function(callback) { callback.call(this); }
  };
  methods.onIslandKeydown.call(context, keyboard('Enter', target));
  methods.onIslandKeydown.call(context, keyboard(' ', target));
  var inner = keyboard('Enter', target);
  inner.target = {};
  methods.onIslandKeydown.call(context, inner);
  methods.onIslandKeydown.call(context, keyboard('Escape', target));
  assert.deepEqual(calls, ['activate', 'focus-control', 'activate', 'focus-control', 'close']);
});

test('关闭面板沿用音乐、天气、通知和分享各自生命周期，焦点回到岛', function() {
  var close = components.SuperIsland.options.methods.closeIslandPanel;
  assert.equal(typeof close, 'function');
  ['actions', 'browser', 'music-expanded', 'notification', 'weather-compact', 'share-capsule'].forEach(function(mode) {
    var calls = [];
    var context = {
      islandMode: mode,
      goCompact: function() { calls.push('compact'); },
      dismissNotification: function() { calls.push('notification'); },
      dismissWeather: function() { calls.push('weather'); },
      dismissShareCapsule: function() { calls.push('share'); },
      focusIslandSurface: function() { calls.push('focus'); },
      $nextTick: function(callback) { callback.call(this); }
    };
    close.call(context);
    var expected = mode === 'notification' ? 'notification' : mode === 'weather-compact' ? 'weather' : mode === 'share-capsule' ? 'share' : 'compact';
    assert.deepEqual(calls, [expected, 'focus'], mode);
  });
});

test('双活动是原生按钮，岛体有可访问入口且保持应用隐藏规则', function() {
  var vm = createPanel('SuperIsland', {}, { islandMode: 'split' });
  vm.$store.state.island.activities = [{ icon: 'fa-solid fa-clock', compactText: '计时', route: '/clock' }, { icon: 'fa-solid fa-music', compactText: '音乐' }];
  var tree = vm._render();
  assert.ok(byClass(tree, 'split-half').every(function(node) { return node.tag === 'button'; }));
  vm.islandMode = 'compact';
  var surface = byClass(vm._render(), 'island')[0];
  assert.equal(surface.data.attrs.role, 'button');
  assert.equal(surface.data.attrs.tabindex, 0);
  assert.ok(surface.data.attrs['aria-label']);
  var show = components.SuperIsland.options.computed.shouldShow;
  ['compact', 'split', 'actions', 'browser', 'music-compact', 'music-expanded', 'weather-compact'].forEach(function(mode) {
    assert.equal(show.call({ isOnDesktop: false, islandMode: mode, activeActivities: [] }), false);
  });
  assert.equal(show.call({ isOnDesktop: false, islandMode: 'notification' }), true, '应用内通知需要显示');
  assert.equal(show.call({ isOnDesktop: false, islandMode: 'share-capsule' }), true);
});

test('可访问名称保留广播、通知优先级与队列内容，循环名称读取真实播放模式', function() {
  var label = components.SuperIsland.options.computed.islandLabel;
  assert.match(label.call({ islandMode: 'compact', compactDisplayText: '今天社团活动', browserEnabled: true }), /今天社团活动/);
  var notification = label.call({ islandMode: 'notification', notification: { title: '新消息', text: '作品已收到' }, notificationPriority: 'urgent', queueCount: 3 });
  assert.match(notification, /紧急/);
  assert.match(notification, /新消息/);
  assert.match(notification, /3/);
  var vm = createPanel('IslandMusicPanel', { mode: 'expanded', playMode: 'repeat-one', playModeIcon: 'fa-solid fa-repeat' });
  assert.match(byClass(vm._render(), 'music-expanded-mode')[0].data.attrs['aria-label'], /单曲循环/);
  vm.playMode = 'repeat-all';
  assert.match(byClass(vm._render(), 'music-expanded-mode')[0].data.attrs['aria-label'], /列表循环/);
});

test('收起面板仍按双活动、在播音乐和普通岛的原有顺序恢复，浏览器路由不变', function() {
  var methods = components.SuperIsland.options.methods;
  var state = { islandMode: 'actions', activeActivities: [{}, {}], hasMusicPlaying: true, musicIslandDismissed: false };
  methods.goCompact.call(state);
  assert.equal(state.islandMode, 'split');
  state.islandMode = 'actions';
  state.activeActivities = [];
  methods.goCompact.call(state);
  assert.equal(state.islandMode, 'music-compact');
  state.islandMode = 'actions';
  state.musicIslandDismissed = true;
  methods.goCompact.call(state);
  assert.equal(state.islandMode, 'compact');
  var routes = [];
  var context = { islandMode: 'actions', browserUrl: ' example.test/a?x=1 ', $router: { push: function(route) { routes.push(route); return Promise.resolve(); } } };
  context.$refs = {};
  context.$nextTick = function(fn) { fn.call(context); };
  methods.openBrowserMode.call(context);
  assert.equal(context.islandMode, 'compact');
  assert.deepEqual(routes, [{ name: 'Browser' }]);
  routes.length = 0;
  methods.openBrowser.call(context);
  assert.deepEqual(routes, [{ name: 'Browser', query: { url: 'https://example.test/a?x=1' } }]);
});

test('天气继续显示完整预警、类型与自带颜色，打断后仅使用剩余展示时长', function() {
  var vm = createPanel('IslandWeatherPanel', { alert: { headline: '暴雨预警', description: '请减少外出', eventType: { name: '暴雨' }, color: { red: 255, green: 160, blue: 0, alpha: 1 } } });
  assert.equal(vm.weatherCode, '306');
  assert.equal(vm.alertColor, 'rgba(255,160,0,1)');
  assert.match(vm.scrollContent, /暴雨预警.*请减少外出/);
  var scheduled;
  var requested = [];
  var mounted = Function('setTimeout', 'Date', 'return (' + components.IslandWeatherPanel.options.mounted.toString() + ')')(
    function(callback, duration) { scheduled = { callback: callback, duration: duration }; return 1; }, { now: function() { return 5000; } }
  );
  var state = { startTime: 1000, scrollContent: '预警', $emit: function(value) { requested.push(value); } };
  mounted.call(state);
  assert.equal(state.scrollDuration, 2000);
  assert.equal(scheduled.duration, 2500);
  scheduled.callback();
  assert.deepEqual(requested, ['request-close']);
});

test('分享路由仍携带完整原网址、标题和社区封面，不受显示简化影响', function() {
  var methods = components.SuperIsland.options.methods;
  var routes = [];
  var data = { url: 'https://example.test/video?a=1&b=2', title: '视频标题', pic: '/cover.jpg', owner: '作者' };
  var context = { shareCapsuleData: data, $router: { push: function(route) { routes.push(route); return Promise.resolve(); } } };
  methods.shareToChat.call(context);
  assert.equal(context.shareCapsuleData, null);
  context.shareCapsuleData = data;
  methods.shareToCommunity.call(context);
  assert.deepEqual(routes, [
    { name: 'Chat', query: { prefill: encodeURIComponent(data.url), title: encodeURIComponent(data.title) } },
    { name: 'Community', query: { shareLink: encodeURIComponent(data.url), title: encodeURIComponent(data.title), pic: encodeURIComponent(data.pic), owner: encodeURIComponent(data.owner) } }
  ]);
});

test('黑色表面的正文、辅助文字与图标达到可读对比，内外圆角按留白衔接', function() {
  var style = styleOf('SuperIsland', '.island');
  function luminance(hex) {
    var rgb = hex.slice(1).match(/../g).map(function(value) {
      var channel = parseInt(value, 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
    });
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  }
  ['--island-black-bg', '--island-black-control', '--island-black-hover', '--island-black-pressed'].forEach(function(background) {
    ['--island-black-text', '--island-black-secondary', '--island-black-muted'].forEach(function(foreground) {
      var contrast = (luminance(style[foreground]) + 0.05) / (luminance(style[background]) + 0.05);
      assert.ok(contrast >= 4.5, foreground + ' 在 ' + background + ' 上对比度 ' + contrast);
    });
  });
  var outer = parseInt(style['--island-black-radius'], 10);
  var inner = parseInt(style['--island-black-inner-radius'], 10);
  assert.equal(outer - parseInt(styleOf('SuperIsland', '.island-mode-actions').padding, 10), inner);
});

test('音乐展开的曲目、循环、上一首、播放、下一首和收起均为命名按钮', function() {
  var vm = createPanel('IslandMusicPanel', { mode: 'expanded', song: { title: '夜航', artist: '演唱者' }, isPlaying: true, currentLyric: '歌词' });
  var tree = vm._render();
  ['music-expanded-cover', 'music-expanded-title', 'music-expanded-mode'].forEach(function(name) {
    assert.equal(byClass(tree, name)[0].tag, 'button', name);
  });
  var controls = byClass(tree, 'music-ctrl-btn');
  assert.deepEqual(controls.map(function(node) { return node.data.attrs['aria-label']; }), ['上一首', '暂停', '下一首']);
  assert.ok(byClass(tree, 'panel-close')[0]);
  assert.match(textOf(tree), /夜航/);
  assert.match(textOf(tree), /演唱者/);
  assert.match(textOf(tree), /歌词/);
});

test('音乐进度用方向键、Home、End可达且不越界，保持点击跳转事件', function() {
  var vm = createPanel('IslandMusicPanel', { mode: 'expanded', progressPercent: 50 });
  var events = [];
  vm.$emit = function() { events.push(Array.prototype.slice.call(arguments)); };
  var progress = byClass(vm._render(), 'music-expanded-progress')[0];
  assert.equal(progress.data.attrs.role, 'slider');
  assert.equal(String(progress.data.attrs.tabindex), '0');
  assert.equal(progress.data.attrs['aria-valuenow'], 50);
  ['ArrowRight', 'ArrowLeft', 'Home', 'End'].forEach(function(key) { progress.data.on.keydown(keyboard(key, {})); });
  assert.deepEqual(events, [['seek-percent', 55], ['seek-percent', 45], ['seek-percent', 0], ['seek-percent', 100]]);
  events.length = 0;
  vm.progressPercent = 99;
  byClass(vm._render(), 'music-expanded-progress')[0].data.on.keydown(keyboard('ArrowRight', {}));
  assert.deepEqual(events, [['seek-percent', 100]]);
  var click = { stopPropagation: function() {} };
  byClass(vm._render(), 'music-expanded-progress')[0].data.on.click(click);
  assert.equal(events[1][0], 'seek');
  assert.equal(events[1][1], click);
});

test('视频播放、取消和进度事件保留，进度具备键盘访问', function() {
  var vm = createPanel('IslandVideoPanel', { mode: 'expanded', videoData: { title: '校园视频', owner: '作者', duration: 100, currentTime: 25, isPlaying: false } });
  var events = [];
  vm.$emit = function() { events.push(Array.prototype.slice.call(arguments)); };
  var tree = vm._render();
  var progress = byClass(tree, 'video-progress')[0];
  assert.equal(progress.data.attrs.role, 'slider');
  assert.equal(String(progress.data.attrs.tabindex), '0');
  assert.equal(byClass(tree, 'video-play-btn')[0].data.attrs['aria-label'], '播放');
  progress.data.on.keydown(keyboard('ArrowRight', {}));
  byClass(tree, 'video-play-btn')[0].data.on.click({ stopPropagation: function() {} });
  byClass(tree, 'panel-close')[0].data.on.click({ stopPropagation: function() {} });
  assert.deepEqual(events, [['seek', 30], ['toggle-play'], ['cancel']]);
});

test('分享仍展示真实标题和网址，并发出聊天、社区与取消事件', function() {
  var vm = createPanel('IslandShareCapsulePanel', { title: '校园视频标题', url: 'https://example.test/video?id=1' });
  var tree = vm._render();
  var events = [];
  vm.$emit = function() { events.push(Array.prototype.slice.call(arguments)); };
  assert.match(textOf(tree), /校园视频标题/);
  assert.match(textOf(tree), /example.test\/video\?id=1/);
  byClass(tree, 'action-btn').forEach(function(button) { button.data.on.click({ stopPropagation: function() {} }); });
  byClass(tree, 'panel-close')[0].data.on.click({ stopPropagation: function() {} });
  assert.deepEqual(events, [['share-to-chat'], ['share-to-community'], ['cancel']]);
  assert.doesNotMatch(components.IslandShareCapsulePanel.descriptor.template.content, /--primary|--success|background:/);
});

test('通知保留紧急文字、计时和排队数量，但图标不接受彩色背景', function() {
  var vm = createPanel('IslandNotificationPanel', { notification: { title: '新消息', text: '作品已收到', color: '#ffff00', type: 'group_event' }, priority: 'urgent', queueCount: 4, timestamp: '现在', notifDuration: 5000 });
  var tree = vm._render();
  var icon = byClass(tree, 'notif-icon')[0];
  assert.equal((icon.data.style || {}).background, undefined);
  assert.match(textOf(tree), /紧急/);
  assert.match(textOf(tree), /新消息/);
  assert.match(textOf(tree), /作品已收到/);
  assert.match(textOf(tree), /\+4/);
  assert.equal(byClass(tree, 'notif-progress')[0].data.style['--notif-duration'], '5000ms');
  assert.equal(byClass(tree, 'notif-progress')[0].data.class, 'notif-progress--urgent');
});

test('所有小按钮和进度条有44px触控，Chrome80使用focus回退且不使用新CSS', function() {
  var targets = {
    SuperIsland: ['.split-half'],
    IslandActionsPanel: ['.action-btn', '.panel-close'],
    IslandBrowserPanel: ['.browser-input', '.browser-go', '.panel-close'],
    IslandMusicPanel: ['.music-expanded-cover', '.music-expanded-title', '.music-expanded-mode', '.music-ctrl-btn', '.music-expanded-progress', '.panel-close'],
    IslandVideoPanel: ['.panel-close', '.video-play-btn', '.video-progress'],
    IslandShareCapsulePanel: ['.action-btn', '.panel-close']
  };
  Object.keys(targets).forEach(function(name) {
    targets[name].forEach(function(selector) {
      assert.ok(parseInt(styleOf(name, selector)['min-height'], 10) >= 44, name + ' ' + selector + ' 触控高度');
    });
    assert.match(components[name].descriptor.styles[0].content, /:focus\b/, name + ' Chrome80 焦点回退');
  });
  ['.island-mode-compact', '.island-mode-split', '.island-mode-weather-compact', '.island-mode-music-compact'].forEach(function(selector) {
    assert.ok(parseInt(styleOf('SuperIsland', selector).height, 10) >= 44, selector + ' 胶囊高度');
  });
  names.forEach(function(name) {
    assert.doesNotMatch(components[name].descriptor.styles[0].content, /:has\(|:is\(|:where\(|\binset\s*:|\baspect-ratio\s*:|\d+dvh\b/);
  });
});

test('八个组件的Vue2模板、脚本与scoped CSS编译为Chrome80兼容代码', function() {
  names.forEach(function(name) {
    var component = components[name];
    assert.deepEqual(compiler.compileStyle({ source: component.descriptor.styles[0].content, filename: name + '.vue', id: 'island-presentation', scoped: true }).errors, []);
    [component.descriptor.script.content, component.template.code].forEach(function(code) {
      assert.doesNotThrow(function() { esbuild.transformSync(code, { loader: 'js', target: 'chrome80' }); }, name);
    });
  });
});
