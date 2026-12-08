// 8i: 把 xueyuan-mesh.peers 切到云端 STCP 隧道（127.0.0.1:17001）
// 云通道免费且 52-59ms，比 IPv6(4.2s) 快 70 倍、比欠费专线(不通)稳。
// 用法：node node_modules/_ci-pc.cjs [--apply]
var APPLY = process.argv.indexOf('--apply') !== -1;
var db = require('better-sqlite3')('./database/classintra.db');

var KEY = 'peers', APP = 'xueyuan-mesh';
var NEW = 'http://127.0.0.1:17001';

var row = db.prepare('SELECT config_value FROM app_config WHERE app_name=? AND config_key=?').get(APP, KEY);
if (!row) { console.log('没有 peers 配置'); process.exit(1); }
var cur = String(row.config_value);
console.log('当前:', cur);
if (cur.indexOf(NEW) !== -1) { console.log('已经是云通道，无需修改'); process.exit(0); }

var next = JSON.stringify([{ class: '18', base: NEW }]);
console.log('改为:', next);
if (!APPLY) { console.log('[预演] 加 --apply 执行'); process.exit(0); }

db.prepare('UPDATE app_config SET config_value=? WHERE app_name=? AND config_key=?').run(next, APP, KEY);
console.log('已写入:', db.prepare('SELECT config_value FROM app_config WHERE app_name=? AND config_key=?').get(APP, KEY).config_value);