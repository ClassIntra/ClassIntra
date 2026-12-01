/**
 * 把 8i 指向 18i 的所有跨班地址从 IPv4 换成 IPv6。
 *
 * 背景（2026-12-01）：8i -> 18i 的 Tailscale IPv4(100.99.237.111) 彻底不通
 * （curl 21s/15s 超时，公网正常，18i -> 8i 的 IPv4 反而 292ms 正常）。
 * 18i 的 netmap 里 8i 的 IPv4/IPv6 都在，8i 侧重启 Tailscale 两次无效，
 * 判定为 8i 出向 peer 状态异常，短期内只能走 IPv6 兜底。
 * IPv6 可用（HTTP 200）但延迟约 4.3s，属于降级方案。
 *
 * 用法: node scripts/ci-8i-switch-ipv6.cjs <repoRoot> <ipv6addr> [--apply]
 * 默认 dry-run，只打印将要做的修改。
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2];
const IPV6 = process.argv[3];
const APPLY = process.argv.indexOf('--apply') !== -1;

if (!ROOT || !IPV6) {
  console.error('用法: node ci-8i-switch-ipv6.cjs <repoRoot> <ipv6addr> [--apply]');
  process.exit(2);
}

const bracket = '[' + IPV6 + ']';
const baseHttp = 'http://' + bracket + ':9001';
const baseWs = 'ws://' + bracket + ':9001/relay';

let changes = 0;
function plan(msg) { changes++; console.log((APPLY ? 'CHANGE ' : 'PLAN   ') + msg); }

// ---- 1. .env ----
const envPath = path.join(ROOT, 'server', '.env');
if (fs.existsSync(envPath)) {
  let s = fs.readFileSync(envPath, 'utf8');
  const bom = s.charCodeAt(0) === 0xFEFF;
  if (bom) s = s.slice(1);
  const rules = [
    [/^PEER_MEDIA_BASES=.*$/m, 'PEER_MEDIA_BASES=' + baseHttp],
    [/^WALLET_PEERS=.*$/m, 'WALLET_PEERS=18i=' + baseHttp + ',8i=http://100.115.93.90:9001'],
    [/^RELAY_AUTH_SERVERS=.*$/m, 'RELAY_AUTH_SERVERS=' + baseWs]
  ];
  rules.forEach(([re, val]) => {
    if (!re.test(s)) { console.log('SKIP   (键不存在) ' + val.split('=')[0]); return; }
    const next = s.replace(re, val);
    if (next !== s) { s = next; plan('.env -> ' + val); }
    else console.log('SAME   .env ' + val.split('=')[0]);
  });
  if (APPLY) fs.writeFileSync(envPath, s, { encoding: 'utf8' });
} else {
  console.log('WARN 未找到 server/.env');
}

// ---- 2. app_config.peers + 清 xy_peer_base ----
try {
  const { createRequire } = require('module');
  const req = createRequire(path.join(ROOT, 'server', 'package.json'));
  const Database = req('better-sqlite3');
  const dbPath = path.join(ROOT, 'server', 'database', 'classintra.db');
  const db = new Database(dbPath, APPLY ? {} : { readonly: true });

  const wantPeers = JSON.stringify([{ class: '18', base: baseHttp }]);
  const row = db.prepare("SELECT config_value FROM app_config WHERE app_name='xueyuan-mesh' AND config_key='peers'").get();
  console.log('当前 peers: ' + (row ? row.config_value : '(无)'));
  if (!row || row.config_value !== wantPeers) {
    plan('app_config.peers -> ' + wantPeers);
    if (APPLY) {
      db.prepare("UPDATE app_config SET config_value=?, updated_at=? WHERE app_name='xueyuan-mesh' AND config_key='peers'")
        .run(wantPeers, Date.now());
    }
  } else {
    console.log('SAME   app_config.peers');
  }

  const bases = db.prepare('SELECT server_id, base_url FROM xy_peer_base').all();
  console.log('当前 xy_peer_base: ' + JSON.stringify(bases));
  // 删掉所有指向 18i 但又不是新 IPv6 地址的旧记录：
  // 100.99.237.111（IPv4 已不通）、192-168-40-90.nip.io（18i 局域网地址，跨校区不可达）
  const stale = bases.filter(r => r.server_id === '18i' && r.base_url.indexOf('[' + IPV6 + ']') === -1);
  if (stale.length) {
    plan('删除 xy_peer_base 里指向 18i 的旧地址 ' + stale.length + ' 行: ' + stale.map(r => r.base_url).join(', '));
    if (APPLY) {
      stale.forEach(r => db.prepare('DELETE FROM xy_peer_base WHERE server_id=? AND base_url=?').run(r.server_id, r.base_url));
    }
  } else {
    console.log('SAME   xy_peer_base 无 18i 旧地址残留');
  }

  // 补一条 IPv6 记录作为后备（app_config.peers 是主源，缓存清空后需要种子）
  const has6 = bases.some(r => r.server_id === '18i' && r.base_url === baseHttp);
  if (!has6) {
    plan('xy_peer_base 补种 18i -> ' + baseHttp);
    if (APPLY) {
      try {
        db.prepare('INSERT OR IGNORE INTO xy_peer_base (server_id, base_url, last_ok, latency, source) VALUES (?,?,0,0,?)')
          .run('18i', baseHttp, 'manual');
      } catch (e) { console.log('WARN 补种失败: ' + e.message); }
    }
  }

  if (!APPLY) db.close();
  else db.close();
} catch (e) {
  console.error('数据库操作失败: ' + e.message);
}

// ---- 3. 展示最终 .env 关键行 ----
if (APPLY && fs.existsSync(envPath)) {
  const s = fs.readFileSync(envPath, 'utf8');
  ['PEER_MEDIA_BASES', 'WALLET_PEERS', 'RELAY_AUTH_SERVERS', 'RELAY_SERVERS'].forEach(k => {
    const m = s.match(new RegExp('^' + k + '=(.*)$', 'm'));
    console.log('FINAL  ' + k + ' = ' + (m ? m[1] : '(未设置)'));
  });
}

console.log('----------------------------------------');
console.log((APPLY ? '已应用 ' : '计划 ') + changes + ' 处修改' + (APPLY ? '' : '（加 --apply 生效）'));
