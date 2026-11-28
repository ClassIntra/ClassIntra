import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { wallpaperThumb, WALLPAPER_PRESETS } from '../src/utils/wallpaper-bg.js';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('内置壁纸缩略图从全尺寸路径推导，渐变与绝对 URL 回退', () => {
  assert.equal(
    wallpaperThumb('/resources/public/wallpaper/bessi-tree-736882_1920.jpg'),
    '/resources/public/wallpaper/thumbs/bessi-tree-736882_1920.webp'
  );
  assert.equal(wallpaperThumb('radial-gradient(#fff, #000)'), '');
  assert.equal(wallpaperThumb('https://example.com/a.png?v=2'), 'https://example.com/thumbs/a.webp');
  assert.equal(wallpaperThumb(''), '');
});

test('每张内置壁纸都有对应缩略图且体积远小于原图', () => {
  assert.equal(WALLPAPER_PRESETS.length, 10);
  for (const item of WALLPAPER_PRESETS) {
    const thumb = wallpaperThumb(item.gradient);
    assert.ok(thumb, item.id + ' 应能推导缩略图');
    const t = new URL('../../' + thumb.replace(/^\//, ''), import.meta.url);
    const original = new URL('../../' + item.gradient.replace(/^\//, ''), import.meta.url);
    assert.ok(existsSync(t), thumb + ' 应随仓库分发');
    assert.ok(statSync(t).size < statSync(original).size / 4, item.id + ' 缩略图应明显小于原图');
  }
});

test('设置页内置预览使用缩略图而非无效的 background 简写', () => {
  const settings = read('apps/settings/frontend/Settings.vue');
  assert.match(settings, /wallpaperThumb/);
  assert.match(settings, /builtinPreviewStyle\(item\)/);
  assert.doesNotMatch(settings, /:style="\{ background: item\.gradient \}"/);
});
