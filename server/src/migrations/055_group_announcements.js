// 迁移 055 · 自建群聊支持多条群公告
// ============================================================
// 背景（2026-11-27）：
//   旧实现只在 groups.announcement 里存一段文本，群主每次发布都会覆盖上一条，
//   群成员无法回看历史公告，也不清楚是谁、什么时候发布的。
//   参考 QQ 群公告的做法：一个群可以有多条公告，按发布时间倒序展示，
//   每条都有发布人和时间，群主可编辑 / 删除。
//
// 兼容策略：
//   · 新建 group_announcements 表，一条公告一行；
//   · 把旧 groups.announcement 非空的内容回填为一条公告（不丢历史展示）；
//   · groups.announcement / announcement_at 继续保留并始终同步为「最新一条」，
//     让还没升级的客户端和中继的群组同步照样能工作。
// 幂等：建表 / 建索引 IF NOT EXISTS，回填前按 (group_id, content) 去重。

function tableExists(db, name) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

function up(db) {
  if (!tableExists(db, 'group_announcements')) {
    db.exec([
      'CREATE TABLE group_announcements (',
      '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
      '  group_id TEXT NOT NULL,',
      '  content TEXT NOT NULL,',
      '  created_by TEXT NOT NULL,',
      "  created_by_name TEXT DEFAULT '',",
      "  created_at TEXT NOT NULL DEFAULT (datetime('now')),",
      '  updated_at TEXT DEFAULT NULL',
      ')'
    ].join('\n'));
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_group_announcements_group ON group_announcements(group_id, id DESC)');

  // 回填旧公告：只在尚未回填过时插入，重复执行本迁移不会产生重复行。
  var legacy = db.prepare(
    "SELECT id, creator_id, announcement, announcement_at, created_at FROM groups WHERE IFNULL(announcement, '') <> ''"
  ).all();
  var exists = db.prepare('SELECT id FROM group_announcements WHERE group_id = ? AND content = ? LIMIT 1');
  var insert = db.prepare(
    'INSERT INTO group_announcements (group_id, content, created_by, created_by_name, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  var filled = 0;
  for (var i = 0; i < legacy.length; i++) {
    var g = legacy[i];
    if (exists.get(g.id, g.announcement)) continue;
    insert.run(g.id, g.announcement, g.creator_id || '', g.creator_id || '', g.announcement_at || g.created_at || new Date().toISOString());
    filled++;
  }
  console.log('[migration v55] 群公告改为多条存储，回填旧公告 ' + filled + ' 条');
}

module.exports = {
  version: 55,
  name: 'group_announcements',
  up: up
};
