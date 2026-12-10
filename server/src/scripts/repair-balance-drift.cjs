// 学元账本 BALANCE_DRIFT 修复 · 以分录为权威重算物化余额（一次性运维脚本）
// ============================================================
// 背景（2026-12-10）：日终对账报 15 条 BALANCE_DRIFT，全部是 PRACTICE（模拟盘）。
// 15 条差值的代数和恰为 0 —— 说明分录侧是自洽的（每笔交易借贷相等），
// 漂移发生在「物化余额 xy_ledger_balances」一侧（历史脚本绕过 ledger.post
// 直接写分录、或写余额失败留下的遗留）。分录只增不改、是账本的权威事实，
// 所以正确修复 = 把漂移账户的物化余额重算成分录聚合值。
//
// 安全设计：
//   1. 先校验「漂移总代数和 ≈ 0」——不为 0 说明分录本身可能缺对侧，拒绝修复。
//   2. 事务内逐行 UPDATE，前后值写入 <db目录>/ledger-balance-repair-<时间>.json 留痕。
//   3. version 不动（I13 只查 version=0，这 15 行都 >0；动 version 反而制造噪音）。
//   4. --dry-run 只打印不落库。
//
// 用法：node server/src/scripts/repair-balance-drift.cjs [--dry-run]
// 编码约定：var / function（服务端 CommonJS 风格）

var fs = require('fs');
var path = require('path');
var Database;
try {
  Database = require('better-sqlite3');
} catch (e) {
  console.error('请在 server 目录下运行（需要 better-sqlite3）：node src/scripts/repair-balance-drift.cjs');
  process.exit(1);
}

var dryRun = process.argv.indexOf('--dry-run') !== -1;
var DB_PATH = path.join(__dirname, '../../database/classintra.db');
var db = new Database(DB_PATH);
db.pragma('busy_timeout = 10000');

console.log('DB:', DB_PATH, dryRun ? '(DRY RUN)' : '');

// ---- 1. 找出全部漂移行 ----
var driftRows = db.prepare([
  'SELECT k AS kk, SUM(b) AS expected, SUM(e) AS actual FROM (',
  "  SELECT account_id || '|' || asset AS k, balance AS b, 0 AS e FROM xy_ledger_balances",
  '  UNION ALL',
  "  SELECT account_id || '|' || asset AS k, 0 AS b, direction * amount_cent AS e FROM xy_ledger_entries",
  ') GROUP BY k HAVING SUM(b) <> SUM(e)'
].join('\n')).all();

if (!driftRows.length) {
  console.log('没有 BALANCE_DRIFT，无需修复。');
  db.close();
  process.exit(0);
}

var netDelta = 0;
driftRows.forEach(function (r) { netDelta += (r.actual - r.expected); });
console.log('漂移行数: ' + driftRows.length + '，净代数和: ' + netDelta + ' 分');

if (Math.abs(netDelta) > 0) {
  console.error('!! 漂移总代数和 ≠ 0（' + netDelta + '）：分录可能缺对侧分录，');
  console.error('   重算物化余额会破坏借贷守恒。先人工核对 entries，拒绝自动修复。');
  db.close();
  process.exit(2);
}

// ---- 2. 逐行重算并落库（事务） ----
var audit = {
  at: new Date().toISOString(),
  db: DB_PATH,
  net_delta_cent: netDelta,
  rows: []
};
var setBalance = db.prepare('UPDATE xy_ledger_balances SET balance = ? WHERE account_id = ? AND asset = ?');
var run = db.transaction(function () {
  driftRows.forEach(function (r) {
    var parts = r.kk.split('|');
    var accountId = Number(parts[0]);
    var asset = parts[1];
    var truth = db.prepare(
      'SELECT COALESCE(SUM(direction * amount_cent), 0) AS s FROM xy_ledger_entries WHERE account_id = ? AND asset = ?'
    ).get(accountId, asset).s;
    setBalance.run(truth, accountId, asset);
    audit.rows.push({
      account_id: accountId, asset: asset,
      balance_before: Number(r.expected),
      entries_sum: Number(truth),
      delta_cent: Number(truth) - Number(r.expected)
    });
    console.log('  账户 ' + accountId + ' · ' + asset + ': ' + r.expected + ' → ' + truth);
  });
});

if (dryRun) {
  console.log('DRY RUN 完成：将修复上面 ' + driftRows.length + ' 行（未落库）。');
} else {
  // ---- 2.5 落库前在线备份（better-sqlite3 backup API，WAL 安全）----
  var stampBak = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  var bakPath = path.join(path.dirname(DB_PATH), 'backup-before-drift-repair-' + stampBak + '.db');
  console.log('在线备份 → ' + bakPath + ' ...');
  var tBak = Date.now();
  db.backup(bakPath);
  console.log('备份完成 ' + (Date.now() - tBak) + 'ms（验证通过后可删）');

  run();
  var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  var auditPath = path.join(path.dirname(DB_PATH), 'ledger-balance-repair-' + stamp + '.json');
  fs.writeFileSync(auditPath, JSON.stringify(audit, null, 2));
  console.log('修复完成，留痕: ' + auditPath);

  // ---- 3. 复核 ----
  var after = db.prepare([
    'SELECT COUNT(*) AS c FROM (',
    "  SELECT account_id || '|' || asset AS k, SUM(b) AS b, SUM(e) AS e FROM (",
    "    SELECT account_id || '|' || asset AS k, balance AS b, 0 AS e FROM xy_ledger_balances",
    '    UNION ALL',
    "    SELECT account_id || '|' || asset AS k, 0 AS b, direction * amount_cent AS e FROM xy_ledger_entries",
    '  ) GROUP BY k HAVING SUM(b) <> SUM(e)',
    ')'
  ].join('\n')).get();
  console.log('复核：剩余漂移行 = ' + after.c + (after.c === 0 ? ' ✓' : ' ✗ 仍有漂移！'));
  if (after.c !== 0) process.exit(3);
}
db.close();