// 在 8i 上执行：只读诊断组网/证券链路配置。
// 用法（8i）：NODE_PATH 已由调用方保证；脚本放在根 node_modules 下以解析依赖。
const fs = require('fs');
const Database = require('better-sqlite3');

const ROOT = 'D:/NetWork/ClassIntra';
const db = new Database(ROOT + '/server/database/classintra.db', { readonly: true });

try {
  const rows = db.prepare("SELECT app_name,config_key,config_value FROM app_config WHERE app_name='xueyuan-mesh'").all();
  rows.forEach(function (r) { console.log('[cfg] ' + r.config_key + ' = ' + r.config_value); });
} catch (e) { console.log('[cfg] ERR ' + e.message); }

try {
  const rows = db.prepare('SELECT server_id,base_url,last_ok,latency FROM xy_peer_base').all();
  console.log('[peer_base] n=' + rows.length);
  rows.slice(0, 12).forEach(function (r) {
    console.log('  ' + r.server_id + ' ' + r.base_url + ' ok=' + r.last_ok + ' lat=' + r.latency);
  });
} catch (e) { console.log('[peer_base] ' + e.message); }

try {
  const r = db.prepare("SELECT count(*) n, sum(CASE WHEN status='ok' THEN 1 ELSE 0 END) ok FROM xy_mesh_log WHERE created_at > ?").get(Date.now() - 3600000);
  console.log('[mesh_log 1h] total=' + r.n + ' ok=' + r.ok);
  const bad = db.prepare("SELECT command,status,error,count(*) n FROM xy_mesh_log WHERE created_at > ? AND status<>'ok' GROUP BY command,status,error ORDER BY n DESC LIMIT 5").all(Date.now() - 86400000);
  bad.forEach(function (b) { console.log('  [bad] ' + b.command + ' ' + b.status + ' x' + b.n + ' :: ' + String(b.error || '').slice(0, 90)); });
} catch (e) { console.log('[mesh_log] ' + e.message); }

try {
  const env = fs.readFileSync(ROOT + '/server/.env', 'utf8');
  ['WALLET_PEERS', 'PEER_MEDIA_BASES', 'RELAY_AUTH_SERVERS', 'RELAY_SERVERS', 'WALLET_BASE'].forEach(function (k) {
    const m = env.match(new RegExp('^' + k + '=(.*)$', 'm'));
    console.log('[env] ' + k + ' = ' + (m ? m[1].trim() : '(absent)'));
  });
} catch (e) { console.log('[env] ERR ' + e.message); }
