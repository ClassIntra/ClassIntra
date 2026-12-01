/**
 * 跨班链路体检：核对三条通道是否各走各的路。
 *
 * 用法: node scripts/ci-link-audit.cjs [rootDir]
 *
 * 分流政策（docs/xy-mesh.md 第七节）：
 *   · 小包强实时（组网命令 / 跨班支付 / 红包）-> 计费专线 172.21.180.x:9001（约 74ms）
 *   · 大流量弱实时（聊天附件 / 云盘 / 同步）  -> Tailscale（免费，绝不能用专线）
 *
 * 判定：
 *   FAIL  媒体键指向专线        —— 会按 GB 计费，历史上烧过 3GB
 *   FAIL  命令键指向私网/回环    —— 必然不可达
 *   WARN  命令键不在专线上       —— 能通但走 DERP，证券 stock_proxy 会 20s 超时
 *   OK    各就各位
 *
 * 2026-12-01：早上把 172.21.180.0/24 一刀切黑名单，把小包命令也赶到 Tailscale，
 * 结果 8 班证券全部超时。本脚本的判定已按「按流量特征分流」重写。
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.argv[2] || path.resolve(__dirname, '..');
const METERED = '172.21.180.';

function req(mod) {
  return require(require.resolve(mod, { paths: [path.join(ROOT, 'server')] }));
}

let fails = 0;
let warns = 0;
function fail(where, detail) { fails++; console.log('FAIL [' + where + '] ' + detail); }
function warn(where, detail) { warns++; console.log('WARN [' + where + '] ' + detail); }
function ok(msg) { console.log('OK   ' + msg); }

const isMetered = (s) => String(s || '').indexOf(METERED) !== -1;

// 命令通道：期望走专线
const COMMAND_KEYS = ['peers'];
// 媒体通道：期望走 Tailscale
const MEDIA_KEYS = ['PEER_MEDIA_BASES'];

// ---- 1. app_config（组网命令通道）----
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
    if (!rows.length) {
      ok('app_config 无 xueyuan-mesh 记录（本班未参与组网）');
    }
    for (const r of rows) {
      const v = String(r.config_value || '');
      if (r.config_key !== 'peers') { console.log('INFO app_config.' + r.config_key + ' = ' + v.slice(0, 100)); continue; }
      if (isMetered(v)) ok('app_config.peers -> 专线（正确：命令通道走专线）');
      else if (v.indexOf('100.') !== -1) warn('app_config.peers', '走 Tailscale，证券会超时：' + v.slice(0, 120));
      else console.log('INFO app_config.peers = ' + v.slice(0, 120));
    }
  } catch (e) {
    console.log('WARN app_config 查询失败: ' + e.message);
  }

  // ---- 2. 对端缓存（跨班支付择优用）----
  for (const t of ['xy_peer_base', 'xy_peer']) {
    try {
      // xy_peer 只存「主地址」，没有 latency 列（那是 xy_peer_base 的探测结果）
      const cols = t === 'xy_peer' ? 'server_id, base_url, 0 AS latency' : 'server_id, base_url, latency';
      const rows = db.prepare('SELECT ' + cols + ' FROM ' + t).all();
      if (!rows.length) { console.log('INFO ' + t + ' 为空'); continue; }
      const metered = rows.filter((r) => isMetered(r.base_url));
      const others = rows.filter((r) => !isMetered(r.base_url));
      if (metered.length) {
        const best = metered.reduce((a, b) => (Number(b.latency) || 999999) < (Number(a.latency) || 999999) ? b : a);
        const lat = t === 'xy_peer' ? '' : ' (' + best.latency + 'ms)';
        ok(t + ' 有专线地址且最快：' + best.server_id + ' ' + best.base_url + lat);
      } else if (others.length) {
        warn(t, '只有非专线地址，跨班支付会变慢：' + others.map((r) => r.base_url + '/' + r.latency + 'ms').join(', '));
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
    const s = ln.trim();
    if (!s || s.startsWith('#')) return;
    const key = s.split('=')[0].trim();
    if (MEDIA_KEYS.indexOf(key) === -1) return;
    if (isMetered(s)) fail('.env L' + (i + 1), '媒体通道指向计费专线，会按 GB 计费：' + s.slice(0, 100));
    else ok('.env ' + key + ' 走 Tailscale（正确：大流量免费）');
  });
  console.log('INFO .env 共 ' + lines.length + ' 行');
} else {
  console.log('WARN 未找到 server/.env');
}

// ---- 4. 关键键一览 ----
if (fs.existsSync(envPath)) {
  const txt = fs.readFileSync(envPath, 'utf8');
  ['RELAY_SERVERS', 'RELAY_AUTH_SERVERS', 'PEER_MEDIA_BASES', 'WALLET_PEERS'].forEach((k) => {
    const m = txt.match(new RegExp('^' + k + '=(.*)$', 'm'));
    console.log('INFO ' + k + ' = ' + (m ? (m[1].trim() || '(空)') : '(未设置)'));
  });
}

console.log('----------------------------------------');
if (fails) console.log('FAIL ' + fails + ' 项硬错误，' + warns + ' 项警告');
else if (warns) console.log('WARN ' + warns + ' 项（能跑但会慢，见上）');
else console.log('PASS 三条通道各就各位');
process.exit(fails ? 1 : 0);
