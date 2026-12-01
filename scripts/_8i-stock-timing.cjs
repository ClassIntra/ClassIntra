// 在 8i 上执行：模拟 8 班学生打开证券，实测 stock_proxy 端到端耗时。
require('dotenv').config({ path: 'D:/NetWork/ClassIntra/server/.env' });
const Database = require('better-sqlite3');
const db = new Database('D:/NetWork/ClassIntra/server/database/classintra.db', { readonly: true });
const u = db.prepare("SELECT user_id FROM users WHERE length(user_id)=6 AND substr(user_id,3,2)='08' AND password_hash != '' LIMIT 1").get();
if (!u) { console.log('没有 8 班真实账号'); process.exit(0); }
console.log('测试账号: ' + u.user_id);
const me = require('D:/NetWork/ClassIntra/server/src/services/mesh-exchange');
function once(path) {
  const t = Date.now();
  return me.proxyStock('GET', path, u.user_id, null).then(function (d) {
    const keys = d && typeof d === 'object' ? Object.keys(d).join(',') : typeof d;
    console.log('  ' + path + ' OK ' + (Date.now() - t) + 'ms  keys=' + keys.slice(0, 80));
  }).catch(function (e) {
    console.log('  ' + path + ' FAIL ' + (Date.now() - t) + 'ms  ' + e.message);
  });
}
(async function () {
  for (let i = 0; i < 3; i++) {
    await once('/overview');
    await once('/market');
  }
  process.exit(0);
})();
