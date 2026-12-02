// 在 8i 上执行：测「只读行情走 Tailscale IPv6」是否能在前端 10s 超时内返回。
require('dotenv').config({ path: 'D:/NetWork/ClassIntra/server/.env' });
require('D:/NetWork/ClassIntra/server/src/config');
const mesh = require('D:/NetWork/ClassIntra/server/src/services/xy-mesh');
const Database = require('better-sqlite3');
const db = new Database('D:/NetWork/ClassIntra/server/database/classintra.db', { readonly: true });
const u = db.prepare("SELECT user_id FROM users WHERE length(user_id)=6 AND substr(user_id,3,2)='08' AND password_hash != '' LIMIT 1").get();
const base = String(process.env.PEER_MEDIA_BASES || '').split(',')[0].trim().replace(/\/+$/, '');
console.log('Tailscale 媒体地址:', base);
const peer = { base: base, class: '18' };
function probe(method, args) {
  const t = Date.now();
  return mesh.sendCommand(peer, 'exchange_call', {
    method: method, user_id: u.user_id, net_name: '', args: args || []
  }).then(function (d) {
    console.log('  ' + method + ' OK ' + (Date.now() - t) + 'ms  ' +
      Buffer.byteLength(JSON.stringify(d), 'utf8') + 'B');
  }).catch(function (e) { console.log('  ' + method + ' FAIL ' + (Date.now() - t) + 'ms  ' + e.message.slice(0, 90)); });
}
(async function () {
  for (let i = 0; i < 3; i++) await probe('overview', []);
  process.exit(0);
})();
