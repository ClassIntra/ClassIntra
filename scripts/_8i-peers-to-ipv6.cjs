// 8i: 把 xueyuan-mesh.peers 从断掉的专线切到 Tailscale IPv6
// 用法：node node_modules/_ci-p6.cjs [--apply]
var APPLY = process.argv.indexOf('--apply') !== -1;
var db = require('better-sqlite3')('./database/classintra.db');

var KEY = 'peers';
var APP = 'xueyuan-mesh';
var OLD = 'http://172.21.180.10:9001';
var NEW = 'http://[fd7a:115c:a1e0::9901:edbe]:9001';

var row = db.prepare('SELECT config_value FROM app_config WHERE app_name=? AND config_key=?').get(APP, KEY);
if (!row) { console.log('没有 peers 配置'); process.exit(1); }
var cur = String(row.config_value);
console.log('当前:', cur);

if (cur.indexOf(OLD) === -1) {
  console.log('当前已不含专线地址，无需修改');
  process.exit(0);
}
var next = cur.split(OLD).join(NEW);
console.log('改为:', next);

if (!APPLY) { console.log('[预演] 加 --apply 执行'); process.exit(0); }

db.prepare('UPDATE app_config SET config_value=? WHERE app_name=? AND config_key=?').run(next, APP, KEY);
// 同时把 xy_peer_base 里那条从未成功的专线行标成不可用（把 last_ok 置 0 已经是了，
// 这里只确认它不会因 latency=27 被择优选中：peers.js 已对专线显式过滤）。
console.log('已写入');
console.log('复核:', db.prepare('SELECT config_value FROM app_config WHERE app_name=? AND config_key=?').get(APP, KEY).config_value);