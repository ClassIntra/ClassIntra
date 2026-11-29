import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(new URL('../package.json', import.meta.url));
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var categoriesSource = readFileSync(new URL('../../shared/src/categories.js', import.meta.url), 'utf8');
var categories = Function(categoriesSource.replace(/export\s*\{[\s\S]*$/, '') + '\nreturn { CATEGORIES: CATEGORIES, REMINDER_OPTIONS: REMINDER_OPTIONS, findCategory: findCategory };')();

// 运行真实 Vue2 模板与计算属性，避免只匹配类名就宣称交互和状态通过。
function loadPage(name) {
  var source = readFileSync(new URL('../../apps/' + name.toLowerCase() + '/frontend/' + name + '.vue', import.meta.url), 'utf8');
  var descriptor = compiler.parse({ source: source, filename: name + '.vue' });
  assert.deepEqual(descriptor.errors, [], name + ' 单文件解析失败');
  var script = descriptor.script.content.replace(/^import .+;\s*$/gm, '').replace('export default', 'return');
  var options = Function('AppNavBar', 'api', 'audioManager', 'lrcParser', 'CATEGORIES', 'REMINDER_OPTIONS', 'findCategory', 'IOS_PALETTE_SHORT', script)(
    {}, {}, {}, {}, categories.CATEGORIES, categories.REMINDER_OPTIONS, categories.findCategory, []
  );
  var compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: name + '.vue', id: 'media-presentation' });
  assert.deepEqual(compiled.errors, [], name + ' 模板编译失败');
  var render = Function(compiled.code + '\nreturn { render: render, staticRenderFns: staticRenderFns };')();
  return { source: source, options: options, render: render };
}

var music = loadPage('Music');
var countdown = loadPage('Countdown');

function createPage(page, data, musicState) {
  var vm = new Vue({
    data: function() { return Object.assign(page.options.data.call(this), data); },
    computed: page.options.computed,
    methods: page.options.methods,
    render: page.render.render,
    staticRenderFns: page.render.staticRenderFns,
    beforeCreate: function() {
      this.$store = { state: { settings: { theme: 'light' }, music: Object.assign({ songs: [], currentSong: null, showPlayer: false, playQueue: [], lyrics: { lines: [] }, volume: 0.8 }, musicState) } };
    }
  });
  return vm;
}

function nodes(node, predicate) {
  var result = [];
  function walk(current) {
    if (!current) return;
    if (predicate(current)) result.push(current);
    (current.children || []).forEach(walk);
  }
  walk(node);
  return result;
}

function byClass(tree, name) {
  return nodes(tree, function(node) { return (' ' + ((node.data || {}).staticClass || '') + ' ').indexOf(' ' + name + ' ') !== -1; });
}

function textOf(node) {
  return (node.text || '') + (node.children || []).map(textOf).join('');
}

function event(id, overrides) {
  return Object.assign({ id: id, title: '期末考试', target_date: '2027-06-08', category: 'exam', pinned: true, icon: '📚', color: '#8649a8', note: '带好文具', _countdown: { days: 199, status: 'future' } }, overrides);
}

test('单个置顶事件独立成主内容，不同时出现筛选空态；用户图标、颜色和日期保留', function() {
  var vm = createPage(countdown, { loading: false, events: [event(1)] });
  var tree = vm._render();
  assert.equal(byClass(tree, 'pinned-card').length, 1);
  assert.equal(byClass(tree, 'empty-filter').length, 0, '已有置顶结果时不应显示没有倒数日');
  assert.equal(byClass(tree, 'pinned-scroll')[0].data.class['single-pinned'], true);
  assert.match(textOf(byClass(tree, 'pc-category')[0]), /考试/);
  assert.equal(textOf(byClass(tree, 'pc-icon')[0]), '📚');
  assert.equal(byClass(tree, 'pinned-card')[0].data.style['--card-color'], '#8649a8');
  assert.match(textOf(byClass(tree, 'pc-date')[0]), /2027年6月8日/);
});

test('多项置顶、未置顶和日历来源按真实内容分组，搜索与分类不会隐藏匹配结果', function() {
  var vm = createPage(countdown, {
    loading: false,
    events: [event(1), event(2, { title: '生日', category: 'birthday' }), event(3, { pinned: false, title: '复习' })],
    linkedCalendarEvents: [event('calendar-4', { pinned: false, title: '日历活动' })]
  });
  assert.equal(byClass(vm._render(), 'pinned-card').length, 2);
  assert.equal(byClass(vm._render(), 'event-row').length, 2);
  vm.searchQuery = '带好文具';
  assert.equal(vm.pinnedEvents.length, 2);
  vm.activeCategory = 'birthday';
  assert.equal(vm.pinnedEvents.length, 1);
  assert.equal(byClass(vm._render(), 'empty-filter').length, 0);
  vm.searchQuery = '不存在的事件';
  assert.equal(byClass(vm._render(), 'pinned-card').length, 0);
  assert.equal(byClass(vm._render(), 'empty-filter').length, 1);
});

test('真正空态可直接创建，筛选空态可重置；置顶编辑与取消置顶按键互不抢事件', function() {
  var vm = createPage(countdown, { loading: false, events: [] });
  assert.match(textOf(vm._render()), /还没有倒数日/);
  vm.events = [event(1)];
  vm.searchQuery = '无结果';
  var clear = byClass(vm._render(), 'empty-filter-reset')[0];
  assert.ok(clear, '筛选空态应提供恢复内容的操作');
  clear.data.on.click();
  assert.equal(vm.searchQuery, '');
  assert.equal(vm.activeCategory, 'all');
  var edited = 0;
  vm.openEditor = function() { edited++; };
  var card = byClass(vm._render(), 'pinned-card')[0];
  card.data.on.keydown[0]({ type: 'keydown', target: {}, currentTarget: {}, keyCode: 13, key: 'Enter', preventDefault: function() {} });
  assert.equal(edited, 0, '内部按钮键盘事件不应冒泡编辑');
  card.data.on.click();
  assert.equal(edited, 1);
});

test('排行榜展示接口提供的真实封面与作者，缺封面有稳定回退，曲目序号不影响播放收藏', function() {
  var song = { id: 'ncm-1', title: '夜航', artist: '真实歌手', source: 'netease', coverUrl: '/cover/song.jpg' };
  var vm = createPage(music, { songsLoading: false, activeTab: 'ncm-top', ncmSongs: [song] });
  vm.ncmCollectionMeta = { id: vm.ncmToplistId, name: '热歌排行榜', coverUrl: '/cover/chart.jpg', creator: '云音乐榜单' };
  var tree = vm._render();
  var cover = byClass(tree, 'collection-cover')[0];
  assert.ok(cover, '排行榜需要紧凑的封面摘要');
  assert.equal(nodes(cover, function(node) { return node.tag === 'img'; })[0].data.attrs.src, '/cover/chart.jpg');
  assert.match(textOf(byClass(tree, 'collection-author')[0]), /云音乐榜单/);
  assert.match(textOf(byClass(tree, 'song-row-number')[0]), /1/);
  var played;
  var favorited;
  vm.playSong = function(value) { played = value; };
  vm.toggleFavorite = function(value) { favorited = value; };
  tree = vm._render();
  byClass(tree, 'song-row')[0].data.on.click();
  byClass(tree, 'song-row-fav')[0].data.on.click({ stopPropagation: function() {} });
  assert.equal(played.id, song.id);
  assert.equal(favorited.id, song.id);
  nodes(cover, function(node) { return node.tag === 'img'; })[0].data.on.error();
  assert.equal(nodes(byClass(vm._render(), 'collection-cover')[0], function(node) { return node.tag === 'img'; }).length, 0);
});

test('网易云歌单搜索结果的封面作者可带入详情，本地歌单只用自身曲目封面', function() {
  var vm = createPage(music, {
    songsLoading: false, activeTab: 'ncm-pl-42',
    ncmSearchResults: [{ id: 42, name: '放学路上', creator: '歌单作者', coverUrl: '/cover/playlist.jpg' }]
  });
  assert.equal(vm.collectionPresentation.title, '放学路上');
  assert.equal(vm.collectionPresentation.author, '歌单作者');
  assert.equal(vm.collectionPresentation.coverUrl, '/cover/playlist.jpg');
  vm.activeTab = 7;
  vm.playlists = [{ id: 7, name: '自选', description: '自己的歌单' }];
  vm.playlistDetailSongs = [2];
  vm.$store.state.music.songs = [{ id: 1, title: '甲', artist: '甲', coverUrl: '/wrong.jpg' }, { id: 2, title: '乙', artist: '乙', coverUrl: '/right.jpg' }];
  assert.deepEqual(vm.collectionCovers, ['/right.jpg']);
  assert.equal(vm.collectionPresentation.author, '');
  assert.match(textOf(vm._render()), /编辑/);
  assert.match(textOf(vm._render()), /分享/);
  assert.match(textOf(vm._render()), /删除/);
  var localCover = nodes(byClass(vm._render(), 'collection-cover')[0], function(node) { return node.tag === 'img'; })[0];
  localCover.data.on.error();
  assert.deepEqual(vm.collectionCovers, []);
  assert.equal(byClass(vm._render(), 'collection-cover-fallback').length, 1);
});

test('从搜索进入歌单后作者封面仍保留，迟到的其他歌单元数据不会污染当前摘要', function() {
  var vm = createPage(music, { songsLoading: false, activeTab: 'ncm-top', ncmSearchResults: [{ id: 42, name: '放学路上', creator: '歌单作者', coverUrl: '/playlist.jpg' }] });
  var requested;
  vm.loadNcmPlaylistTracks = function(id) { requested = id; };
  vm.openNcmTab('ncm-pl-42');
  assert.equal(requested, 42);
  assert.equal(vm.ncmSearchResults.length, 0);
  assert.equal(vm.collectionPresentation.author, '歌单作者');
  vm.rememberNcmCollection({ playlist: { name: '其他歌单', coverImgUrl: '/other.jpg' } }, 99);
  assert.equal(vm.collectionPresentation.coverUrl, '/playlist.jpg');
  vm.rememberNcmCollection({ playlist: { name: '放学路上', coverImgUrl: 'https://example.test/real.jpg' } }, 42);
  assert.equal(vm.collectionPresentation.author, '歌单作者');
  assert.equal(vm.collectionPresentation.coverUrl, '/api/netease-music/image?u=https%3A%2F%2Fexample.test%2Freal.jpg');
});

test('当天、已过和超长标题使用真实数值，分类默认图标不覆盖用户自选内容', function() {
  var vm = createPage(countdown, { loading: false, events: [event(1, { title: '很长的日程标题'.repeat(12), _countdown: { days: 0, status: 'today' } }), event(2, { icon: '', color: '', _countdown: { days: 365, status: 'past' } })] });
  var tree = vm._render();
  assert.deepEqual(byClass(tree, 'pc-days-num').map(textOf), ['今天', '365']);
  assert.deepEqual(byClass(tree, 'pc-countdown-label').map(textOf), ['就是今天', '已经过去']);
  assert.equal(textOf(byClass(tree, 'pc-icon')[1]), categories.findCategory('exam').icon);
  assert.equal(byClass(tree, 'pinned-card')[1].data.style['--card-color'], categories.findCategory('exam').color);
  assert.equal(textOf(byClass(tree, 'pc-title')[0]), '很长的日程标题'.repeat(12));
});

test('曲目行慢速封面始终有下层兜底，原生 load 揭开图片，换图和失败保持播放标识', function() {
  var song = { id: 'ncm-slow', title: '夜航', artist: '歌手', source: 'netease', coverUrl: '/slow.jpg' };
  var vm = createPage(music, { songsLoading: false, activeTab: 'ncm-top', ncmSongs: [song] }, { currentSong: song, isPlaying: true });
  var cover = byClass(vm._render(), 'song-row-cover')[0];
  var fallback = byClass(cover, 'cover-fallback-sm')[0];
  assert.ok(fallback, '有图片地址但尚未 load 时也必须渲染兜底');
  var picture = nodes(cover, function(node) { return node.tag === 'img'; })[0];
  assert.ok(cover.children.indexOf(fallback) < cover.children.indexOf(picture), '兜底先于图片绘制');
  assert.equal(picture.key, '/slow.jpg', '换 URL 时重建图片，防止沿用旧 is-loaded');
  var classes = [];
  var beforeLoad = JSON.stringify(vm.$data);
  picture.data.on.load({ target: { classList: { add: function(value) { classes.push(value); } } } });
  assert.deepEqual(classes, ['is-loaded']);
  assert.equal(JSON.stringify(vm.$data), beforeLoad, '行封面 load 不引入响应式加载状态');
  vm.ncmSongs[0].coverUrl = '/replacement.jpg';
  cover = byClass(vm._render(), 'song-row-cover')[0];
  picture = nodes(cover, function(node) { return node.tag === 'img'; })[0];
  assert.equal(picture.key, '/replacement.jpg');
  picture.data.on.error();
  cover = byClass(vm._render(), 'song-row-cover')[0];
  assert.equal(nodes(cover, function(node) { return node.tag === 'img'; }).length, 0);
  assert.equal(byClass(cover, 'cover-fallback-sm').length, 1);
  assert.equal(byClass(cover, 'cover-playing-sm').length, 1);
  var rules = postcss.parse(music.source.split('<style scoped>')[1].split('</style>')[0]);
  var imageStyle = {};
  var loadedStyle = {};
  rules.walkRules(function(rule) {
    var target = rule.selector === '.song-row-cover img' ? imageStyle : (rule.selector === '.song-row-cover img.is-loaded' ? loadedStyle : null);
    if (target) rule.walkDecls(function(decl) { target[decl.prop] = decl.value; });
  });
  assert.equal(imageStyle.position, 'absolute');
  assert.equal(imageStyle.top, '0');
  assert.equal(imageStyle.left, '0');
  assert.equal(imageStyle.opacity, '0');
  assert.equal(loadedStyle.opacity, '1');
});

test('未搜索时收起搜索分类，输入或保留搜索结果时才显示，切回榜单重新收起', function() {
  var vm = createPage(music, { songsLoading: false, activeTab: 'ncm-top' });
  assert.equal(byClass(vm._render(), 'ncm-search-tabs').length, 0);
  vm.searchQuery = '   ';
  assert.equal(byClass(vm._render(), 'ncm-search-tabs').length, 0);
  vm.searchQuery = '夜航';
  assert.equal(byClass(vm._render(), 'ncm-search-tabs').length, 1);
  vm.ncmLastKeyword = '夜航';
  vm.searchQuery = '';
  assert.equal(byClass(vm._render(), 'ncm-search-tabs').length, 1, '清空输入后仍可切换已有结果的类型');
  var searched;
  vm.onSearchEnter = function() { searched = [this.searchQuery, this.ncmSearchType]; };
  vm.setNcmSearchType(1000);
  assert.deepEqual(searched, ['夜航', 1000], '保留的搜索分类应仍可按上次关键词查询');
  vm.ncmSongs = [{ id: 1, title: '搜索歌曲', artist: '歌手' }];
  var loaded = 0;
  vm.loadNcmToplist = function() { loaded++; };
  vm.openNcmTab('ncm-top');
  assert.equal(loaded, 1, '从搜索回榜单时不能误用相同 tab 的旧结果');
  assert.equal(vm.ncmLastKeyword, '');
  assert.equal(byClass(vm._render(), 'ncm-search-tabs').length, 0);
  vm.activeTab = 'all';
  vm.searchQuery = '本地';
  assert.equal(byClass(vm._render(), 'ncm-search-tabs').length, 0);
});

test('音乐光学玻璃只绑定唯一搜索包装层，不绑定输入框或叠加其他本地材质层', function() {
  var tree = createPage(music, { songsLoading: false })._render();
  var searches = byClass(tree, 'search-box');
  assert.equal(searches.length, 1);
  var surfaces = nodes(tree, function(node) {
    return ((node.data || {}).directives || []).some(function(directive) { return directive.name === 'optical-glass'; });
  });
  assert.equal(surfaces.length, 1, '音乐模板只应有搜索包装层接入指令');
  assert.equal(surfaces[0], searches[0]);
  assert.equal(surfaces[0].tag, 'div');
});

test('摘要操作是封面和标题的同级网格内容，手机单独占下方整行且不使用负边距', function() {
  var vm = createPage(music, { songsLoading: false });
  var header = byClass(vm._render(), 'collection-header')[0];
  var actions = byClass(header, 'collection-actions')[0];
  assert.ok(header.children.indexOf(actions) !== -1, '操作区不能嵌在标题列中再跨到封面下');
  var css = music.source.split('<style scoped>')[1].split('</style>')[0];
  var phoneRules = postcss.parse(css).nodes.filter(function(node) { return node.type === 'atrule' && node.params === '(max-width: 700px)'; });
  var gridRow;
  var gridColumn;
  phoneRules.forEach(function(media) {
    media.walkRules('.collection-actions', function(rule) {
      rule.walkDecls(function(decl) {
        if (decl.prop === 'grid-row') gridRow = decl.value;
        if (decl.prop === 'grid-column') gridColumn = decl.value;
        if (/^(margin|top|left|transform)/.test(decl.prop)) assert.doesNotMatch(decl.value, /-\d/, '手机操作区不应通过位移进入封面');
      });
    });
  });
  assert.equal(gridRow, '2');
  assert.equal(gridColumn, '1 / -1');
});

test('真实封面加载前保留标题与符号，load 后显示图片，error 与迟到事件不会露出白块或错图', function() {
  var vm = createPage(music, { songsLoading: false, activeTab: 'ncm-top' });
  vm.ncmCollectionMeta = { id: vm.ncmToplistId, name: '热歌榜', coverUrl: '/chart.jpg' };
  var cover = byClass(vm._render(), 'collection-cover')[0];
  var fallback = byClass(cover, 'collection-cover-fallback')[0];
  assert.ok(fallback, '图片未触发 load 前应立即显示兜底');
  assert.match(textOf(fallback), /热歌榜/);
  assert.equal(nodes(fallback, function(node) { return node.tag === 'i'; }).length, 1);
  var picture = nodes(cover, function(node) { return node.tag === 'img'; })[0];
  assert.equal(picture.data.class['is-loaded'], false);
  picture.data.on.load({ target: { naturalWidth: 112 } });
  assert.equal(nodes(byClass(vm._render(), 'collection-cover')[0], function(node) { return node.tag === 'img'; })[0].data.class['is-loaded'], true);
  vm.ncmCollectionMeta = { id: vm.ncmToplistId, name: '更新后的热歌榜', coverUrl: '/updated.jpg' };
  picture.data.on.load({ target: { naturalWidth: 112 } });
  cover = byClass(vm._render(), 'collection-cover')[0];
  assert.equal(nodes(cover, function(node) { return node.tag === 'img'; })[0].data.class['is-loaded'], false, '旧封面 load 不得提前显示新图片');
  nodes(cover, function(node) { return node.tag === 'img'; })[0].data.on.error();
  assert.match(textOf(byClass(vm._render(), 'collection-cover-fallback')[0]), /更新后的热歌榜/);
  assert.equal(nodes(byClass(vm._render(), 'collection-cover')[0], function(node) { return node.tag === 'img'; }).length, 0);
  assert.match(music.source, /\.collection-cover-image\s*\{[^}]*opacity:\s*0/);
  assert.match(music.source, /\.collection-cover-image\.is-loaded\s*\{[^}]*opacity:\s*1/);
});

test('960×600 默认榜单的声明尺寸为四首曲目留出空间，同时保留 112px 封面与 44px 操作', function() {
  var css = postcss.parse(music.source.split('<style scoped>')[1].split('</style>')[0]);
  function declaration(selector, prop) {
    var value;
    css.nodes.forEach(function(rule) {
      if (rule.type !== 'rule' || rule.selector !== selector) return;
      rule.nodes.forEach(function(decl) { if (decl.prop === prop) value = decl.value; });
    });
    assert.ok(value, selector + ' 应明确声明 ' + prop);
    return value;
  }
  var searchPadding = declaration('.list-search', 'padding').split(/\s+/).map(parseFloat);
  var searchHeight = searchPadding[0] + parseFloat(declaration('.search-box', 'min-height')) + (searchPadding.length > 2 ? searchPadding[2] : searchPadding[0]);
  var headerHeight = parseFloat(declaration('.collection-header', 'min-height'));
  var toolbarHeight = parseFloat(declaration('.track-toolbar', 'min-height'));
  var rowHeight = parseFloat(declaration('.song-row', 'min-height'));
  assert.equal(declaration('.collection-header', 'box-sizing'), 'border-box', '摘要 padding 不能继续叠加在最小高度之外');
  // 导航 54px、容器上下留白与边框 18px、段落间距 8px；这是静态预算，不替代实拍验收。
  assert.ok(54 + 18 + 8 + searchHeight + headerHeight + toolbarHeight + rowHeight * 4 <= 600, '默认内容尺寸必须容纳四首，避免再次推迟到 y432');
  assert.equal(declaration('.collection-cover', 'width'), '112px');
  assert.ok(parseFloat(declaration('.collection-actions .collection-play', 'min-height')) >= 44);
});

test('两页遵循紧凑尺寸与共享玻璃约束，内容不加模糊并避开已知 Chrome80 不兼容语法', function() {
  assert.match(music.source, /\.list-sidebar\s*\{[^}]*width:\s*22[04]px/);
  assert.match(music.source, /\.collection-cover\s*\{[^}]*width:\s*112px/);
  assert.match(countdown.source, /\.pinned-scroll\.single-pinned\s+\.pinned-card\s*\{[^}]*min-height:\s*2[4-8]\dpx/);
  [music, countdown].forEach(function(page) {
    var css = page.source.split('<style scoped>')[1].split('</style>')[0];
    assert.match(css, /background:\s*var\(--ci-glass-fill\)/);
    assert.match(css, /blur\(var\(--ci-glass-blur\)\)/);
    assert.doesNotMatch(css, /(?:aspect-ratio|\binset)\s*:|:has\(|\d+dvh\b/);
    assert.doesNotMatch(css, /\.pinned-card\s*\{[^}]*backdrop-filter|\.collection-cover\s*\{[^}]*backdrop-filter/);
    postcss.parse(css).walkRules(function(rule) {
      var flex = rule.nodes.some(function(node) { return node.prop === 'display' && /flex/.test(node.value); });
      if (flex) assert.equal(rule.nodes.some(function(node) { return /^(gap|row-gap|column-gap)$/.test(node.prop); }), false, rule.selector + ' 不应依赖 flex gap');
    });
  });
});
