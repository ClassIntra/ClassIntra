#!/usr/bin/env node
/**
 * 把某个部署实例的「计费专线地址」全部换成 Tailscale 地址（幂等）。
 *
 * 用法：node _patch-wwnet-to-tailscale.cjs <仓库根> <本机TailscaleIP> <对端TailscaleIP>
 *   18i：node _patch-wwnet-to-tailscale.cjs D:/NetWork/Integration/ClassIntra 100.99.237.111 100.115.93.90
 *   8i ：node _patch-wwnet-to-tailscale.cjs D:/NetWork/ClassIntra 100.115.93.90 100.99.237.111
 *
 * 只改 .env 的非注释行 + app_config.xueyuan-mesh.peers，注释原样保留。
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2];
const SELF_TS = process.argv[3];
const PEER_TS = process.argv[4];
if (!ROOT || !SELF_TS || !PEER_TS) {
  console.error('用法: node _patch-wwnet-to-tailscale.cjs <仓库根> <本机TS-IP> <对端TS-IP>');
  process.exit(2);
}

const WW_18 = '172.21.180.10';
const WW_8 = '172.21.180.11';
const TS_18 = '100.99.237.111';
const TS_8 = '100.115.93.90';

// ---------- 1. .env ----------
const envPath = path.join(ROOT, 'server', '.env');
let raw = fs.readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
const before = raw.split(/\r?\n/);
let changed = 0;
const after = before.map((line) => {
  if (/^\s*#/.test(line) || !line.trim()) return line; // 注释/空行不动
  if (line.indexOf(WW_18) === -1 && line.indexOf(WW_8) === -1) return line;
  const next = line.split(WW_18).join(TS_18).split(WW_8).join(TS_8);
  if (next !== line) {
    changed++;
    console.log('  [env] ' + line.split('=')[0] + ' → ' + next.slice(0, 110));
  }
  return next;
});
// ---------- 1b. 去重（替换后可能产生重复地址）----------
const deduped = after.map((line) => {
  const m = /^(PEER_MEDIA_BASES|WALLET_PEERS|RELAY_SERVERS|RELAY_AUTH_SERVERS)=(.*)$/.exec(line);
  if (!m) return line;
  const key = m[1];
  if (key === 'WALLET_PEERS') {
    // 形如 18i=a;b,8i=c
    const next = m[2]
      .split(',')
      .map((seg) => {
        const i = seg.indexOf('=');
        if (i === -1) return seg;
        const id = seg.slice(0, i);
        const seen = [];
        seg
          .slice(i + 1)
          .split(';')
          .forEach((u) => {
            if (u && seen.indexOf(u) === -1) seen.push(u);
          });
        return id + '=' + seen.join(';');
      })
      .join(',');
    if (next !== m[2]) {
      changed++;
      console.log('  [dedupe] ' + key + ' → ' + next);
      return key + '=' + next;
    }
    return line;
  }
  const seen = [];
  m[2].split(',').forEach((u) => {
    if (u && seen.indexOf(u) === -1) seen.push(u);
  });
  const next = seen.join(',');
  if (next !== m[2]) {
    changed++;
    console.log('  [dedupe] ' + key + ' → ' + next);
    return key + '=' + next;
  }
  return line;
});

if (changed) {
  fs.writeFileSync(envPath, deduped.join('\n'), { encoding: 'utf8' });
  console.log('  .env 改动行数: ' + changed);
} else {
  console.log('  .env 无需改动');
}

// ---------- 2. app_config.xueyuan-mesh.peers ----------
const { createRequire } = require('module');
const req = createRequire(path.join(ROOT, 'server', 'package.json'));
const Database = req('better-sqlite3');
const dbPath = path.join(ROOT, 'server', 'database', 'classintra.db');
const db = new Database(dbPath);
const row = db
  .prepare("SELECT config_value FROM app_config WHERE app_name='xueyuan-mesh' AND config_key='peers'")
  .get();
if (!row) {
  console.log('  app_config 无 xueyuan-mesh.peers，跳过');
} else if (row.config_value.indexOf('172.21.180') === -1) {
  console.log('  peers 已是 Tailscale: ' + row.config_value);
} else {
  const nv = row.config_value.split(WW_18).join(TS_18).split(WW_8).join(TS_8);
  db.prepare(
    "UPDATE app_config SET config_value=?, updated_at=? WHERE app_name='xueyuan-mesh' AND config_key='peers'"
  ).run(nv, Date.now());
  console.log('  peers: ' + row.config_value + ' → ' + nv);
}
db.close();
console.log('完成。重启后用 netstat 验证 172.21.180.* 不再出现 Established。');
