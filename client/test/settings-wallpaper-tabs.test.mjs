import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('内置壁纸不依赖接口加载，静态分类不再重复列出内置图片', () => {
  const settings = read('apps/settings/frontend/Settings.vue');
  const assets = read('server/src/routes/assets.js');
  assert.match(settings, /内置壁纸来自本地预设，不依赖接口/);
  assert.doesNotMatch(settings, /<div v-if="wallpaperLoading"[\s\S]{0,120}<template v-else>/);
  assert.match(settings, /wpTab === 'static'[\s\S]{0,120}wallpaperLoading/);
  assert.match(assets, /BUILTIN_WALLPAPERS/);
  assert.match(assets, /BUILTIN_WALLPAPERS\.indexOf\(file\) !== -1\) continue/);
});
