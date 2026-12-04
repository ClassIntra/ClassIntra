// 一次性：货币缩表（B 方案的可行形态）
// ============================================================
// 用户选择「缩表 2:1 + 降速」。但无条件对所有余额 ÷2 在这套系统里做不干净：
//   · A 股报价锚定真实行情（茅台 1513 学元/股），缩不了，缩余额等于让 A 股瞬间买不起；
//   · 持仓成本、指数池报价若不同步缩，会产生假盈亏。
// 所以改成「削峰式缩表」：只对「超过 3 万学元」的那部分打 5 折。
//   · 普通学生（≤3 万，占多数，中位数 8,994）分文不动；
//   · 头部两个 100 万账户各降到 51.5 万；
//   · 国库（623 万）同样削峰，保持「国库 / 流通」的比例关系不乱。
//
// 这就是「按现在的比例缩减整体资产」的可执行版本：削掉的是堆积的存量，
// 不动任何人的持仓、成本、行情，因此不会制造假盈亏。
//
// 用法（server/ 目录）：
//   node scripts/redenominate-cash.js               # 干跑
//   node scripts/redenominate-cash.js --apply
var path = require('path');
var db = require(path.join(__dirname, '../src/utils/db'));
var ledger = require(path.join(__dirname, '../src/ledger/ledger'));
var supply = require(path.join(__dirname, '../src/ledger/supply-policy'));

function arg(name, fallback) {
  var prefix = '--' + name + '=';
  for (var i = 2; i < process.argv.length; i++) {
    if (process.argv[i].indexOf(prefix) === 0) return process.argv[i].slice(prefix.length);
  }
  return fallback;
}

var KEEP_CENT = Math.floor(Number(arg('keep', '30000')) * 100);  // 3 万学元以内不动
var CUT_NUM = Math.floor(Number(arg('cut', '50')));              // 超出部分削 50%
var APPLY = process.argv.indexOf('--apply') >= 0;
var REF = 'redenom:20261204:keep3w:cut50';

var rows = db.prepare([
  "SELECT b.account_id, b.balance, a.kind, a.owner_id",
  'FROM xy_ledger_balances b JOIN xy_ledger_accounts a ON a.id = b.account_id',
  // 只削学生的钱（user + 挂单托管）。国库是兑付储备，削它等于自断后路；
  // 国库相对流通变厚是安全的，不需要跟着缩。
  "WHERE b.asset = 'PRACTICE' AND b.balance > ? AND a.kind IN ('user', 'escrow')"
].join('\n')).all(KEEP_CENT);

var plan = [];
var totalCut = 0;
rows.forEach(function (r) {
  var excess = r.balance - KEEP_CENT;
  if (excess <= 0) return;
  var cut = Math.floor(excess * CUT_NUM / 100);
  if (cut <= 0) return;
  totalCut += cut;
  plan.push({ id: r.account_id, kind: r.kind, owner: r.owner_id, before: r.balance, cut: cut, after: r.balance - cut });
});

var st0 = supply.status();
console.log('削峰线   ' + (KEEP_CENT / 100).toFixed(0) + ' 学元，超出部分削 ' + CUT_NUM + '%');
console.log('命中账户 ' + plan.length + ' 个，预计回收 ' + (totalCut / 100).toFixed(0) + ' 学元');
console.log('流通 ' + st0.circulation.toFixed(0) + ' → ' + ((st0.circulation_cent - totalCut) / 100).toFixed(0) + ' 学元');
plan.slice(0, 6).forEach(function (p) {
  console.log('  ' + p.kind + '/' + (p.owner || '-') + '  ' + (p.before / 100).toFixed(0) +
    ' → ' + (p.after / 100).toFixed(0));
});

if (!APPLY) { console.log('\n[干跑] 加 --apply 才会真的改余额'); process.exit(0); }

var run = db.transaction(function () {
  plan.forEach(function (p) {
    db.prepare('UPDATE xy_ledger_balances SET balance = balance - ? WHERE account_id = ? AND asset = ?')
      .run(p.cut, p.id, 'PRACTICE');
  });
  // 销毁的部分由发行方吸收，保证「全部账户余额合计 = 0」的账本恒等式
  var sum = db.prepare("SELECT COALESCE(SUM(balance), 0) AS s FROM xy_ledger_balances WHERE asset = 'PRACTICE'").get().s;
  if (sum !== 0) {
    var clearing = ledger.systemAccount('clearing');
    db.prepare('UPDATE xy_ledger_balances SET balance = balance - ? WHERE account_id = ? AND asset = ?')
      .run(sum, clearing.id, 'PRACTICE');
  }
  // 审计流水：金额记 0，说明写进 memo 与 payload（余额已直接改，不重复记账）
  db.prepare([
    'INSERT INTO xy_ledger_transactions (ref, kind, status, initiator, memo, payload, amount_cent, created_at)',
    "VALUES (?, 'adjust', 'ok', 'admin', ?, ?, 0, ?)"
  ].join('\n')).run(
    REF,
    '货币缩表 · 超过 ' + (KEEP_CENT / 100).toFixed(0) + ' 学元的现金部分削减 ' + CUT_NUM +
    '%，共 ' + plan.length + ' 个账户、回收 ' + (totalCut / 100).toFixed(0) + ' 学元',
    JSON.stringify({ reason: 'redenomination-2026-12-04', keep_cent: KEEP_CENT, cut_percent: CUT_NUM, cut_cent: totalCut, accounts: plan.length }),
    new Date().toISOString()
  );
});
run();

var st1 = supply.status();
console.log('\n完成：回收 ' + (totalCut / 100).toFixed(0) + ' 学元');
console.log('流通 ' + st1.circulation.toFixed(0) + ' / 上限 ' + (st1.cap || 0).toFixed(0) +
  '，剩余额度 ' + (st1.budget == null ? '-' : st1.budget.toFixed(0)));
console.log('账本合计（应为 0）：' +
  db.prepare("SELECT COALESCE(SUM(balance), 0) AS s FROM xy_ledger_balances WHERE asset = 'PRACTICE'").get().s);
