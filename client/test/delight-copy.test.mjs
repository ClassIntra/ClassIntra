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

  const community = read('apps/community/frontend/Community.vue');
  assert.match(community, /论坛还很安静，用左上角「发帖」写下第一条吧/);
  assert.match(community, /换个词试试，也许它藏在别的分类里/);

  const resource = read('apps/resource/frontend/Resource.vue');
  assert.match(resource, /这里还空着，上传点什么吧/);

  const music = read('apps/music/frontend/Music.vue');
  assert.match(music, /这首歌没有歌词，跟着旋律哼吧/);
});
