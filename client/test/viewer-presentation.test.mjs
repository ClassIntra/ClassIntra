import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const focusSource = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
const { bindControlledDialog, releaseControlledDialogs } = await import('data:text/javascript;base64,' + Buffer.from(focusSource).toString('base64'));
const requests = [];
const api = { get: (...args) => new Promise((resolve, reject) => requests.push({ args, resolve, reject })), post: async () => ({ data: { code: 200 } }) };
function load(path, components = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const descriptor = compiler.parse({ source, filename: path });
  const template = compiler.compileTemplate({ source: descriptor.template.content, filename: path });
  const deps = {
    AppNavBar: {}, ImagePreview: {}, api, bindControlledDialog, releaseControlledDialogs,
    loadHistory: () => [], getMediaType: file => file.mime_type ? file.mime_type.split('/')[0] : 'other',
    getMimeType: () => null, VIDEO_EXT_MAP: {}, AUDIO_EXT_MAP: {},
    marked: {}, DOMPurify: { sanitize: value => value },
    LatexRenderer: { processContent: value => ({ html: value, placeholders: [] }), renderFinalHtml: value => value },
    // 预览层媒体源自带 ?token=（跨站 iframe 下 cookie 不带），测试里保持原样即可。
    // 这一项漏了会让所有渲染类用例在 authedUrl 处 ReferenceError 直接失败。
    withToken: url => url,
    _loadVideoJs: () => Promise.resolve(null), ...components
  };
  const loaded = Function(...Object.keys(deps), 'var _videojsLib = null; return { options: (' + descriptor.script.content.split('export default ')[1].replace(/;\s*$/, '') + '), setVideo: function(value) { _videojsLib = value; } };')(...Object.values(deps));
  const render = Function(template.code.replace(/export \{ render, staticRenderFns \}/, '') + '; return { render, staticRenderFns };')();
  return { source, descriptor, template, render, ...loaded, css: postcss.parse(descriptor.styles[0].content) };
}
const media = load('../src/components/ImagePreview.vue');
const resource = load('../../apps/resource/frontend/Resource.vue');
const cloud = load('../../apps/resource/frontend/CloudDrive.vue', { ImagePreview: { props: media.options.props } });

test('视频播放控制条是悬浮的深色玻璃工具组，不是覆盖整条底边的旧实心栏', () => {
  const controlBar = cssRule(resource, '.video-js-container >>> .vjs-control-bar');
  assert.equal(controlBar['border-radius'], 'var(--ci-radius-control)');
  assert.equal(controlBar.background, 'var(--ci-glass-fill)');
  assert.equal(controlBar.border, '.5px solid var(--ci-glass-border)');
  assert.equal(controlBar['box-shadow'], 'var(--ci-glass-shadow)');
  assert.equal(controlBar['backdrop-filter'], undefined, '静态材质禁用背景滤镜');
  assert.equal(controlBar['-webkit-backdrop-filter'], undefined, '静态材质禁用背景滤镜');
  assert.equal(controlBar.bottom, 'calc(12px + env(safe-area-inset-bottom, 0px))');
  // 宿主的媒体预览与资源仓库必须同源：任何一边单独改材质都会在这里挂掉
  const hostBar = cssRule(media, '.image-preview-overlay .preview-video-stage >>> .vjs-control-bar');
  assert.equal(hostBar.background, controlBar.background, '预览层与资源库控制条着色必须一致');
  assert.equal(hostBar.border, controlBar.border, '预览层与资源库控制条描边必须一致');
  assert.equal(hostBar['box-shadow'], controlBar['box-shadow'], '预览层与资源库控制条阴影必须一致');
  assert.equal(hostBar['backdrop-filter'], undefined);
  // 倍速弹层必须贴着控制条：video.js 默认的 1.5em margin + 1.5em 内容偏移
  // 会把它顶到 38px 开外，看起来像位置漂移；15em 的 max-height 只够 4 行，
  // 还会把 0.5x 裁掉。两边皮肤必须同时清零/放开。
  for (const viewer of [media, resource]) {
    const prefix = viewer === media ? '.image-preview-overlay .preview-video-stage' : '.video-js-container';
    const menu = cssRule(viewer, prefix + ' >>> .vjs-menu');
    assert.equal(menu['margin-bottom'], '0', '倍速菜单不能被默认 margin 顶飞');
    assert.equal(menu.bottom, 'calc(100% + 8px)', '倍速菜单必须紧贴控制条上方');
    const menuContent = cssRule(viewer, prefix + ' >>> .vjs-menu-content');
    assert.equal(menuContent.bottom, '0', '菜单内容不能再叠加默认 bottom 偏移');
    assert.equal(menuContent['max-height'], 'none', '五个倍速档位必须全部可见');
    // 音量：滑条常显且宽度固定，hover 不允许把面板撑开挤动进度条
    const volumePanel = cssRule(viewer, prefix + ' >>> .vjs-volume-panel.vjs-volume-panel-horizontal');
    assert.equal(volumePanel.width, '116px', '音量面板宽度必须是静音键 44px + 滑条 72px');
    assert.equal(volumePanel.transition, 'none', '悬停不得再展开面板');
    const volumeControl = cssRule(viewer, prefix + ' >>> .vjs-volume-panel.vjs-volume-panel-horizontal .vjs-volume-control.vjs-volume-horizontal');
    assert.equal(volumeControl.opacity, '1', '滑条必须常显，不能留一条隐形空位');
    assert.equal(volumeControl.width, '72px');
    assert.equal(volumeControl.margin, '0', '默认 1em 右边距会把时间轴挤走');
    const volumeBar = cssRule(viewer, prefix + ' >>> .vjs-volume-bar.vjs-slider-horizontal');
    assert.equal(volumeBar.width, '100%', '滑条要铺满 72px 控件而不是固定 5em');
    assert.equal(volumeBar.margin, '0', '默认 1.35em 上下边距会让滑条不居中');
  }
});

test('新增媒体下载入口拒绝可执行协议，跨域下载不替换应用且不暴露opener', () => {
  const oldDocument = globalThis.document;
  const anchors = [];
  globalThis.document = { createElement: () => { const link = { click() {} }; anchors.push(link); return link; }, body: { appendChild() {}, removeChild() {} } };
  try {
    for (const url of ['javascript:alert(1)', 'data:text/html,<script>', '\tjavascript:alert(1)', 'data:image/svg+xml;base64,PHN2Zz4=']) media.options.methods.downloadMedia.call({ currentUrl: url, currentName: '图片' });
    assert.equal(anchors.length, 0);
    media.options.methods.downloadMedia.call({ currentUrl: '/api/cloud/files/photo.jpg', currentName: '合照.jpg' });
    assert.equal(anchors.length, 1);
    assert.equal(anchors[0].download, '合照.jpg');
    assert.match(anchors[0].rel, /noopener/);
    assert.equal(anchors[0].target, '_blank');
  } finally { globalThis.document = oldDocument; }
});

test('横图旋转后重新按实际媒体区域适配，缩放拖动边界不把工具栏算进画布', async () => {
  const vm = vmFor(media, {}, { visible: true, imageUrl: '/landscape.jpg' });
  const values = {};
  const oldWindow = globalThis.window;
  globalThis.window = { innerWidth: 960, innerHeight: 600 };
  try {
    const stage = { clientWidth: 960, clientHeight: 458, style: { setProperty: (key, value) => { values[key] = value; } } };
    vm.$refs.imageStage = stage;
    vm.$refs.imageEl = { clientWidth: 700, clientHeight: 400 };
    assert.equal(typeof vm.updateImageFrame, 'function');
    vm.updateImageFrame();
    assert.equal(values['--preview-frame-width'], '928px');
    assert.equal(values['--preview-frame-height'], '458px');
    vm.rotateImage(); await Vue.nextTick();
    assert.equal(vm.rotation, 90);
    const image = walk(vm._render(), node => node.tag === 'img' && (node.data.staticClass || '').includes('preview-image'))[0];
    assert.equal(image.data.class['is-quarter-turned'], true);
    assert.equal(cssRule(media, '.preview-image.is-quarter-turned')['max-width'], 'var(--preview-frame-height)');
    assert.equal(cssRule(media, '.preview-image.is-quarter-turned')['max-height'], 'var(--preview-frame-width)');
    vm.rotation = 0; vm.scale = 2; vm.y = 999;
    vm.clampPan();
    assert.equal(vm.y, 171, '800px显示高度减去458px画布后可拖动171px，而不是错误使用整屏600px');
    stage.clientHeight = 220; vm.updateImageFrame();
    assert.equal(values['--preview-frame-height'], '220px');
  } finally { vm.$destroy(); globalThis.window = oldWindow; }
});

test('资源图片旋转同样交换可视框尺寸，不因复用另一查看器遗漏而裁切', () => {
  const vm = vmFor(resource, { previewVisible: true, previewType: 'image' });
  const values = {};
  try {
    vm.$refs.previewBody = { clientWidth: 960, clientHeight: 458, style: { setProperty: (name, value) => { values[name] = value; } } };
    assert.equal(typeof vm.updateImageFrame, 'function');
    vm.rotateImage();
    assert.equal(values['--preview-frame-height'], '458px');
    const img = walk(vm._render(), node => node.tag === 'img' && (node.data.staticClass || '').includes('preview-img'))[0];
    assert.equal(img.data.class['is-quarter-turned'], true);
    assert.equal(cssRule(resource, '.preview-img.is-quarter-turned')['max-width'], 'var(--preview-frame-height)');
  } finally { vm.$destroy(); }
});
function walk(node, predicate) {
  if (!node) return [];
  const children = node.componentOptions ? node.componentOptions.children : node.children;
  return (predicate(node) ? [node] : []).concat((children || []).flatMap(child => walk(child, predicate)));
}
function attrs(node) { return node.data && node.data.attrs || {}; }
function control(tree, label) {
  const found = walk(tree, node => node.tag === 'button' && attrs(node)['aria-label'] === label)[0];
  assert.ok(found, label);
  assert.equal(attrs(found).type, 'button', 'viewer actions use native buttons');
  return found;
}
function cssRule(component, selector) {
  let found;
  component.css.walkRules(rule => { if (rule.selector === selector && rule.parent.type === 'root') found = rule; });
  assert.ok(found, selector);
  return Object.fromEntries(found.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]));
}
function vmFor(component, data = {}, props = {}) {
  return new Vue({
    ...component.options, mounted: undefined, created: undefined, updated: undefined,
    data: () => ({ ...component.options.data(), ...data }), propsData: props, ...component.render,
    beforeCreate() { this.$store = { state: { auth: { user: {}, token: 'test-token' } }, commit() {} }; }
  });
}
async function flush() { await Vue.nextTick(); await Vue.nextTick(); }
function focusFixture(t, vm, key, refName) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const listeners = { keydown: new Set(), focusin: new Set() };
  const doc = {
    activeElement: null, documentElement: { contains: () => true }, querySelectorAll: () => vm[key] ? [dialog] : [],
    addEventListener(type, listener) { (listeners[type] || (listeners[type] = new Set())).add(listener); },
    removeEventListener(type, listener) { if (listeners[type]) listeners[type].delete(listener); }
  };
  const opener = { focus() { doc.activeElement = this; } };
  const controls = [0, 1].map(() => ({ tagName: 'BUTTON', getClientRects: () => [{}], focus() { doc.activeElement = this; } }));
  const dialog = { getClientRects: () => vm[key] ? [{}] : [], focus() { doc.activeElement = this; }, contains: node => node === dialog || controls.includes(node), querySelectorAll: () => controls };
  doc.activeElement = opener;
  globalThis.document = doc;
  globalThis.window = { innerWidth: 960, innerHeight: 600 };
  vm.$refs[refName] = dialog;
  t.after(() => { vm.$destroy(); globalThis.document = previousDocument; globalThis.window = previousWindow; });
  function key(name, target = dialog, shiftKey = false) {
    const event = { key: name, target, shiftKey, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; } };
    for (const listener of [...listeners.keydown]) { listener(event); if (event.stopped) break; }
    return event;
  }
  return { doc, opener, dialog, controls, listeners, key };
}
function nativePlayer() {
  const calls = [];
  return { calls, pause() { calls.push('pause'); }, removeAttribute(name) { calls.push('remove:' + name); }, load() { calls.push('load'); }, play() { calls.push('play'); return Promise.resolve(); } };
}

test('three actual Vue2 templates, scripts and scoped styles compile for Chrome80', () => {
  for (const component of [media, resource, cloud]) {
    assert.deepEqual(component.template.errors, []);
    assert.deepEqual(compiler.compileStyle({ source: component.descriptor.styles[0].content, filename: 'viewer.vue', id: 'viewer-test', scoped: true }).errors, []);
    for (const code of [component.descriptor.script.content, component.template.code]) assert.doesNotThrow(() => esbuild.transformSync(code, { loader: 'js', target: 'chrome80' }));
  }
});

test('portrait images initially fit entirely; native zoom, rotation and reset actions work', () => {
  const vm = vmFor(media, {}, { visible: true, imageUrl: '/portrait.jpg', fileName: '合照.jpg' });
  const oldWindow = globalThis.window;
  globalThis.window = { innerWidth: 960, innerHeight: 600 };
  try {
    vm.onImageLoad({ target: { naturalWidth: 600, naturalHeight: 1800 } });
    assert.equal(vm.scale, 1, 'portrait images must not be auto-cropped by zoom');
    assert.equal(vm.y, 0);
    let tree = vm._render();
    control(tree, '放大').data.on.click();
    assert.ok(vm.scale > 1);
    control(tree, '旋转').data.on.click();
    assert.equal(vm.rotation, 90);
    tree = vm._render();
    control(tree, '复位').data.on.click();
    assert.deepEqual([vm.scale, vm.rotation, vm.x, vm.y], [1, 0, 0, 0]);
    assert.equal(cssRule(media, '.preview-image')['object-fit'], 'contain');
  } finally { vm.$destroy(); globalThis.window = oldWindow; }
});

test('optics are attached only to standalone tool groups, never media or document content', () => {
  for (const component of [media, resource]) {
    let groups = 0;
    function inspect(node, inside = false) {
      if (!node || node.type !== 1) return;
      const optical = Object.prototype.hasOwnProperty.call(node.attrsMap, 'v-optical-glass');
      if (optical) { groups++; assert.equal(inside, false, 'no nested optical groups'); assert.equal(node.attrsMap.role, 'group'); }
      for (const child of node.children || []) inspect(child, inside || optical);
      for (const condition of (node.ifConditions || []).slice(1)) inspect(condition.block, inside);
    }
    inspect(component.template.ast);
    assert.ok(groups > 0, 'viewer needs compact independent optical toolbar');
  }
  const reading = cssRule(resource, '.preview-reading');
  assert.equal(reading.background, 'var(--card-bg)');
  assert.ok(!reading['backdrop-filter']);
  assert.equal(cssRule(resource, '.preview-overlay.is-media').color, '#fff');
  assert.equal(cssRule(media, '.image-preview-overlay').color, '#fff');
});

test('shared media dialog traps focus, Escape closes once and restores its opener', async t => {
  const vm = vmFor(media, {}, { visible: false, imageUrl: '/photo.jpg' });
  const h = focusFixture(t, vm, 'visible', 'previewDialog');
  let closed = 0;
  vm.$on('close', () => { closed++; vm.visible = false; });
  vm.visible = true;
  await flush();
  assert.equal(h.doc.activeElement, h.dialog);
  h.controls[1].focus();
  assert.equal(h.key('Tab').defaultPrevented, true);
  assert.equal(h.doc.activeElement, h.controls[0]);
  h.key('Escape');
  await flush();
  assert.equal(closed, 1);
  assert.equal(h.doc.activeElement, h.opener);
  assert.equal(h.listeners.keydown.size, 0);
});

test('initially visible media and rapid close bind and release focus without late stealing', async t => {
  const vm = vmFor(media, {}, { visible: true, imageUrl: '/second.jpg', mediaList: ['/first.jpg', '/second.jpg'] });
  const h = focusFixture(t, vm, 'visible', 'previewDialog');
  media.options.mounted.call(vm);
  await flush();
  assert.equal(vm.index, 1);
  assert.equal(h.doc.activeElement, h.dialog);
  vm.visible = false;
  await flush();
  assert.equal(h.doc.activeElement, h.opener);
  const queued = [];
  vm.$nextTick = callback => queued.push(callback.bind(vm));
  vm.visible = true;
  await flush();
  vm.visible = false;
  await flush();
  queued.forEach(callback => callback());
  assert.equal(h.listeners.keydown.size, 0);
  assert.equal(h.doc.activeElement, h.opener);
});

test('late image load/error from a previous item cannot change the new image state', () => {
  const vm = vmFor(media, {}, { visible: true, imageUrl: '/new.jpg' });
  try {
    const current = {};
    vm.$refs.imageEl = current;
    vm.onImageError({ target: {} });
    assert.equal(vm.imageFailed, false);
    vm.onImageLoad({ target: {} });
    assert.equal(vm.imageLoading, true);
    vm.onImageError({ target: current });
    assert.equal(vm.imageFailed, true);
    vm.retryImage();
    assert.equal(vm.imageFailed, false);
    assert.match(vm.resolvedImageUrl, /_retry=1/);
  } finally { vm.$destroy(); }
});

test('media navigation leaves native player arrow/space controls alone and releases old sources', async t => {
  const vm = vmFor(media, {}, { visible: false, imageUrl: '/clip.mp4', mediaList: [{ url: '/clip.mp4', type: 'video' }, { url: '/song.mp3', type: 'audio' }] });
  const h = focusFixture(t, vm, 'visible', 'previewDialog');
  vm.visible = true;
  await flush();
  const player = nativePlayer();
  vm.$refs.videoPlayer = player;
  const nativeEvent = h.key('ArrowRight', { tagName: 'VIDEO' });
  assert.equal(nativeEvent.defaultPrevented, false);
  assert.equal(vm.index, 0);
  h.key('ArrowRight');
  await flush();
  assert.equal(vm.index, 1);
  assert.ok(player.calls.includes('pause'));
  assert.ok(player.calls.includes('remove:src'));
  assert.ok(player.calls.includes('load'));
});

test('audio/video failures have real retry handlers; audio and video close release resources', async t => {
  const vm = vmFor(media, {}, { visible: false, imageUrl: '/song.mp3', mediaType: 'audio' });
  focusFixture(t, vm, 'visible', 'previewDialog');
  vm.visible = true;
  await flush();
  const audio = nativePlayer();
  vm.$refs.audioPlayer = audio;
  assert.equal(typeof vm.onAudioError, 'function');
  vm.onAudioError();
  assert.equal(vm.audioFailed, true);
  control(vm._render(), '重试音频').data.on.click({ stopPropagation() {} });
  await flush();
  assert.equal(vm.audioFailed, false);
  vm.visible = false;
  await flush();
  assert.ok(audio.calls.includes('remove:src'));
  vm.onVideoError();
  assert.equal(vm.videoFailed, true);
  vm.retryVideo();
  await flush();
  assert.equal(vm.videoFailed, false);
});

test('CloudDrive composes the shared Quick Look viewer and retains file identity and close handler', () => {
  const vm = vmFor(cloud);
  try {
    vm.previewFile({ url: '/api/cloud/files/hash', name: 'raw.jpg', display_name: '校园合照.jpg', mime_type: 'image/jpeg' });
    const viewer = walk(vm._render(), node => node.componentOptions && node.componentOptions.tag === 'ImagePreview')[0];
    assert.ok(viewer, 'cloud preview must reuse the complete media viewer');
    assert.equal(viewer.componentOptions.propsData.imageUrl, '/api/cloud/files/hash');
    assert.equal(viewer.componentOptions.propsData.fileName, '校园合照.jpg');
    assert.equal(viewer.componentOptions.propsData.showSave, false);
    viewer.componentOptions.listeners.close();
    assert.equal(vm.previewFile_data, null);
  } finally { vm.$destroy(); }
});

test('Resource preview reports read failures with retry and ignores stale text/Markdown responses', async t => {
  requests.length = 0;
  const vm = vmFor(resource);
  focusFixture(t, vm, 'previewVisible', 'previewDialog');
  const first = { name: 'first.txt', fileType: 'text', extension: 'txt' };
  vm.previewResource(first, 'notes/first.txt');
  vm.previewResource({ name: 'second.md', fileType: 'text', extension: 'md' }, 'notes/second.md');
  requests[1].resolve({ data: { data: { content: '第二份文档' } } });
  await flush();
  requests[0].resolve({ data: { data: { content: '迟到的旧文档' } } });
  await flush();
  assert.equal(vm.previewType, 'markdown');
  assert.equal(vm.previewMarkdownHtml, '第二份文档');
  vm.previewResource(first, 'notes/first.txt');
  requests[2].reject(new Error('network'));
  await flush();
  assert.ok(vm.previewError, 'load failure is distinct from unsupported file');
  control(vm._render(), '重试预览').data.on.click();
  assert.equal(requests[3].args[1].params.path, 'notes/first.txt');
  vm.closePreview();
  requests[3].resolve({ data: { data: { content: '关闭后迟到' } } });
  await flush();
  assert.equal(vm.previewVisible, false);
  assert.equal(vm.previewTextContent, '');
});

test('Resource media toolbar preserves zoom/rotate/reset and the exact search-result download path', async t => {
  const vm = vmFor(resource);
  focusFixture(t, vm, 'previewVisible', 'previewDialog');
  vm.previewResource({ name: '合照.jpg', fileType: 'image', extension: 'jpg' }, '另一目录/合照.jpg');
  await flush();
  const tree = vm._render();
  control(tree, '放大').data.on.click();
  control(tree, '旋转').data.on.click();
  assert.ok(vm.imageScale > 1);
  assert.equal(vm.imageRotation, 90);
  control(tree, '复位').data.on.click();
  assert.deepEqual([vm.imageScale, vm.imageRotation], [1, 0]);
  let downloaded;
  vm.downloadFile = (...args) => { downloaded = args; };
  control(vm._render(), '下载').data.on.click();
  assert.equal(downloaded[1], '另一目录/合照.jpg');
  vm.onPreviewError();
  assert.ok(vm.previewError);
});

test('Resource video.js keeps streaming controls, MKV fallback and disposal; late init cannot reopen a closed viewer', async t => {
  const vm = vmFor(resource, { previewVisible: true, previewType: 'video', previewItem: { name: '片段.mkv', extension: 'mkv' }, previewFilePath: 'videos/片段.mkv', previewUrl: '/video' });
  focusFixture(t, vm, 'previewVisible', 'previewDialog');
  const originalCreate = document.createElement;
  document.createElement = () => ({ setAttribute() {} });
  vm.$refs.videoContainer = { innerHTML: '', appendChild() {} };
  const events = {};
  let config;
  const played = [];
  let disposed = 0;
  resource.setVideo((el, options) => {
    config = options;
    return { mobileUi() {}, on: (name, callback) => { events[name] = callback; }, error: () => ({ code: 4 }), src: value => played.push(value), play: () => Promise.resolve(), dispose() { disposed++; } };
  });
  try {
    vm._initVideoPlayer();
    assert.equal(config.controls, true);
    assert.equal(config.html5.vhs.segmentRequestTimeout, 30000);
    assert.ok(config.sources[0].src.includes(encodeURIComponent('videos/片段.mp4')));
    events.error();
    assert.ok(played[0].src.includes('/api/resources/stream?path='));
    vm.closePreview();
    assert.equal(disposed, 1);
    vm._initVideoPlayer();
    assert.equal(disposed, 1, 'closed viewer must not allocate another player');
    assert.equal(vm._videoPlayer, null);
  } finally { resource.setVideo(null); document.createElement = originalCreate; }
});

test('video.js initialization failure leaves an actionable retry instead of an uncaught exception', t => {
  const vm = vmFor(resource, { previewVisible: true, previewType: 'video', previewItem: { extension: 'mp4' }, previewUrl: '/video' });
  focusFixture(t, vm, 'previewVisible', 'previewDialog');
  document.createElement = () => ({ setAttribute() {} });
  vm.$refs.videoContainer = { innerHTML: '', appendChild() {} };
  resource.setVideo(() => { throw new Error('decoder unavailable'); });
  try {
    assert.doesNotThrow(() => vm._initVideoPlayer());
    assert.ok(vm.previewError);
    control(vm._render(), '重试预览');
  } finally { resource.setVideo(null); }
});

test('Resource closes native audio, removes drag listeners and restores modal focus', async t => {
  const vm = vmFor(resource);
  const h = focusFixture(t, vm, 'previewVisible', 'previewDialog');
  vm.previewResource({ name: '录音.mp3', fileType: 'audio', extension: 'mp3' }, '录音.mp3');
  await flush();
  const audio = nativePlayer();
  vm.$refs.previewAudio = audio;
  vm._dragMoveHandler = () => {};
  vm._dragUpHandler = () => {};
  h.doc.addEventListener('mousemove', vm._dragMoveHandler);
  h.doc.addEventListener('mouseup', vm._dragUpHandler);
  h.key('Escape');
  await flush();
  assert.equal(vm.previewVisible, false);
  assert.ok(audio.calls.includes('remove:src'));
  assert.equal(h.listeners.mousemove.size, 0);
  assert.equal(h.listeners.mouseup.size, 0);
  assert.equal(h.doc.activeElement, h.opener);
});

test('视频预览不再盖透明点击层，播放控制交给 video.js（懒加载 + 原生降级）', () => {
  // 旧实现的 .preview-video-catcher 铺在播放器上，把暂停/进度条的点击全吃了
  // （注释里留着这段历史说明，所以查样式规则与模板节点，不查原文）
  let catcherRule = '';
  media.css.walkRules(rule => { if (/preview-video-catcher/.test(rule.selector)) catcherRule = rule.selector; });
  assert.equal(catcherRule, '', 'video touch catcher style must be gone');
  let hasStage = false;
  (function inspect(node) {
    if (!node || node.type !== 1) return;
    const cls = (node.staticClass || '') + ' ' + ((node.attrsMap && node.attrsMap.class) || '');
    assert.ok(!cls.includes('preview-video-catcher'), 'no touch catcher element');
    if ((node.staticClass || '').includes('preview-video-stage')) hasStage = true;
    if (node.attrsMap && node.attrsMap.ref === 'videoContainer') hasStage = true;
    for (const child of node.children || []) inspect(child);
    for (const condition of (node.ifConditions || []).slice(1)) inspect(condition.block);
  })(media.template.ast);
  assert.ok(hasStage, 'video branch mounts into a dedicated video.js stage');
  // 播放器近 1MB：只允许动态装载，不许静态 import 进主包
  assert.ok(/import\('video\.js'\)/.test(media.source));
  assert.ok(!/import\s+['"]video\.js\/dist/.test(media.source), 'video-js.css must stay lazy');
  const stage = cssRule(media, '.preview-video-stage');
  assert.equal(stage.position, 'absolute');
  // 控制条必须跟站内光学玻璃同一套令牌，且不许用 backdrop-filter
  // （全站静态材质：平板上 blur 每帧重采样会掉帧）
  const bar = cssRule(media, '.image-preview-overlay .preview-video-stage >>> .vjs-control-bar');
  assert.equal(bar['border-radius'], 'var(--ci-radius-control)');
  assert.equal(bar.background, 'var(--ci-glass-fill)');
  assert.equal(bar.border, '.5px solid var(--ci-glass-border)');
  assert.equal(bar['box-shadow'], 'var(--ci-glass-shadow)');
  assert.equal(bar['backdrop-filter'], undefined, '静态材质禁用背景滤镜');
  assert.equal(bar['-webkit-backdrop-filter'], undefined, '静态材质禁用背景滤镜');
});

test('双击缩放只生效一次：触摸双击之后合成的 dblclick 不再把它反着改回去', () => {
  const vm = vmFor(media, {}, { visible: true, imageUrl: '/double.jpg' });
  globalThis.window = { innerWidth: 800, innerHeight: 600 };
  try {
    vm.$refs.imageStage = { clientWidth: 800, clientHeight: 600 };
    vm.$refs.imageEl = { clientWidth: 400, clientHeight: 300 };
    const tap = () => ({ touches: [{ clientX: 20, clientY: 20 }], cancelable: true, preventDefault() {} });
    function doubleTap() {
      vm.onTouchStart(tap());
      vm.onTouchStart(tap());
    }
    doubleTap();
    assert.equal(vm.scale, 3, '双击应放大到 300%');
    // 浏览器随后补发的合成 dblclick 必须被忽略
    vm.toggleZoom();
    assert.equal(vm.scale, 3, '合成的 dblclick 不能把触摸双击的缩放改回来');
    vm.lastTapTime = 0;
    doubleTap();
    assert.equal(vm.scale, 1, '放大后再次双击必须回到 100%');
    assert.equal(vm.suppressClick, true, '触摸双击后的合成 click 不应再切换工具栏');
  } finally {
    vm.$destroy();
    globalThis.window = undefined;
  }
});

test('沉浸态一次收起顶栏、底部工具组与左右翻页键', () => {
  const vm = vmFor(media, {}, { visible: true, imageUrl: '/b.jpg', mediaList: ['/a.jpg', '/b.jpg'] });
  try {
    vm.chromeHidden = true;
    const tree = vm._render();
    const bar = walk(tree, node => ((node.data && node.data.staticClass) || '').includes('preview-image-toolbar'))[0];
    assert.ok(bar, 'image toolbar');
    assert.equal(bar.data.class['chrome-hidden'], true, '底部工具组必须跟着隐藏');
    const navs = walk(tree, node => ((node.data && node.data.staticClass) || '').includes('preview-nav'));
    assert.equal(navs.length, 2, '左右翻页键仍在（只是隐去）');
    for (const nav of navs) assert.equal(nav.data.class['chrome-hidden'], true, '翻页键必须跟着隐藏');
  } finally { vm.$destroy(); }
});

test('移动手势以资源库为准：宿主也挂 mobile-ui（单击唤出大播放键 + 双击 seek 10s）', () => {
  // 插件与样式都必须随播放器懒加载，不能进主包
  assert.ok(/import\('videojs-mobile-ui'\)/.test(media.source));
  assert.ok(/import\('videojs-mobile-ui\/dist\/videojs-mobile-ui\.css'\)/.test(media.source));
  // 宿主与资源库的配置必须一致
  for (const component of [media, resource]) {
    assert.ok(/player\.mobileUi\(/.test(component.source) || /_videoPlayer\.mobileUi\(/.test(component.source), 'mobile-ui 必须挂载');
    assert.ok(/seekSeconds: 10/.test(component.source), '双击 seek 必须 10s');
    assert.ok(/enterOnRotate: false/.test(component.source), '全屏手势必须关闭（预览层已是全屏舞台）');
  }
  // 触摸判定交给 mobile-ui 的 TouchOverlay，宿主不再自建 touchend 逻辑，
  // 两套同时存在会互相吞事件（就是最初「点视频暂停不了」的翻版）
  assert.ok(!/addEventListener\('touchend'/.test(media.source), '不得再自建 touch 判定');
  // 桌面鼠标点击仍由宿主自己接（mobile-ui 只处理触摸）
  assert.ok(/el\.addEventListener\('click'/.test(media.source), '桌面点击要继续可用');
});

test('视频顶栏跟随播放器控件显隐：点画面唤出控制条时顶栏不能缺席', () => {
  // 旧实现只接 play→藏、pause→露：播放中点画面，控制条会出来，
  // 顶栏却永远回不来（用户看到的就是「只有控件栏、没有工具栏」）
  assert.ok(!/player\.on\('play', function\(\) \{ if \(live\(\)\) self\.chromeHidden = true/.test(media.source), '播放不能单方面藏顶栏');
  assert.ok(/player\.on\('useractive', function\(\) \{ if \(live\(\)\) self\.chromeHidden = false/.test(media.source), '控制条唤出时顶栏要一起出现');
  assert.ok(/player\.on\('userinactive'/.test(media.source), '控制条自动淡出时顶栏要一起让位');
  assert.ok(/if \(!player\.paused\(\)\) self\.chromeHidden = true/.test(media.source), '暂停时顶栏必须常显');
  // 触摸端 mobile-ui 会吞掉合成 click，必须靠被动 touchstart 唤出并续上淡出计时
  assert.ok(/el\.addEventListener\('touchstart', wake, \{ passive: true \}\)/.test(media.source), '触摸点击要唤出顶栏');
  assert.ok(/player\.reportUserActivity\(\)/.test(media.source), '唤出后要复用播放器自己的闲置计时');
  // 中央大播放键自带点击行为，宿主不能再 toggle 一次
  assert.ok(/\.vjs-touch-overlay \.vjs-play-control/.test(media.source), '中央播放键不能被宿主重复 toggle');
});

test('视频预览不自动播放：打开只停在首帧，等用户点播放', () => {
  assert.ok(/autoplay:\s*false/.test(media.source), 'video.js 必须关闭自动播放');
  assert.ok(!/autoplay:\s*true/.test(media.source), '不允许任何分支重新打开自动播放');
  assert.ok(!/el\.autoplay\s*=\s*true/.test(media.source), '原生降级也不能自动播放');
  assert.ok(!/var play = (player|el)\.play\(\)/.test(media.source), '初始化阶段不得偷偷起播');
});

test('加载/错误只留宿主遮罩，播放器默认有声且云盘轻量预览不自动播放', () => {
  assert.equal(cssRule(media, '.image-preview-overlay .preview-video-stage >>> .vjs-loading-spinner').display, 'none', 'video.js 自带的转圈会和宿主转圈重叠');
  assert.equal(cssRule(media, '.image-preview-overlay .preview-video-stage >>> .vjs-error-display').display, 'none', 'video.js 英文错误浮层不能飘在中文失败卡上方');
  assert.equal(cssRule(resource, '.video-js-container >>> .vjs-error-display').display, 'none', '资源库同样只保留中文错误卡片');
  assert.ok(!/muted:\s*true/.test(resource.source), '资源库视频不应默认静音');
  assert.ok(!/setAttribute\('muted'/.test(resource.source), '视频元素也不能写死 muted');
  const lite = readFileSync(new URL('../../apps/resource/frontend/CloudLite.vue', import.meta.url), 'utf8');
  const videoTag = /<video[\s\S]*?>/.exec(lite);
  assert.ok(videoTag, 'CloudLite 必须有视频标签');
  assert.ok(!/autoplay/.test(videoTag[0]), '云盘轻量预览的视频也不能自动播放');
});
