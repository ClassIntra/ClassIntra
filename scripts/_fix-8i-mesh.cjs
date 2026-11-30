// 在 8i 上修正组网配置：主班地址从过时内网 IP 改为可达的组网 IP
const fs = require('fs');
const Database = require('better-sqlite3');
const db = new Database('./database/classintra.db');

const peers = JSON.stringify([{ class: '18', base: 'http://100.99.237.111:9001' }]);
const r = db.prepare("update app_config set config_value=? where app_name='xueyuan-mesh' and config_key='peers'").run(peers);
console.log('MESH_PEERS_UPDATED=' + r.changes);

// relay 连接地址也在 .env，改完下次重启生效
const envPath = './.env';
try {
  let env = fs.readFileSync(envPath, 'utf8');
  const before = env;
  env = env.replace(/RELAY_SERVERS=ws:\/\/172\.21\.180\.10:10011\/relay/,
    'RELAY_SERVERS=ws://100.99.237.111:10011/relay');
  if (env !== before) { fs.writeFileSync(envPath, env); console.log('RELAY_SERVERS_UPDATED=1'); }
  else console.log('RELAY_SERVERS_UNCHANGED');
} catch (e) { console.log('ENV_ERR=' + e.message); }
