// 8i：恢复证券应用启用状态（12-02 23:59 被手动 disable 后未恢复）
// 用法：cd D:\NetWork\ClassIntra\server && node node_modules\_ci-enable-stock.cjs [--apply]
var APPLY = process.argv.indexOf('--apply') !== -1;
var db = require('better-sqlite3')('./database/classintra.db');

console.log('admin_logs 列:', db.prepare('PRAGMA table_info(admin_logs)').all().map(function (c) { return c.name; }).join(','));
var cur = db.prepare("SELECT * FROM app_control WHERE app_name='stock'").get();
console.log('当前:', JSON.stringify(cur));

if (!cur || cur.enabled === 1) {
  console.log('已经是启用状态，无需处理');
  process.exit(0);
}

if (!APPLY) {
  console.log('[预演] 将执行：');
  console.log("  UPDATE app_control SET enabled=1, updated_by='system', updated_at=datetime('now') WHERE app_name='stock'");
  console.log("  INSERT admin_logs(admin_id,action,target,detail,created_at) VALUES('system','enable_app','stock','运维恢复：12-02 23:59 手动关闭后未开启',datetime('now'))");
  process.exit(0);
}

db.prepare("UPDATE app_control SET enabled=1, updated_by='system', updated_at=datetime('now') WHERE app_name='stock'").run();
try {
  db.prepare("INSERT INTO admin_logs (admin_id, action, target, detail, created_at) VALUES (?,?,?,?,datetime('now'))")
    .run('system', 'enable_app', 'stock', '运维恢复：12-02 23:59 手动关闭后未开启（交易行报错排查）');
  console.log('审计已记录');
} catch (e) { console.log('审计写入失败（不影响启用）:', e.message); }

var after = db.prepare("SELECT * FROM app_control WHERE app_name='stock'").get();
console.log('现在:', JSON.stringify(after));