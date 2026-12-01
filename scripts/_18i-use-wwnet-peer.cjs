// 18i 侧：把指向 8i 的组网命令地址从 Tailscale IPv4 切到计费专线。
// 只改 xueyuan-mesh.peers（证券/银行命令通道），不碰媒体 PEER_MEDIA_BASES。
const fs = require('fs');
const Database = require('better-sqlite3');

const DB = 'D:/NetWork/Integration/ClassIntra/server/database/classintra.db';
const APPLY = process.argv.indexOf('--apply') !== -1;
const NEXT = JSON.stringify([{ class: '08', base: 'http://172.21.180.11:9001' }]);

if (!APPLY) {
  const db = new Database(DB, { readonly: true });
  const cur = db.prepare("SELECT config_value FROM app_config WHERE app_name='xueyuan-mesh' AND config_key='peers'").get();
  console.log('PLAN ' + (cur ? cur.config_value : '(absent)') + ' -> ' + NEXT);
  process.exit(0);
}

const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
fs.copyFileSync(DB, DB + '.bak-mesh-' + stamp);
const db = new Database(DB);
const info = db.prepare("UPDATE app_config SET config_value=?, updated_at=? WHERE app_name='xueyuan-mesh' AND config_key='peers'").run(NEXT, Date.now());
console.log('updated rows=' + info.changes);
db.close();
