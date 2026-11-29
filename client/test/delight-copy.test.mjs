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

  const settings = read('apps/settings/frontend/Settings.vue');
  assert.match(settings, /下次打开就能看到/);
  const weather = read('apps/weather/frontend/Weather.vue');
  assert.match(weather, /暂无逐小时预报，看看今天的整体天气吧/);
  const integration = read('apps/integration/frontend/Integration.vue');
  assert.match(integration, /暂无集成，接入外部系统后会自动出现在这里/);
  const profile = read('apps/profile/frontend/Profile.vue');
  assert.match(profile, /问候一句就能认识啦/);
  const admin = read('apps/admin/frontend/Admin.vue');
  assert.match(admin, /还没有班干，设置后这里会列出来/);
  assert.match(admin, /还没有公告，发布后全班都会看到/);
  const widget = read('apps/countdown/frontend/widgets/CountdownWidget.vue');
  assert.match(widget, /暂无倒数日，加一个期待吧/);
});
