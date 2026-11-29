import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const path = new URL('../src/core/page-motion.js', import.meta.url);
const load = async () => import('data:text/javascript;base64,' + readFileSync(path).toString('base64'));

test('应用从对应图标位置展开，桌面按原尺寸返回', async () => {
  const { pageMotionSpec } = await load();
  const open = pageMotionSpec('open', { x: 100, y: 500, w: 48, h: 48 }, 960, 600);
  assert.equal(open.frames[0].transformOrigin, '124px 524px');
  assert.equal(open.frames[0].transform, 'scale(0.08)');
  assert.equal(open.frames.at(-1).transform, 'none');
  const home = pageMotionSpec('home');
  assert.ok(home.frames.every(frame => !frame.transform || frame.transform === 'none'));
  assert.ok(home.options.duration < open.options.duration);
});

test('快速导航取消旧动画，晚到的结束事件不能清除新的绘制状态', async () => {
  const { createPageMotion } = await load();
  const marks = [];
  const page = createPageMotion(value => marks.push(value));
  function element() {
    const animation = { canceled: false, cancel() { this.canceled = true; } };
    return { animation, animate() { return animation; } };
  }
  const first = element();
  const second = element();
  page.play(first, 'push');
  const oldFinish = first.animation.onfinish;
  page.play(second, 'push');
  assert.equal(first.animation.canceled, true);
  oldFinish();
  assert.equal(marks.at(-1), true);
  second.animation.onfinish();
  assert.equal(marks.at(-1), false);
});

test('动画不可用或浏览器拒绝时，不会留下转场标记', async () => {
  const { createPageMotion } = await load();
  const marks = [];
  const page = createPageMotion(value => marks.push(value));
  page.play({ animate() { throw new Error('animation disabled'); } }, 'pop');
  page.play({}, 'home');
  assert.notEqual(marks.at(-1), true);
});
