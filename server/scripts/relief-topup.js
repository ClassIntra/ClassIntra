// 一次性：底部账户「重启包」
// ============================================================
// 背景（2026-12-04 体检）：101 个账户里 10 个余额为 0，p25 只有 515 学元，
// 中位数 8,428；头部两人各 100 万。教育场景里「一次亏光就退场」是最糟的设计 ——
// 学生不是不想玩，是没本钱了。
//
// 本次给「余额低于阈值」的在校学生一次性补 5,000 学元（约等于 5 天的补足额度）。
// 走正常发行通道（clearing → 学生），因此受供给闸门约束：预算不够就只发到预算为止。
//
// 用法（server/ 目录）：
//   node scripts/relief-topup.js                 # 干跑
//   node scripts/relief-topup.js --apply         # 真正发放
//   node scripts/relief-topup.js --threshold=516 --amount=5000
var path = require('path');
var db = require(path.join(__dirname, '../src/utils/db'));
var trading = require(path.join(__dirname, '../src/ledger/trading'));
var supply = require(path.join(__dirname, '../src/ledger/supply-policy'));

function arg(name, fallback) {
  var prefix = '--' + name + '=';
  for (var i = 2; i < process.argv.length; i++) {
    if (process.argv[i].indexOf(prefix) === 0) return process.argv[i].slice(prefix.length);
  }
  return fallback;
}

var THRESHOLD_CENT = Math.floor(Number(arg('threshold', '516')) * 100);
var AMOUNT_CENT = Math.floor(Number(arg('amount', '5000')) * 100);
var APPLY = process.argv.indexOf('--apply') >= 0;
var REF_PREFIX = 'relief:20261204:';

var rows = db.prepare([
  "SELECT a.owner_id AS uid, COALESCE(b.balance, 0) AS bal",
  'FROM xy_ledger_accounts a',
  'JOIN users u ON u.user_id = a.owner_id',
  // 只补「真的玩过、但被打到地板」的人：必须有练习金余额行（0 也算），
  // 从没进过证券/钱包的同学不需要重启包 —— 他们首次打开时会按月补足到 3 万。
  "JOIN xy_ledger_balances b ON b.account_id = a.id AND b.asset = 'PRACTICE'",
  "WHERE a.kind = 'user' AND u.status = 'active' AND b.balance < ?",
  'ORDER BY COALESCE(b.balance, 0) ASC'
].join('\n')).all(THRESHOLD_CENT);

var st = supply.status();
console.log('阈值 ' + (THRESHOLD_CENT / 100) + ' 学元，每人 ' + (AMOUNT_CENT / 100) +
  ' 学元，命中 ' + rows.length + ' 人');
console.log('当前流通 ' + st.circulation.toFixed(0) + ' / 上限 ' + (st.cap || 0).toFixed(0) +
  '，剩余额度 ' + (st.budget == null ? '不限' : st.budget.toFixed(0)));
console.log('本次预计发行 ' + (rows.length * AMOUNT_CENT / 100).toFixed(0) + ' 学元');

if (!rows.length) { console.log('没有需要补的账户'); process.exit(0); }
if (!APPLY) {
  rows.slice(0, 8).forEach(function (r) {
    console.log('  ' + r.uid + '  当前 ' + (r.bal / 100).toFixed(2));
  });
  console.log('  …共 ' + rows.length + ' 人');
  console.log('\n[干跑] 加 --apply 才会真正发放');
  process.exit(0);
}

var okCount = 0, skipCount = 0, paidCent = 0;
rows.forEach(function (r) {
  var ref = REF_PREFIX + r.uid;
  try {
    var res = trading.issue(r.uid, AMOUNT_CENT, {
      ref: ref,
      memo: '重启包 · 余额低于 ' + (THRESHOLD_CENT / 100) + ' 学元的同学一次性补足',
      operator: 'admin'
    });
    if (res && res.duplicate) { skipCount++; return; }
    okCount++;
    paidCent += Number(res && res.issued_cent) || 0;
  } catch (e) {
    skipCount++;
    console.log('  跳过 ' + r.uid + '：' + e.message);
  }
});

var after = supply.status();
console.log('\n发放完成：成功 ' + okCount + ' 人，跳过 ' + skipCount + ' 人，合计 ' +
  (paidCent / 100).toFixed(0) + ' 学元');
console.log('现在流通 ' + after.circulation.toFixed(0) + ' / 上限 ' + (after.cap || 0).toFixed(0) +
  '，剩余额度 ' + (after.budget == null ? '不限' : after.budget.toFixed(0)));
