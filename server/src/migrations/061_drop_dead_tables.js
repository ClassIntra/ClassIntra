// 迁移 061 · 删除两张死表
// ============================================================
// 1) stock_lottery_pool_log（46,246 行）
//    彩票奖池流水。全仓只有 lottery.js 的 INSERT，没有任何 SELECT、也没有清理。
//    奖池余额本身记在 stock_lottery_meta，这张表是纯写入的审计垃圾。
//    写入点与建表语句已在本提交中一并删除。
//
// 2) sync_tombstones_bak_20261202（3,449 行）
//    手工备份时留下的表，代码里连表名都不出现，属于误留。
//
// ⚠️ 会丢数据：两张表都是只写不读，删掉不影响任何功能。
//    如需留证据，先自行 `VACUUM INTO` 一份快照。
//
// ⚠️ 纯 DDL，但不可回滚（DROP TABLE 后数据没了）。
// 编码约定：var / function（服务端 CommonJS 风格）

var DEAD_TABLES = [
  'stock_lottery_pool_log',
  'sync_tombstones_bak_20261202'
];

function up(db) {
  var dropped = [];
  for (var i = 0; i < DEAD_TABLES.length; i++) {
    var t = DEAD_TABLES[i];
    var row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(t);
    if (!row) continue;
    db.exec('DROP TABLE IF EXISTS "' + t + '"');
    dropped.push(t);
  }
  if (dropped.length) {
    console.log('[migration v61] 已删除死表: ' + dropped.join(', '));
  } else {
    console.log('[migration v61] 死表已不存在，跳过');
  }
}

module.exports = {
  version: 61,
  name: 'drop_dead_tables',
  up: up
};
