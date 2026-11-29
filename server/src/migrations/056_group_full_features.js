// 迁移 056 · 自建群聊完整能力
// ============================================================
// 背景（2026-11-27）：
//   自建群聊此前只有「群主一人说了算」的单层结构，缺少 QQ 群里最常用的能力：
//   管理员、入群审批、@提及、群昵称、全员禁言、群简介、公告确认回执。
//
// 本迁移只加表和列，不动既有数据：
//   · group_admins          群管理员（群主单独用 groups.creator_id 判断）
//   · group_join_requests  入群申请（自动通过时不产生申请）
//   · groups.join_policy   auto（默认，兼容旧群）| approval
//   · groups.mute_all      0/1，全员禁言（群主和管理员仍可发言）
//   · groups.description   群简介，最长 200 字
// 幂等：建表 / 建索引 IF NOT EXISTS，加列前查 PRAGMA。

function tableExists(db, name) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

function addColumn(db, table, name, ddl) {
  var cols = db.prepare('PRAGMA table_info(' + table + ')').all().map(function(c) { return c.name; });
  if (cols.indexOf(name) < 0) {
    db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + ddl);
  }
}

function up(db) {
  if (!tableExists(db, 'group_admins')) {
    db.exec([
      'CREATE TABLE group_admins (',
      '  group_id TEXT NOT NULL,',
      '  user_id TEXT NOT NULL,',
      "  created_at TEXT DEFAULT (datetime('now')),",
      '  PRIMARY KEY (group_id, user_id)',
      ')'
    ].join('\n'));
  }
  if (!tableExists(db, 'group_join_requests')) {
    db.exec([
      'CREATE TABLE group_join_requests (',
      '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
      '  group_id TEXT NOT NULL,',
      '  user_id TEXT NOT NULL,',
      "  invited_by TEXT DEFAULT '',",
      "  status TEXT DEFAULT 'pending',",
      "  handled_by TEXT DEFAULT '',",
      '  created_at TEXT DEFAULT (datetime(\'now\')),',
      '  handled_at TEXT DEFAULT NULL',
      ')'
    ].join('\n'));
  }
  addColumn(db, 'groups', 'join_policy', "TEXT DEFAULT 'auto'");
  addColumn(db, 'groups', 'mute_all', 'INTEGER DEFAULT 0');
  addColumn(db, 'groups', 'description', "TEXT DEFAULT ''");
  db.exec('CREATE INDEX IF NOT EXISTS idx_group_admins_group ON group_admins(group_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_group_join_requests_group ON group_join_requests(group_id, status, id DESC)');
  console.log('[migration v56] 群聊完整能力：管理员 / 入群审批 / 禁言 / 简介 / 群昵称');
}

module.exports = {
  version: 56,
  name: 'group_full_features',
  up: up
};
