import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(import.meta.url);
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var esbuild = createRequire(require.resolve('vite'))('esbuild');
var calls = [];
var responseData = {};
var rejectApi = false;
var readStorage = new Map();
var clockJobs = [];
var user = { user_id: '202601', ban_reason: '需要核实账号使用情况', ban_expires_at: null };
var api = { get: function(url, options) {
  calls.push(['get', url, options]);
  return rejectApi ? Promise.reject(new Error('offline')) : Promise.resolve({ data: { data: responseData[url] || {} } });
}, post: function(url, data) {
  calls.push(['post', url, data]);
  return Promise.resolve({ data: { data: {} } });
} };
var cache = new Map();
var apiCache = {
  get: function(key) { return cache.get(key); },
  set: function(key, value, ttl) { calls.push(['cache', key, ttl]); cache.set(key, value); },
  invalidate: function(key) { calls.push(['invalidate', key]); cache.delete(key); }
};
// 已读算法使用真实模块，只替换浏览器存储边界。
var readStateSource = readFileSync(new URL('../src/utils/read-state.js', import.meta.url), 'utf8');
var readState = Function('localStorage', readStateSource.replace('export default', 'return').replace(/^export /gm, ''))({
  getItem: function(key) { return readStorage.get(key) || null; },
  setItem: function(key, value) { readStorage.set(key, value); },
  removeItem: function(key) { readStorage.delete(key); }
});
var dependencies = {
  api: api, apiCache: apiCache, readState: readState,
  AppNavBar: {}, WeatherIcon: {}, AirQuality: {}, LifeIndex: {}, WarningCard: {}, RainAlert: {}, WeatherAnimation: {},
  localStorage: { getItem: function() { return JSON.stringify(user); } },
  setTimeout: function(handler, delay) { clockJobs.push({ handler: handler, delay: delay, interval: false }); return clockJobs.length; },
  clearTimeout: function() {},
  setInterval: function(handler, delay) { clockJobs.push({ handler: handler, delay: delay, interval: true }); return clockJobs.length; },
  clearInterval: function(id) { if (clockJobs[id - 1]) clockJobs[id - 1].canceled = true; },
  requestAnimationFrame: function(handler) { handler(); }
};
var files = {
  Weather: '../../apps/weather/frontend/Weather.vue',
  Banned: '../src/views/Banned.vue',
  Announcements: '../src/views/Announcements.vue'
};
var pages = {};
Object.keys(files).forEach(function(name) {
  var source = readFileSync(new URL(files[name], import.meta.url), 'utf8');
  var descriptor = compiler.parse({ source: source, filename: name + '.vue' });
  var compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: name + '.vue' });
  var options = Function.apply(null, Object.keys(dependencies).concat(descriptor.script.content.replace(/^import .*;\s*$/gm, '').replace('export default', 'return'))).apply(null, Object.values(dependencies));
  var render = Function(compiled.code.replace(/export \{ render, staticRenderFns \}/, '') + '; return { render: render, staticRenderFns: staticRenderFns };')();
  pages[name] = { descriptor: descriptor, compiled: compiled, options: options, render: render, css: postcss.parse(descriptor.styles[0].content) };
});

function harness(name, data) {
  var page = pages[name];
  return new Vue({
    data: function() { return Object.assign(page.options.data.call(this), data || {}); },
    computed: page.options.computed, methods: page.options.methods, components: page.options.components,
    render: page.render.render, staticRenderFns: page.render.staticRenderFns,
    beforeCreate: function() {
      this.$store = { state: { auth: { user: { role: 'student' } } }, commit: function() { calls.push(['commit'].concat(Array.from(arguments))); } };
      this.$router = {
        push: function(location) { calls.push(['push', location]); return Promise.resolve(); },
        replace: function(location) { calls.push(['replace', location]); return Promise.resolve(); },
        go: function(value) { calls.push(['go', value]); }
      };
      this.$modal = { alert: function(value) { calls.push(['alert', value]); return Promise.resolve(); } };
    }
  });
}
function walk(node, predicate) {
  if (!node) return [];
  var children = node.componentOptions ? node.componentOptions.children : node.children;
  return (predicate(node) ? [node] : []).concat((children || []).flatMap(function(child) { return walk(child, predicate); }));
}
function textOf(node) {
  if (!node) return '';
  return (node.text || '') + ((node.componentOptions ? node.componentOptions.children : node.children) || []).map(textOf).join('');
}
function hasClass(node, name) { return (' ' + (node.data && node.data.staticClass || '') + ' ').indexOf(' ' + name + ' ') !== -1; }
function find(tree, name) {
  var node = walk(tree, function(item) { return hasClass(item, name); })[0];
  assert.ok(node, name);
  return node;
}
function component(tree, name) {
  var node = walk(tree, function(item) { return item.componentOptions && item.componentOptions.tag === name; })[0];
  assert.ok(node, name);
  return node;
}
function rule(name, selector) {
  var result = {};
  pages[name].css.walkRules(function(node) {
    if (node.parent.type === 'root' && node.selectors.indexOf(selector) !== -1) node.walkDecls(function(decl) { result[decl.prop] = decl.value; });
  });
  return result;
}
function click(node) { node.data.on.click({ stopPropagation: function() {}, preventDefault: function() {}, target: {}, currentTarget: {} }); }
function flush() { return new Promise(function(resolve) { setImmediate(resolve); }); }
function weatherData() {
  return {
    cityName: '庐江', loading: false, contentVisible: true,
    current: { temp: '18', text: '多云', icon: '101', feelsLike: '17', humidity: '63', windDir: '东北风', windScale: '2', obsTime: '2026-11-22T10:12:00+08:00' },
    hourly: [{ fxTime: '2026-11-22T11:00:00+08:00', icon: '101', temp: '19' }],
    daily: [{ fxDate: '2026-11-22', tempMin: '11', tempMax: '21', textDay: '多云', iconDay: '101', sunrise: '06:42', sunset: '17:11' }],
    airData: { indexes: [{ aqi: 32, category: '优' }], pollutants: [] },
    indicesData: [{ type: '3', name: '穿衣', category: '较舒适' }],
    warningData: { alerts: [{ headline: '大风预警', description: '请注意防风', severity: 'minor' }] },
    minutelyData: { summary: '降水变化', minutely: [{ precip: '1', fxTime: '2026-11-22T11:00:00+08:00' }] }
  };
}
function announcement(overrides) {
  return Object.assign({ id: 7, title: '校园活动安排', content: '请各班按时参加。\n活动地点：报告厅。', type: 'notice', pinned: true, author_name: '教务处', created_at: '2026-11-22T10:00:00Z' }, overrides || {});
}

test('三页真实 Vue2 模板、handlers 和 scoped CSS 编译，保持 Chrome80 范围', function() {
  Object.keys(pages).forEach(function(name) {
    var page = pages[name];
    assert.deepEqual(page.compiled.errors, [], name);
    assert.deepEqual(compiler.compileStyle({ source: page.descriptor.styles[0].content, filename: name + '.vue', id: 'information-test', scoped: true }).errors, [], name);
    [page.descriptor.script.content, page.compiled.code].forEach(function(code) { assert.doesNotThrow(function() { esbuild.transformSync(code, { target: 'chrome80', loader: 'js' }); }); });
    assert.doesNotMatch(page.descriptor.styles[0].content, /:has\(|(?:^|[;{\s])(?:inset|aspect-ratio)\s*:|\d+dvh\b/);
  });
});

test('天气先居中地点大温度与现况，再通栏逐小时，下方并排未来天气和空气分组', function() {
  var vm = harness('Weather', weatherData());
  try {
    var tree = vm._render();
    var overview = find(tree, 'weather-overview');
    assert.equal(find(overview, 'hero-location').tag, 'h1');
    assert.equal(textOf(find(overview, 'hero-temp')), '18°');
    assert.match(textOf(find(overview, 'hero-condition')), /多云/);
    assert.equal(component(overview, 'WeatherIcon').data.attrs.code, '101');
    var hero = find(overview, 'hero');
    assert.equal(rule('Weather', '.hero')['text-align'], 'center');
    assert.ok(Number.parseFloat(rule('Weather', '.hero-temp')['font-size']) >= 84);
    assert.equal(walk(hero, function(node) { return node.tag === 'dl'; }).length, 0, '体感、湿度等移到下方真实指标分组');
    var summary = (hero.children || []).filter(function(node) { return !!node.tag; });
    assert.ok(hasClass(summary[0], 'hero-location'));
    assert.ok(hasClass(summary[1], 'hero-temp'));
    assert.ok(hasClass(summary[2], 'hero-condition'));
    assert.ok(hasClass(summary[3], 'hero-range'));
    var forecast = find(overview, 'weather-forecast');
    var sections = walk(forecast, function(node) { return node.tag === 'section'; });
    assert.ok(hasClass(sections[0], 'hourly-section'));
    assert.ok(hasClass(sections[1], 'daily-section'));
    assert.match(textOf(sections[1]), /11°[\s\S]*21°/);
    assert.equal(rule('Weather', '.weather-overview').display, 'block');
    var columns = find(forecast, 'weather-forecast-columns');
    assert.equal(rule('Weather', '.weather-forecast-columns').display, 'grid');
    assert.ok(find(columns, 'daily-section'));
    assert.ok(component(columns, 'AirQuality'));
    assert.equal(walk(columns, function(node) { return hasClass(node, 'hourly-section'); }).length, 0, '逐小时横条必须在下方阅读列之前');
    assert.equal(rule('Weather', '.weather-section').background, 'transparent');
    assert.equal(rule('Weather', '.weather-section')['box-shadow'], 'none');
  } finally { vm.$destroy(); }
});

test('空气、预警、分钟降水、生活指数与日出日落都来自实际接口内容而非删除或伪造', function() {
  var data = weatherData();
  var vm = harness('Weather', data);
  try {
    var tree = vm._render();
    ['AirQuality', 'LifeIndex', 'WarningCard', 'RainAlert'].forEach(function(name) { component(tree, name); });
    assert.deepEqual(component(tree, 'AirQuality').data.attrs.data, data.airData);
    assert.deepEqual(component(tree, 'WarningCard').data.attrs.alerts, data.warningData.alerts);
    assert.deepEqual(component(tree, 'RainAlert').data.attrs.data, data.minutelyData);
    var daylight = find(tree, 'daylight-details');
    assert.match(textOf(daylight), /日出[\s\S]*06:42[\s\S]*日落[\s\S]*17:11/);
    assert.equal(rule('Weather', '.weather-page').color, '#fff');
    assert.deepEqual(tree.data.style, vm.pageBackground, '全页天空直接跟随真实天气与昼夜');
    assert.equal(walk(tree, function(node) { return hasClass(node, 'hero-weather-art'); }).length, 0, '现况图标融入居中文字，不再有独立小方块');
  } finally { vm.$destroy(); }
});

test('全页只挂一个背景天气动画，滚动及减少动态效果都暂停，时钟跨昼夜会换天空', function() {
  var vm = harness('Weather', weatherData());
  try {
    var tree = vm._render();
    var animations = walk(tree, function(node) { return node.componentOptions && node.componentOptions.tag === 'WeatherAnimation'; });
    assert.equal(animations.length, 1);
    assert.equal(component(find(tree, 'weather-sky-scene'), 'WeatherAnimation'), animations[0]);
    assert.equal(walk(find(tree, 'hero'), function(node) { return node.componentOptions && node.componentOptions.tag === 'WeatherAnimation'; }).length, 0);
    assert.equal(animations[0].data.attrs.paused, false);
    vm.onScroll();
    assert.equal(component(vm._render(), 'WeatherAnimation').data.attrs.paused, true);
    var resume = clockJobs[clockJobs.length - 1];
    assert.equal(resume.delay, 160);
    resume.handler();
    vm.reduceMotion = true;
    assert.equal(component(vm._render(), 'WeatherAnimation').data.attrs.paused, true);
    vm.currentTime = new Date(2026, 10, 22, 12, 0);
    var daylight = vm.pageBackground.background;
    vm.currentTime = new Date(2026, 10, 22, 22, 0);
    assert.equal(vm.isNight, true);
    assert.notEqual(vm.pageBackground.background, daylight);
    var night = vm.pageBackground.background;
    vm.current.icon = '306';
    assert.notEqual(vm.pageBackground.background, night, '同一夜间也会随天气切换天空');
  } finally { vm.$destroy(); }
});

test('最亮天空与动画亮帧经一次遮罩后白色正文和辅助字仍达 4.5 对比度，分组不嵌套模糊', function() {
  var scrim = rule('Weather', '.weather-sky-scrim');
  var paint = (scrim.background || '').match(/^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([.\d]+)\)$/);
  assert.ok(paint, '全页用一次明确的暗色遮罩');
  var tint = paint.slice(1, 4).map(Number);
  var alpha = Number(paint[4]);
  var secondary = rule('Weather', '.weather-page')['--ci-secondary-text'].match(/rgba\(255,\s*255,\s*255,\s*([.\d]+)\)/);
  assert.ok(secondary);
  function luminance(rgb) {
    return rgb.map(function(value) { value /= 255; return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4); }).reduce(function(sum, value, index) { return sum + value * [0.2126, 0.7152, 0.0722][index]; }, 0);
  }
  var stops = (pages.Weather.descriptor.script.content.match(/#[0-9a-f]{6}\b/gi) || []).concat(['#ffffff']);
  stops.forEach(function(hex) {
    var sky = [1, 3, 5].map(function(offset) { return parseInt(hex.slice(offset, offset + 2), 16); });
    var backdrop = sky.map(function(value, index) { return value * (1 - alpha) + tint[index] * alpha; });
    [1, Number(secondary[1])].forEach(function(inkAlpha) {
      var ink = backdrop.map(function(value) { return 255 * inkAlpha + value * (1 - inkAlpha); });
      assert.ok((luminance(ink) + 0.05) / (luminance(backdrop) + 0.05) >= 4.5, hex + ' 的白色文字对比度');
    });
  });
  ['.hourly-section', '.daily-section', '.conditions-section', '.warning-section', '.air-section', '.life-section'].forEach(function(selector) {
    assert.match(rule('Weather', selector).background, /^rgba\(/, selector);
    assert.ok(!rule('Weather', selector)['backdrop-filter']);
  });
  assert.equal(rule('Weather', '.weather-forecast').background, 'transparent', '阅读列外壳不再包一层大卡');
  assert.equal(rule('Weather', '.nav-btn').color, '#fff');
  assert.equal(rule('Weather', '.nav-btn').width, '44px');
  assert.equal(rule('Weather', '.nav-btn').height, '44px');
  assert.equal(rule('Weather', '#app .weather-page ::v-deep .anb-back').color, '#fff');
  pages.Weather.css.walkDecls(/backdrop-filter$/, function(decl) {
    assert.match(decl.parent.selector, /anb-|ci-optical-backdrop/, '正文及其祖先不创建新的 backdrop 层');
  });
});

test('实时接口缺失仍显示已返回预报，缺值不输出 NaN 且失败项可重试', function() {
  var data = weatherData();
  data.current = null;
  data.contentVisible = false;
  data.failedApis = ['current'];
  data.daily[0].tempMin = '';
  var vm = harness('Weather', data);
  var retried;
  vm.retrySingle = function(key) { retried = key; };
  try {
    var tree = vm._render();
    assert.ok(find(tree, 'hourly-section'));
    assert.doesNotMatch(textOf(tree), /NaN/);
    assert.notEqual(rule('Weather', '.weather-main').opacity, '0');
    click(find(tree, 'weather-retry-part'));
    assert.equal(retried, 'current');
  } finally { vm.$destroy(); }
});

test('首个小时仍按真实预报时刻显示，缺测、零度与负温度不混淆', function() {
  var vm = harness('Weather', weatherData());
  try {
    var time = vm.hourly[0].fxTime;
    var expected = String(new Date(time).getHours()).padStart(2, '0') + ':00';
    assert.equal(vm.formatHourTime(time, 0), expected, '未来预报不能无条件标成现在');
    assert.equal(vm.formatHourTime('invalid', 0), '--');
    assert.equal(vm.temperatureText(0), '0°');
    assert.equal(vm.temperatureText('-3'), '-3°');
    assert.equal(vm.temperatureText(null), '--');
  } finally { vm.$destroy(); }
});

test('天气刷新继续使用七个原接口与缓存键，返回后不丢失实况和预报', async function() {
  calls.length = 0; cache.clear(); clockJobs.length = 0; rejectApi = false;
  var data = weatherData();
  responseData = {
    '/weather/current': { now: data.current }, '/weather/hourly': { hourly: data.hourly }, '/weather/daily': { daily: data.daily },
    '/weather/air': data.airData, '/weather/indices': { daily: data.indicesData }, '/weather/warning': data.warningData, '/weather/minutely': data.minutelyData
  };
  var vm = harness('Weather');
  try {
    vm.refreshAll();
    await flush();
    assert.equal(calls.filter(function(call) { return call[0] === 'get' && call[1].indexOf('/weather/') === 0; }).length, 7);
    assert.equal(calls.filter(function(call) { return call[0] === 'invalidate'; }).length, 7);
    assert.deepEqual(vm.current, data.current);
    assert.deepEqual(vm.daily, data.daily);
    assert.deepEqual(vm.warningData, data.warningData);
    vm.startAutoRefresh();
    assert.equal(vm.refreshTimers.length, 7);
    vm.stopAutoRefresh();
    assert.deepEqual(vm.refreshTimers, []);
  } finally { vm.$destroy(); }
});

test('封禁页为原因、时效和恢复操作的连续文档，长原因可读、真实检查入口为主操作', function() {
  var reason = '需要管理员核实账号使用情况。\n请保留相关记录。';
  var vm = harness('Banned', { banInfo: { ban_reason: reason, ban_expires_at: '2026-12-01T08:00:00Z' }, remainingTime: '12:03:04', entered: true });
  var checked = 0;
  vm.loadBanInfo = function() { checked++; };
  try {
    var tree = vm._render();
    assert.equal(find(tree, 'banned-document').tag, 'main');
    assert.equal(find(tree, 'banned-summary').tag, 'header');
    assert.equal(find(tree, 'ban-details').tag, 'dl');
    assert.match(textOf(find(tree, 'ban-details')), /需要管理员核实账号使用情况。/);
    assert.match(textOf(find(tree, 'ban-details')), /12:03:04/);
    assert.ok(find(tree, 'banned-recovery'));
    var check = find(tree, 'btn-check');
    assert.equal(check.tag, 'button');
    assert.equal(check.data.attrs.type, 'button');
    click(check);
    assert.equal(checked, 1);
    assert.equal(rule('Banned', '.ban-row-value')['white-space'], 'pre-wrap');
    assert.equal(rule('Banned', '.btn-check').background, 'var(--ci-action-fill)');
    vm.banInfo = { ban_reason: reason, ban_expires_at: null };
    assert.match(textOf(vm._render()), /永久封禁/);
    vm.banInfo = null;
    assert.doesNotMatch(textOf(vm._render()), /永久封禁/);
  } finally { vm.$destroy(); }
});

test('封禁路由保护、五秒轮询、既有接口、拒绝时账号原因与服务器解封行为保持原样', async function() {
  var previousWindow = globalThis.window;
  globalThis.window = { addEventListener: function() {}, removeEventListener: function() {} };
  calls.length = 0; clockJobs.length = 0; rejectApi = false;
  responseData = { '/auth/ban-info': { banned: true, ban_reason: '核实中', ban_expires_at: null } };
  var vm = harness('Banned');
  try {
    pages.Banned.options.beforeMount.call(vm);
    vm.$router.push({ name: 'Desktop' });
    assert.deepEqual(calls.pop(), ['replace', { name: 'Banned' }]);
    await vm.loadBanInfo(); await flush();
    assert.ok(calls.some(function(call) { return call[0] === 'get' && call[1] === '/auth/ban-info' && call[2].params.user_id === user.user_id; }));
    assert.equal(vm.banInfo.ban_reason, '核实中');
    pages.Banned.options.mounted.call(vm);
    assert.ok(clockJobs.some(function(job) { return job.interval && job.delay === 5000; }));
    await flush();
    rejectApi = true; vm.loadBanInfo(); await flush();
    assert.equal(vm.banInfo.ban_reason, user.ban_reason);
    assert.equal(vm._guarded, true);
    rejectApi = false; responseData['/auth/ban-info'] = { banned: false };
    vm.loadBanInfo(); await flush();
    assert.equal(vm._guarded, false);
    assert.deepEqual(calls[calls.length - 1], ['push', { name: 'Desktop' }]);
    assert.ok(calls.some(function(call) { return call[0] === 'commit' && call[1] === 'auth/SET_USER' && call[2].status === 'active'; }));
  } finally { pages.Banned.options.beforeDestroy.call(vm); vm.$destroy(); globalThis.window = previousWindow; }
});

test('公告采用紧凑筛选和无嵌套的文章阅读入口，长正文保留原文并以单色工具呈现', function() {
  var vm = harness('Announcements', { announcements: [announcement()] });
  try {
    var tree = vm._render();
    assert.equal(walk(tree, function(node) { return hasClass(node, 'ann-large-title'); }).length, 0);
    assert.equal(find(tree, 'ann-card').tag, 'article');
    assert.equal(find(tree, 'ann-card').data.attrs && find(tree, 'ann-card').data.attrs.role, undefined);
    assert.equal(find(tree, 'ann-card-open').tag, 'button');
    assert.equal(find(tree, 'ann-card-title').tag, 'h2');
    assert.equal(textOf(find(tree, 'ann-card-content')), announcement().content);
    assert.equal(rule('Announcements', '.ann-card').background, 'transparent');
    assert.equal(rule('Announcements', '.ann-card')['box-shadow'], 'none');
    assert.equal(rule('Announcements', '.ann-readall-btn').color, 'var(--text-primary)');
    assert.equal(rule('Announcements', '.ann-card-content')['white-space'], 'pre-wrap');
    var tabs = walk(tree, function(node) { return hasClass(node, 'segment-btn'); });
    assert.equal(tabs[2].data.attrs.type, 'button');
    click(tabs[2]);
    assert.equal(vm.activeFilter, 'homework');
    assert.equal(vm.activeIndex, 2);
  } finally { vm.$destroy(); }
});

test('公告真实拉取与全部已读仍同步阅读状态，不把加载中和失败冒充空列表', async function() {
  calls.length = 0; readState.clearRead('announcement'); rejectApi = false;
  responseData = { '/assets/announcements': [announcement()] };
  var vm = harness('Announcements');
  try {
    vm.loadAnnouncements();
    assert.ok(find(vm._render(), 'ann-loading'));
    await flush();
    assert.equal(vm.announcements.length, 1);
    assert.equal(vm.unreadCount, 0);
    assert.ok(calls.some(function(call) { return call[0] === 'commit' && call[1] === 'island/READ_STATE_CHANGED'; }));
    readState.clearRead('announcement'); vm.readVersion++;
    click(find(vm._render(), 'ann-readall-btn'));
    assert.equal(vm.unreadCount, 0);
    rejectApi = true; vm.loadAnnouncements(); await flush();
    assert.ok(find(vm._render(), 'ann-load-error'));
    assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'ann-empty'); }).length, 0);
  } finally { vm.$destroy(); rejectApi = false; }
});

test('重复查看公告只上报一次阅读，并继续完整呈现纯文本正文', function() {
  calls.length = 0;
  var item = announcement({ id: 77, content: '本地单元测试正文' });
  var vm = harness('Announcements', { announcements: [item] });
  try {
    vm.openDetailText(item);vm.openDetailText(item);
    assert.deepEqual(calls.filter(function(call) { return call[0] === 'post'; }).map(function(call) { return call[1]; }), ['/assets/announcements/77/read']);
    var dialogs = calls.filter(function(call) { return call[0] === 'alert'; });
    assert.equal(dialogs.length, 2);
    dialogs.forEach(function(call) { assert.ok(call[1].message.startsWith(item.content));assert.equal(call[1].html, undefined); });
  } finally { vm.$destroy(); }
});

test('活动和全文是兄弟原生入口，保留沙箱、角色时间窗、原始 URL 和纯文本详情', function() {
  calls.length = 0;
  var item = announcement({ quickpage: 'campus' });
  var vm = harness('Announcements', { announcements: [item], quickpages: [{ name: 'campus', title: '校园活动', url: '/resources/quickpages/campus.html', roles: ['student'] }] });
  try {
    var tree = vm._render();
    var article = find(tree, 'ann-card');
    var cover = find(article, 'ann-card-cover');
    var primary = find(article, 'ann-activity-open');
    var fulltext = find(article, 'ann-card-fulltext');
    [cover, primary, fulltext].forEach(function(node) { assert.equal(node.tag, 'button'); assert.equal(node.data.attrs.type, 'button'); });
    walk(article, function(node) { return node.tag === 'button'; }).forEach(function(button) { assert.equal(walk(button, function(node) { return node !== button && node.tag === 'button'; }).length, 0); });
    var frame = walk(article, function(node) { return node.tag === 'iframe'; })[0];
    assert.equal(frame.data.attrs.sandbox, 'allow-scripts');
    assert.equal(frame.data.attrs.src, '/resources/quickpages/campus.html');
    click(primary);
    assert.deepEqual(calls.pop(), ['push', { name: 'Browser', query: { url: '/resources/quickpages/campus.html', fullscreen: '1', noaddr: '1', from: 'announcements' } }]);
    click(fulltext);
    var dialog = calls.pop()[1];
    assert.ok(dialog.message.startsWith(item.content));
    assert.equal(dialog.html, undefined);
    assert.equal(rule('Announcements', '.ann-activity-open').background, 'var(--ci-action-fill)');
    vm.quickpages[0].roles = ['admin'];
    assert.equal(vm.resolveQuickpage('campus'), null);
    vm.quickpages[0].roles = [];
    vm.quickpages[0].end = '2001-01-01';
    assert.equal(vm.resolveQuickpage('campus'), null);
  } finally { vm.$destroy(); }
});

test('已渲染活动的旧按钮跨过截止时间或权限变化后，点击仍实时复核而不导航', function() {
  var originalNow = Date.now;
  var now = new Date('2026-11-22T10:00:00Z').getTime();
  Date.now = function() { return now; };
  var item = announcement({ quickpage: 'campus' });
  var vm = harness('Announcements', {
    announcements: [item],
    quickpages: [{ name: 'campus', url: '/resources/quickpages/campus.html', start: '2026-11-22T09:00:00Z', end: '2026-11-22T10:00:01Z', roles: ['student'] }]
  });
  try {
    var tree = vm._render();
    var oldButtons = [find(tree, 'ann-activity-open'), find(tree, 'ann-card-cover')];
    now += 2000;
    oldButtons.forEach(function(button) {
      calls.length = 0;
      click(button);
      assert.equal(calls.some(function(call) { return call[0] === 'push'; }), false, '缓存中的活动入口不能绕过截止时间');
      assert.ok(calls.some(function(call) { return call[0] === 'alert'; }), '正文仍可阅读；阅读上报不能改变弹窗行为');
    });
    calls.length = 0;
    vm.openQuickpage(vm.quickpages[0]);
    assert.equal(calls.length, 0, '导航出口本身也要拒绝过期注册表实体');
    now -= 2000;
    tree = vm._render();
    var validButton = find(tree, 'ann-activity-open');
    // 点击必须独立复核，不能依赖渲染重跑或展示时钟下一次 tick。
    vm.$store.state.auth.user.role = 'officer';
    calls.length = 0;
    click(validButton);
    assert.equal(calls.some(function(call) { return call[0] === 'push'; }), false);
    vm.$store.state.auth.user.role = 'student';
    calls.length = 0;
    click(validButton);
    assert.deepEqual(calls.pop(), ['push', { name: 'Browser', query: { url: '/resources/quickpages/campus.html', fullscreen: '1', noaddr: '1', from: 'announcements' } }]);
  } finally { vm.$destroy(); Date.now = originalNow; }
});

test('活动入口随实际展示时钟跨开始/结束边界出现和消失，销毁释放时钟', function() {
  var originalNow = Date.now;
  var now = new Date('2026-11-22T10:00:00Z').getTime();
  Date.now = function() { return now; };
  var previousDocument = globalThis.document;
  var previousWindow = globalThis.window;
  var listeners = {};
  var windowListeners = {};
  globalThis.document = {
    hidden: false,
    addEventListener: function(name, handler) { listeners[name] = handler; },
    removeEventListener: function(name, handler) { if (listeners[name] === handler) delete listeners[name]; }
  };
  globalThis.window = {
    addEventListener: function(name, handler) { windowListeners[name] = handler; },
    removeEventListener: function(name, handler) { if (windowListeners[name] === handler) delete windowListeners[name]; },
    dispatchEvent: function() {}
  };
  var item = announcement({ quickpage: 'campus' });
  var vm = harness('Announcements', {
    announcements: [item],
    quickpages: [{ name: 'campus', url: '/resources/quickpages/campus.html', start: '2026-11-22T10:00:01Z', end: '2026-11-22T10:00:03Z' }]
  });
  vm.loadAnnouncements = function() {};
  vm.loadQuickpages = function() {};
  var beforeJobs = clockJobs.length;
  try {
    assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'ann-activity-open'); }).length, 0);
    pages.Announcements.options.mounted.call(vm);
    var jobs = clockJobs.slice(beforeJobs).filter(function(job) { return job.interval; });
    assert.equal(jobs.length, 1, '展示活动需要一个可释放的时钟');
    assert.ok(jobs[0].delay > 0 && jobs[0].delay <= 1000);
    now += 2000;
    jobs[0].handler();
    assert.ok(find(vm._render(), 'ann-activity-open'));
    globalThis.document.hidden = true;
    now += 2000;
    jobs[0].handler();
    assert.ok(find(vm._render(), 'ann-activity-open'), '后台不逐秒重绘公告');
    globalThis.document.hidden = false;
    assert.equal(typeof listeners.visibilitychange, 'function');
    // 公告实时刷新监听：编辑/撤回后停留本页的旧收件人也要立刻收敛
    assert.equal(typeof windowListeners['classintra:announcements-changed'], 'function');
    listeners.visibilitychange();
    assert.equal(walk(vm._render(), function(node) { return hasClass(node, 'ann-activity-open'); }).length, 0);
    assert.equal(walk(vm._render(), function(node) { return node.tag === 'iframe'; }).length, 0);
    assert.equal(textOf(find(vm._render(), 'ann-card-content')), item.content);
    assert.equal(typeof pages.Announcements.options.beforeDestroy, 'function');
    pages.Announcements.options.beforeDestroy.call(vm);
    assert.equal(jobs[0].canceled, true);
    assert.equal(listeners.visibilitychange, undefined);
    assert.equal(windowListeners['classintra:announcements-changed'], undefined);
  } finally { vm.$destroy(); Date.now = originalNow; globalThis.document = previousDocument; globalThis.window = previousWindow; }
});

test('刷新移除活动分类时复位全部与activeIndex，仍存在的分类和阅读同步保留', async function() {
  calls.length = 0; rejectApi = false;
  var vm = harness('Announcements', { announcements: [announcement({ type: 'activity', content: '' })] });
  try {
    var tabs = walk(vm._render(), function(node) { return hasClass(node, 'segment-btn'); });
    click(tabs[3]);
    assert.equal(vm.activeFilter, 'activity');
    assert.equal(vm.activeIndex, 3);
    responseData = { '/assets/announcements': [announcement({ id: 91, title: '新公告' })] };
    vm.loadAnnouncements();
    await flush();
    assert.equal(vm.activeFilter, 'all');
    assert.equal(vm.activeIndex, 0);
    assert.match(textOf(vm._render()), /新公告/);
    assert.equal(vm.indicatorStyle.transform, 'translateX(0%)');
    assert.equal(vm.unreadCount, 0);
    assert.ok(calls.some(function(call) { return call[0] === 'commit' && call[1] === 'island/READ_STATE_CHANGED'; }));
    tabs = walk(vm._render(), function(node) { return hasClass(node, 'segment-btn'); });
    click(tabs[2]);
    responseData['/assets/announcements'] = [announcement({ type: 'homework', title: '新作业' })];
    vm.loadAnnouncements();
    await flush();
    assert.equal(vm.activeFilter, 'homework');
    assert.equal(vm.activeIndex, 2);
    assert.match(textOf(vm._render()), /新作业/);
  } finally { vm.$destroy(); }
});
