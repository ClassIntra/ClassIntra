import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');

function load(app) {
  const filename = '../../apps/' + app + '/frontend/' + (app === 'wallet' ? 'Wallet' : 'Market') + '.vue';
  const source = readFileSync(new URL(filename, import.meta.url), 'utf8');
  const descriptor = compiler.parse({ source, filename });
  const result = compiler.compileTemplate({ source: descriptor.template.content, filename });
  assert.deepEqual(result.errors, []);
  const styles = postcss.parse(descriptor.styles[0].content);
  return { source, descriptor, styles, ast: result.ast };
}
const wallet = load('wallet');
const market = load('market');

function find(node, predicate) {
  if (!node) return null;
  if (predicate(node)) return node;
  for (const child of node.children || []) {
    const result = find(child, predicate);
    if (result) return result;
  }
  for (const condition of (node.ifConditions || []).slice(1)) {
    const result = find(condition.block, predicate);
    if (result) return result;
  }
  return null;
}
const hasClass = name => node => (node.attrsMap?.class || '').split(' ').includes(name);
const byClass = (root, name) => find(root, hasClass(name));

test('钱包总览与账本独立分栏，支付仍是受控流程而非重复仪表盘', () => {
  const overview = byClass(wallet.ast, 'wallet-overview');
  const workspace = byClass(wallet.ast, 'wallet-workspace');
  assert.ok(overview, '资产卡与快捷操作应形成固定总览');
  assert.ok(workspace, '流水和功能区应拥有独立的阅读宽度');
  assert.ok(byClass(overview, 'bal-card'));
  // 领津贴下方的提现/充值快捷行已移除：提现走余额卡内入口，充值走账本说明，
  // 总览只保留津贴这一处主操作。
  assert.ok(byClass(overview, 'bal-foot'));
  assert.equal(byClass(overview, 'quick-row'), null);
  assert.ok(byClass(workspace, 'seg'));
  assert.ok(find(workspace, n => n.attrsMap?.['v-if'] === "tab === 'ledger'"));
  assert.ok(find(wallet.ast, n => n.tag === 'PayPage'));
});

test('钱包支付密码入口可由原生键盘激活，账号口径没有被装饰文案替换', () => {
  const entry = byClass(wallet.ast, 'pay-set-row');
  assert.equal(entry.tag, 'button');
  assert.equal(entry.attrsMap.type, 'button');
  assert.equal(entry.attrsMap['@click'], 'openPinSet');
  for (const key of ['account.balance', 'account.cash', 'account.grant', 'withdrawable']) {
    assert.ok(wallet.descriptor.template.content.includes(key));
  }
});

test('市场将下载源收进导航带紧凑选择器，不让两排胶囊抢占目录首屏', () => {
  const picker = byClass(market.ast, 'market-nav-source');
  assert.ok(picker);
  assert.equal(picker.tag, 'select');
  assert.equal(picker.attrsMap['v-model'], 'selectedSource');
  assert.ok(picker.attrsMap['aria-label']);
  // 源管理与源选择同住导航带胶囊；刷新在右上角，主区不再重复这些控件
  assert.ok(byClass(market.ast, 'market-nav-manage'));
  assert.ok(byClass(market.ast, 'market-refresh-action'));
  assert.equal(byClass(market.ast, 'market-nav-refresh'), null);
  assert.equal(byClass(market.ast, 'market-source-select'), null);
  assert.equal(byClass(market.ast, 'source-chips'), null);
});

test('目录把阅读入口和安装分开，权限细目留在详情而不是卡片徽章墙', () => {
  const card = byClass(market.ast, 'catalog-card');
  assert.ok(card);
  const open = byClass(card, 'app-open');
  assert.equal(open.tag, 'button');
  assert.equal(open.attrsMap['@click'], 'openAppDetail(app)');
  assert.ok(find(card, n => n.attrsMap?.['@click'] === 'installApp(app)'));
  assert.equal(byClass(card, 'app-caps'), null);
  assert.ok(byClass(market.ast, 'detail-caps'), '不能因首页精简而删除权限说明');
  assert.ok(byClass(card, 'app-monogram'), '图标失败时显示真实应用名的首字，不留空紫方块');
});

test('远程图标加载期间同样有名称兜底，不等待网络失败才补空白', () => {
  const card = byClass(market.ast, 'catalog-card');
  const placeholder = byClass(card, 'app-monogram');
  assert.match(placeholder.attrsMap['v-if'] || '', /!iconLoaded\[app.name\]/);
  const image = find(card, n => n.tag === 'img');
  assert.equal(image.attrsMap['@load'], 'onIconLoad(app)');
});

test('固定资产栏切换服务后回到内容起点，不把提现表单留在屏幕上方', () => {
  const match = wallet.source.match(/    switchTab: (function \(key\) \{[\s\S]*?\n    \}),/);
  assert.ok(match);
  const change = Function('return (' + match[1] + ')')();
  let loads = 0;
  const scroll = { scrollTop: 1480 };
  const callbacks = [];
  const context = { $refs: { walletScroll: scroll }, $nextTick: fn => callbacks.push(fn), loadWithdrawals: () => loads++ };
  change.call(context, 'withdraw');
  assert.equal(context.tab, 'withdraw');
  assert.equal(loads, 1);
  callbacks.forEach(fn => fn());
  assert.equal(scroll.scrollTop, 0);
});

for (const [name, app] of [['钱包', wallet], ['市场', market]]) {
  test(name + '的 Vue2 模板与 scoped 样式可编译', () => {
    const style = compiler.compileStyle({ source: app.descriptor.styles[0].content, filename: name, scoped: true, id: 'data-v-commerce' });
    assert.deepEqual(style.errors, []);
    assert.doesNotMatch(app.descriptor.styles[0].content, /(?:aspect-ratio|\bdvh\b|:has\()/);
  });
}
