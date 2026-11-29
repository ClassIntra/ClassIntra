// 迁移 v49：公告支持多活动（quickpages JSON 数组列）
//
// 背景（2026-11-23）：
//   用户需求「一个公告里面两个活动或多个活动」。v48 的 quickpage 单名列保留
//   作为兼容镜像（恒等于 quickpages[0]），旧客户端/旧消息不受影响；
//   新代码读 quickpages、写两列。
//
// 幂等性：ADD COLUMN 前查 PRAGMA，重复执行安全。

var COLUMNS = [
  // 关联快页 name 的 JSON 数组，如 '["demo-sports-day","foo"]'；'[]' = 无关联
  ["quickpages", "TEXT NOT NULL DEFAULT '[]'"]
];

function columnExists(db, table, column) {
  var rows = db.prepare('PRAGMA table_info(' + table + ')').all();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].name === column) return true;
  }
  return false;
}

function up(db) {
  var added = [];
  for (var i = 0; i < COLUMNS.length; i++) {
    var name = COLUMNS[i][0];
    if (!columnExists(db, 'announcements', name)) {
      db.exec('ALTER TABLE announcements ADD COLUMN ' + name + ' ' + COLUMNS[i][1]);
      added.push(name);
    }
  }
  // 存量行：把旧单名列回填进数组列，保证旧公告在多活动口径下不丢引用
  try {
    db.exec("UPDATE announcements SET quickpages = CASE WHEN IFNULL(quickpage, '') != '' " +
      "THEN json_array(quickpage) ELSE '[]' END");
  } catch (e) {
    // json_* 需要 SQLite 3.9+（better-sqlite3 内置版本远高于此），失败则留给读取端兼容层
    console.warn('[migration v49] quickpages 回填走兼容层：' + e.message);
  }
  console.log('[migration v49] 公告多活动列就绪（新增列：' + (added.join(',') || '无') + '）');
}

module.exports = {
  version: 49,
  name: 'announcement_quickpages_multi',
  up: up
};
