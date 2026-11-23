import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const shell = readFileSync(new URL('../src/components/AppShell.vue', import.meta.url), 'utf8');
const descriptor = compiler.parse({ source: shell, filename: 'AppShell.vue' });
const options = Function('getTokenInjector', 'AppNavBar', descriptor.script.content.replace(/^import .*;\s*$/gm, '').replace('export default', 'return'))(() => ({}), {});
const css = postcss.parse(descriptor.styles[0].content);
function rule(selector) { const out = {}; css.walkRules(r => { if (r.selectors.includes(selector)) r.walkDecls(d => out[d.prop] = d.value); }); return out; }
test('普通宿主正文到顶，受保护桌宠和拾光继续保持原流内导航', () => {
  assert.equal(typeof options.computed.useFloatingNavigation, 'function');
  for (const appName of ['stock', 'chess', 'gomoku', 'weiqi']) assert.equal(options.computed.useFloatingNavigation.call({ appName, showNavbar: true }), true);
  for (const appName of ['pet', 'shiguang']) assert.equal(options.computed.useFloatingNavigation.call({ appName, showNavbar: true }), false);
  assert.match(descriptor.template.content, /:floating="useFloatingNavigation"/);
  assert.equal(rule('.app-shell.app-shell--edge > .app-shell-nav').position, 'absolute');
  assert.equal(rule('.app-shell').position, 'relative');
  assert.ok(!rule('.app-shell-body')['padding-top']);
});
