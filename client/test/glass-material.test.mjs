import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = async path => import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL(path, import.meta.url), 'utf8')).toString('base64'));

test('清透档只保留轻微着色，不能重新糊上一层白色实底', async () => {
  const { glassAppearance } = await load('../src/utils/liquid-glass.js');
  assert.equal(typeof glassAppearance, 'function');
  const clear = glassAppearance(1, false);
  const regular = glassAppearance(.5, false);
  const tinted = glassAppearance(.25, false);
  assert.ok(clear.tint <= .06);
  assert.ok(clear.tint < regular.tint && regular.tint < tinted.tint);
  assert.ok(regular.tint < .2);
  assert.equal(glassAppearance(2, false).clarity, 1);
  assert.equal(glassAppearance(-1, true).clarity, 0);
});

test('减少动态效果不再偷偷覆盖用户透明度偏好', async () => {
  const { PerfPolicy } = await load('../src/core/perf-policy.js');
  const previous = globalThis.document;
  const attrs = { 'data-no-motion': 'true', 'data-glass': 'flat' };
  globalThis.document = { documentElement: {
    getAttribute: name => attrs[name], setAttribute: (name, value) => { attrs[name] = value; }, removeAttribute: name => { delete attrs[name]; }
  } };
  try {
    const policy = new PerfPolicy();
    policy._syncFromMotionSwitch();
    assert.equal(attrs['data-glass'], undefined);
    policy._syncFromGlassState();
    assert.equal(attrs['data-glass'], undefined);
    policy._perfLevel = 'low';
    policy._syncFromGlassState();
    assert.equal(attrs['data-glass'], 'flat', '低性能回退仍受保护');
  } finally { globalThis.document = previous; }
});

test('视频首帧可以用作玻璃采样背景，不再被换成蓝色默认渐变', async () => {
  const { resolveStaticWallpaper } = await load('../src/utils/wallpaper-bg.js');
  const poster = 'data:image/jpeg;base64,/9j/AA==';
  assert.equal(resolveStaticWallpaper(poster).backgroundImage, 'url(' + poster + ')');
  assert.equal(resolveStaticWallpaper('data:image/svg+xml;base64,PHN2Zz4=').backgroundImage, undefined);
});

test('设置预览保留动态壁纸来源，并明确报告不透明降级', () => {
  const source = readFileSync(new URL('../../apps/settings/frontend/Settings.vue', import.meta.url), 'utf8');
  function computed(name) {
    const match = source.match(new RegExp('    ' + name + ': (function\\(\\) \\{[\\s\\S]*?\\n    \\}),'));
    assert.ok(match);
    return Function('isVideoWallpaper', 'return (' + match[1] + ')')(value => /\.mp4$/.test(value));
  }
  assert.equal(computed('glassPreviewSource').call({ wallpaper: 'landscape.mp4' }), 'landscape.mp4');
  const hint = computed('glassPreviewHint').call({ glassPreviewRestriction: 'performance', wallpaper: 'landscape.mp4' });
  assert.match(hint, /不透明|降低透明度/);
});

test('离开设置预览时暂停并释放视频源，不能在后台继续解码', () => {
  const source = readFileSync(new URL('../../apps/settings/frontend/Settings.vue', import.meta.url), 'utf8');
  const match = source.match(/releaseGlassPreviewVideo: (function\(\) \{[\s\S]*?\n    \}),/);
  assert.ok(match);
  const release = Function('return (' + match[1] + ')')();
  const calls = [];
  release.call({ $refs: { glassPreviewVideo: { pause() { calls.push('pause'); }, removeAttribute(name) { calls.push(name); }, load() { calls.push('load'); } } } });
  assert.deepEqual(calls, ['pause', 'src', 'load']);
  release.call({ $refs: {} });
});
