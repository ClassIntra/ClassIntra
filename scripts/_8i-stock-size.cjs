// 在 8i 上执行：实测 stock_proxy 各接口真实响应字节（日志会截断到 8KB，看不出真相）。
require('dotenv').config({ path: 'D:/NetWork/ClassIntra/server/.env' });
const Database = require('better-sqlite3');
const db = new Database('D:/NetWork/ClassIntra/server/database/classintra.db', { readonly: true });
const u = db.prepare("SELECT user_id FROM users WHERE length(user_id)=6 AND substr(user_id,3,2)='08' AND password_hash != '' LIMIT 1").get();
const me = require('D:/NetWork/ClassIntra/server/src/services/mesh-exchange');
function probe(path) {
  const t = Date.now();
  return me.proxyStock('GET', path, u.user_id, null).then(function (d) {
    console.log('  ' + path.padEnd(14) + String(Buffer.byteLength(JSON.stringify(d), 'utf8')).padStart(8) + ' B  ' + (Date.now() - t) + 'ms');
  }).catch(function (e) { console.log('  ' + path + ' FAIL ' + e.message.slice(0, 70)); });
}
(async function () {
  console.log('测试账号 ' + u.user_id);
  await probe('/overview');
  await probe('/market');
  await probe('/news');
  await probe('/rank');
  process.exit(0);
})();
