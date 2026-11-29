// 迁移 v48：公告关联快页（活动页）
//
// 背景（2026-11-22）：
//   快页 = 游戏活动页式的纯前端轻页，托管在 Resources/quickpages/<name>/，
//   注册表 Resources/quickpages/index.json 定义名称/横幅/时间窗/角色。
//   公告是它的分发入口：公告存页面引用（name），URL/横幅/时间窗全部实时查注册表——
//   页面改期/改图不用动公告记录，过期后入口自动消失（列表退化为普通公告）。
//
// 幂等性：ADD COLUMN 前查 PRAGMA，重复执行安全。

var COLUMNS = [
  // 关联快页的 name（注册表 pages[].name）。空串 = 普通公告。
  ["quickpage", "TEXT NOT NULL DEFAULT ''"]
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
  console.log('[migration v48] 公告快页引用列就绪（新增列：' + (added.join(',') || '无') + '）');
}

module.exports = {
  version: 48,
  name: 'announcement_quickpage',
  up: up
};
