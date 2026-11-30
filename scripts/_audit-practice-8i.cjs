// 在 8i 上审计 8 班本班的练习金发放情况（只读）
// 用法：在 D:\NetWork\ClassIntra\server 下执行 node _audit-practice.cjs
const Database = require('better-sqlite3');
const db = new Database('./database/classintra.db', { readonly: true });
const ids = ['250806', '250811', '250816', '250850', '250860', '250863', '250884'];

console.log('=== 8 班本班练习金发放（2026-11）===');
console.log('uid     本班补足     当前余额    其他入账(practice)');
let sum = 0;
ids.forEach(function (u) {
  let acc = null;
  try {
    acc = db.prepare("select id from xy_ledger_accounts where owner_id=? and kind='user'").get(u);
  } catch (e) { console.log(u, 'ERR', e.message); return; }
  if (!acc) { console.log(u, '  无账户'); return; }
  let top = 0, other = 0, bal = 0;
  try {
    top = db.prepare(
      "select coalesce(sum(e.amount_cent),0) s from xy_ledger_entries e " +
      "join xy_ledger_transactions t on t.id=e.tx_id " +
      "where e.account_id=? and e.asset='PRACTICE' and e.direction>0 and t.ref like 'stock:practice:%:2026-11'"
    ).get(acc.id).s;
    other = db.prepare(
      "select coalesce(sum(e.amount_cent),0) s from xy_ledger_entries e " +
      "join xy_ledger_transactions t on t.id=e.tx_id " +
      "where e.account_id=? and e.asset='PRACTICE' and e.direction>0 and t.ref like 'stock:practice:%' and t.ref not like '%:2026-11'"
    ).get(acc.id).s;
    bal = db.prepare("select coalesce(balance,0) b from xy_ledger_balances where account_id=? and asset='PRACTICE'").get(acc.id).b;
  } catch (e) { console.log(u, '  SQLERR', e.message); }
  sum += top;
  console.log(u, String(top).padEnd(12), String(bal).padEnd(11), other);
});
console.log('');
console.log('8 班本班 11 月合计补足 =', sum, '分 =', (sum / 100).toFixed(2), '学元');
