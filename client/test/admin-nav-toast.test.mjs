import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('管控中心搜索框与返回按钮同排，侧栏加宽保证输入区可用', () => {
  const admin = read('apps/admin/frontend/Admin.vue');
  assert.match(admin, /\.admin-sidebar \{[\s\S]{0,240}?width: 320px/);
  const searchRule = admin.match(/\.admin-nav-search \{[^}]+\}/)[0];
  assert.match(searchRule, /top: calc\(12px \+ env\(safe-area-inset-top, 0px\)\)/);
  assert.match(searchRule, /left: calc\(72px \+ env\(safe-area-inset-left, 0px\)\)/);
  assert.doesNotMatch(searchRule, /top: calc\(64px/);
});

test('管理端 $toast 门面已注册到 store，撤回有可见反馈', () => {
  const main = read('client/src/main.js');
  assert.match(main, /Vue\.prototype\.\$toast = \{/);
  assert.match(main, /\$toast[\s\S]{0,700}?commit\('toast\/SHOW_TOAST'/);
  const admin = read('apps/admin/frontend/Admin.vue');
  const revoke = admin.match(/submitRevoke: function[\s\S]{0,900}?\n    \}/)[0];
  assert.match(revoke, /\$toast\.success/);
  assert.match(revoke, /\$toast\.error/);
});
