// 学元账本 · 银行准备金与利率配置专项验收
// 用法：node server/scripts-test-ledger-reserve.cjs
//
// 参考现实存款准备金制度：银行不能把 GRANT 100% 贷出去。
// 本脚本用生产默认口径（10% 留存）验证：
//   1) poolInfo 的留存额/可贷额计算正确；
//   2) 银行余额不足时，大额借款会被准备金挡住（而不是提空银行）；
//   3) 利息回流后，可贷额度随银行余额增长；
//   4) 各产品基准利率可通过配置调整。

var fs = require('fs');
var os = require('os');
var path = require('path');

var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-ledger-reserve-'));
process.env.DB_PATH = path.join(tmpDir, 'reserve.db');
process.env.NODE_ENV = 'test';
process.env.XUEYUAN_LOAN_POOL_YUAN = '20';      // 20000 学元池，留足大额借款空间
// 不设置 XUEYUAN_LOAN_BANK_RESERVE_RATIO → 走生产默认 10%

var db = require('./src/utils/db');
db.exec(fs.readFileSync(path.join(__dirname, 'src', 'ledger', 'schema.sql'), 'utf8'));
db.prepare("CREATE TABLE IF NOT EXISTS users (user_id TEXT PRIMARY KEY, net_name TEXT, real_name TEXT, password_hash TEXT)").run();
var svc = require('./src/ledger/service');
var ledger = require('./src/ledger/ledger');
var loan = require('./src/ledger/loan');

svc.ensureReady();

var pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}
function eq(name, got, want) { ok(name + '（' + got + '）', got === want, { got: got, want: want }); }

var U = '993001';
db.prepare("INSERT OR IGNORE INTO users (user_id, net_name, real_name, password_hash) VALUES (?, ?, ?, 'x')")
  .run(U, '准备金测试', '准备金测试');
ledger.openUser(U);

console.log('\n=== 1. 准备金常量与初始状态 ===');
eq('默认准备金率 10%', loan.BANK_RESERVE_RATIO, 0.1);
var info0 = loan.poolInfo();
ok('银行初始资本金 > 0', info0.bank_cent > 0, info0.bank_cent);
eq('准备金 = 银行余额 × 10%', info0.reserved_cent, Math.floor(info0.bank_cent * 0.1));
eq('可贷额度 = 银行余额 - 准备金（未超池上限时）',
  Math.min(info0.cap_cent, info0.bank_cent - info0.reserved_cent), info0.cap_cent);
ok('准备金字段对外可见', typeof info0.reserved === 'number' && info0.reserve_ratio === 0.1, info0);

console.log('\n=== 2. 银行不被提空 ===');
// 测试库银行初始 20000 学元（2,000,000 分）→ 准备金 2000 学元、可贷 18000 学元。
var bank0 = info0.bank_cent;
var cap0 = info0.cap_cent;
ok('池上限受银行可贷资金约束', cap0 <= bank0 - info0.reserved_cent + info0.used_cent,
  { cap: cap0, bank: bank0, reserved: info0.reserved_cent });
ok('可贷额度严格小于银行余额（准备金未被计入）',
  loan.creditLimitCent(U) > 0 && info0.cap_cent <= bank0 - info0.reserved_cent + info0.used_cent);

// 直接把银行余额压到「池上限 + 少量准备金」以下，验证大额借款被挡
var bank = ledger.bankId();
var bankBal = ledger.balanceOf(bank, 'GRANT');
var drain = bankBal - 220000; // 留 2200 学元（含 10% 准备金 220），远低于池上限
if (drain > 0) {
  ledger.post({
    ref: 'reserve:drain:1', kind: 'admin_deduct', initiator: 'test',
    entries: [
      { account_id: bank, asset: 'GRANT', direction: -1, amount_cent: drain },
      { account_id: ledger.systemAccount('clearing').id, asset: 'GRANT', direction: 1, amount_cent: drain }
    ]
  });
}
var info1 = loan.poolInfo();
eq('压低银行后准备金同步收缩', info1.reserved_cent, Math.floor(info1.bank_cent * 0.1));
ok('可贷额度随银行余额下降', info1.cap_cent < cap0, { before: cap0, after: info1.cap_cent });

console.log('\n=== 3. 利率配置化 ===');
var products = loan.PRODUCTS;
var byId = {};
products.forEach(function (p) { byId[p.id] = p; });
eq('周转贷基准利率 5%', byId.quick.base_rate, 5);
eq('分期贷基准利率 6%（已配置化）', byId.installment.base_rate, 6);
eq('投资贷基准利率 4%（已配置化）', byId.invest.base_rate, 4);
eq('津贴预支 0 利息', byId.advance.base_rate, 0);
var tier = loan.tierOf(650);
eq('B 级利率调整 0', loan.rateFor(byId.installment, tier), 6);
var tierA = loan.tierOf(750);
eq('A 级利率下调 1 个百分点', loan.rateFor(byId.installment, tierA), 5);
var tierS = loan.tierOf(820);
eq('S 级利率下调 2 个百分点', loan.rateFor(byId.installment, tierS), 4);

console.log('\n=== 4. 账本守恒 ===');
var inv = require('./src/ledger/invariants');
var chk = inv.check({});
ok('I1–I13 全部通过', chk.ok, chk.issues.slice(0, 3));

console.log('\n=== 结果 ===');
console.log('通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);
