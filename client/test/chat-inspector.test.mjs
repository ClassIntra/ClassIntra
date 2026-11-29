import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const filename = '../../apps/chat/frontend/Chat.vue';
const source = readFileSync(new URL(filename, import.meta.url), 'utf8');
const descriptor = compiler.parse({ source, filename });
const templateSource = descriptor.template.content.trim();
const compiled = compiler.compileTemplate({
  source: templateSource, filename,
  compilerOptions: { outputSourceRange: true }
});
const focusSource = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
const { bindControlledDialog, releaseControlledDialogs } = await import(
  'data:text/javascript;base64,' + Buffer.from(focusSource).toString('base64')
);
const dependencies = {
  ChatBubble: {}, PayPage: {}, PayPinPad: {}, EmojiPicker: {}, CloudImagePicker: {},
  ImagePreview: {}, UserAvatar: {}, SystemSymbol: {}, cloudPickerReceiver: {},
  bindControlledDialog, releaseControlledDialogs,
  wsManager: {}, ChatX: {}, api: {}, helpers: {}, hashColor: () => '#666'
};
const options = Function(...Object.keys(dependencies), 'return (' +
  descriptor.script.content.split('export default ')[1].replace(/;\s*$/, '') + ');'
)(...Object.values(dependencies));

test('大群默认只展示少量成员，偏好操作不会被几十行成员推走', () => {
  assert.equal(typeof options.computed.visibleSettingsMembers, 'function');
  const members = Array.from({ length: 50 }, (_, i) => ({ user_id: i }));
  assert.equal(options.computed.visibleSettingsMembers.call({ currentGroupMembers: members, settingsMembersExpanded: false }).length, 4);
  assert.equal(options.computed.visibleSettingsMembers.call({ currentGroupMembers: members, settingsMembersExpanded: true }).length, 50);
  assert.equal(members.length, 50, '仅折叠展示，不改动群成员数据');
});

function find(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  const children = node.componentOptions ? node.componentOptions.children : node.children;
  for (const child of children || []) {
    const found = find(child, predicate);
    if (found) return found;
  }
  for (const condition of (node.ifConditions || []).slice(1)) {
    const found = find(condition.block, predicate);
    if (found) return found;
  }
  return null;
}

function all(node, predicate) {
  const matches = [];
  find(node, child => { if (predicate(child)) matches.push(child); return false; });
  return matches;
}

function branch(state) {
  const node = find(compiled.ast, child => child.attrsMap && child.attrsMap['v-if'] === state);
  assert.ok(node, state + ' 应保留受控模板');
  return node;
}

function renderer(node) {
  const result = compiler.compileTemplate({
    source: templateSource.slice(node.start, node.end), filename
  });
  assert.deepEqual(result.errors, []);
  return Function(result.code.replace(/export \{ render, staticRenderFns \}/, '') +
    '; return { render, staticRenderFns };')();
}

function textOf(node) {
  if (!node) return '';
  return (node.text || '') + ((node.componentOptions ? node.componentOptions.children : node.children) || [])
    .map(textOf).join('');
}

function button(tree, label) {
  return find(tree, node => node.tag === 'button' &&
    ((node.data && node.data.attrs && node.data.attrs['aria-label']) === label || textOf(node).trim() === label));
}

function input(tree, label) {
  return find(tree, node => node.tag === 'input' && node.data.attrs['aria-label'] === label);
}

async function flush() { await Vue.nextTick(); await Vue.nextTick(); }

const environments = new WeakMap();
function harness(t, overrides = {}) {
  let environment = environments.get(t);
  if (!environment) {
    environment = { document: globalThis.document, window: globalThis.window, cleanups: [] };
    environments.set(t, environment);
    t.after(() => {
      try { for (const cleanup of environment.cleanups.reverse()) cleanup(); }
      finally { globalThis.document = environment.document; globalThis.window = environment.window; }
    });
  }
  const listeners = { keydown: new Set(), focusin: new Set() };
  const dom = {
    activeElement: null,
    documentElement: { contains: node => node.connected !== false },
    querySelectorAll: () => dialogs.filter(dialog => dialog.getClientRects().length),
    addEventListener(type, listener) { if (listeners[type]) listeners[type].add(listener); },
    removeEventListener(type, listener) { if (listeners[type]) listeners[type].delete(listener); }
  };
  globalThis.document = dom;
  globalThis.window = { removeEventListener() {} };
  function control() {
    return { connected: true, getClientRects: () => [{}], focus() { dom.activeElement = this; } };
  }
  const opener = control();
  opener.focus();
  const commits = [], dispatches = [];
  const group = { group_id: 'group_1', group_name: '项目小组', creator_id: 'owner', announcement: '明天讨论' };
  const members = [{ user_id: 'owner', net_name: '群主' }, { user_id: 'friend', net_name: '小林' }];
  const announcements = [{
    id: 1, content: '明天讨论', author_name: '群主', created_at: '2026-11-28 08:00:00', updated_at: null
  }];
  const values = {
    currentGroup: group, currentGroupMembers: members, currentUser: { user_id: 'owner' },
    contacts: members, remoteOnlineUsers: [], onlineUsers: [{ user_id: 'friend' }],
    currentPrivateContact: members[1], isCurrentDnd: false, isCurrentPinned: false,
    chatTitle: '公共聊天室', transferableMembers: [members[1]],
    currentAnnouncements: announcements, visibleAnnouncements: announcements,
    availableInviteContacts: [], filteredInviteContacts: [], ...overrides
  };
  const computed = Object.fromEntries(Object.keys(values).map(key => [key, () => values[key]]));
  for (const [key, getter] of Object.entries(options.computed)) {
    if (/settings.*(state|stack)/i.test(key) || key === 'isGroupOwnerOfCurrent' ||
      key === 'isGroupManagerOfCurrent' || key === 'visibleSettingsMembers') computed[key] = getter;
  }
  const watched = Object.fromEntries(Object.entries(options.watch).filter(([key]) =>
    /settings|invite|transfer|confirmDialog|editingGroupName|announcementEditor/i.test(key)));
  const vm = new Vue({
    data: options.data, methods: options.methods, computed, watch: watched,
    beforeDestroy: options.beforeDestroy,
    components: options.components
  });
  vm.$store = {
    state: { chat: { privateChats: {} } },
    getters: { 'chat/isPinned': () => false },
    commit(...args) { commits.push(args); },
    dispatch(...args) { dispatches.push(args); return Promise.resolve(); }
  };
  vm.currentChat = 'group_1';
  const dialogs = [];
  for (const state of ['showGroupSettings', 'showPrivateSettings', 'showPublicSettings', 'showInviteModal', 'showTransferModal', 'confirmDialog']) {
    const controls = [control(), control(), control()];
    const dialog = {
      connected: true, controls,
      getClientRects: () => vm[state] ? [{}] : [],
      focus() { dom.activeElement = this; },
      querySelectorAll: () => controls,
      contains: node => node === dialog || controls.includes(node)
    };
    const node = find(branch(state), child => child.attrsMap && child.attrsMap['aria-modal'] === 'true');
    if (node && node.attrsMap.ref) vm.$refs[node.attrsMap.ref] = dialog;
    dialogs.push(dialog);
  }
  environment.cleanups.push(() => {
    globalThis.document = dom;
    globalThis.window = { removeEventListener() {} };
    if (!vm._isDestroyed) vm.$destroy();
  });
  return {
    vm, dom, opener, dialogs, listeners, values, commits, dispatches,
    render(state) {
      const compiledBranch = renderer(branch(state));
      vm.$options.staticRenderFns = compiledBranch.staticRenderFns;
      return compiledBranch.render.call(vm);
    },
    key(key, shiftKey = false) {
      const event = { key, shiftKey, defaultPrevented: false, stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopImmediatePropagation() { this.stopped = true; }
      };
      for (const listener of [...listeners.keydown]) { listener(event); if (event.stopped) break; }
      return event;
    }
  };
}

test('Chat 的实际 Vue2 模板完整编译', () => assert.deepEqual(compiled.errors, []));

test('聊天搜索与设置共用同一工具组，不再各自绘制玻璃胶囊', () => {
  const group = find(compiled.ast, node => node.attrsMap && (node.attrsMap.class || '').includes('chat-tools-float'));
  assert.ok(group);
  assert.equal(group.attrsMap.role, 'group');
  const buttons = (group.children || []).filter(node => node.tag === 'button');
  assert.deepEqual(buttons.map(node => node.attrsMap['@click']), ['toggleSearch', 'openSettings']);
  assert.ok(buttons.every(node => !/ios27-liquid-glass|ios27-float-tr/.test(node.attrsMap.class || '')));
});

test('信息面板动画不对祖先做透明度淡化，防止玻璃在运动中丢失背景采样', () => {
  const css = postcss.parse(descriptor.styles[0].content);
  const rules = [];
  css.walkRules(rule => { if (rule.selector.split(',').some(selector => /\.chat-inspector-(?:enter|leave-to)$/.test(selector.trim()))) rules.push(rule); });
  assert.ok(rules.length);
  assert.ok(rules.every(rule => !rule.nodes.some(node => node.prop === 'opacity')));
});

test('聊天顶栏返回沿用 AppNavBar 同款 chevron，会话列表/搜索/齿轮/搜索导航使用已有 SystemSymbol', t => {
  const h = harness(t);
  // 返回键刻意不用 SystemSymbol，改用手写 chevron（与 anb-back 同一 16px 描边图标）
  const backNode = find(compiled.ast, child => child.attrsMap && child.attrsMap['@click'] === 'goBackFromFloat');
  assert.ok(backNode, 'goBackFromFloat');
  const backTree = renderer(backNode).render.call(h.vm);
  assert.ok(find(backTree, child => child.tag === 'svg'), 'goBackFromFloat 使用统一 chevron');
  for (const [action, symbol] of [
    ['sidebarOpen = !sidebarOpen', 'menu'],
    ['toggleSearch', 'search'], ['openSettings', 'gear'],
    ['gotoPrevMatch', 'chevron-up'], ['gotoNextMatch', 'chevron-down']
  ]) {
    const node = find(compiled.ast, child => child.attrsMap &&
      (child.attrsMap['@click'] === action || child.attrsMap['@click.stop'] === action));
    assert.ok(node, action);
    const tree = renderer(node).render.call(h.vm);
    const icon = find(tree, child => child.componentOptions && child.componentOptions.tag === 'SystemSymbol');
    assert.ok(icon, action + ' 应使用统一的系统符号');
    assert.equal(icon.data.attrs.name, symbol);
  }
});

for (const [index, state] of ['showGroupSettings', 'showPrivateSettings', 'showPublicSettings'].entries()) {
  test(state + ' 有命名 inspector、会话摘要、可访问的关闭和偏好控件', t => {
    const h = harness(t);
    h.vm[state] = true;
    const tree = h.render(state);
    const dialog = find(tree, node => node.data && node.data.attrs && node.data.attrs['aria-modal'] === 'true');
    assert.ok(dialog, '设置内容应声明模态 inspector');
    assert.equal(dialog.data.attrs.role, 'dialog');
    assert.equal(dialog.data.attrs.tabindex, '-1');
    assert.ok(dialog.data.attrs['aria-labelledby']);
    assert.ok(find(tree, node => node.componentOptions && node.componentOptions.tag === 'UserAvatar') || index === 2);
    assert.ok(button(tree, '关闭聊天信息'));
    assert.ok(input(tree, '消息免打扰'));
    assert.ok(input(tree, '置顶聊天'));
    assert.ok(textOf(tree).includes(index === 0 ? '项目小组' : index === 1 ? '小林' : '公共聊天室'));
    assert.equal(all(tree, node => node.tag === 'i' && /fa-/.test(node.data && node.data.staticClass || '')).length, 0);
  });

  test(state + ' 接管焦点、循环双向 Tab、Escape 返回原按钮', async t => {
    const h = harness(t);
    h.vm[state] = true;
    await flush();
    const dialog = h.dialogs[index];
    assert.equal(h.dom.activeElement, dialog);
    dialog.controls[2].focus();
    assert.equal(h.key('Tab').defaultPrevented, true);
    assert.equal(h.dom.activeElement, dialog.controls[0]);
    assert.equal(h.key('Tab', true).defaultPrevented, true);
    assert.equal(h.dom.activeElement, dialog.controls[2]);
    assert.equal(h.key('Escape').stopped, true);
    await flush();
    assert.equal(h.vm[state], false);
    assert.equal(h.dom.activeElement, h.opener);
    assert.equal(h.listeners.keydown.size, 0);
    assert.equal(h.listeners.focusin.size, 0);
  });
}

test('群主、普通成员、班级群的成员管理和操作权限保持原状', t => {
  const owner = harness(t);
  owner.vm.showGroupSettings = true;
  let tree = owner.render('showGroupSettings');
  assert.ok(button(tree, '邀请入群'));
  button(tree, '转让群聊').data.on.click();
  assert.equal(owner.vm.showTransferModal, true);
  assert.equal(owner.vm.transferGroupId, 'group_1');
  button(tree, '解散群聊').data.on.click();
  assert.equal(owner.vm.confirmDialog.title, '解散群聊');
  assert.equal(owner.dispatches.length, 0, '确认前不得发送管理操作');
  const kicks = all(tree, node => node.tag === 'button' && /member-kick-btn/.test(node.data && node.data.staticClass || ''));
  assert.equal(kicks.length, 1, '群主不能移出自己');
  kicks[0].data.on.click();
  assert.equal(owner.vm.confirmDialog.title, '移出成员');
  const member = harness(t, { currentUser: { user_id: 'friend' } });
  member.vm.showGroupSettings = true;
  tree = member.render('showGroupSettings');
  assert.ok(button(tree, '邀请入群'));
  assert.ok(button(tree, '退出群聊'));
  assert.equal(button(tree, '转让群聊'), null);
  assert.equal(button(tree, '解散群聊'), null);
  const classroom = harness(t, { currentGroup: { ...owner.values.currentGroup, is_class_group: true } });
  classroom.vm.showGroupSettings = true;
  tree = classroom.render('showGroupSettings');
  for (const label of ['邀请入群', '转让群聊', '解散群聊', '退出群聊', '修改群名称']) assert.equal(button(tree, label), null);
});

test('三类设置偏好沿用原 chatId 和提交语义，备注仍保存且显示原名/跨班状态', async t => {
  for (const [state, chatId] of [['showGroupSettings', 'group_1'], ['showPrivateSettings', 'friend'], ['showPublicSettings', 'public']]) {
    const h = harness(t);
    h.vm.currentChat = chatId;
    h.vm[state] = true;
    const tree = h.render(state);
    input(tree, '消息免打扰').data.on.change({ target: { checked: true } });
    input(tree, '置顶聊天').data.on.change({ target: { checked: true } });
    assert.deepEqual(h.commits, [
      ['chat/TOGGLE_DND', { chatId, enabled: true }], ['chat/TOGGLE_PIN', chatId]
    ]);
    await flush();
    h.vm[state] = false;
    await flush();
  }
  const contact = { user_id: 'friend', net_name: '小林', remote: true };
  const h = harness(t, { currentPrivateContact: contact, contacts: [contact] });
  h.vm.currentChat = 'friend';
  h.vm.friendRemarks = { friend: '同桌' };
  h.vm.showPrivateSettings = true;
  await flush();
  assert.equal(h.vm.editingRemark, '同桌');
  const tree = h.render('showPrivateSettings');
  assert.match(textOf(tree), /同桌[\s\S]*跨班在线[\s\S]*小林/);
  const remark = input(tree, '好友备注');
  remark.data.on.input({ target: { value: '新备注', composing: false } });
  remark.data.on.change();
  assert.equal(h.vm.friendRemarks.friend, '新备注');
  button(tree, '清除聊天记录').data.on.click();
  assert.equal(h.vm.confirmDialog.title, '清除聊天记录');
});

test('转让确认逐层 Escape，焦点依次返回成员、转让按钮、聊天齿轮', async t => {
  const h = harness(t);
  h.vm.showGroupSettings = true;
  await flush();
  const [inspector, , , , transfer, confirm] = h.dialogs;
  inspector.controls[1].focus();
  h.vm.openTransferModal();
  await flush();
  assert.equal(h.dom.activeElement, transfer);
  transfer.controls[0].focus();
  h.vm.confirmTransfer('friend');
  await flush();
  assert.equal(h.dom.activeElement, confirm);
  h.key('Escape');
  await flush();
  assert.equal(h.vm.confirmDialog, null);
  assert.equal(h.vm.showTransferModal, true);
  assert.equal(h.vm.showGroupSettings, true);
  assert.equal(h.dom.activeElement, transfer.controls[0]);
  h.key('Escape');
  await flush();
  assert.equal(h.vm.showTransferModal, false);
  assert.equal(h.dom.activeElement, inspector.controls[1]);
  h.key('Escape');
  await flush();
  assert.equal(h.dom.activeElement, h.opener);
  assert.equal(h.dispatches.length, 0);
});

test('邀请取消保留群设置，转让成功同时关闭多层仍返回聊天按钮', async t => {
  const h = harness(t);
  h.vm.showGroupSettings = true;
  await flush();
  h.dialogs[0].controls[1].focus();
  h.vm.openInviteModal();
  await flush();
  h.key('Escape');
  await flush();
  assert.equal(h.vm.showInviteModal, false);
  assert.equal(h.vm.showGroupSettings, true);
  assert.equal(h.dom.activeElement, h.dialogs[0].controls[1]);
  h.vm.openTransferModal();
  await flush();
  h.dialogs[4].controls[0].focus();
  h.vm.confirmTransfer('friend');
  await flush();
  h.vm.onConfirmDialog();
  await flush();
  assert.deepEqual(h.dispatches, [['chat/leaveGroup', { groupId: 'group_1', newOwnerId: 'friend' }]]);
  assert.equal(h.vm.showTransferModal, false);
  assert.equal(h.vm.showGroupSettings, false);
  assert.equal(h.dom.activeElement, h.opener);
  assert.equal(h.listeners.keydown.size, 0);
});

test('成员在确认期间被移除，取消后焦点回到仍存在的 inspector', async t => {
  const h = harness(t);
  h.vm.showGroupSettings = true;
  await flush();
  const member = h.dialogs[0].controls[2];
  member.focus();
  h.vm.kickMember(h.values.currentGroupMembers[1]);
  await flush();
  member.connected = false;
  h.key('Escape');
  await flush();
  assert.equal(h.vm.confirmDialog, null);
  assert.equal(h.vm.showGroupSettings, true);
  assert.equal(h.dom.activeElement, h.dialogs[0]);
  assert.equal(h.dispatches.length, 0);
});

test('活动的多层窗口销毁时，焦点和所有监听一并释放', async t => {
  const h = harness(t);
  h.vm.showGroupSettings = true;
  await flush();
  h.dialogs[0].controls[1].focus();
  h.vm.openTransferModal();
  await flush();
  h.dialogs[4].controls[0].focus();
  h.vm.confirmTransfer('friend');
  await flush();
  assert.equal(h.listeners.keydown.size, 3);
  h.vm.$destroy();
  assert.equal(h.dom.activeElement, h.opener);
  assert.equal(h.listeners.keydown.size, 0);
  assert.equal(h.listeners.focusin.size, 0);
});

test('Escape 先取消群名/公告编辑并返回行按钮，第二次才关闭 inspector', async t => {
  const h = harness(t);
  h.vm.showGroupSettings = true;
  await flush();
  const rename = { focus() { h.dom.activeElement = this; } };
  const announcement = { focus() { h.dom.activeElement = this; } };
  h.vm.$refs.groupNameEditButton = rename;
  h.vm.$refs.announcementEditButton = announcement;
  // 群名编辑：第一次 Escape 只取消编辑并回到行按钮
  h.vm.editingGroupName = true;
  await flush();
  h.key('Escape');
  await flush();
  assert.equal(h.vm.editingGroupName, false);
  assert.equal(h.vm.showGroupSettings, true);
  assert.equal(h.dom.activeElement, rename);
  // 公告编辑：同样先取消编辑，不关闭整个 inspector
  h.vm.announcementEditor = { mode: 'edit', id: 1, text: '明天讨论' };
  await flush();
  h.key('Escape');
  await flush();
  assert.equal(h.vm.announcementEditor.mode, '');
  assert.equal(h.vm.showGroupSettings, true);
  assert.equal(h.dom.activeElement, announcement);
  h.key('Escape');
  await flush();
  assert.equal(h.dom.activeElement, h.opener);
});

test('群名和公告编辑保留真实 v-model、保存 handler 及群主权限', async t => {
  const h = harness(t);
  h.vm.showGroupSettings = true;
  let tree = h.render('showGroupSettings');
  button(tree, '修改群名称').data.on.click();
  assert.equal(h.vm.editingGroupNameText, '项目小组');
  tree = h.render('showGroupSettings');
  input(tree, '群名称').data.on.input({ target: { value: '新的小组', composing: false } });
  button(tree, '保存').data.on.click();
  assert.equal(h.vm.editingGroupName, false);
  assert.deepEqual(h.dispatches[0], ['chat/renameGroup', { groupId: 'group_1', newName: '新的小组' }]);
  tree = h.render('showGroupSettings');
  // 公告条目上的「编辑」，不是简介区那颗同名按钮
  const annEdit = all(tree, node => node.tag === 'button' &&
    /announcement-mini-btn/.test(node.data && node.data.staticClass || '') && textOf(node).trim() === '编辑')[0];
  assert.ok(annEdit, '公告条目应有编辑入口');
  annEdit.data.on.click();
  assert.equal(h.vm.announcementEditor.mode, 'edit');
  assert.equal(h.vm.announcementEditor.text, '明天讨论');
  tree = h.render('showGroupSettings');
  const textarea = find(tree, node => node.tag === 'textarea');
  textarea.data.on.input({ target: { value: '周五讨论', composing: false } });
  button(tree, '保存').data.on.click();
  assert.equal(h.vm.announcementEditor.mode, '');
  assert.deepEqual(h.dispatches[1], ['chat/updateGroupAnnouncement', {
    groupId: 'group_1', announcementId: 1, content: '周五讨论'
  }]);
  await flush();
});

test('关闭按钮、遮罩、快速开关和销毁都释放焦点监听', async t => {
  const h = harness(t);
  h.vm.showPublicSettings = true;
  await flush();
  button(h.render('showPublicSettings'), '关闭聊天信息').data.on.click();
  await flush();
  assert.equal(h.dom.activeElement, h.opener);
  h.vm.showPublicSettings = true;
  await flush();
  const tree = h.render('showPublicSettings');
  tree.data.on.click({ target: tree, currentTarget: tree });
  await flush();
  assert.equal(h.vm.showPublicSettings, false);
  const queued = [];
  h.vm.$nextTick = callback => queued.push(callback.bind(h.vm));
  h.vm.showPrivateSettings = true;
  await flush();
  h.vm.showPrivateSettings = false;
  await flush();
  queued.splice(0).forEach(callback => callback());
  assert.equal(h.listeners.keydown.size, 0);
  h.vm.showGroupSettings = true;
  await flush();
  h.vm.$destroy();
  queued.forEach(callback => callback());
  assert.equal(h.listeners.keydown.size, 0);
  assert.equal(h.listeners.focusin.size, 0);
  assert.equal(h.dom.activeElement, h.opener);
});

test('inspector 只在外层使用共享玻璃，窄屏 sheet 与 44px 控件不被旧样式覆盖', () => {
  const css = postcss.parse(descriptor.styles.map(style => style.content).join('\n'));
  const rules = [];
  css.walkRules(rule => rules.push(rule));
  const panel = rules.find(rule => rule.selector === '.settings-panel');
  const declarations = Object.fromEntries(panel.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]));
  assert.equal(declarations.background, 'var(--ci-glass-fill)');
  assert.equal(declarations['box-shadow'], 'var(--ci-glass-shadow)');
  assert.match(declarations['backdrop-filter'], /--ci-glass-blur/);
  assert.ok(rules.some(rule => rule.parent.type === 'atrule' && /max-width: 600px/.test(rule.parent.params) && rule.selector === '.settings-panel'));
  const close = rules.find(rule => rule.selector === '.settings-close');
  assert.ok(close.nodes.some(node => node.prop === 'min-height' && node.value === '44px'));
  const switchInput = rules.find(rule => rule.selector === '.settings-panel .toggle-switch input');
  assert.ok(switchInput && switchInput.nodes.some(node => node.prop === 'height' && node.value === '100%'), '透明开关仍须可聚焦并被 focusDialog 收录');
  for (const rule of rules.filter(rule => /settings-list|settings-row|settings-action-btn|settings-danger-btn|member-role/.test(rule.selector))) {
    assert.equal(rule.nodes.some(node => node.type === 'decl' && /backdrop-filter/.test(node.prop)), false, rule.selector);
  }
});
