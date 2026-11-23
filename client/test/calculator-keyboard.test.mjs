import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../../apps/calculator/frontend/components/CalcTab.vue', import.meta.url), 'utf8');
const match = source.match(/onKeyboard: (function\(e\) \{[\s\S]*?\n    \})\n  \}/);
assert.ok(match);
const onKeyboard = Function('return (' + match[1] + ')')();

function keyEvent(key, keypad) {
  return {
    key,
    target: { tagName: 'BUTTON', closest() { return keypad ? {} : null; } },
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; }
  };
}

test('数字或运算键仍有焦点时 Enter 求值并取消原生重复点击', () => {
  let calculated = 0;
  const event = keyEvent('Enter', true);
  onKeyboard.call({ active: true, showHistory: false, calculate() { calculated++; } }, event);
  assert.equal(calculated, 1);
  assert.equal(event.defaultPrevented, true);
});

test('模式与导航按钮保留 Enter 的原生激活语义', () => {
  const event = keyEvent('Enter', false);
  onKeyboard.call({ active: true, showHistory: false, calculate() { assert.fail('不应求值'); } }, event);
  assert.equal(event.defaultPrevented, false);
});

test('空格依旧激活按键，不拦截按钮的原生操作', () => {
  const event = keyEvent(' ', true);
  onKeyboard.call({ active: true, showHistory: false, calculate() { assert.fail('不应求值'); } }, event);
  assert.equal(event.defaultPrevented, false);
});
