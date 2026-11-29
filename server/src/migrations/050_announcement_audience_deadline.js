// 迁移 v50：公告受众（全班/定向选人）、截止时间、跨班来源幂等键
//
// 背景（2026-11-24）：
//   用户需求：①选人发送（定向到指定同学）；②设定截止日期等便捷功能；
//   ③跨班发送（走 cluss-bridge /announcements/ingest 摄取，桥的第二个写端点，
//   与 /app-credit 同强度：密钥认证 + 只 INSERT + ref 幂等 + 长度上限）。
//   - audience = 'all' | 'users'（users 时 audience_ids 名单内的 user_id 可见）
//   - deadline = 'YYYY-MM-DDTHH:mm' 本地时间串（空 = 无截止）
//   - origin   = 跨班摄取的去重键 'interclass:<from_server>:<ref>'，唯一索引；
//     本班直发的公告该列为空串（索引的 WHERE 过滤掉）。
//
// 幂等性：ADD COLUMN 前查 PRAGMA，重复执行安全。

var COLUMNS = [
  ["audience", "TEXT NOT NULL DEFAULT 'all'"],
  ["audience_ids", "TEXT NOT NULL DEFAULT '[]'"],
  ["deadline", "TEXT NOT NULL DEFAULT ''"],
  ["origin", "TEXT NOT NULL DEFAULT ''"]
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
  // 跨班摄取幂等：同一 (来源班, ref) 重放只落一条。部分唯一索引（origin != ''）。
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_announcements_origin ON announcements(origin) WHERE origin != \'\'');
  // 存量行：把旧单名列回填进数组列，保证旧公告在多活动口径下不丢引用
  try {
    db.exec("UPDATE announcements SET quickpages = CASE WHEN IFNULL(quickpage, '') != '' " +
      "THEN json_array(quickpage) ELSE '[]' END WHERE quickpages = '[]'");
  } catch (e) {
    console.warn('[migration v50] quickpages 回填走兼容层：' + e.message);
  }
  console.log('[migration v50] 公告受众/截止/来源列就绪（新增列：' + (added.join(',') || '无') + '）');
}

module.exports = {
  version: 50,
  name: 'announcement_audience_deadline',
  up: up
};
