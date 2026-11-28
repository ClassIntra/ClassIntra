import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('钱包只保留明细/提现/学元榜/投资/装扮，后端能力不受影响', () => {
  const src = read('apps/wallet/frontend/Wallet.vue');
  const tabBlock = src.match(/tabs: \[([\s\S]*?)\]/)[1];
  for (const key of ['transfer', 'packets', 'collect', 'shop']) {
    assert.doesNotMatch(tabBlock, new RegExp("key: '" + key + "'"));
  }
  // 快捷操作区不再提供转账 / 发红包入口
  const quickBlock = src.match(/<div class="quick-row">([\s\S]*?)<\/div>/)[1];
  assert.doesNotMatch(quickBlock, /openTransfer|openPacket|转账|发红包/);
  const template = src.slice(0, src.indexOf('<script>'));
  assert.doesNotMatch(template, /openTransfer|openPacket/);
  assert.match(src, /key: 'ledger'/);
  assert.match(src, /key: 'withdraw'/);
  assert.match(src, /对外付款前请先设置/);
});

test('内置壁纸改为原创自然场景，设置页与解析层共用同一份预设', () => {
  const bg = read('client/src/utils/wallpaper-bg.js');
  const settings = read('apps/settings/frontend/Settings.vue');
  const store = read('client/src/store/modules/settings.js');
  assert.match(bg, /WALLPAPER_PRESETS/);
  assert.match(bg, /'aurora': '\/resources\/public\/wallpaper\/unsplash-aurora\.jpg'/);
  assert.match(settings, /WALLPAPER_PRESETS/);
  assert.match(store, /wallpaper: localStorage\.getItem\('wallpaper'\) \|\| 'aurora'/);
  const files = ['unsplash-aurora.jpg', 'unsplash-ocean.jpg', 'unsplash-forest.jpg', 'unsplash-dunes.jpg'];
  files.forEach((f) => assert.ok(existsSync(new URL('../../Resources/public/wallpaper/' + f, import.meta.url)), f));
});
