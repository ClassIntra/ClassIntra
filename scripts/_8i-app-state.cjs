// 查 8i 的应用启停状态与相关审计日志
const db = require('D:/NetWork/ClassIntra/server/src/utils/db.js');

function has(t) {
  try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t); }
  catch (e) { return false; }
}

if (!has('app_control')) {
  console.log('app_control table missing');
} else {
  const rows = db.prepare('SELECT * FROM app_control ORDER BY app_name').all();
  console.log('--- app_control ---');
  rows.forEach((r) => console.log(JSON.stringify(r)));
}

if (has('admin_logs')) {
  try {
    const logs = db.prepare(
      "SELECT id, user_id, action, target, detail, created_at FROM admin_logs " +
      "WHERE action LIKE '%app%' OR target LIKE '%stock%' ORDER BY id DESC LIMIT 12"
    ).all();
    console.log('--- admin_logs (app/stock) ---');
    logs.forEach((l) => console.log(JSON.stringify(l)));
  } catch (e) {
    console.log('admin_logs query failed: ' + e.message);
  }
}