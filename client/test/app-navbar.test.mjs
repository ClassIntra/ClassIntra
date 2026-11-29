import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const filename = new URL('../src/components/AppNavBar.vue', import.meta.url).pathname;
const source = readFileSync(new URL('../src/components/AppNavBar.vue', import.meta.url), 'utf8');
const descriptor = compiler.parse({ source, filename });
const template = compiler.compileTemplate({ source: descriptor.template.content, filename });
assert.deepEqual(template.errors, []);
// 组件现在 import 了 nav-back 工具；测试 harness 用 Function 求值脚本，
// 这里剥掉 import 并注入等价 stub（嵌入态行为由 iframe-embed.test.mjs 单独覆盖）。
const script = descriptor.script.content.replace(/^import[^\n]*\n/gm, '').replace('export default', 'return');
const options = Function('canUseHistory', script)(function() { return window.history.length > 1; });
const compiled = Function(template.code + '\nreturn { render, staticRenderFns };')();
const styles = postcss.parse(descriptor.styles[0].content);

function navbar(t, props = {}, slots = {}, onBack) {
  const vm = new Vue({ ...options, ...compiled, propsData: { title: '资源仓库', ...props } });
  t.after(() => vm.$destroy());
  Object.assign(vm.$slots, slots);
  if (onBack) vm.$on('back', onBack);
  return { vm, tree: vm._render() };
}

function classes(node) {
  const data = node.data || {};
  return (data.staticClass || '').split(/\s+/).concat(
    Object.entries(data.class || {}).filter(([, enabled]) => enabled).map(([name]) => name)
  );
}

function find(node, predicate) {
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const found = find(child, predicate);
    if (found) return found;
  }
  return null;
}

function byClass(tree, name) {
  return find(tree, node => classes(node).includes(name));
}

function text(node) {
  return (node.text || '') + (node.children || []).map(text).join('');
}

function declarations(selector) {
  const values = {};
  styles.walkRules(rule => {
    if (!rule.selectors.includes(selector)) return;
    rule.walkDecls(({ prop, value }) => { values[prop] = value; });
  });
  return values;
}

function assertPlainTitle(tree) {
  const container = byClass(tree, 'anb-title-pill');
  assert.ok(container, '侧栏定制仍可定位标题容器');
  assert.equal(classes(container).some(name => name.startsWith('ios27-liquid-glass')), false);
  assert.notEqual(declarations('.anb-title-pill')['pointer-events'], 'none');
}

test('Vue2 可编译导航模板和 scoped 样式', () => {
  const style = compiler.compileStyle({
    source: descriptor.styles[0].content, filename, id: 'data-v-navbar-test', scoped: true
  });
  assert.deepEqual(style.errors, []);
  assert.equal(typeof compiled.render, 'function');
});

test('默认导航真正脱离文档流，只有真实控件接受点击，空白可透传到顶部内容', t => {
  const { tree } = navbar(t);
  assert.ok(classes(tree).includes('anb-floating'));
  const floating = declarations('.anb-root.anb-floating');
  assert.equal(floating.position, 'absolute');
  assert.equal(floating.top, '0');
  assert.equal(floating.left, '0');
  assert.equal(floating.right, '0');
  assert.equal(floating['pointer-events'], 'none');
  assert.equal(declarations('.anb-root.anb-floating > .anb-back')['pointer-events'], 'auto');
  assert.equal(declarations('.anb-root.anb-floating > .anb-actions-float')['pointer-events'], 'none');
  assert.equal(declarations('.anb-root.anb-floating > .anb-title-pill')['pointer-events'], 'none');
  assert.equal(declarations('.anb-back').position, 'relative', '返回自己的折射底板不能铺满整条导航根');
  assert.equal(declarations('.anb-root > .anb-actions-float').position, 'relative', '工具组玻璃只覆盖实际工具');
  assert.ok(!classes(navbar(t, { floating: false }).tree).includes('anb-floating'));
});

test('默认应用名仅视觉隐藏，语义标题保留且不再制造玻璃标题或占位', t => {
  const { tree } = navbar(t);
  const title = byClass(tree, 'anb-title');
  assert.equal(title.tag, 'h1');
  assert.equal(text(title), '资源仓库');
  assert.ok(classes(title).includes('anb-title-hidden'));
  assert.notEqual(title.data.attrs?.['aria-hidden'], 'true');
  const hidden = declarations('.anb-title-hidden');
  assert.equal(hidden.position, 'absolute');
  assert.equal(hidden.width, '1px');
  assert.equal(hidden.height, '1px');
  assert.equal(hidden.clip, 'rect(0, 0, 0, 0)');
  assert.notEqual(hidden.display, 'none');
  assert.notEqual(hidden.visibility, 'hidden');
  assert.equal(byClass(tree, 'anb-spacer'), null);
  assertPlainTitle(tree);
});

test('showTitle 显式显示普通紧凑标题，无独立玻璃材质', t => {
  const { tree } = navbar(t, { title: '选择云盘文件', showTitle: true });
  assert.equal(text(byClass(tree, 'anb-title')), '选择云盘文件');
  assert.equal(classes(byClass(tree, 'anb-title')).includes('anb-title-hidden'), false);
  assertPlainTitle(tree);
});

test('隐藏应用名时 center-extra 仍保留状态内容、无障碍属性和交互', t => {
  const slotVm = new Vue();
  t.after(() => slotVm.$destroy());
  let activated = 0;
  const status = slotVm.$createElement('button', {
    class: 'runtime-nav-status', attrs: { role: 'status', 'aria-live': 'polite' },
    on: { click: () => { activated++; } }
  }, '轮到黑方 · 房间 1234');
  const { tree } = navbar(t, { backText: '返回' }, { 'center-extra': [status] });
  const container = byClass(tree, 'anb-title-pill');
  assert.ok(container.children.includes(status));
  assert.equal(classes(container).includes('anb-title-hidden'), false);
  assert.equal(text(status), '轮到黑方 · 房间 1234');
  assert.equal(status.data.attrs['aria-live'], 'polite');
  status.data.on.click();
  assert.equal(activated, 1);
  assert.notEqual(declarations('.anb-title-pill')['pointer-events'], 'none');
  assert.equal(declarations('.anb-title-pill >>> .runtime-nav-status')['margin-left'], undefined,
    '隐藏标题不应仍在状态前保留标题间距');
});

test('actions 插槽完整保留多个按钮、禁用状态和原点击行为', t => {
  const slotVm = new Vue();
  t.after(() => slotVm.$destroy());
  const clicks = [];
  const buttons = ['多选', '上传', '从 Cluss 导入', '审核'].map((label, index) =>
    slotVm.$createElement('button', {
      attrs: { 'aria-label': label, disabled: index === 3 },
      on: { click: () => clicks.push(label) }
    }, label)
  );
  const { tree } = navbar(t, {}, { actions: buttons });
  const actions = byClass(tree, 'anb-actions-float');
  assert.deepEqual(actions.children, buttons);
  assert.equal(actions.data.attrs.role, 'group');
  assert.equal(actions.data.attrs['aria-label'], '应用工具');
  assert.equal(buttons[3].data.attrs.disabled, true);
  buttons[1].data.on.click();
  assert.deepEqual(clicks, ['上传']);
});

test('actions只负责排布，每个按钮独立悬浮，不绘制玻璃长条', () => {
  const group = declarations('.anb-root > .anb-actions-float');
  assert.equal(group['background-color'], 'transparent');
  assert.equal(group.border, '0');
  assert.equal(group['box-shadow'], 'none');
  assert.equal(group['backdrop-filter'], 'none');
  assert.match(descriptor.template.content, /v-floating-controls class="anb-actions-float"/);
  const button = declarations('.anb-root > .anb-actions-float >>> button');
  assert.equal(button.background, 'transparent');
  assert.equal(button.border, '0');
  assert.equal(button['box-shadow'], 'none');
  assert.equal(button['backdrop-filter'], 'none');
  assert.equal(button['-webkit-backdrop-filter'], 'none');
  assert.equal(declarations('.anb-root > .anb-actions-float >>> .ci-floating-control + .ci-floating-control')['margin-left'], '8px', '嵌套工具组中的圆钮也要分离');
});

test('largeTitle 展开保留内容大标题及其 actions，折叠仍显示紧凑标题', t => {
  const slotVm = new Vue();
  t.after(() => slotVm.$destroy());
  const action = slotVm.$createElement('button', '编辑');
  const { tree } = navbar(t, { largeTitle: true }, { largeTitleActions: [action] });
  assert.equal(text(byClass(tree, 'anb-large-title')), '资源仓库');
  assert.ok(byClass(tree, 'anb-large-title-area').children.includes(action));
  assert.equal(byClass(tree, 'anb-title'), null);
  const { tree: collapsed } = navbar(t, { largeTitle: true, collapsed: true });
  assert.equal(byClass(collapsed, 'anb-large-title-area'), null);
  assert.equal(text(byClass(collapsed, 'anb-title')), '资源仓库');
  assert.equal(classes(byClass(collapsed, 'anb-title')).includes('anb-title-hidden'), false);
});

test('showBack 和 backText 保留原来的可见性与可访问名称', t => {
  assert.equal(byClass(navbar(t, { showBack: false }).tree, 'anb-back'), null);
  const { tree } = navbar(t, { backText: '返回' });
  const back = byClass(tree, 'anb-back');
  assert.equal(back.data.attrs['aria-label'], '返回');
  assert.equal(text(byClass(tree, 'anb-back-text')), '返回');
  assert.ok(classes(back).includes('anb-back-labeled'));
  assert.equal(classes(byClass(navbar(t).tree, 'anb-back')).includes('anb-back-labeled'), false);
  assert.equal(declarations('.anb-back').width, '44px');
  assert.equal(declarations('.anb-back-labeled').width, 'auto');
  assert.equal(byClass(navbar(t).tree, 'anb-back').data.attrs['aria-label'], '返回上一页');
});

function navigation(t, props, historyLength, listener) {
  const previousWindow = globalThis.window;
  globalThis.window = { history: { length: historyLength } };
  const calls = [];
  const { vm, tree } = navbar(t, props, {}, () => {
    calls.push(['back']);
    if (listener) listener(vm.$router);
  });
  vm.$router = {
    go: delta => calls.push(['go', delta]),
    push: route => calls.push(['push', route])
  };
  try {
    byClass(tree, 'anb-back').data.on.click();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
  return calls;
}

for (const historyLength of [1, 3]) {
  test(`managedBack 由宿主返回桌面一次，不叠加 history 导航（history=${historyLength}）`, t => {
    assert.deepEqual(navigation(t, { managedBack: true }, historyLength,
      router => router.push({ name: 'Desktop' })), [['back'], ['push', { name: 'Desktop' }]]);
  });
}

test('managedBack 也允许宿主自己回退一次', t => {
  assert.deepEqual(navigation(t, { managedBack: true }, 3, router => router.go(-1)),
    [['back'], ['go', -1]]);
});

test('非 managed 返回先发事件，有历史时 go(-1)，无历史时回桌面', t => {
  assert.deepEqual(navigation(t, {}, 3), [['back'], ['go', -1]]);
  assert.deepEqual(navigation(t, {}, 1), [['back'], ['push', { name: 'Desktop' }]]);
});

test('导航采用可换行低矮布局，返回与工具保留 44px 操作区，顶距带真实安全区', () => {
  const root = declarations('.anb-root');
  assert.equal(root.display, 'flex');
  assert.equal(root['flex-wrap'], 'wrap');
  // 顶部 12px + 安全区，与 --ci-app-chrome-h（12+44）同一口径
  assert.equal(root.padding, 'calc(12px + env(safe-area-inset-top, 0px)) calc(16px + env(safe-area-inset-right, 0px)) 4px calc(16px + env(safe-area-inset-left, 0px))');
  const back = declarations('.anb-back');
  assert.equal(back.height, '44px');
  assert.equal(back['min-width'], '44px');
  assert.notEqual(back.position, 'absolute');
  const actions = declarations('.anb-root > .anb-actions-float');
  assert.equal(actions['flex-wrap'], 'wrap');
  assert.equal(actions['max-width'], '100%');
  assert.notEqual(actions.position, 'absolute');
  assert.equal(declarations('.anb-root > .anb-actions-float >>> button').height, '44px');
  assert.equal(declarations('.anb-root > .anb-actions-float >>> button')['min-width'], '44px');
  assert.doesNotMatch(descriptor.styles[0].content, /:has\(|:focus-visible\b|\binset\s*:|\d(?:dvh|dvw)\b|\bgap\s*:/);
  assert.equal(declarations('.anb-root.anb-has-back:not(.anb-has-actions)::after').content, undefined,
    '无 actions 时不再制造对称占位以居中标题');
});

test('Admin/Settings 显式 showTitle 可沿用侧栏标题容器和既有返回定位', () => {
  for (const name of ['settings-nav-bar', 'admin-nav']) {
    assert.equal(declarations(`.anb-root.${name} > .anb-title-pill`).margin, '0');
    assert.equal(declarations(`.anb-root.${name} > .anb-back`).position, 'absolute');
  }
});
