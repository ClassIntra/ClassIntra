// 在 8i 上执行：把组网命令通道（含证券 stock_proxy）从 Tailscale IPv6
// 切到 WideWired 计费专线 172.21.180.10:9001。
//
// 依据（2026-12-01 实测）：
//   · 专线 74-96ms、0% 丢包
//   · Tailscale IPv6 走 DERP 洛杉矶，1.5-14s 抖动，8i→18i 请求 20s 超时
//   · 组网命令流量实测 1.3MB/h（含 470 次 stock_proxy），30 天 < 1GB
//
// 只改组网命令通道；媒体/云盘仍走 PEER_MEDIA_BASES（Tailscale），不吃计费流量。
const fs = require('fs');
const Database = require('better-sqlite3');

const ROOT = 'D:/NetWork/ClassIntra';
const APPLY = process.argv.indexOf('--apply') !== -1;
const MASTER_BASE = 'http://172.21.180.10:9001';
const NEXT = JSON.stringify([{ class: '18', base: MASTER_BASE }]);

const dbPath = ROOT + '/server/database/classintra.db';

if (!APPLY) {
  const db = new Database(dbPath, { readonly: true });
  const cur = db.prepare("SELECT config_value FROM app_config WHERE app_name='xueyuan-mesh' AND config_key='peers'").get();
  console.log('PLAN peers: ' + (cur ? cur.config_value : '(absent)') + '  ->  ' + NEXT);
  console.log('PLAN 不改媒体通道 PEER_MEDIA_BASES');
  process.exit(0);
}

const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const backup = dbPath + '.bak-mesh-' + stamp;
fs.copyFileSync(dbPath, backup);
console.log('备份: ' + backup);

const db = new Database(dbPath);
const info = db.prepare("UPDATE app_config SET config_value=?, updated_at=? WHERE app_name='xueyuan-mesh' AND config_key='peers'")
  .run(NEXT, Date.now());
if (info.changes === 0) {
  db.prepare('INSERT INTO app_config (app_name, config_key, config_value, updated_at) VALUES (?,?,?,?)')
    .run('xueyuan-mesh', 'peers', NEXT, Date.now());
  console.log('已插入 peers');
} else {
  console.log('已更新 peers (rows=' + info.changes + ')');
}
db.close();

const check = new Database(dbPath, { readonly: true });
console.log('现在: ' + check.prepare("SELECT config_value FROM app_config WHERE app_name='xueyuan-mesh' AND config_key='peers'").get().config_value);
