import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(new URL('../package.json', import.meta.url));
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var esbuild = createRequire(require.resolve('vite'))('esbuild');
var source = readFileSync(new URL('../../apps/music/frontend/Music.vue', import.meta.url), 'utf8');
var descriptor = compiler.parse({ source: source, filename: 'Music.vue' });
var calls = [];
var audio = { currentTime: 35, duration: 200, muted: false };
var audioManager = {
  getAudio: function() { return audio; },
  toggle: function() { calls.push(['toggle']); },
  seek: function(value) { calls.push(['seek', value]); },
  setVolume: function(value) { calls.push(['volume', value]); },
  toggleMute: function() { calls.push(['mute']); }
};
// 仅运行真实模板与方法；不挂载生命周期，不创建音频、网络请求或播放副作用。
var dialogFocusSource = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
var dialogFocus = Function(dialogFocusSource.replace(/^export /gm, '') + '\nreturn { focusDialog: focusDialog, bindControlledDialog: bindControlledDialog, releaseControlledDialogs: releaseControlledDialogs };')();
// authedCoverUrl 在源头给封面补 token（跨站 iframe 里 cookie 不带）；测试必须注入
// 真实实现，否则 computed 一求值就 ReferenceError，17 项渲染用例会集体假失败。
var mediaAuthSource = readFileSync(new URL('../src/utils/media-auth.js', import.meta.url), 'utf8');
// 只取 currentToken + withToken 两段：文件末尾的 installMediaAuth() 需要 document，
// 在 Node 测试里直接执行会抛 ReferenceError。
var withTokenPart = mediaAuthSource.slice(mediaAuthSource.indexOf('function currentToken()'), mediaAuthSource.indexOf('export function installMediaAuth()')).replace(/^export /gm, '');
var withToken = Function(withTokenPart + '\nreturn withToken;')();
var script = descriptor.script.content.replace(/^import .+;\s*$/gm, '').replace('export default', 'return');
var options = Function('AppNavBar', 'api', 'audioManager', 'lrcParser', 'withToken', 'bindControlledDialog', 'releaseControlledDialogs', script)({}, {}, audioManager, {}, withToken, dialogFocus.bindControlledDialog, dialogFocus.releaseControlledDialogs);
var compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: 'Music.vue', id: 'music-player-test' });
assert.deepEqual(compiled.errors, []);
var render = Function(compiled.code + '\nreturn { render: render, staticRenderFns: staticRenderFns };')();

function song(overrides) {
  return Object.assign({ id: 'local-1', title: '夜航', artist: '真实歌手', album: '晚风', coverUrl: '/artwork/real.jpg', hasLyrics: true }, overrides);
}

function createPlayer(data, state, focusWatchers) {
  var vm = new Vue({
    data: function() { return Object.assign(options.data.call(this), { songsLoading: false }, data); },
    computed: options.computed, methods: options.methods,
    watch: focusWatchers ? { playerVisible: options.watch.playerVisible, showAddToPlaylist: options.watch.showAddToPlaylist } : {},
    render: render.render, staticRenderFns: render.staticRenderFns,
    beforeCreate: function() {
      var music = Object.assign({ songs: [], currentSong: song(), showPlayer: true, isPlaying: false, playQueue: [], lyrics: { lines: [{ time: 0, text: '第一行歌词', translation: '译文', _chars: ['第', '一', '行'] }] }, volume: 0.8, duration: 200, playMode: 'sequence' }, state);
      this.$store = {
        state: Vue.observable({ settings: { theme: 'light' }, music: music }),
        commit: function(name, value) { calls.push([name, value]); },
        dispatch: function(name, value) { calls.push([name, value]); return Promise.resolve(); }
      };
    }
  });
  vm.$nextTick = function(callback) { if (callback) callback.call(vm); };
  return vm;
}

function nodes(node, predicate) {
  var result = [];
  function walk(current) {
    if (!current) return;
    if (predicate(current)) result.push(current);
    (current.children || (current.componentOptions && current.componentOptions.children) || []).forEach(walk);
  }
  walk(node);
  return result;
}

function byClass(tree, name) {
  return nodes(tree, function(node) { return (' ' + ((node.data || {}).staticClass || '') + ' ').indexOf(' ' + name + ' ') !== -1; });
}

function textOf(node) {
  return (node.text || '') + (node.children || (node.componentOptions && node.componentOptions.children) || []).map(textOf).join('');
}

function shown(node) {
  var show = ((node.data || {}).directives || []).filter(function(value) { return value.name === 'show'; })[0];
  return !show || !!show.value;
}

function styleOf(selector, media) {
  var result = {};
  postcss.parse(descriptor.styles[0].content).walkRules(function(rule) {
    if (rule.selector.split(',').map(function(value) { return value.trim(); }).indexOf(selector) === -1) return;
    if (media ? rule.parent.params !== media : rule.parent.type === 'atrule') return;
    rule.walkDecls(function(decl) { result[decl.prop] = decl.value; });
  });
  return result;
}

function keyboard(key) {
  return { key: key, preventDefault: function() {}, stopPropagation: function() {} };
}

// 文档边界只模拟焦点和可见性，焦点循环执行现有 dialog-focus 的真实代码。
function focusEnvironment(vm) {
  var previousDocument = globalThis.document;
  var listeners = {};
  var ticks = [];
  var doc = { activeElement: null, dialogs: [] };
  function element(name, tag) {
    return {
      name: name, tagName: tag || 'BUTTON', connected: true, visible: true,
      getClientRects: function() { return this.connected && this.visible ? [{}] : []; },
      focus: function() {
        if (!this.connected || !this.visible) return;
        doc.activeElement = this;
        emit('focusin', { target: this });
      },
      contains: function(target) { return target === this || (this.controls || []).indexOf(target) !== -1; },
      querySelectorAll: function() { return this.controls || []; },
      querySelector: function() { return (this.controls || [])[0] || null; }
    };
  }
  function emit(type, event) {
    (listeners[type] || []).slice().forEach(function(handler) { handler(event); });
  }
  doc.documentElement = { contains: function(node) { return !!(node && node.connected); } };
  doc.querySelectorAll = function() { return doc.dialogs.filter(function(node) { return node.connected && node.visible; }); };
  doc.addEventListener = function(type, handler) { (listeners[type] || (listeners[type] = [])).push(handler); };
  doc.removeEventListener = function(type, handler) { listeners[type] = (listeners[type] || []).filter(function(value) { return value !== handler; }); };
  var origin = element('origin');
  var dialog = element('player', 'DIV');
  var first = element('back');
  var last = element('more');
  var replacement = element('mini-info');
  dialog.controls = [first, last];
  doc.activeElement = origin;
  doc.dialogs = [dialog];
  globalThis.document = doc;
  vm.$refs = { playerDialog: dialog, playerLauncher: replacement };
  vm.$nextTick = function(callback) { if (callback) ticks.push(callback.bind(vm)); };
  vm.$store.commit = function(name, value) {
    calls.push([name, value]);
    if (name === 'music/SET_SHOW_PLAYER') vm.$store.state.music.showPlayer = value;
  };
  function flush() { while (ticks.length) ticks.shift()(); }
  function key(key, shift) {
    var prevented = false;
    var stopped = false;
    emit('keydown', { key: key, shiftKey: !!shift, preventDefault: function() { prevented = true; }, stopImmediatePropagation: function() { stopped = true; } });
    return { prevented: prevented, stopped: stopped };
  }
  return {
    doc: doc, origin: origin, dialog: dialog, first: first, last: last, replacement: replacement,
    element: element, flush: flush, key: key, listeners: listeners,
    dispose: function() { dialogFocus.releaseControlledDialogs(vm); globalThis.document = previousDocument; }
  };
}

test('打开播放层进入命名模态，真实焦点模块循环Tab且不吞音频方向键和空格', function() {
  var vm = createPlayer({}, { showPlayer: false });
  var focus = focusEnvironment(vm);
  try {
    vm.openPlayer({ currentTarget: focus.origin });
    var page = byClass(vm._render(), 'player-page')[0];
    assert.equal(page.data.attrs.role, 'dialog');
    assert.equal(page.data.attrs['aria-modal'], 'true');
    assert.equal(String(page.data.attrs.tabindex), '-1');
    assert.ok(page.data.attrs['aria-label']);
    assert.equal(typeof options.watch.playerVisible, 'function');
    options.watch.playerVisible.call(vm, true);
    focus.flush();
    assert.equal(focus.doc.activeElement, focus.dialog, '打开后焦点进入播放器');
    focus.last.focus();
    assert.equal(focus.key('Tab').prevented, true);
    assert.equal(focus.doc.activeElement, focus.first);
    assert.equal(focus.key('Tab', true).prevented, true);
    assert.equal(focus.doc.activeElement, focus.last);
    focus.origin.focus();
    assert.equal(focus.doc.activeElement, focus.last, '程序将焦点送到底层也会回到播放层');
    assert.equal(focus.key('ArrowRight').prevented, false);
    assert.equal(focus.key(' ').prevented, false);
    assert.equal(byClass(vm._render(), 'music-list-page')[0].data.attrs['aria-hidden'], 'true');
  } finally { focus.dispose(); }
});

test('关闭恢复原入口；迷你入口被v-if移除后恢复到新建的迷你按钮', function() {
  [false, true].forEach(function(rebuilt) {
    var vm = createPlayer({}, { showPlayer: false });
    var focus = focusEnvironment(vm);
    try {
      vm.openPlayer({ currentTarget: focus.origin });
      if (rebuilt) focus.origin.connected = false;
      assert.equal(typeof options.watch.playerVisible, 'function');
      options.watch.playerVisible.call(vm, true);
      focus.flush();
      vm.closePlayer();
      options.watch.playerVisible.call(vm, false);
      focus.dialog.visible = false;
      focus.flush();
      assert.equal(focus.doc.activeElement, rebuilt ? focus.replacement : focus.origin);
      assert.equal((focus.listeners.keydown || []).length, 0);
      assert.equal((focus.listeners.focusin || []).length, 0);
    } finally { focus.dispose(); }
  });
});

test('快速打开又关闭不让迟到nextTick抢焦点，失去当前歌曲也释放播放层', function() {
  var vm = createPlayer({}, { showPlayer: false });
  var focus = focusEnvironment(vm);
  try {
    assert.equal(typeof options.watch.playerVisible, 'function');
    vm.openPlayer({ currentTarget: focus.origin });
    options.watch.playerVisible.call(vm, true);
    vm.closePlayer();
    options.watch.playerVisible.call(vm, false);
    focus.flush();
    assert.equal(focus.doc.activeElement, focus.origin);
    assert.equal((focus.listeners.keydown || []).length, 0);
    vm.openPlayer({ currentTarget: focus.origin });
    options.watch.playerVisible.call(vm, true);
    focus.flush();
    vm.$store.state.music.currentSong = null;
    assert.equal(vm.playerVisible, false);
    options.watch.playerVisible.call(vm, false);
    focus.flush();
    assert.equal((focus.listeners.keydown || []).length, 0);
  } finally { focus.dispose(); }
});

test('播放器上方的歌单弹层独立循环焦点，Escape只关闭最上层且回到播放器入口', function() {
  var vm = createPlayer({}, { showPlayer: false });
  var focus = focusEnvironment(vm);
  try {
    assert.equal(typeof options.watch.playerVisible, 'function');
    vm.openPlayer({ currentTarget: focus.origin });
    options.watch.playerVisible.call(vm, true);
    focus.flush();
    focus.last.focus();
    vm.openAddToPlaylist(vm.currentSong);
    var child = focus.element('playlist', 'DIV');
    var cancel = focus.element('cancel');
    child.controls = [cancel];
    vm.$refs.playlistDialog = child;
    focus.doc.dialogs.push(child);
    assert.equal(typeof options.watch.showAddToPlaylist, 'function');
    options.watch.showAddToPlaylist.call(vm, true);
    focus.flush();
    assert.equal(focus.doc.activeElement, child);
    cancel.focus();
    focus.key('Tab');
    assert.equal(focus.doc.activeElement, cancel);
    focus.key('Escape');
    assert.equal(vm.showAddToPlaylist, false);
    assert.equal(vm.showPlayer, true);
    child.visible = false;
    options.watch.showAddToPlaylist.call(vm, false);
    focus.flush();
    assert.equal(focus.doc.activeElement, focus.last);
  } finally { focus.dispose(); }
});

test('真实Vue可见性watcher配对焦点；首次已在播放状态进入与销毁不留捕获监听', async function() {
  var vm = createPlayer({}, { showPlayer: false }, true);
  var focus = focusEnvironment(vm);
  try {
    vm.openPlayer({ currentTarget: focus.origin });
    await Vue.nextTick();
    focus.flush();
    assert.equal(focus.doc.activeElement, focus.dialog);
    vm.closePlayer();
    await Vue.nextTick();
    focus.dialog.visible = false;
    focus.flush();
    assert.equal(focus.doc.activeElement, focus.origin);
    focus.dialog.visible = true;
    vm.$store.state.music.showPlayer = true;
    await Vue.nextTick();
    focus.flush();
    vm.syncPlayerFocus(vm.playerVisible);
    focus.flush();
    assert.equal((focus.listeners.keydown || []).length, 1, '已有播放层不重复绑定');
    vm.stopQrPolling = function() {};
    options.beforeDestroy.call(vm);
    assert.equal((focus.listeners.keydown || []).length, 0);
    assert.equal((focus.listeners.focusin || []).length, 0);
  } finally { focus.dispose(); }
});

test('焦点捕获不重复触发音频键盘：滑块方向键只seek，层根方向键仍切歌、空格仍播放', function() {
  var vm = createPlayer({}, { showPlayer: false });
  var focus = focusEnvironment(vm);
  try {
    vm.openPlayer({ currentTarget: focus.origin });
    options.watch.playerVisible.call(vm, true);
    focus.flush();
    var match = source.match(/this\._keyHandler = (function\(e\) \{[\s\S]*?\n    \})\.bind\(this\);/);
    assert.ok(match);
    var shortcut = Function('return (' + match[1] + ')')();
    var next = 0;
    vm.nextSong = function() { next++; };
    calls.length = 0;
    var slider = { tagName: 'DIV', closest: function() { return this; } };
    var event = { key: 'ArrowRight', code: 'ArrowRight', target: slider, preventDefault: function() { this.defaultPrevented = true; } };
    vm.onProgressKeyDown(event);
    shortcut.call(vm, event);
    assert.deepEqual(calls, [['seek', 40]]);
    assert.equal(next, 0);
    focus.dialog.closest = function() { return null; };
    event = { key: 'ArrowRight', code: 'ArrowRight', target: focus.dialog, preventDefault: function() { this.defaultPrevented = true; } };
    shortcut.call(vm, event);
    assert.equal(next, 1);
    event = { key: ' ', code: 'Space', target: focus.dialog, preventDefault: function() { this.defaultPrevented = true; } };
    shortcut.call(vm, event);
    assert.deepEqual(calls, [['seek', 40], ['toggle']]);
  } finally { focus.dispose(); }
});

test('421至500高横屏封面随可用高度缩小，仍保持方形且不改变420以下控件滚动', function() {
  var css = postcss.parse(descriptor.styles[0].content);
  function atViewport(selector, width, height) {
    var result = {};
    css.walkRules(function(rule) {
      if (rule.selector !== selector) return;
      if (rule.parent.type === 'atrule') {
        var media = rule.parent.params;
        var matches = Array.from(media.matchAll(/\((min|max)-(width|height):\s*(\d+)px\)/g));
        if (!matches.length || matches.some(function(match) {
          var actual = match[2] === 'width' ? width : height;
          return match[1] === 'min' ? actual < Number(match[3]) : actual > Number(match[3]);
        })) return;
      }
      rule.walkDecls(function(decl) { result[decl.prop] = decl.value; });
    });
    return result;
  }
  function length(value, width, height, parent) {
    if (/^calc\(100vh - \d+px\)$/.test(value)) return height - Number(value.match(/- (\d+)/)[1]);
    if (/%$/.test(value)) return parent * parseFloat(value) / 100;
    return parseFloat(value);
  }
  [421, 450, 480, 500].forEach(function(height) {
    var header = atViewport('.player-header', 960, height);
    var padding = atViewport('.player-content', 960, height).padding.split(/\s+/).map(parseFloat);
    var margin = header.margin.split(/\s+/).map(parseFloat);
    var available = height - parseFloat(header['min-height']) - margin[0] * 2 - padding[0] - padding[2];
    var art = atViewport('.album-art-wrap', 960, height);
    var side = Math.min(length(art.width, 960, height, 480), length(art['max-width'], 960, height, 480));
    assert.ok(side <= available, height + 'px高时方形封面 ' + side + 'px 超过主区 ' + available + 'px');
    assert.ok(side >= 240, '缩放后封面仍可辨识');
  });
  assert.equal(styleOf('.album-art-box::before')['padding-top'], '100%');
  assert.equal(styleOf('.player-left', '(max-height: 420px) and (min-width: 701px)')['overflow-y'], 'auto');
  assert.equal(styleOf('.player-content', '(max-width: 700px)')['overflow-y'], 'auto');
});

test('默认正在播放以真实方形封面和曲目控制为主，歌词阅读层按需显示', function() {
  var vm = createPlayer();
  var tree = vm._render();
  var content = byClass(tree, 'player-content')[0];
  var artwork = byClass(content, 'player-artwork')[0];
  assert.ok(artwork, '封面应独立于控制列');
  assert.equal(shown(artwork), true);
  assert.equal(vm.playerPanelOpen, false);
  assert.equal(shown(byClass(content, 'player-right')[0]), false);
  var console = byClass(content, 'player-left')[0];
  assert.match(textOf(console), /夜航/);
  assert.ok(byClass(console, 'controls-section')[0]);
  assert.ok(byClass(console, 'progress-section')[0]);
  assert.ok(byClass(console, 'vol-wrap')[0]);
  assert.equal(byClass(console, 'album-art')[0], undefined);
  assert.equal(byClass(artwork, 'album-art')[0].data.attrs.src, '/artwork/real.jpg');
  assert.match(vm.bgImageStyle.backgroundImage, /\/artwork\/real.jpg/);
});

test('歌词和队列切换保留播放区及歌词DOM，重复点击返回封面且不播放或请求', function() {
  calls.length = 0;
  var vm = createPlayer();
  assert.equal(typeof vm.togglePlayerPanel, 'function');
  var lyrics = byClass(vm._render(), 'player-view-btn').filter(function(node) { return node.data.attrs['data-panel'] === 'lyrics'; })[0];
  assert.ok(lyrics);
  lyrics.data.on.click();
  assert.equal(vm.playerPanelOpen, true);
  assert.equal(vm.playerTab, 'lyrics');
  var tree = vm._render();
  assert.equal(shown(byClass(tree, 'player-artwork')[0]), false);
  assert.equal(shown(byClass(tree, 'player-right')[0]), true);
  assert.equal(byClass(tree, 'lyric-line').length, 1);
  assert.ok(byClass(tree, 'controls-section')[0]);
  vm.togglePlayerPanel('lyrics');
  assert.equal(vm.playerPanelOpen, false);
  assert.equal(byClass(vm._render(), 'lyric-line').length, 1, '隐藏阅读层不破坏歌词引擎节点');
  vm.togglePlayerPanel('queue');
  assert.equal(vm.playerTab, 'queue');
  assert.equal(vm.playerPanelOpen, true);
  assert.deepEqual(calls, []);
});

test('播放器封面在加载或失败时一直有底层回退，换图由URL重建', function() {
  var vm = createPlayer();
  var tree = vm._render();
  var box = byClass(tree, 'album-art-box')[0];
  assert.ok(byClass(box, 'album-art-fallback')[0], '真实图片等待中也应保留回退');
  var picture = byClass(box, 'album-art')[0];
  assert.equal(picture.key, '/artwork/real.jpg');
  var classes = [];
  picture.data.on.load({ target: { classList: { add: function(value) { classes.push(value); } } } });
  assert.deepEqual(classes, ['is-loaded']);
  vm.$store.state.music.currentSong.coverUrl = '/artwork/next.jpg';
  assert.equal(byClass(vm._render(), 'album-art')[0].key, '/artwork/next.jpg');
  byClass(vm._render(), 'album-art')[0].data.on.error();
  assert.equal(vm.currentSong.coverUrl, '');
  assert.equal(byClass(vm._render(), 'album-art').length, 0);
  assert.equal(byClass(vm._render(), 'album-art-fallback').length, 1);
});

test('歌词为可键盘跳转的阅读内容，滚动与逐字模式及翻译保留', function() {
  var vm = createPlayer({ playerPanelOpen: true, playerTab: 'lyrics' });
  var line = byClass(vm._render(), 'lyric-line')[0];
  assert.equal(line.tag, 'button');
  assert.equal(line.data.attrs.type, 'button');
  assert.match(line.data.attrs['aria-label'], /第一行歌词/);
  var selected;
  vm.seekToLine = function(value) { selected = value; };
  line = byClass(vm._render(), 'lyric-line')[0];
  assert.equal(line.data.on.keydown, undefined, '原生确认键生成click，不另绑定重复seek');
  line.data.on.click();
  assert.equal(selected.text, '第一行歌词');
  vm.openPlayerTab('options');
  var mode = byClass(vm._render(), 'lyrics-mode-btn');
  mode[1].data.on.click();
  assert.equal(vm.lyricsMode, 'drop');
  vm.openPlayerTab('lyrics');
  assert.equal(byClass(vm._render(), 'lyric-char').length, 3);
  assert.match(textOf(byClass(vm._render(), 'lyric-trans')[0]), /译文/);
});

test('隐藏后再展开歌词重新对齐当前行，词进度和唯一音频时钟不被替换', function() {
  var vm = createPlayer({ currentLyricIndex: 6 });
  var aligned = [];
  vm.scrollLyric = function(index) { aligned.push(['scroll', index]); };
  vm.captureActiveWords = function() { aligned.push(['capture']); };
  vm.updateWordProgress = function() { aligned.push(['words']); };
  vm.openPlayerTab('lyrics');
  assert.deepEqual(aligned, [['scroll', 6], ['capture'], ['words']]);
});

test('打开阅读层回到可见起点；隐藏的评论不会因换歌自动重新展开或加载', function() {
  var vm = createPlayer({ playerPanelOpen: false, playerTab: 'comments' });
  var focused = 0;
  vm.$refs.playerContent = { scrollTop: 400 };
  vm.$refs.playerReader = { querySelector: function() { return { focus: function() { focused++; } }; } };
  vm.openPlayerTab('queue');
  assert.equal(vm.$refs.playerContent.scrollTop, 0);
  assert.equal(focused, 1);
  var comments = 0;
  vm.playerPanelOpen = false;
  vm.playerTab = 'comments';
  vm.fetchLyrics = function() {};
  vm.triggerBgCrossfade = function() {};
  vm.openNcmComments = function() { comments++; };
  options.watch.currentSong.call(vm, song({ id: 'next' }), song());
  assert.equal(comments, 0);
  assert.equal(vm.playerPanelOpen, false);
});

test('从已展开的队列选歌仍保留阅读层，初次进入播放器才默认显示封面', function() {
  var vm = createPlayer({ playerPanelOpen: true, playerTab: 'queue' });
  vm.openPlayer();
  assert.equal(vm.playerPanelOpen, true);
  assert.equal(vm.playerTab, 'queue');
  vm.$store.state.music.showPlayer = false;
  vm.openPlayer();
  assert.equal(vm.playerPanelOpen, false);
});

test('读层和睡眠浮层Escape各关闭自身，播放器收起保持既有store契约', function() {
  var vm = createPlayer({ playerPanelOpen: true, sleepMenuShow: true });
  assert.equal(typeof vm.onPlayerEscape, 'function');
  vm.onPlayerEscape(keyboard('Escape'));
  assert.equal(vm.sleepMenuShow, false);
  assert.equal(vm.playerPanelOpen, true);
  vm.onPlayerEscape(keyboard('Escape'));
  assert.equal(vm.playerPanelOpen, false);
  calls.length = 0;
  vm.onPlayerEscape(keyboard('Escape'));
  assert.deepEqual(calls, [['music/SET_SHOW_PLAYER', false]]);
});

test('顶栏仅独立下箭头与工具组使用共用材质，菜单同色独立且封面和读层无玻璃', function() {
  var vm = createPlayer({ sleepMenuShow: true });
  var tree = vm._render();
  function material(node) { return ((node.data || {}).directives || []).some(function(value) { return value.name === 'optical-glass'; }); }
  var header = byClass(tree, 'player-header')[0];
  var sleep = byClass(tree, 'sleep-menu')[0];
  assert.equal(material(header), false);
  assert.ok(material(byClass(tree, 'player-back-btn')[0]));
  assert.ok(material(byClass(tree, 'player-header-tools')[0]));
  assert.ok(material(sleep));
  assert.equal(nodes(header, function(node) { return node === sleep; }).length, 0, '浮层不在工具栏玻璃内叠加');
  ['player-content', 'player-artwork', 'player-left', 'player-right'].forEach(function(name) { assert.equal(material(byClass(tree, name)[0]), false); });
  assert.equal(styleOf('.sleep-menu').background, 'var(--ci-glass-fill)');
  assert.equal(styleOf('.sleep-menu')['overflow-y'], 'auto');
  assert.ok(byClass(tree, 'player-sleep-btn')[0].data.attrs['aria-expanded']);
});

test('透明播放器顶栏有白色上下文，三块暗色光学表面互不嵌套且原有按钮可用', function() {
  var vm = createPlayer({ sleepMenuShow: true });
  var tree = vm._render();
  var page = byClass(tree, 'player-page')[0];
  var header = byClass(page, 'player-header')[0];
  var tools = byClass(header, 'player-header-tools')[0];
  var back = byClass(header, 'player-back-btn')[0];
  assert.ok(tools);
  assert.equal(header.children.indexOf(back) >= 0, true);
  assert.equal(header.children.indexOf(tools) >= 0, true);
  assert.equal(nodes(tools, function(node) { return node === back; }).length, 0);
  var surfaces = nodes(page, function(node) {
    return ((node.data || {}).directives || []).some(function(value) { return value.name === 'optical-glass'; });
  });
  assert.equal(surfaces.length, 3);
  surfaces.forEach(function(surface) {
    assert.equal(nodes(surface, function(node) { return surfaces.indexOf(node) !== -1; }).length, 1, '独立表面内部没有第二层光学');
    assert.ok(byClass(surface, 'player-dark-glass').length, '三块表面共享播放器暗色令牌');
  });
  assert.match(textOf(byClass(header, 'player-header-center')[0]), /正在播放/);
  assert.equal(styleOf('.player-header').background, 'transparent');
  assert.equal(styleOf('.player-header').border, 'none');
  assert.equal(styleOf('.player-header')['box-shadow'], 'none');
  assert.equal(styleOf('.player-header').filter, undefined);
  assert.equal(styleOf('.player-header-label').color, 'var(--player-chrome-text)');
  assert.equal(styleOf('.player-header-song').color, 'var(--player-chrome-secondary)');
  assert.equal(styleOf('.player-back-btn')['min-width'], '44px');
  assert.equal(styleOf('.player-back-btn')['min-height'], '44px');
  calls.length = 0;
  back.data.on.click();
  assert.deepEqual(calls, [['music/SET_SHOW_PLAYER', false]]);
  var effects = byClass(tools, 'player-effect-btn');
  effects[1].data.on.click();
  assert.equal(vm.effectMode, 'glow');
  vm.sleepMenuShow = false;
  effects[0].data.on.click({ stopPropagation: function() {} });
  assert.equal(vm.sleepMenuShow, true);
});

test('播放器暗色玻璃令牌局部声明并覆盖装饰层，浅色资料库主题不被反转', function() {
  var vm = createPlayer({ sleepMenuShow: true });
  var page = byClass(vm._render(), 'player-page')[0];
  assert.equal((page.data.attrs || {})['data-theme'], undefined);
  assert.equal(vm.theme, 'light');
  var pageStyle = styleOf('.player-page');
  assert.equal(pageStyle['--player-chrome-text'], '#f8f8fa');
  assert.equal(pageStyle['--player-chrome-secondary'], '#d2d2da');
  assert.equal(pageStyle['--player-chrome-solid'], '#242429');
  assert.match(pageStyle['--player-chrome-fill'], /rgba\(24, 24, 29,/);
  var glass = styleOf('.player-dark-glass');
  assert.equal(glass['--text-primary'], 'var(--player-chrome-text)');
  assert.equal(glass['--ci-glass-fill'], 'var(--player-chrome-fill)');
  assert.equal(glass['--card-bg'], 'var(--player-chrome-solid)');
  var backdrop = styleOf('.player-page ::v-deep .player-dark-glass > .ci-optical-backdrop');
  assert.equal(backdrop.background, 'var(--player-chrome-fill)');
  var scoped = compiler.compileStyle({ source: descriptor.styles[0].content, filename: 'Music.vue', id: 'data-v-player-chrome', scoped: true });
  assert.deepEqual(scoped.errors, []);
  assert.match(scoped.code, /\.player-page\[data-v-player-chrome\] \.player-dark-glass > \.ci-optical-backdrop\s*\{\s*background: var\(--player-chrome-fill\)/, '动态插入的装饰层没有scoped属性，也必须命中暗色外观');
  assert.equal(styleOf("[data-perf='low'] .player-page")['--player-chrome-fill'], 'var(--player-chrome-solid)');
  assert.equal(styleOf('.player-page', '(prefers-reduced-transparency: reduce)')['--player-chrome-fill'], 'var(--player-chrome-solid)');
  assert.equal(styleOf('.player-header', '(prefers-reduced-transparency: reduce)').background, undefined, '降低透明度也不能复活整条灰底');
  assert.doesNotMatch(descriptor.styles[0].content, /\.player-(?:header|back-btn|header-tools|dark-glass)[^{]*\{[^}]*\bfilter\s*:/);
});

test('上下文使用可收缩网格中列，长歌曲及窄短屏保留两侧44px操作', function() {
  var vm = createPlayer({}, { currentSong: song({ title: '很长标题'.repeat(40), artist: '多位歌手'.repeat(20) }) });
  var tree = vm._render();
  assert.match(textOf(byClass(tree, 'player-header-song')[0]), /很长标题/);
  assert.equal(styleOf('.player-header').display, 'grid');
  assert.match(styleOf('.player-header')['grid-template-columns'], /minmax\(0, 2fr\)/);
  assert.match(styleOf('.player-header')['grid-template-columns'], /minmax\(176px, 1fr\)/, '小平板也为带倒计时的工具组保留独立空间');
  assert.equal(styleOf('.player-header-center')['min-width'], '0');
  assert.equal(styleOf('.player-header-center').overflow, 'hidden');
  assert.equal(styleOf('.player-header-song')['text-overflow'], 'ellipsis');
  assert.equal(styleOf('.player-header-label')['white-space'], 'nowrap');
  assert.equal(styleOf('.player-header', '(max-width: 700px)')['grid-template-columns'], '44px minmax(0, 1fr) 104px');
  assert.equal(styleOf('.player-effect-btn .effect-label', '(max-width: 700px)').display, 'none');
  assert.equal(styleOf('.player-header-tools')['justify-self'], 'end');
});

test('播放、随机、循环、收藏、队列和睡眠仍执行原有方法', function() {
  calls.length = 0;
  var vm = createPlayer({ sleepMenuShow: true }, { playQueue: [song(), song({ id: 'local-2' })] });
  vm.togglePlay();
  vm.toggleShuffle();
  vm.toggleRepeat();
  assert.deepEqual(calls.slice(0, 3), [['toggle'], ['music/SET_PLAY_MODE', 'shuffle'], ['music/SET_PLAY_MODE', 'repeat-all']]);
  calls.length = 0;
  vm.removeFromQueue(1);
  assert.equal(calls[0][0], 'music/SET_PLAY_QUEUE');
  assert.equal(calls[0][1].length, 1);
  vm.isLoggedIn = false;
  vm._guestFav = [];
  vm.toggleFavorite(vm.currentSong);
  assert.equal(vm.currentSong.isFavorite, true);
  vm.toggleFavorite(vm.currentSong);
  assert.equal(vm.currentSong.isFavorite, false);
  vm.openAddToPlaylist(vm.currentSong);
  assert.equal(vm.showAddToPlaylist, true);
  assert.equal(vm.addToPlaylistSongId, vm.currentSong.id);
  vm.showNcmMsg = function() {};
  vm.setSleepTimer(15);
  assert.ok(vm.sleepTimerEnd >= Date.now() + 899000);
  assert.equal(vm.sleepMenuShow, false);
  vm.cancelSleepTimer();
  assert.equal(vm.sleepTimerEnd, 0);
});

test('网易云曲目的音质、评论与歌手入口保留，已缓存内容不触发请求', function() {
  var vm = createPlayer({}, { currentSong: song({ source: 'netease', ncmId: 88, artists: [{ id: 7, name: '歌手' }] }), ncmLevel: 'lossless', ncmQuality: 'lossless' });
  vm.openPlayerTab('options');
  var tree = vm._render();
  assert.match(textOf(byClass(tree, 'song-meta-details')[0]), /无损/);
  assert.equal(byClass(tree, 'player-quality-select').length, 1);
  calls.length = 0;
  vm.showNcmMsg = function() {};
  vm.onNcmQualityChange({ target: { value: 'exhigh', selectedIndex: 0, options: [{ text: '极高音质' }] } });
  assert.deepEqual(calls, [['music/SET_NCM_QUALITY', 'exhigh']]);
  vm.ncmComments = Object.assign(vm.ncmComments, { songId: 88, loaded: true });
  vm.togglePlayerPanel('comments');
  assert.equal(vm.playerPanelOpen, true);
  assert.equal(vm.playerTab, 'comments');
  vm.ncmArtist = Object.assign(vm.ncmArtist, { artistId: 7, loaded: true });
  vm.openArtistPage({ id: 7 });
  assert.equal(vm.playerTab, 'artist');
});

test('进度和音量键盘读取真实音频时钟并限界，时钟UI仍直写DOM', function() {
  calls.length = 0;
  audio.currentTime = 35;
  var vm = createPlayer();
  vm.onProgressKeyDown(keyboard('ArrowRight'));
  vm.onProgressKeyDown(keyboard('Home'));
  vm.onProgressKeyDown(keyboard('End'));
  vm.onVolumeKeyDown(keyboard('Home'));
  vm.onVolumeKeyDown(keyboard('End'));
  assert.deepEqual(calls, [['seek', 40], ['seek', 0], ['seek', 200], ['volume', 0], ['volume', 1]]);
  var attrs = {};
  vm.$refs = { progressFill: { style: {} }, progressThumb: { style: {} }, timeNow: { textContent: '' }, progressBar: { setAttribute: function(key, value) { attrs[key] = value; } } };
  var before = JSON.stringify(vm.$data);
  vm.syncPlaybackUi();
  assert.equal(vm.$refs.progressFill.style.transform, 'scaleX(0.175)');
  assert.equal(vm.$refs.timeNow.textContent, '0:35');
  assert.equal(attrs['aria-valuenow'], '35');
  assert.equal(JSON.stringify(vm.$data), before, '时钟更新不写回响应式页面状态');
  assert.doesNotMatch(options.methods.syncPlaybackUi.toString(), /setInterval/);
});

test('细进度条右侧显示剩余时间，读取真实audio时钟直写且到结束不会出现负剩余', function() {
  var vm = createPlayer();
  var timeRow = byClass(vm._render(), 'time-row')[0];
  var remaining = nodes(timeRow, function(node) { return node.data && node.data.ref === 'timeRemaining'; })[0];
  assert.ok(remaining, '总时长位置改为剩余时间');
  assert.equal(textOf(remaining), '-3:20');
  vm.$refs = { timeNow: { textContent: '' }, timeRemaining: { textContent: '' } };
  audio.currentTime = 35;
  var before = JSON.stringify(vm.$data);
  vm.syncPlaybackUi();
  assert.equal(vm.$refs.timeNow.textContent, '0:35');
  assert.equal(vm.$refs.timeRemaining.textContent, '-2:45');
  audio.currentTime = 201;
  vm.syncPlaybackUi();
  assert.equal(vm.$refs.timeRemaining.textContent, '-0:00');
  assert.equal(JSON.stringify(vm.$data), before);
  audio.currentTime = 35;
});

test('真实封面流光服从效果设置，低性能与减少动态停止背景动画，队列不借用浅色蓝令牌', function() {
  var vm = createPlayer();
  assert.match(vm.bgBlobStyleA.backgroundImage, /\/artwork\/real.jpg/);
  ['full', 'glow', 'blur', 'none'].forEach(function(mode) {
    vm.effectMode = mode;
    assert.ok(vm.effectModeLabel);
    if (mode === 'none') assert.equal(vm.bgImageStyle.opacity, 0);
    if (mode === 'blur' || mode === 'none') assert.equal(vm.bgBlobStyleA.opacity, 0);
  });
  assert.equal(styleOf('.music-page .player-bg-image', '(prefers-reduced-motion: reduce)').animation, 'none');
  assert.equal(styleOf('.music-page .player-bg-blob', '(prefers-reduced-motion: reduce)').animation, 'none');
  assert.equal(styleOf('.sleep-menu', '(prefers-reduced-transparency: reduce)').background, 'var(--card-bg)');
  assert.equal(styleOf('.player-content')['--primary-light'], 'rgba(255, 255, 255, 0.12)');
  assert.equal(styleOf('.vol-value')['font-variant-numeric'], 'tabular-nums');
});

test('960×600为封面加控制双列；窄短屏可滚动且长曲目信息不挤掉控件', function() {
  assert.equal(styleOf('.player-content').display, 'grid');
  assert.match(styleOf('.player-content')['grid-template-columns'], /minmax/);
  assert.equal(styleOf('.player-left')['grid-column'], '2');
  assert.equal(styleOf('.player-artwork')['grid-column'], '1');
  assert.equal(styleOf('.player-right')['grid-column'], '1');
  assert.equal(styleOf('.player-right').background, 'transparent');
  assert.equal(styleOf('.song-meta-title')['white-space'], 'normal');
  assert.equal(styleOf('.player-content', '(max-width: 700px)')['overflow-y'], 'auto');
  assert.equal(styleOf('.player-left', '(max-height: 420px) and (min-width: 701px)')['overflow-y'], 'auto');
  assert.equal(styleOf('.ctrl-main').background, 'transparent');
  var vm = createPlayer({}, { currentSong: song({ title: '很长的曲目标题'.repeat(25), artist: '多位演唱者'.repeat(20), album: '专辑'.repeat(35) }) });
  var tree = vm._render();
  assert.equal(textOf(byClass(tree, 'song-meta-title')[0]), vm.currentSong.title);
  assert.equal(byClass(tree, 'ctrl').length, 3);
  ['.ctrl', '.vol-btn', '.vol-track-wrap', '.progress-track-wrap', '.player-view-btn', '.player-mode-btn', '.player-option-row', '.lyrics-mode-btn', '.player-reader-close'].forEach(function(selector) {
    var css = styleOf(selector);
    assert.ok(parseFloat(css['min-height'] || css.height) >= 44, selector + ' 触控尺寸');
  });
});

test('iPad横屏以四百像素方形封面主导，曲目区只有干净标题歌手与收藏', function() {
  var vm = createPlayer({}, { currentSong: song({ source: 'netease', ncmId: 88, format: 'VIP' }), ncmLevel: 'lossless' });
  var tree = vm._render();
  var metadata = byClass(tree, 'song-meta')[0];
  assert.match(textOf(metadata), /夜航.*真实歌手/);
  assert.equal(byClass(metadata, 'song-meta-source').length, 0);
  assert.equal(byClass(metadata, 'song-meta-details').length, 0);
  assert.equal(byClass(metadata, 'song-meta-sub').length, 0);
  assert.equal(byClass(metadata, 'song-meta-fav').length, 1);
  assert.ok(parseFloat(styleOf('.album-art-wrap')['max-width']) >= 400);
  assert.match(styleOf('.player-content')['grid-template-columns'], /minmax\(0, 320px\)/);
  assert.equal(styleOf('.song-meta-artist').color, 'var(--text-primary)');
});

test('主transport只保留三枚实心SVG，中央播放暂停不受全局线框字体替换', function() {
  var vm = createPlayer();
  var controls = byClass(vm._render(), 'controls-section')[0];
  var buttons = byClass(controls, 'ctrl');
  assert.equal(buttons.length, 3);
  assert.deepEqual(buttons.map(function(node) { return node.data.attrs['aria-label']; }), ['上一首', '播放', '下一首']);
  assert.equal(nodes(controls, function(node) { return node.tag === 'i'; }).length, 0);
  var main = byClass(controls, 'ctrl-main')[0];
  var symbol = byClass(main, 'transport-symbol')[0];
  assert.ok(symbol);
  assert.equal(symbol.tag, 'svg');
  assert.equal(symbol.data.attrs.fill, 'currentColor');
  assert.equal(symbol.data.attrs.stroke, 'none');
  assert.equal(nodes(symbol, function(node) { return node.tag === 'path'; }).length, 1);
  calls.length = 0;
  main.data.on.click();
  assert.deepEqual(calls, [['toggle']]);
  vm.$store.state.music.isPlaying = true;
  main = byClass(vm._render(), 'ctrl-main')[0];
  assert.equal(main.data.attrs['aria-label'], '暂停');
  assert.equal(nodes(main, function(node) { return node.tag === 'rect'; }).length, 2);
  assert.ok(parseFloat(styleOf('.ctrl-main .transport-symbol').width) >= 48);
});

test('歌词为大字逐句阅读，不常驻标签条或动效选择；更多入口保留真实选项', function() {
  var vm = createPlayer({ playerPanelOpen: true, playerTab: 'lyrics' });
  var tree = vm._render();
  var reader = byClass(tree, 'player-right')[0];
  assert.equal(byClass(reader, 'player-panel-tabs').length, 0);
  assert.equal(byClass(reader, 'lyrics-mode-capsule').length, 0);
  assert.equal(byClass(reader, 'lyric-line').length, 1);
  assert.ok(parseFloat(styleOf('.lyric-text')['font-size']) >= 32);
  assert.ok(parseFloat(styleOf('.lyric-word')['font-size']) >= 32);
  var tools = byClass(tree, 'player-tools')[0];
  assert.deepEqual(byClass(tools, 'player-view-btn').map(function(node) { return node.data.attrs['data-panel']; }), ['lyrics', 'queue', 'options']);
  assert.ok(byClass(tools, 'player-view-btn').every(function(node) { return !!node.data.attrs['aria-label']; }));
  assert.equal(styleOf('.player-view-btn span').display, 'none');
  assert.doesNotMatch(textOf(byClass(tree, 'player-page')[0]), /AirPlay|空间音频|杜比全景声/);
  vm.togglePlayerPanel('options');
  reader = byClass(vm._render(), 'player-right')[0];
  assert.ok(byClass(reader, 'player-options-panel')[0]);
  var playlist = byClass(reader, 'player-option-row').filter(function(node) { return textOf(node).indexOf('添加到歌单') !== -1; })[0];
  assert.ok(playlist);
  playlist.data.on.click();
  assert.equal(vm.addToPlaylistSongId, vm.currentSong.id);
});

test('随机与循环在队列按需显示，仍调用原有播放模式方法', function() {
  var vm = createPlayer();
  assert.equal(byClass(vm._render(), 'player-mode-btn').length, 0);
  vm.togglePlayerPanel('queue');
  var mode = byClass(vm._render(), 'player-mode-btn');
  assert.equal(mode.length, 2);
  calls.length = 0;
  mode[0].data.on.click();
  mode[1].data.on.click();
  assert.deepEqual(calls, [['music/SET_PLAY_MODE', 'shuffle'], ['music/SET_PLAY_MODE', 'repeat-all']]);
});

test('Vue2模板、脚本、scoped CSS编译为Chrome80代码且不依赖新版CSS或flex gap', function() {
  assert.deepEqual(descriptor.errors, []);
  assert.deepEqual(compiler.compileStyle({ source: descriptor.styles[0].content, filename: 'Music.vue', id: 'music-player-test', scoped: true }).errors, []);
  [descriptor.script.content, compiled.code].forEach(function(code) { assert.doesNotThrow(function() { esbuild.transformSync(code, { loader: 'js', target: 'chrome80' }); }); });
  var css = descriptor.styles[0].content;
  assert.doesNotMatch(css, /:has\(|:is\(|:where\(|\binset\s*:|\baspect-ratio\s*:|\d+dvh\b/);
  postcss.parse(css).walkRules(function(rule) {
    var flex = rule.nodes.some(function(node) { return node.prop === 'display' && /flex/.test(node.value); });
    if (flex) assert.equal(rule.nodes.some(function(node) { return /^(gap|row-gap|column-gap)$/.test(node.prop); }), false, rule.selector);
  });
});
