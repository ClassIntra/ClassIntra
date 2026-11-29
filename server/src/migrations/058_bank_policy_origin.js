// 迁移 058 · 银行政策审计记录来源班级
// ============================================================
// 背景（2026-11-29）：
//   组网统一管理下，主班与从班是平等共管关系 —— 两个班的班管都能调整
//   同一家银行的政策，改动对全网同时生效。审计必须能回答「这条是哪个班改的」，
//   否则出了问题无法追责。
//
// 本迁移只加一列，不改既有数据；幂等：先查 PRAGMA 再 ALTER。

function addColumn(db, table, name, ddl) {
  var cols = db.prepare('PRAGMA table_info(' + table + ')').all().map(function (c) { return c.name; });
  if (cols.indexOf(name) < 0) {
    db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + ddl);
  }
}

function up(db) {
  addColumn(db, 'xy_bank_policy_audit', 'origin_class', "TEXT DEFAULT ''");
  console.log('[migration v58] 银行政策审计：记录来源班级（组网平等共管）');
}

module.exports = {
  version: 58,
  name: 'bank_policy_origin',
  up: up
};
