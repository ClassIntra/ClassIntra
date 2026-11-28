import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('空状态文案有温度但不啰嗦，保持各应用原有语气', () => {
  const countdown = read('apps/countdown/frontend/Countdown.vue');
  assert.match(countdown, /还没有倒数日/); // 保留原有断言锚点
  assert.match(countdown, /给值得期待的日子起个名字/);
  assert.match(countdown, /这个分类还空着，等一个值得期待的日子/);

  const timetable = read('apps/timetable/frontend/Timetable.vue');
  assert.match(timetable, /今天没有课，好好享受这段自由时间吧/);

  const calc = read('apps/calculator/frontend/components/CalcTab.vue');
  assert.match(calc, /还没算过，按几下试试/);
});
