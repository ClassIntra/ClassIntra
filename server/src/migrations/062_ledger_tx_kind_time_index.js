// 迁移 062 · 学元交易头「按 kind + 时间」索引
// ============================================================
// 背景（2026-12-10）：xueyuan.summary() / stats() 里的 sumKindsSince() 反复执行
//
//   SELECT SUM(e.direction * e.amount_cent)
//     FROM xy_ledger_entries e
//     JOIN xy_ledger_transactions t ON t.id = e.tx_id
//     JOIN xy_ledger_accounts a     ON a.id = e.account_id
//    WHERE a.kind = 'user' AND e.direction > 0
//      AND t.kind IN (...) AND t.created_at >= ?
//
// xy_ledger_transactions 此前**没有任何索引**（只有 ref 的唯一自动索引），
// 63,538 行交易头每次都被全表扫描；summary() 一次要跑 8 条这样的聚合
// （4 条今日 + 4 条累计），合计约 310ms，且在生产 /api/xueyuan/summary 上
// 同步执行、阻塞事件循环。
//
// (kind, created_at) 复合索引让 IN + created_at >= 过滤退化为索引区间扫描，
// 不再全表扫。纯 DDL，无数据改动，可回滚（DROP INDEX）。
//
// 编码约定：var / function（服务端 CommonJS 风格）

function up(db) {
  db.exec([
    'CREATE INDEX IF NOT EXISTS idx_xy_ledger_tx_kind_time',
    '  ON xy_ledger_transactions(kind, created_at)'
  ].join('\n'));
  console.log('[migration v62] 学元交易头 (kind, created_at) 索引已建立（修 sumKindsSince 全表扫）');
}

module.exports = {
  version: 62,
  name: 'ledger_tx_kind_time_index',
  up: up
};