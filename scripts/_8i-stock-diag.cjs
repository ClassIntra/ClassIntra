// 8i 证券加载不出来 · 一键体检（在 8i 的 server 目录下跑）
var db = require('better-sqlite3')('./database/classintra.db', { readonly: true });

console.log('=== 1. app_control.stock ===');
var a = db.prepare("SELECT app_name,enabled,updated_by,updated_at FROM app_control WHERE app_name='stock'").get();
console.log(JSON.stringify(a));

console.log('\n=== 2. app_config xueyuan-mesh ===');
db.prepare("SELECT config_key,config_value FROM app_config WHERE app_name='xueyuan-mesh'").all()
  .forEach(function (x) { console.log(x.config_key, '=', String(x.config_value).slice(0, 300)); });

console.log('\n=== 3. 最近 disable/enable 记录 ===');
db.prepare("SELECT admin_id,action,target,created_at FROM admin_logs WHERE target='stock' ORDER BY id DESC LIMIT 8")
  .all().forEach(function (r) { console.log(r.created_at, r.action, 'by', r.admin_id); });

console.log('\n=== 4. xy_peer_base ===');
db.prepare('SELECT server_id,base_url,last_ok,latency FROM xy_peer_base').all()
  .forEach(function (r) { console.log(' ', r.server_id, r.base_url, 'lat=' + r.latency, 'last=' + r.last_ok); });

console.log('\n=== 5. 近 1h mesh 错误 ===');
try {
  db.prepare("SELECT command,status,substr(error,1,90) e,count(*) n,max(created_at) t FROM xy_mesh_log WHERE created_at>? GROUP BY command,status,e ORDER BY n DESC LIMIT 10")
    .all(Date.now() - 3600000)
    .forEach(function (r) { console.log(' ', r.n, r.command, r.status, r.e || '', new Date(r.t).toLocaleTimeString()); });
} catch (e) { console.log('  ERR', e.message); }
