// 在 8i 上检查兼容模式视频开关与组网配置（只读）
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const vp = path.join('..', 'server', 'database', 'web-proxy-video.json');
try {
  console.log('VIDEO_CONFIG=' + fs.readFileSync(vp, 'utf8'));
} catch (e) { console.log('VIDEO_CONFIG_ERR=' + e.message); }

try {
  const db = new Database('./database/classintra.db', { readonly: true });
  db.prepare("select config_key,config_value from app_config where app_name='xueyuan-mesh'")
    .all().forEach(function (r) { console.log('MESH_' + r.config_key + '=' + r.config_value); });
} catch (e) { console.log('MESH_ERR=' + e.message); }
