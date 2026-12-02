// 在 8i 上执行：量一次真实行情代理的响应体大小（不经日志截断）。
require('dotenv').config({ path: 'D:/NetWork/ClassIntra/server/.env' });
const Database = require('better-sqlite3');
const db = new Database('D:/NetWork/ClassIntra/server/database/classintra.db', { readonly: true });
const u = db.prepare("SELECT user_id FROM users WHERE length(user_id)=6 AND substr(user_id,3,2)='08' AND password_hash != '' LIMIT 1").get();
if (!u) { console.log('没有测试账号'); process.exit(0); }
const me = require('D:/NetWork/ClassIntra/server/src/services/mesh-exchange');
function probe(method, args) {
  const t = Date.now();
  return me.proxy(method, u.user_id, args).then(function (d) {
    const bytes = Buffer.byteLength(JSON.stringify(d), 'utf8');
    console.log('  ' + method.padEnd(12) + ' ' + String(bytes).padStart(7) + ' B  ' + (Date.now() - t) + 'ms');
  }).catch(function (e) { console.log('  ' + method + ' FAIL ' + e.message.slice(0, 80)); });
}
(async function () {
  console.log('测试账号 ' + u.user_id);
  await probe('overview', []);
  await probe('chart', ['XYC']);
  await probe('book', ['XYC']);
  await probe('option_list', []);
  process.exit(0);
})();
