import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('实心主操作按钮的白色正文具有至少 4.5:1 的对比度', () => {
  const source = readFileSync(new URL('../src/styles/_tablet-ui.scss', import.meta.url), 'utf8');
  const colors = [...source.matchAll(/--ci-action-fill:\s*(#[\da-f]{6})/gi)].map(match => match[1]);
  assert.ok(colors.length, '必须为实心按钮提供独立颜色，而不是复用深色主题的链接蓝');
  colors.forEach(color => {
    const channels = color.slice(1).match(/../g).map(channel => parseInt(channel, 16) / 255).map(value => value <= .04045 ? value / 12.92 : Math.pow((value + .055) / 1.055, 2.4));
    const luminance = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
    assert.ok(1.05 / (luminance + .05) >= 4.5, color + ' 的白字对比度不足');
  });
});

test('玻璃信息面板辅助文字在实际浅灰采样底色上仍达到 4.5:1', () => {
  const source = readFileSync(new URL('../src/styles/_tablet-ui.scss', import.meta.url), 'utf8');
  const match = source.match(/--ci-panel-secondary:\s*(#[\da-f]{6})/i);
  assert.ok(match, '浮层不能直接复用为白底内容设计的辅助色');
  function luminance(hex) {
    const values = hex.slice(1).match(/../g).map(v => parseInt(v, 16) / 255).map(v => v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4));
    return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
  }
  assert.ok((luminance('#dedede') + .05) / (luminance(match[1]) + .05) >= 4.5);
});
