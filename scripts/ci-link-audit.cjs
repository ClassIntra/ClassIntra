/**
 * 跨班链路体检：一次性列出本机所有可能指向计费专线（172.21.180.0/24）的配置。
 *
 * 用法: node scripts/ci-link-audit.cjs [rootDir]
 *
 * 检查项：
 *   1. app_config.xueyuan-mesh.*  （peers / master_bank）
 *   2. xy_peer_base / xy_peer     （自动学习的对端缓存，择优时会挑最快的）
 *   3. server/.env 非注释行        （relay / 媒体 / 钱包）
 *   4. 是否存在 172.21.180.x 的 Established 连接（由 netstat 侧看，不在本脚本）
 *
 * 输出每一条 HIT，最后给 PASS / FAIL。
 * 2026-12-01：仅改 .env 不够，xy_peer_base 缓存和 app_config.peers 才是活口。
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const METERED = '172.21.180.';

function req(mod) {
  return require(require.resolve(mod, { paths: [path.join(ROOT, 'server')] }));
}

let hits = 0;
function hit(where, detail) {
  hits++;
  console.log('HIT  [' + where + '] ' + detail);
}
function ok(msg) {
  console.log('OK   ' + msg);
}

// ---- 1. app_config ----
let db = null;
try {
  const D = req('better-sqlite3');
  db = new D(path.join(ROOT, 'server', 'database', 'classintra.db'), { readonly: true });
} catch (e) {
  console.log('WARN 打不开数据库: ' + e.message);
}

if (db) {
  try {
    const rows = db.prepare("SELECT config_key, config_value FROM app_config WHERE app_name='xueyuan-mesh'").all();
    if (!rows.length) ok('app_config 无 xueyuan-mesh 记录');
    for (const r of rows) {
      const v = String(r.config_value || '');
      if (v.indexOf(METERED) !== -1) hit('app_config.' + r.config_key, v.slice(0, 160));
      else console.log('OK   app_config.' + r.config_key + ' = ' + v.slice(0, 120));
    }
  } catch (e) {
    console.log('WARN app_config 查询失败: ' + e.message);
  }

  // ---- 2. 对端缓存 ----
  for (const t of ['xy_peer_base', 'xy_peer']) {
    try {
      const rows = db.prepare('SELECT server_id, base_url, latency FROM ' + t).all();
      if (!rows.length) { ok(t + ' 为空'); continue; }
      for (const r of rows) {
        if (String(r.base_url).indexOf(METERED) !== -1) hit(t, r.server_id + ' -> ' + r.base_url + ' (' + r.latency + 'ms)');
        else console.log('OK   ' + t + ' ' + r.server_id + ' -> ' + r.base_url + ' (' + r.latency + 'ms)');
      }
    } catch (e) {
      console.log('WARN ' + t + ' 查询失败: ' + e.message);
    }
  }
  db.close();
}

// ---- 3. .env ----
const envPath = path.join(ROOT, 'server', '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (!ln.trim() || ln.trim().startsWith('#')) return;
    if (ln.indexOf(METERED) !== -1) hit('.env L' + (i + 1), ln.trim().slice(0, 120));
  });
  console.log('OK   .env 扫描完毕（' + lines.length + ' 行）');
} else {
  console.log('WARN 未找到 server/.env');
}

// ---- 4. 关键键存在性 ----
if (fs.existsSync(envPath)) {
  const txt = fs.readFileSync(envPath, 'utf8');
  ['RELAY_SERVERS', 'RELAY_AUTH_SERVERS', 'PEER_MEDIA_BASES', 'WALLET_PEERS'].forEach(k => {
    const m = txt.match(new RegExp('^' + k + '=(.*)$', 'm'));
    if (m) console.log('INFO ' + k + ' = ' + (m[1].trim() || '(空)'));
    else console.log('INFO ' + k + ' = (未设置)');
  });
}

console.log('----------------------------------------');
console.log(hits === 0 ? 'PASS 未发现指向计费专线的配置' : 'FAIL 发现 ' + hits + ' 处指向计费专线');
process.exit(hits === 0 ? 0 : 1);
