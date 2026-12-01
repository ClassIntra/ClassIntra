#!/usr/bin/env node
/**
 * 清除 xy_peer_base / xy_peer 里的计费专线地址（172.21.180.0/24）。
 * 用法: node _clean-peer-base.cjs D:/NetWork/ClassIntra
 */
const path = require('path');
const ROOT = process.argv[2];
if (!ROOT) { console.error('用法: node _clean-peer-base.cjs <仓库根>'); process.exit(2); }
const { createRequire } = require('module');
const req = createRequire(path.join(ROOT, 'server', 'package.json'));
const Database = req('better-sqlite3');
const db = new Database(path.join(ROOT, 'server', 'database', 'classintra.db'));
const show = (t) => {
  try { return db.prepare('SELECT server_id, base_url, latency FROM ' + t).all(); } catch (e) { return []; }
};
console.log('清理前 xy_peer_base:', JSON.stringify(show('xy_peer_base')));
const n1 = db.prepare("DELETE FROM xy_peer_base WHERE base_url LIKE '%172.21.180.%'").run().changes;
let n2 = 0;
try { n2 = db.prepare("DELETE FROM xy_peer WHERE base_url LIKE '%172.21.180.%'").run().changes; } catch (e) {}
console.log('删除 xy_peer_base:', n1, ' xy_peer:', n2);
console.log('清理后 xy_peer_base:', JSON.stringify(show('xy_peer_base')));
db.close();
