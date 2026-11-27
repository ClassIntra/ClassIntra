import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const source = readFileSync(new URL('../src/views/Browser.vue', import.meta.url), 'utf8');
const descriptor = compiler.parse({ source, filename: 'Browser.vue' });
const compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: 'Browser.vue' });
const styles = postcss.parse(descriptor.styles[0].content);
function declarations(selector) {
  const values = {};
  styles.walkRules(rule => { if (rule.selectors.includes(selector) && rule.parent.type === 'root') rule.walkDecls(d => { values[d.prop] = d.value; }); });
  return values;
}
function all(node, predicate) { if (!node) return []; return (predicate(node) ? [node] : []).concat((node.children || []).flatMap(child => all(child, predicate))); }

test('浏览器顶栏独立成行，分组玻璃不压在网页内容上', () => {
  assert.deepEqual(compiled.errors, []);
  for (const name of ['browser-navigation', 'browser-address', 'browser-tools']) {
    const node = all(compiled.ast, n => n.attrsMap?.class === name)[0];
    assert.ok(node);
    assert.ok(Object.prototype.hasOwnProperty.call(node.attrsMap, name==='browser-address'?'v-optical-glass':'v-floating-controls'), name);
  }
  const toolbar = declarations('.browser-toolbar');
  // 顶栏必须是流内元素：占据自己的高度，网页从它下方开始；不再绝对定位覆盖 iframe。
  assert.equal(toolbar.position, 'relative');
  assert.equal(toolbar['flex-shrink'], '0');
  assert.equal(toolbar.top, undefined);
  assert.equal(toolbar.left, undefined);
  assert.equal(toolbar.right, undefined);
  // 布局容器本身仍不绘制材质，材质只存在于各个分组。
  assert.equal(toolbar.background, 'transparent');
  assert.equal(toolbar['backdrop-filter'], 'none');
  assert.equal(toolbar['pointer-events'], 'none');
  assert.equal(declarations('.browser-navigation')['pointer-events'], 'none');
  // 内容区吃满剩余高度，和顶栏形成上下两段，互不重叠。
  const content = declarations('.browser-content');
  assert.equal(content.position, 'relative');
  assert.equal(content.flex, '1');
  // 首页内容也从顶栏下方开始，不能再为旧悬浮层预留内边距。
  assert.equal(declarations('.browser-homepage-bar')['padding-top'], undefined);
  // 分享面板挂在顶栏内部，从顶栏底边向下展开。
  assert.equal(declarations('.share-capsule').top, 'calc(100% + 6px)');
  assert.equal(declarations('.share-capsule')['pointer-events'], 'auto');
  assert.doesNotMatch(descriptor.styles[0].content, /--browser-toolbar-bottom/);
  assert.doesNotMatch(descriptor.styles[0].content, /\[data-no-motion=['"]true['"]\]\s*\.browser-toolbar/);
});
test('浏览器工具滚动与光学壳隔离，菜单不以祖先opacity入场破坏玻璃', () => {
  assert.equal(declarations('.browser-tools-scroll')['overflow-x'], 'auto');
  assert.equal(declarations('.browser-tools')['overflow-x'], 'visible');
  styles.walkAtRules('keyframes', keyframes => {
    if (keyframes.params !== 'capsule-pop') return;
    keyframes.walkDecls('opacity', () => assert.fail('分享菜单不能淡化整个玻璃层'));
  });
  assert.equal(declarations('.capsule-to-chat').color, 'var(--text-primary)');
});

test('地址栏伸展填满顶栏空白，玻璃只覆盖自身；导航与工具仍是悬浮散件', () => {
  const address = declarations('.browser-address');
  assert.equal(address.position, 'relative', '绝对定位采样层必须以输入框自身为包含块');
  assert.equal(address.flex, '1 1 auto', '地址栏伸展吃掉与右侧工具组之间的空白');
  assert.equal(address['max-width'], 'none');
  assert.equal(address['margin-left'], '12px');
  assert.equal(address['margin-right'], '12px');
  for (const name of ['.browser-navigation', '.browser-tools']) {
    assert.equal(declarations(name).background, 'transparent');
    assert.equal(declarations(name)['box-shadow'], 'none');
    assert.equal(declarations(name)['backdrop-filter'], 'none');
  }
});

test('兼容模式画布独占内容区，全屏云游戏有可靠退出入口', () => {
  assert.equal(compiled.errors.length, 0);
  const canvas = all(compiled.ast, n => n.tag === 'canvas' && n.attrsMap?.class === 'browser-iframe browser-compat-canvas')[0];
  const iframe = all(compiled.ast, n => n.tag === 'iframe' && n.attrsMap?.class === 'browser-iframe')[0];
  const exit = all(compiled.ast, n => n.tag === 'button' && n.attrsMap?.class === 'browser-compat-fullscreen-exit')[0];
  assert.ok(canvas);
  assert.ok(iframe);
  assert.ok(exit);
  assert.equal(canvas.attrsMap['v-if'], 'compatMode');
  assert.equal(iframe.attrsMap['v-if'], '!compatMode', '画布与 iframe 必须互斥，不能依赖位于中间按钮上的 v-else');
  assert.equal(iframe.attrsMap['v-else'], undefined);
  assert.equal(exit.attrsMap['v-if'], 'compatMode && isFullscreen');
  assert.equal(exit.attrsMap['@click'], 'toggleFullscreen');
  const canvasStyle = declarations('.browser-compat-canvas');
  assert.equal(canvasStyle.width, '100%');
  assert.equal(canvasStyle.height, '100%');
  assert.equal(canvasStyle['object-fit'], 'contain');
  assert.equal(declarations('.browser-fullscreen .browser-content').position, 'fixed');
});

test('性能面板可开关、不拦截画面输入，且延迟数据来自服务端实测', () => {
  const hud = all(compiled.ast, n => n.attrsMap?.class === 'browser-compat-stats')[0];
  const toggle = all(compiled.ast, n => n.attrsMap?.class?.includes('browser-stats-btn'))[0];
  assert.ok(hud, '必须存在性能面板节点');
  assert.ok(toggle, '必须存在性能面板开关');
  assert.equal(hud.attrsMap['v-if'], 'compatMode && showCompatStats');
  // 面板是纯展示层：必须 pointer-events:none，否则会吞掉游戏触摸
  assert.equal(declarations('.browser-compat-stats')['pointer-events'], 'none');
  assert.equal(declarations('.browser-compat-stats').position, 'absolute');
  // 开关绑定 showCompatStats，且只在兼容模式出现
  assert.equal(toggle.attrsMap['v-if'], 'compatMode');
  assert.ok(toggle.attrsMap['@click'].includes('showCompatStats'));
});
