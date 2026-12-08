// 迁移 060 · 学元流水「按账户取最近 N 条 + 余额」覆盖索引
// ============================================================
// 背景（2026-12-08）：/api/stock/ledger 与 /api/xueyuan/history 都用同一条
// 「balance_after 相关子查询」：
//
//   (SELECT SUM(e2.direction * e2.amount_cent)
//      FROM xy_ledger_entries e2
//     WHERE e2.account_id = e.account_id AND e2.id <= e.id ...)
//
// 旧索引只有 (account_id, asset)：外层 ORDER BY e.id DESC 只能对整账户
// （实测最大 34,848 条）做临时 B 树排序，子查询还要逐行回表随机读。
// 在 1GB 库上实测 limit=8 单次 **310,094ms**，同步冻结事件循环；
// 组网代理一天约 7,600 次调用 → 累计阻塞约 14 小时，表现为 WS 心跳超时、
// 「服务器正在重新连接」。
//
// 覆盖索引让外层直接走 (account_id, id) 倒序取页，相关子查询退化为
// 纯索引区间扫描（不回表）。同一副本实测 310,094ms → 54.9ms，逐条结果一致。
//
// ⚠️ 纯 DDL，无数据改动，可回滚（DROP INDEX）。
// 编码约定：var / function（服务端 CommonJS 风格）

function up(db) {
  db.exec([
    'CREATE INDEX IF NOT EXISTS idx_xy_ledger_entries_accid',
    '  ON xy_ledger_entries(account_id, id, asset, direction, amount_cent)'
  ].join('\n'));
  console.log('[migration v60] 学元流水覆盖索引已建立（修 /ledger 与 /xueyuan/history 慢查询）');
}

module.exports = {
  version: 60,
  name: 'ledger_entries_accid_index',
  up: up
};
