// 迁移 v51：公告已读回执 + 定时发布
//
// 背景（2026-11-24）：
//   Tier 1 补充三件套：①已读回执——此前已读是纯 localStorage，服务端不知道
//   谁读过，定向作业/通知没有「谁看了」的闭环；②定时发布——写好公告到点
//   自动上线；③一键再发布（纯前端，无列变更）。
//
//   announcement_reads：打读表，PK(announcement_id, user_id) 天然幂等。
//   announcements.status：'published' | 'scheduled'（定时中，学生不可见）。
//   announcements.publish_at：定时发布时间 'YYYY-MM-DDTHH:mm' 本地串。
//   announcements.cross_class：定时+跨班组合用——到点发布时由扫描器中继。
//
// 幂等性：ADD COLUMN / CREATE TABLE 前查存在性，重复执行安全。

var COLUMNS = [
  ["status", "TEXT NOT NULL DEFAULT 'published'"],
  ["publish_at", "TEXT NOT NULL DEFAULT ''"],
  ["cross_class", "INTEGER NOT NULL DEFAULT 0"]
];

function columnExists(db, table, column) {
  var rows = db.prepare('PRAGMA table_info(' + table + ')').all();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].name === column) return true;
  }
  return false;
}

function tableExists(db, table) {
  var r = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  return !!r;
}

function up(db) {
  if (!tableExists(db, 'announcement_reads')) {
    db.exec([
      'CREATE TABLE announcement_reads (',
      '  announcement_id INTEGER NOT NULL,',
      '  user_id TEXT NOT NULL,',
      '  read_at TEXT DEFAULT (datetime(\'now\')),',
      '  PRIMARY KEY (announcement_id, user_id)',
      ')'
    ].join('\n'));
    db.exec('CREATE INDEX idx_ann_reads_user ON announcement_reads(user_id)');
  }
  var added = [];
  for (var i = 0; i < COLUMNS.length; i++) {
    var name = COLUMNS[i][0];
    if (!columnExists(db, 'announcements', name)) {
      db.exec('ALTER TABLE announcements ADD COLUMN ' + name + ' ' + COLUMNS[i][1]);
      added.push(name);
    }
  }
  console.log('[migration v51] 已读回执表 + 定时发布列就绪（新增列：' + (added.join(',') || '无') + '）');
}

module.exports = {
  version: 51,
  name: 'announcement_reads_scheduling',
  up: up
};
