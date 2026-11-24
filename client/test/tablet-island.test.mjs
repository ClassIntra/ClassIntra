import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function method(path, name) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const match = source.match(new RegExp('    ' + name + ': (function\\([^)]*\\) \\{[\\s\\S]*?\\n    \\}),'));
  assert.ok(match, '真实组件方法可加载：' + name);
  return Function('return (' + match[1] + ')')();
}

test('应用内允许音乐岛与天气岛，广播/分屏/快捷操作仍不占据内容', () => {
  const show = method('../src/components/SuperIsland.vue', 'shouldShow');
  const allowed = ['notification', 'share-capsule', 'music-compact', 'music-expanded', 'weather-compact'];
  for (const mode of allowed) {
    assert.equal(show.call({ isOnDesktop: false, islandMode: mode }), true, mode);
    assert.equal(show.call({ isOnDesktop: true, islandMode: mode }), true, mode);
  }
  for (const mode of ['compact', 'split', 'actions', 'browser']) {
    const state = { isOnDesktop: false, islandMode: mode, activeActivities: [{}], hasMusicPlaying: true, currentWeatherAlert: {} };
    assert.equal(show.call(state), false, mode);
    assert.equal(show.call({ ...state, isOnDesktop: true }), true, mode);
  }
});

test('应用内通知结束后恢复音乐岛，不强制收起', async () => {
  const dismiss = method('../src/mixins/island-notifications.js', 'dismissNotification');
  const context = {
    isDismissing: false,
    isOnDesktop: false,
    prevMode: 'music-compact',
    islandMode: 'notification',
    timestampTimer: null,
    collapseTimer: null,
    notification: { title: '新消息' },
    goCompact() { this.islandMode = 'compact'; },
    processQueue() {}
  };
  dismiss.call(context);
  assert.equal(context.islandMode, 'music-compact');
  await new Promise((resolve) => setTimeout(resolve, 280));
  assert.equal(context.notification, null);
});

test('应用内新消息走灵动岛通知，可跳往对应会话，免打扰仍然过滤', () => {
  const enqueue = method('../src/mixins/island-notifications.js', 'enqueueNotification');
  const shown = [];
  const context = {
    isOnDesktop: false,
    islandMode: 'compact',
    notification: null,
    notificationQueue: [],
    showNotification: (item) => shown.push(item),
    $store: { state: { chat: { dndSettings: { quiet: true } } } }
  };
  enqueue.call(context, { category: 'chat', chatId: 'quiet', title: '不应打扰', route: '/chat' });
  assert.equal(shown.length, 0);
  const urgent = { category: 'chat', chatId: 'group:18', title: '新消息', text: '作品已收到', route: '/chat', priority: 'urgent' };
  enqueue.call(context, urgent);
  assert.equal(shown.length, 1);
  assert.equal(shown[0], urgent);
  assert.equal(shown[0].route, '/chat');
  assert.equal(shown[0].chatId, 'group:18');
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
