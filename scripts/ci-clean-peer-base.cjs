#!/usr/bin/env node
/**
 * 清除 xy_peer_base / xy_peer 里的「不可用对端地址」：
 *   - 计费专线 172.21.180.0/24（WideWired 按 GB 收费）
 *   - RFC1918 局域网地址（跨校区必然不可达，且可能误连到本网段其他机器）
 *     含 nip.io / xip.io 这类「IP 写进域名」的形式
 *
 * 用法: node scripts/ci-clean-peer-base.cjs <仓库根>
 */
const path = require('path');

const ROOT = process.argv[2];
if (!ROOT) { console.error('用法: node ci-clean-peer-base.cjs <仓库根>'); process.exit(2); }

const { createRequire } = require('module');
const req = createRequire(path.join(ROOT, 'server', 'package.json'));
const Database = req('better-sqlite3');
const db = new Database(path.join(ROOT, 'server', 'database', 'classintra.db'));

function hostOf(base) {
  try { return new URL(String(base || '')).hostname; } catch (e) { return ''; }
}

// 与 server/src/services/peers.js 的 isPrivateBase 保持同一套判定
function isPrivateBase(base) {
  const host = hostOf(base);
  if (!host) return false;
  let ip = '';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    ip = host;
  } else {
    const m = host.match(/^(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})\.(nip|xip)\.io$/i);
    if (m) ip = m[1] + '.' + m[2] + '.' + m[3] + '.' + m[4];
  }
  if (!ip) return false;
  const p = ip.split('.').map(x => parseInt(x, 10));
  if (p.some(x => isNaN(x) || x < 0 || x > 255)) return false;
  if (p[0] === 10) return true;
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
  if (p[0] === 192 && p[1] === 168) return true;
  if (p[0] === 127) return true;
  if (p[0] === 169 && p[1] === 254) return true;
  return false;
}

function isBad(base) {
  const b = String(base || '');
  if (b.indexOf('172.21.180.') !== -1) return true;
  return isPrivateBase(b);
}

const show = t => {
  try { return db.prepare('SELECT server_id, base_url, latency, source FROM ' + t).all(); } catch (e) { return []; }
};

let total = 0;
for (const t of ['xy_peer_base', 'xy_peer']) {
  const rows = show(t);
  console.log('--- ' + t + ' 清理前 (' + rows.length + ') ---');
  rows.forEach(r => console.log('   ' + r.server_id + ' -> ' + r.base_url + (isBad(r.base_url) ? '   [将删除]' : '')));
  let n = 0;
  rows.forEach(r => {
    if (!isBad(r.base_url)) return;
    try { n += db.prepare('DELETE FROM ' + t + ' WHERE server_id = ? AND base_url = ?').run(r.server_id, r.base_url).changes; } catch (e) {}
  });
  total += n;
  console.log('   删除 ' + n + ' 行');
}

console.log('----------------------------------------');
console.log('合计删除 ' + total + ' 行');
console.log('清理后 xy_peer_base:', JSON.stringify(show('xy_peer_base')));
db.close();
