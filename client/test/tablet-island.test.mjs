import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function method(path, name) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const match = source.match(new RegExp('    ' + name + ': (function\\([^)]*\\) \\{[\\s\\S]*?\\n    \\}),'));
  assert.ok(match, '真实组件方法可加载：' + name);
  return Function('return (' + match[1] + ')')();
}

test('桌面显示常驻岛，应用内有音乐、通知或天气也不占据内容', () => {
  const show = method('../src/components/SuperIsland.vue', 'shouldShow');
  for (const mode of ['compact', 'split', 'actions', 'notification', 'music-compact', 'music-expanded', 'weather-compact']) {
    const state = { isOnDesktop: false, islandMode: mode, activeActivities: [{}], hasMusicPlaying: true, currentWeatherAlert: {} };
    assert.equal(show.call(state), false, mode);
    assert.equal(show.call({ ...state, isOnDesktop: true }), true, mode);
  }
  assert.equal(show.call({ isOnDesktop: false, islandMode: 'share-capsule' }), true, '显式视频分享胶囊保留');
});

test('应用内新消息可跳往对应会话，免打扰仍然过滤', () => {
  const enqueue = method('../src/mixins/island-notifications.js', 'enqueueNotification');
  const commits = [];
  const context = { isOnDesktop: false, $store: { state: { chat: { dndSettings: { quiet: true } } }, commit: (...args) => commits.push(args) } };
  enqueue.call(context, { category: 'chat', chatId: 'quiet', title: '不应打扰', route: '/chat' });
  assert.equal(commits.length, 0);
  enqueue.call(context, { category: 'chat', chatId: 'group:18', title: '新消息', text: '作品已收到', route: '/chat', priority: 'urgent' });
  assert.equal(commits.length, 1);
  assert.equal(commits[0][0], 'toast/SHOW_TOAST');
  assert.equal(commits[0][1].link.route, '/chat?chat=group%3A18');
  assert.equal(commits[0][1].duration, 5000);
});

test('聊天路由复用时仍消费新通知的会话参数，并保留其余查询', async () => {
  const source = readFileSync(new URL('../../apps/chat/frontend/Chat.vue', import.meta.url), 'utf8');
  const match = source.match(/'\$route\.query\.chat': (function\([^)]*\) \{[\s\S]*?\n    \}),/);
  assert.ok(match);
  const watch = Function('return (' + match[1] + ')')();
  let selected;
  let replaced;
  const context = {
    selectChat: value => { selected = value; },
    $route: { query: { chat: 'group:18', other: 'keep' } },
    $router: { replace: async value => { replaced = value; } }
  };
  watch.call(context, 'group:18');
  assert.equal(selected, 'group:18');
  assert.deepEqual(replaced, { query: { other: 'keep' } });
  selected = null;
  watch.call(context, undefined);
  assert.equal(selected, null);
});

test('弹窗 Escape 截断后续快捷键，底层面板不会同时关闭', () => {
  const source = readFileSync(new URL('../src/components/ModalDialog.vue', import.meta.url), 'utf8');
  const match = source.match(/onDialogKeydown: (function\([^)]*\) \{[\s\S]*?\n    \}),/);
  assert.ok(match);
  const dialog = {};
  let canceled = 0;
  let stopped = 0;
  const handler = Function('document', 'return (' + match[1] + ')')({ querySelectorAll: () => [dialog] });
  handler.call({ visible: true, type: 'confirm', $refs: { dialog }, handleCancel: () => canceled++ }, {
    key: 'Escape', preventDefault() {}, stopImmediatePropagation: () => stopped++
  });
  assert.equal(canceled, 1);
  assert.equal(stopped, 1);
});

test('窄屏返回先关闭会话抽屉，继续留在聊天页', () => {
  const back = method('../../apps/chat/frontend/Chat.vue', 'goBackFromFloat');
  const context = { sidebarOpen: true };
  back.call(context);
  assert.equal(context.sidebarOpen, false);
});
