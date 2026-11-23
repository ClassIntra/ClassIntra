import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const source = readFileSync(new URL('../src/views/Desktop.vue', import.meta.url), 'utf8');
const descriptor = compiler.parse({ source, filename: 'Desktop.vue' });
const compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: 'Desktop.vue' });
function find(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) { const result = find(child, predicate); if (result) return result; }
  return null;
}
const dock = find(compiled.ast, n => n.attrsMap?.class === 'dock-bar');

test('Dock真实接入Clear光学层，不再是固定70%纯色背景', () => {
  assert.deepEqual(compiled.errors, []);
  assert.equal(dock.tag, 'div');
  assert.equal(dock.attrsMap['v-optical-glass'], "{ variant: 'clear' }");
});
test('Dock滚动内容与固定玻璃壳分离，滚到末端不会把采样层一起卷走', () => {
  const group = find(dock, n => n.tag === 'transition-group');
  assert.ok(group);
  assert.equal(group.attrsMap.class, 'dock-items');
  assert.equal(group.attrsMap.name, 'dock-slot');
  assert.ok(find(group, n => n.attrsMap?.['v-for'] === '(name, i) in effectiveDockApps'));
  assert.equal(dock.attrsMap[':data-dst-dock'], "isGridLayout ? 'append' : null");
  assert.match(descriptor.styles[0].content, /\.dock-items\s*\{[^}]*overflow-x:\s*auto/);
});
test('Dock启动与移除入口各自可键盘操作，不把可聚焦移除按钮嵌在启动按钮内', () => {
  const launch = find(dock, n => n.attrsMap?.class === 'dock-launch');
  assert.ok(launch);
  assert.equal(launch.tag, 'button');
  assert.equal(launch.attrsMap.type, 'button');
  const remove = find(dock, n => n.attrsMap?.class === 'dock-remove-btn');
  assert.equal(remove.attrsMap.tabindex, '0');
  assert.equal(find(launch, n => n.attrsMap?.class === 'dock-remove-btn'), null);
});
