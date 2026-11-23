import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/core/theme-engine.js', import.meta.url), 'utf8');
const match = source.match(/ThemeEngine\.prototype\.setTheme = (function\(id\) \{[\s\S]*?\n\});/);
assert.ok(match);
const setTheme = Function('flattenTokens', 'removeFromElement', 'applyToElement', 'LIGHT_TOKENS', 'return (' + match[1] + ')')(() => ({}), () => {}, () => {}, {});

function element(theme) {
  const attrs = { 'data-theme': theme };
  return { attrs, setAttribute(key, value) { attrs[key] = value; }, removeAttribute(key) { delete attrs[key]; } };
}

for (const theme of ['light', 'dark', 'unknown']) {
  test('启动时残留深色 body 标记后，切换 ' + theme + ' 与根节点保持一致', () => {
    const previous = globalThis.document;
    const root = element('dark');
    const body = element('dark');
    globalThis.document = { documentElement: root, body };
    try {
      setTheme.call({ _themes: { light: { type: 'light' }, dark: { type: 'dark' } }, _subscribers: [], _currentTheme: 'dark' }, theme);
      assert.equal(body.attrs['data-theme'], root.attrs['data-theme']);
      assert.equal(root.attrs['data-theme'], theme === 'dark' ? 'dark' : undefined);
    } finally { globalThis.document = previous; }
  });
}

test('主题引擎不可用时的回退仍清除 body 旧主题', () => {
  const settings = readFileSync(new URL('../src/store/modules/settings.js', import.meta.url), 'utf8');
  const mutation = settings.match(/SET_THEME: (function\(state, theme\) \{[\s\S]*?\n  \}),/);
  assert.ok(mutation);
  const commit = Function('getThemeEngine', 'localStorage', 'return (' + mutation[1] + ')')(() => { throw new Error('offline'); }, { setItem() {} });
  const previous = globalThis.document;
  globalThis.document = { documentElement: element('dark'), body: element('dark') };
  try {
    commit({}, 'light');
    assert.equal(document.body.attrs['data-theme'], undefined);
    assert.equal(document.documentElement.attrs['data-theme'], undefined);
  } finally { globalThis.document = previous; }
});
