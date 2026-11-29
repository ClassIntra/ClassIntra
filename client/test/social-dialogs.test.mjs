import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue/compiler-sfc');
const helperSource = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
const { bindControlledDialog, releaseControlledDialogs } = await import(
  'data:text/javascript;base64,' + Buffer.from(helperSource).toString('base64')
);

function loadComponent(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const descriptor = compiler.parse({ source, filename: path });
  const script = descriptor.script.content.split('export default ')[1].replace(/;\s*$/, '');
  const dependencies = {
    AppNavBar: {}, MarketStreet: {}, UserAvatar: {}, ConfirmDialog: {},
    CloudImagePicker: {}, ImagePreview: {}, FollowListSheet: {}, cloudPickerReceiver: {},
    bindControlledDialog, releaseControlledDialogs
  };
  const options = Function(...Object.keys(dependencies), 'return (' + script + ');')(
    ...Object.values(dependencies)
  );
  const template = compiler.compileTemplate({ source: descriptor.template.content, filename: path });
  assert.deepEqual(template.errors, []);
  return { options, ast: template.ast };
}

const community = loadComponent('../../apps/community/frontend/Community.vue');
const payPage = loadComponent('../src/components/pay/PayPage.vue');
const communityDialogs = [
  { state: 'showResultsPanel', label: '投票结果' },
  { state: 'showPostModal', label: '发帖' },
  { state: 'showCreateFood', label: '推荐美食' },
  { state: 'showCreateHot', label: '爆料热事' },
  { state: 'showConfirm', label: '确认' }
];

function findNode(node, predicate) {
  if (!node || node.type !== 1) return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const found = findNode(child, predicate);
    if (found) return found;
  }
  for (const condition of (node.ifConditions || []).slice(1)) {
    const found = findNode(condition.block, predicate);
    if (found) return found;
  }
  return null;
}

function dialogNode(component, state) {
  const branch = findNode(component.ast, node => node.attrsMap['v-if'] === state);
  assert.ok(branch, state + ' 应有受控模板');
  const dialog = findNode(branch, node => node.attrsMap['aria-modal'] === 'true');
  assert.ok(dialog, state + ' 应有模态语义');
  return dialog;
}

async function flush() {
  await Vue.nextTick();
  await Vue.nextTick();
}

// Node 环境只替代 DOM 焦点边界；使用真实 watcher、取消方法及焦点 helper。
function harness(t, component, state, initialVisible = false) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const listeners = new Set();
  const dialogs = [];
  const document = {
    activeElement: null,
    documentElement: { contains: element => element.connected !== false },
    querySelectorAll: () => dialogs.filter(dialog => dialog.getClientRects().length),
    addEventListener(type, listener) { if (type === 'keydown') listeners.add(listener); },
    removeEventListener(type, listener) { if (type === 'keydown') listeners.delete(listener); }
  };
  globalThis.document = document;
  globalThis.window = { removeEventListener() {} };
  const opener = { connected: true, focus() { document.activeElement = this; } };
  opener.focus();
  let confirmations = 0;
  const draft = { title: '未发布标题', content: '保留现有草稿' };
  const events = [];
  const data = {
    activeTab: 'forum', resultsPostId: 42, resultsData: { total_votes: 3 },
    newPost: draft, foodForm: { reason: '保留推荐理由' }, hotForm: { detail: '保留爆料内容' },
    confirmData: { title: '删除帖子', action() { confirmations++; } }
  };
  for (const item of communityDialogs) data[item.state] = false;
  const vm = component === payPage
    ? new Vue({ ...component.options, propsData: { visible: initialVisible, title: '转账' }, render(h) { return h('div'); } })
    : new Vue({
      data: () => data,
      watch: component.options.watch,
      beforeDestroy: component.options.beforeDestroy,
      methods: {
        closeResults: component.options.methods.closeResults,
        cancelConfirm: component.options.methods.cancelConfirm,
        cleanupWSListeners: component.options.methods.cleanupWSListeners,
        onViewportResize: component.options.methods.onViewportResize
      }
    });
  const dialog = {
    connected: true,
    offsetParent: component === payPage ? null : {},
    getClientRects: () => vm[state] ? [{}] : [],
    focus() { document.activeElement = this; },
    querySelectorAll: () => controls,
    contains: element => element === dialog || controls.includes(element)
  };
  const controls = [0, 1, 2].map(() => ({ offsetParent: {}, focus() { document.activeElement = this; } }));
  const node = dialogNode(component, state);
  if (node.attrsMap.ref) vm.$refs[node.attrsMap.ref] = dialog;
  dialogs.push(dialog);
  vm.$on('close', () => { events.push('close'); vm.visible = false; });
  vm.$on('submit', () => { events.push('submit'); });
  t.after(() => {
    try { if (!vm._isDestroyed) vm.$destroy(); }
    finally { globalThis.document = previousDocument; globalThis.window = previousWindow; }
  });
  function key(key, shiftKey = false) {
    const event = {
      key, shiftKey, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopImmediatePropagation() { this.stopped = true; }
    };
    for (const listener of [...listeners]) {
      listener(event);
      if (event.stopped) break;
    }
    return event;
  }
  return { vm, document, opener, dialog, controls, listeners, events, key, draft, confirmations: () => confirmations };
}

test('六类弹窗根节点可以接收焦点且保留可访问名称', () => {
  for (const [component, state] of [
    ...communityDialogs.map(item => [community, item.state]), [payPage, 'visible']
  ]) {
    const attrs = dialogNode(component, state).attrsMap;
    assert.ok(attrs.ref, state + ' 需要与生命周期绑定的 ref');
    assert.equal(attrs.tabindex, '-1', state + ' 需要可编程聚焦');
    assert.ok(['dialog', 'alertdialog'].includes(attrs.role));
    assert.ok(attrs['aria-label'] || attrs[':aria-label'] || attrs['aria-labelledby']);
  }
});

for (const item of communityDialogs) {
  test('Community ' + item.label + ' 进入焦点、循环 Tab，并以 Escape 取消归还焦点', async t => {
    const h = harness(t, community, item.state);
    h.vm[item.state] = true;
    await flush();
    assert.equal(h.document.activeElement, h.dialog);
    h.controls[2].focus();
    assert.equal(h.key('Tab').defaultPrevented, true);
    assert.equal(h.document.activeElement, h.controls[0]);
    assert.equal(h.key('Tab', true).defaultPrevented, true);
    assert.equal(h.document.activeElement, h.controls[2]);
    const escape = h.key('Escape');
    await flush();
    assert.equal(escape.defaultPrevented, true);
    assert.equal(escape.stopped, true);
    assert.equal(h.vm[item.state], false);
    assert.equal(h.document.activeElement, h.opener);
    assert.equal(h.listeners.size, 0);
    assert.equal(h.confirmations(), 0, '取消不得执行业务确认');
    assert.equal(h.vm.newPost, h.draft);
    assert.equal(h.vm.newPost.content, '保留现有草稿');
    assert.equal(h.vm.foodForm.reason, '保留推荐理由');
    assert.equal(h.vm.hotForm.detail, '保留爆料内容');
    if (item.state === 'showResultsPanel') {
      assert.equal(h.vm.resultsPostId, null, '结果面板沿用 closeResults 清理');
      assert.equal(h.vm.resultsData, null);
    }
  });

  test('Community ' + item.label + ' 业务关闭后释放，重新打开后销毁也归还焦点', async t => {
    const h = harness(t, community, item.state);
    h.vm[item.state] = true;
    await flush();
    h.vm[item.state] = false;
    await flush();
    assert.equal(h.document.activeElement, h.opener);
    assert.equal(h.listeners.size, 0);
    h.vm[item.state] = true;
    await flush();
    assert.equal(h.document.activeElement, h.dialog);
    assert.equal(h.listeners.size, 1);
    h.vm.$destroy();
    assert.equal(h.listeners.size, 0);
    assert.equal(h.document.activeElement, h.opener);
  });
}

test('Community 发帖快速关闭时迟到 nextTick 不重新绑定', async t => {
  const h = harness(t, community, 'showPostModal');
  const pending = [];
  h.vm.$nextTick = callback => pending.push(callback);
  h.vm.showPostModal = true;
  await flush();
  assert.equal(pending.length, 1, '打开后应有待执行的焦点绑定');
  h.vm.showPostModal = false;
  await flush();
  pending.forEach(callback => callback());
  assert.equal(h.listeners.size, 0);
  assert.equal(h.document.activeElement, h.opener);
});

test('Community 销毁时撤销尚未执行的焦点绑定', async t => {
  const h = harness(t, community, 'showPostModal');
  const pending = [];
  h.vm.$nextTick = callback => pending.push(callback);
  h.vm.showPostModal = true;
  await flush();
  assert.equal(pending.length, 1, '销毁前应有待执行的焦点绑定');
  h.vm.$destroy();
  pending.forEach(callback => callback());
  assert.equal(h.listeners.size, 0);
  assert.equal(h.document.activeElement, h.opener);
});

test('PayPage 首次 visible 挂载后获得焦点，Escape 只通知关闭而不提交支付', async t => {
  const h = harness(t, payPage, 'visible', true);
  h.vm.$mount();
  await flush();
  assert.equal(h.document.activeElement, h.dialog);
  h.controls[2].focus();
  assert.equal(h.key('Tab').defaultPrevented, true);
  assert.equal(h.document.activeElement, h.controls[0]);
  assert.equal(h.key('Tab', true).defaultPrevented, true);
  assert.equal(h.document.activeElement, h.controls[2]);
  assert.equal(h.key('Escape').defaultPrevented, true);
  await flush();
  assert.deepEqual(h.events, ['close']);
  assert.equal(h.document.activeElement, h.opener);
  assert.equal(h.listeners.size, 0);
});

test('PayPage 初始隐藏不接管焦点，visible 切换与业务关闭配对释放', async t => {
  const h = harness(t, payPage, 'visible');
  h.vm.$mount();
  await flush();
  assert.equal(h.document.activeElement, h.opener);
  assert.equal(h.listeners.size, 0);
  h.vm.visible = true;
  await flush();
  assert.equal(h.document.activeElement, h.dialog);
  h.vm.visible = false;
  await flush();
  assert.equal(h.document.activeElement, h.opener);
  assert.equal(h.listeners.size, 0);
  assert.deepEqual(h.events, []);
});

test('PayPage 内容切换后 Tab 使用最新控件，普通按键不触发关闭', async t => {
  const h = harness(t, payPage, 'visible');
  h.vm.visible = true;
  await flush();
  const replacement = { offsetParent: {}, focus() { h.document.activeElement = this; } };
  h.controls.push(replacement);
  replacement.focus();
  assert.equal(h.key('Tab').defaultPrevented, true);
  assert.equal(h.document.activeElement, h.controls[0]);
  assert.equal(h.key('Enter').defaultPrevented, false);
  assert.equal(h.key('1').defaultPrevented, false);
  assert.deepEqual(h.events, []);
});

test('PayPage 销毁时移除监听并归还焦点', async t => {
  const h = harness(t, payPage, 'visible', true);
  h.vm.$mount();
  await flush();
  assert.equal(h.document.activeElement, h.dialog);
  h.vm.$destroy();
  assert.equal(h.listeners.size, 0);
  assert.equal(h.document.activeElement, h.opener);
  h.key('Escape');
  assert.deepEqual(h.events, []);
});

test('PayPage 的迟到挂载绑定在关闭或销毁后不会抢回焦点', async t => {
  const h = harness(t, payPage, 'visible', true);
  const pending = [];
  h.vm.$nextTick = callback => pending.push(callback);
  h.vm.$mount();
  assert.equal(pending.length, 1, '初始可见挂载应排队焦点绑定');
  h.vm.visible = false;
  await flush();
  h.vm.$destroy();
  pending.forEach(callback => callback());
  assert.equal(h.listeners.size, 0);
  assert.equal(h.document.activeElement, h.opener);
});
