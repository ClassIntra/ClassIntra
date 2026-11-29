import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import experimental from '../src/core/experimental-features.js';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('实验性功能默认全部关闭（5 项）', () => {
  const list = experimental.list();
  assert.equal(list.length, 5);
  for (const f of list) assert.equal(f.enabled, false, f.id + ' 应默认关闭');
  assert.deepEqual(list.map((f) => f.id), ['appOpen', 'appClose', 'appSwitch', 'packetSkin', 'profileSkin']);
});

test('开关可读写并通知订阅者', () => {
  let notified = 0;
  const off = experimental.subscribe(() => { notified++; });
  assert.equal(experimental.isEnabled('packetSkin'), false);
  experimental.setEnabled('packetSkin', true);
  assert.equal(experimental.isEnabled('packetSkin'), true);
  assert.ok(notified >= 1, '订阅者应收到通知');
  experimental.setEnabled('packetSkin', false);
  assert.equal(experimental.isEnabled('packetSkin'), false);
  off();
});

test('未知功能 id 不被接受', () => {
  assert.equal(experimental.isKnown('nope'), false);
  assert.equal(experimental.setEnabled('nope', true), false);
});

test('动画 / 红包皮肤 / 主页皮肤五个消费点均接入实验性开关', () => {
  const at = read('client/src/core/app-open-transition.js');
  assert.match(at, /experimental\.isEnabled\('appOpen'\)/);
  assert.match(at, /experimental\.isEnabled\('appClose'\)/);
  assert.match(at, /experimental\.isEnabled\('appSwitch'\)/);
  const ps = read('client/src/utils/packet-skins.js');
  assert.match(ps, /experimental\.isEnabled\('packetSkin'\)/);
  const skin = read('client/src/core/profile-skin.js');
  assert.match(skin, /experimental\.isEnabled\('profileSkin'\)/);
  const admin = read('apps/admin/frontend/Admin.vue');
  assert.match(admin, /experimentalFeatures/);
  assert.match(admin, /toggleExperimentalFeature/);
  assert.match(admin, /\/admin\/experimental-features/);
  const serverRoute = read('server/src/routes/admin.js');
  assert.match(serverRoute, /\/experimental-features/);
  const appEntry = read('server/src/app.js');
  assert.match(appEntry, /window\.__CI_EXPERIMENTAL__=/);
  assert.doesNotMatch(read('apps/settings/frontend/Settings.vue'), /experimentalFeatures/);
  const wallet = read('apps/wallet/frontend/Wallet.vue');
  assert.match(wallet, /expPacketSkin/);
  assert.match(wallet, /expProfileSkin/);
});
