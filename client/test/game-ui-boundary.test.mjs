import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const shell = readFileSync(new URL('../src/components/AppShell.vue', import.meta.url), 'utf8');
const adapter = readFileSync(new URL('../src/styles/_market-apps-ui.scss', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const parts = compiler.parse({ source: shell, filename: 'AppShell.vue' });
const options = Function('getTokenInjector', 'AppNavBar', parts.script.content.replace(/^import .+;\s*$/gm, '').replace('export default', 'return'))(() => ({}), {});

test('桌宠和拾光不启用棋类布局；纯箭头返回仍属于宿主系统', () => {
  ['pet', 'shiguang', 'stock'].forEach(appName => assert.equal(options.computed.isBoardSurface.call({ appName, showNavbar: true }), false));
  ['chess', 'gomoku', 'weiqi'].forEach(appName => assert.equal(options.computed.isBoardSurface.call({ appName, showNavbar: true }), true));
  assert.equal(options.computed.isBoardSurface.call({ appName: 'chess', showNavbar: false }), false);
  assert.doesNotMatch(shell, /back-text="返回"/);
});

test('本轮不改变桌宠和拾光既有外观适配，保护完整的命名区段', () => {
  const pet = adapter.slice(adapter.indexOf('// Pet:'), adapter.indexOf('// Stock:'));
  const shiguang = adapter.slice(adapter.indexOf('// Shiguang:'));
  assert.equal(createHash('sha256').update(pet).digest('hex'), 'c1606c6322744a347c9267f76c9bc173503d65efb84490327b5a5dd6e43cf985');
  assert.equal(createHash('sha256').update(shiguang).digest('hex'), '2f3b1bf9db58f85e2bf94e1399be0cfa42379d6524c04eb730fe2edb20d1ac4d');
});
