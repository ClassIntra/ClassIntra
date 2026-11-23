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

test('从超能岛进入的系统浏览器使用分组玻璃，而不是一整条无差别实心导航', () => {
  assert.deepEqual(compiled.errors, []);
  for (const name of ['browser-navigation', 'browser-address', 'browser-tools']) {
    const node = all(compiled.ast, n => n.attrsMap?.class === name)[0];
    assert.ok(node);
    assert.ok(Object.prototype.hasOwnProperty.call(node.attrsMap, name==='browser-address'?'v-optical-glass':'v-floating-controls'), name);
  }
  assert.equal(declarations('.browser-toolbar')['backdrop-filter'], 'none');
  assert.equal(declarations('.browser-toolbar').background, 'transparent');
  assert.equal(declarations('.browser-toolbar').position, 'absolute');
  assert.equal(declarations('.browser-toolbar').top, '0');
  assert.equal(declarations('.browser-toolbar')['pointer-events'], 'none');
  assert.equal(declarations('.browser-navigation')['pointer-events'], 'none');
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

test('地址玻璃只能覆盖自身，输入框限宽且两侧不是贯通长条', () => {
  const address = declarations('.browser-address');
  assert.equal(address.position, 'relative', '绝对定位采样层必须以输入框自身为包含块');
  assert.equal(address['max-width'], '480px');
  assert.equal(address['margin-left'], 'auto');
  assert.equal(address['margin-right'], 'auto');
  for (const name of ['.browser-navigation', '.browser-tools']) {
    assert.equal(declarations(name).background, 'transparent');
    assert.equal(declarations(name)['box-shadow'], 'none');
    assert.equal(declarations(name)['backdrop-filter'], 'none');
  }
});
