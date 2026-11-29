// 迁移 054 · AA 升级为「收款 / 群收款」
// ============================================================
// 背景（2026-11-27）：
//   旧 AA 只有「每人固定一份」一种形态，也不记录来源群聊；聊天里更没有收款入口。
//   学生真实的社交交易场景是两种：
//     1) 个人收款：向一位同学收一份钱（私聊里点收款）；
//     2) 群收款：在群里发起，按「每人固定」或「总额均摊」收多人的钱。
//   本迁移只加字段，不动任何既有数据：
//     · xy_collect.mode        fixed（默认，兼容所有旧单）| split（总额均摊）
//     · xy_collect.group_id    来源群聊 id，空串表示从钱包/私聊发起
//     · xy_collect_member.amount_cent
//                              每位成员实际应付金额；旧单为 0，读取时回退到 per_cent。
//   均摊余数归最后一位成员（页面会明示每人应付），保证各成员金额之和 == 收款总额。
//
// 幂等性：ADD COLUMN 前查 PRAGMA table_info，可重复执行。
// 编码约定：var / function

function addColumn(db, table, name, ddl) {
  var cols = db.prepare('PRAGMA table_info(' + table + ')').all().map(function (c) { return c.name; });
  if (cols.indexOf(name) < 0) {
    db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + ddl);
  }
}

function up(db) {
  addColumn(db, 'xy_collect', 'mode', "TEXT NOT NULL DEFAULT 'fixed'");
  addColumn(db, 'xy_collect', 'group_id', "TEXT NOT NULL DEFAULT ''");
  addColumn(db, 'xy_collect_member', 'amount_cent', 'INTEGER NOT NULL DEFAULT 0');
  // 群收款列表按群过滤
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_xy_collect_group ON xy_collect(group_id, status, id)');
  } catch (e) { /* 老库结构异常时不阻断迁移 */ }
  console.log('[migration v54] xy_collect 支持收款 / 群收款');
}

module.exports = {
  version: 54,
  name: 'collect_receipt',
  up: up
};
