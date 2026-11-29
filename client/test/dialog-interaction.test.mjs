import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('受控面板的取消、焦点归还和重复释放均可靠', async () => {
  const source = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
  const { focusDialog } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const previousDocument = globalThis.document;
  let focused;
  let handler;
  let canceled = 0;
  let released = 0;
  const previous = { focus() { focused = this; } };
  const dialog = { offsetParent: {}, focus() { focused = this; }, querySelectorAll: () => [], contains: () => true };
  globalThis.document = {
    activeElement: previous,
    documentElement: { contains: () => true },
    querySelectorAll: () => [dialog],
    addEventListener: (type, listener) => { if (type === 'keydown') handler = listener; },
    removeEventListener: () => { released++; }
  };
  try {
    const release = focusDialog(dialog, () => { canceled++; });
    assert.equal(focused, dialog);
    let stopped = false;
    handler({ key: 'Escape', preventDefault() {}, stopImmediatePropagation() { stopped = true; } });
    assert.equal(canceled, 1);
    assert.equal(stopped, true);
    release();
    release();
    assert.equal(focused, previous);
    assert.equal(released, 2);
  } finally { globalThis.document = previousDocument; }
});

test('触碰抽屉把手不会立即关窗，只有明确下拉才关闭', () => {
  const source = readFileSync(new URL('../src/components/ios/IOSSheet.vue', import.meta.url), 'utf8');
  function method(name) {
    const match = source.match(new RegExp(name + ': (function\\([^)]*\\) \\{[\\s\\S]*?\\n    \\}),'));
    assert.ok(match);
    return Function('return (' + match[1] + ')')();
  }
  let closed = 0;
  const state = { close: () => closed++, onGrabCancel() { this.grabbing = false; this.dragOffset = 0; } };
  method('onGrabStart').call(state, { touches: [{ clientY: 100 }] });
  assert.equal(closed, 0);
  method('onGrabMove').call(state, { touches: [{ clientY: 130 }] });
  method('onGrabEnd').call(state);
  assert.equal(closed, 0);
  method('onGrabStart').call(state, { touches: [{ clientY: 100 }] });
  method('onGrabMove').call(state, { touches: [{ clientY: 190 }] });
  method('onGrabEnd').call(state);
  assert.equal(closed, 1);
});

test('受控弹层快速开关时迟到的 nextTick 不会绑定已关闭窗口', async () => {
  const source = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
  const { bindControlledDialog, releaseControlledDialogs } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  assert.equal(typeof bindControlledDialog, 'function');
  const queued = [];
  const vm = { $refs: {}, $nextTick(callback) { queued.push(callback); } };
  bindControlledDialog(vm, 'editor', true, 'editorDialog', function() {});
  bindControlledDialog(vm, 'editor', false, 'editorDialog', function() {});
  queued.forEach(callback => callback());
  releaseControlledDialogs(vm);
  releaseControlledDialogs(vm);
});

test('fixed 全屏弹层处于最上层时底层 Escape 处理不会抢先取消', async () => {
  const source = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
  const { focusDialog } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const previousDocument = globalThis.document;
  let handler;
  let canceled = false;
  const base = { offsetParent: {}, focus() {}, querySelectorAll: () => [] };
  const fullscreen = { offsetParent: null, getClientRects: () => [{}] };
  globalThis.document = {
    activeElement: null, documentElement: { contains: () => false },
    querySelectorAll: () => [base, fullscreen],
    addEventListener: (type, listener) => { if (type === 'keydown') handler = listener; }, removeEventListener() {}
  };
  try {
    const release = focusDialog(base, () => { canceled = true; });
    handler({ key: 'Escape', preventDefault() {}, stopImmediatePropagation() {} });
    assert.equal(canceled, false);
    release();
  } finally { globalThis.document = previousDocument; }
});

test('原生媒体控件可进入并保留内部 Tab 导航，真正离开弹层时才循环焦点', async () => {
  const source = readFileSync(new URL('../src/utils/dialog-focus.js', import.meta.url), 'utf8');
  const { focusDialog } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  const previousDocument = globalThis.document;
  const handlers = {};
  let focused;
  const close = { offsetParent: {}, tagName: 'BUTTON', focus() { focused = this; } };
  const media = { offsetParent: {}, tagName: 'AUDIO', focus() { focused = this; } };
  const dialog = {
    offsetParent: {}, focus() {}, contains(el) { return el === close || el === media || el === dialog; },
    querySelectorAll(selector) { return selector.includes('audio') ? [close, media] : [close]; }
  };
  globalThis.document = {
    activeElement: close, documentElement: { contains: () => false }, querySelectorAll: () => [dialog],
    addEventListener(type, handler) { handlers[type] = handler; }, removeEventListener() {}
  };
  try {
    const release = focusDialog(dialog, () => {});
    let prevented = false;
    const event = { key: 'Tab', shiftKey: false, preventDefault() { prevented = true; } };
    handlers.keydown(event);
    assert.equal(prevented, false, '关闭按钮之后应能自然进入音频控件');
    document.activeElement = media;
    handlers.keydown(event);
    assert.equal(prevented, false, '音频原生控件内部的 Tab 不应被抢占');
    handlers.focusin({ target: {} });
    assert.equal(focused, close);
    release();
  } finally { globalThis.document = previousDocument; }
});
