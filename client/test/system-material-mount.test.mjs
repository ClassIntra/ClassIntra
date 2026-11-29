import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const source = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');
const descriptor = compiler.parse({ source, filename: 'App.vue' });
const compiled = compiler.compileTemplate({ source: descriptor.template.content, filename: 'App.vue' });
const postcss = require('postcss');

test('系统应用的材质契约真实挂到路由宿主，而非只有永远匹配不到的样式', () => {
  assert.deepEqual(compiled.errors, []);
  assert.match(descriptor.template.content, /<ErrorBoundary[^>]*:class="\{\s*'ci-system-app':\s*isSystemSurface\s*\}"/);
  const match = source.match(/    isSystemSurface: (function\(\) \{[\s\S]*?\n    \}),/);
  assert.ok(match, '材质作用域应响应路由，而非遗留在前一个应用上');
  const scope = Function('return (' + match[1] + ')')();
  assert.equal(scope.call({ $route: { path: '/community', meta: { appName: 'community' } } }), true);
  assert.equal(scope.call({ $route: { path: '/wallet', meta: { appName: 'wallet' } } }), true);
  assert.equal(scope.call({ $route: { path: '/', meta: {} } }), false);
  assert.equal(scope.call({ $route: { path: '/login', meta: {} } }), false);
  assert.equal(scope.call({ $route: { path: '/chess', meta: { appName: 'chess', market: true } } }), false, '市场游戏棋盘及品牌风格不应被宿主样式改写');
});

test('普通导航使用单色，语义链接与明确主操作仍保留强调色，不全局漂白内容', () => {
  const css = readFileSync(new URL('../src/styles/_system-ui.scss', import.meta.url), 'utf8');
  const styles = postcss.parse(css.replace(/^[ \t]*\/\/.*$/gm, ''));
  const targets = ['#app .ci-system-app .sidebar-menu-item i', '#app .ci-system-app .market-tab > i', '#app .ci-system-app .sort-select'];
  for (const selector of targets) {
    let ink;
    styles.walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls('color', node => { ink = node.value; });
    });
    assert.equal(ink, 'var(--text-primary)', selector);
  }
  assert.doesNotMatch(css, /\.ci-system-app\s*\{[^}]*--ci-link-text:/);
  assert.match(css, /\.ios-btn-filled/);
});
