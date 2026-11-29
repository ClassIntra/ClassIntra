import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('滑块处理过的方向键不会再触发全局上一首/下一首', () => {
  const source = readFileSync(new URL('../../apps/music/frontend/Music.vue', import.meta.url), 'utf8');
  const match = source.match(/this\._keyHandler = (function\(e\) \{[\s\S]*?\n    \})\.bind\(this\);/);
  assert.ok(match);
  const shortcut = Function('return (' + match[1] + ')')();
  let next = 0;
  const context = { nextSong() { next++; }, prevSong() {}, togglePlay() {} };
  shortcut.call(context, { defaultPrevented: true, target: { tagName: 'DIV', closest() { return null; } }, code: 'ArrowRight', preventDefault() {} });
  assert.equal(next, 0);
  shortcut.call(context, { defaultPrevented: false, target: { tagName: 'DIV', closest() { return null; } }, code: 'ArrowRight', preventDefault() {} });
  assert.equal(next, 1);
});
