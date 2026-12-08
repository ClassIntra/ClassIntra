// 学元流水分页的唯一实现
// ============================================================
// 「按账户取最近 N 条 + 每条的累计余额（balance_after）」这段 SQL 曾被逐字
// 复制到 ledger/app-api.js 与 services/xueyuan.js 两处，于是同一个 310 秒的
// 慢查询同时挂在 /api/stock/ledger 和 /api/xueyuan/history 上（见迁移 060）。
// 这里收成一份，新增调用方请复用，不要再抄。
//
// 性能约定：外层 ORDER BY e.id DESC 必须能走
//   idx_xy_ledger_entries_accid (account_id, id, asset, direction, amount_cent)
// EXPLAIN QUERY PLAN 里出现 USE TEMP B-TREE FOR ORDER BY 就说明索引退化了。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var db = require('../utils/db');

// 交易表要额外取的列。用白名单，避免调用方拼 SQL。
var TX_COLS = {
  basic: 't.kind, t.memo',
  full: 't.kind, t.initiator, t.memo, t.payload'
};

// accountId: 账户 id；limit: 已由调用方夹紧的条数；beforeId: 游标（0 表示第一页）
// txCols: 'basic' | 'full'
function recentEntries(accountId, limit, beforeId, txCols) {
  var cols = TX_COLS[txCols] || TX_COLS.basic;
  var before = parseInt(beforeId, 10) || 0;
  return db.prepare([
    'SELECT e.id, e.tx_id, e.asset, e.direction, e.amount_cent, e.created_at,',
    '       ' + cols + ',',
    '  (SELECT COALESCE(SUM(e2.direction * e2.amount_cent), 0)',
    '     FROM xy_ledger_entries e2',
    '    WHERE e2.account_id = e.account_id AND e2.id <= e.id',
    "      AND (CASE WHEN e.asset = 'PRACTICE' THEN e2.asset = 'PRACTICE' ELSE e2.asset <> 'PRACTICE' END)",
    '  ) AS balance_after',
    'FROM xy_ledger_entries e JOIN xy_ledger_transactions t ON t.id = e.tx_id',
    'WHERE e.account_id = ? AND (? = 0 OR e.id < ?)',
    'ORDER BY e.id DESC LIMIT ?'
  ].join('\n')).all(accountId, before, before, limit);
}

module.exports = {
  recentEntries: recentEntries
};
