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
  assert.equal(controlBar.bottom, '12px');
  assert.match(controlBar['backdrop-filter'], /blur/);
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
