import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('嵌入态提早打标，样式层提供紧凑布局', () => {
  const html = read('client/index.html');
  assert.match(html, /window\.self!==window\.top/);
  assert.match(html, /classList\.add\('ci-embedded'\)/);
  const scss = read('client/src/styles/global.scss');
  assert.match(scss, /html\.ci-embedded/);
  assert.match(scss, /\.global-toast \{[\s\S]{0,160}?top: 48px/);
});

test('嵌入态返回不走 history（避免退回 about:blank）', async () => {
  const previousWindow = global.window;
  const previousDocument = global.document;
  let embedded = true;
  global.window = { history: { length: 3 } };
  global.document = { documentElement: { classList: { contains: () => embedded } } };
  try {
    const mod = await import('../src/utils/nav-back.js');
    assert.equal(mod.canUseHistory(), false, '嵌入态即使 history 有多条也不应 go(-1)');
    embedded = false;
    assert.equal(mod.canUseHistory(), true, '独立页面保持原有 history 行为');
  } finally {
    global.window = previousWindow;
    global.document = previousDocument;
  }
});

test('HTTPS 入口与 HTTP 入口一致放行 iframe 嵌入', () => {
  const http = read('server/src/app.js');
  const https = read('server/src/app-https.js');
  assert.match(http, /frameguard: false/);
  assert.match(https, /frameguard: false/);
});

test('postMessage 桥真正启动，并处理嵌入父页面握手', () => {
  const main = read('client/src/main.js');
  assert.match(main, /getIntegrationManager\(\)\.start\(\)/);
  const bridge = read('client/src/integrations/postmessage-bridge.js');
  assert.match(bridge, /window\.self !== window\.top/);
  assert.match(bridge, /classintra:ready/);
  assert.match(bridge, /self\.setTarget\(window\.parent, event\.origin\)/);
  const contract = read('shared/src/integration-contract.js');
  assert.match(contract, /'classintra:ready'/);
  assert.match(contract, /'classintra:navigate-back'/);
});

test('第三方 iframe 的 Escape 与按键能转发给宿主', () => {
  const adapter = read('client/public/ci-adapter.js');
  assert.match(adapter, /key: function\(code\)/);
  assert.match(adapter, /e\.key === 'Escape'/);
  const runtime = read('client/src/components/MarketRuntime.vue');
  assert.match(runtime, /case 'key':/);
  assert.match(runtime, /dispatchEvent\(new KeyboardEvent\('keydown'/);
});

test('静态站 iframe 有加载/错误态与初始主题同步', () => {
  const src = read('client/src/components/MarketRuntime.vue');
  assert.match(src, /@load="onStaticFrameLoad"/);
  assert.match(src, /@error="onStaticFrameError"/);
  assert.match(src, /onStaticFrameLoad: function/);
  assert.match(src, /pushThemeToFrame: function/);
  assert.match(src, /静态站加载超时/);
  assert.match(src, /静态站加载失败/);
});
