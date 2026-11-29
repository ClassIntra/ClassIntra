// 迁移 057 · 系统银行政策运行时配置
// ============================================================
// 背景（2026-11-28）：
//   银行准备金比例、各产品利率、贷款池上限等此前全部固化在 .env / 模块常量里，
//   班管想按班里的经济情况调一调，只能改文件 + 重启服务 —— 对「课堂里正在
//   发生的小经济」来说太重，也容易漏改一处造成口径漂移。
//
// 本迁移只加两张表，不改任何既有数据/余额：
//   · xy_bank_policy        白名单字段的运行时覆盖值（没有行 = 用 env 默认值）
//   · xy_bank_policy_audit  每次修改/重置的前后值，谁在什么时候为什么改的
//
// 幂等：建表 IF NOT EXISTS。政策内核在表不存在时会优雅降级为 env 默认值。

function tableExists(db, name) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

function up(db) {
  if (!tableExists(db, 'xy_bank_policy')) {
    db.exec([
      'CREATE TABLE xy_bank_policy (',
      '  config_key TEXT NOT NULL,',
      '  config_value TEXT NOT NULL,',
      '  updated_at TEXT NOT NULL,',
      "  updated_by TEXT DEFAULT '',",
      '  PRIMARY KEY (config_key)',
      ')'
    ].join('\n'));
  }
  if (!tableExists(db, 'xy_bank_policy_audit')) {
    db.exec([
      'CREATE TABLE xy_bank_policy_audit (',
      '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
      "  action TEXT NOT NULL,",
      "  operator TEXT DEFAULT '',",
      "  reason TEXT DEFAULT '',",
      '  before_json TEXT,',
      '  after_json TEXT,',
      '  created_at TEXT NOT NULL',
      ')'
    ].join('\n'));
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_bank_policy_audit_time ON xy_bank_policy_audit(created_at DESC, id DESC)');
  console.log('[migration v57] 系统银行政策：运行时配置 + 修改审计');
}

module.exports = {
  version: 57,
  name: 'bank_policy',
  up: up
};
