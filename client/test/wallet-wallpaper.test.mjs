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

test('内置壁纸使用使用者提供的 10 张图，设置页与解析层共用同一份预设', () => {
  const bg = read('client/src/utils/wallpaper-bg.js');
  const settings = read('apps/settings/frontend/Settings.vue');
  const store = read('client/src/store/modules/settings.js');
  assert.match(bg, /WALLPAPER_PRESETS/);
  assert.match(bg, /'default': '\/resources\/public\/wallpaper\/jplenio-sunset-7449868_1920\.jpg'/);
  assert.match(settings, /WALLPAPER_PRESETS/);
  assert.match(store, /wallpaper: localStorage\.getItem\('wallpaper'\) \|\| 'default'/);
  const files = [
    'jplenio-sunset-7449868_1920.jpg', 'htoh-ice-2381291_1920.jpg',
    'couleur-water-3710420_1920.jpg', 'smiling_vivian-spring-2322682_1920.jpg',
    'photo-graphe-sky-3294543_1920.jpg', 'ptnorbert-star-trails-2234343_1920.jpg',
    'roshan_bhatia-flowers-7382926_1920.jpg', 'bessi-tree-736882_1920.jpg',
    'florianhoellmueller-mountains-4950252_1920.jpg', 'elg21-fog-4436636.jpg'
  ];
  files.forEach((f) => assert.ok(existsSync(new URL('../../Resources/public/wallpaper/' + f, import.meta.url)), f));
});
