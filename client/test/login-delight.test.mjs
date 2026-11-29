import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/views/Login.vue', import.meta.url), 'utf8');

test('登录页问候随时间变化，密码框带大小写锁定轻提示', () => {
  assert.match(src, /greeting: function\(\)[\s\S]{0,220}早上好[\s\S]{0,60}中午好[\s\S]{0,60}下午好[\s\S]{0,60}晚上好/);
  assert.match(src, /\{\{ greeting \}\}[^\n]*登录你的 ClassIntra 账号/);
  assert.match(src, /capsLockOn: false/);
  assert.match(src, /checkCapsLock: function\(e\)[\s\S]{0,160}getModifierState\('CapsLock'\)/);
  assert.match(src, /v-if="capsLockOn" class="caps-lock-hint" role="status"/);
  assert.match(src, /@keydown="checkCapsLock\(\$event\)"[\s\S]{0,200}@keyup="checkCapsLock\(\$event\)"/);
});
