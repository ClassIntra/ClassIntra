// 班级（实例）登记表
// ============================================================
// 跨班支付/跨班红包都要回答一个问题：**这个收款码 / 红包码属于哪个班？**
//
// users 表里有跨班镜像用户，光看学号判断不了；收款码 token 也只落在签发它的班上。
// 所以维护一张 server_id → HTTP base 的登记表：
//
//   1) 种子：env WALLET_PEERS="18i=http://<对端地址>:9001,8i=http://<本班地址>:9001"
//      （两个班都配，重启即生效；不配也能在第一次往来后自动学会）
//   2) 学习：任何一次跨班请求都会带上 from_server/from_base，
//      回执里也会带自己的 server_id —— 收到就 upsert。
//
// 只做「记住谁在哪」这一件事，不参与签名与鉴权（那些在 cross-pay 里）。

var db = require('../utils/db');
var config = require('../config');

var ready = false;
// 自己的对外基址：优先 env WALLET_BASE；否则从任意一次带 Origin 的请求里学会
var localBaseCache = '';

// ---- 计费专线（172.21.180.0/24）的选路政策 ----
// WideWired 按 GB 计费，所以**分流按流量特征，不按网段一刀切**：
//
//   · 小包 + 强实时（组网命令 stock_proxy / bank_state、跨班支付、红包）
//     → **专线**。实测 74-96ms、0% 丢包；全套 mesh 命令合计 1.3MB/h，
//       30 天 < 1GB ≈ ¥0.7，预算内完全放得下。
//   · 大流量 + 弱实时（聊天附件、云盘媒体、Syncthing 同步）
//     → **Tailscale**，走 PEER_MEDIA_BASES，不经这张表，一分钱不花。
//
// 血泪教训（2026-12-01）：11-30 学生刷视频烧掉 3GB，当时的处置是把整个
// 172.21.180.0/24 列为硬黑名单。结果把**小包命令**也一起赶到 Tailscale，
// 而 Tailscale 当时无直连、走 DERP 洛杉矶、抖动到 20 秒超时 ——
// 8 班证券 stock_proxy 全线超时，学生端「加载不出来」。当天改回专线后
// 实测 /overview 66-233ms、/market 243-698ms。
// 结论：禁的应该是**大流量**，不是**这条链路**。
//
// 应急开关：WWNET_DENY=1 时恢复全禁（例如账单异常暴涨要立刻止血）。
var WWNET_DENY = String(process.env.WWNET_DENY || '') === '1';
var WWNET_PREFIX = '172.21.180.';

function isWwnetBase(base) {
  var b = String(base || '');
  if (b.indexOf(WWNET_PREFIX) !== -1) return true;
  try { return /^172\.21\.180\.\d+$/.test(new URL(b).hostname); } catch (e) { return false; }
}

// ---- 局域网私网地址黑名单（2026-12-01）----
// 18i 与 8i 分处两个校区，对端上报的 RFC1918 地址（如 192.168.40.17）在本端
// 必然不可达；更糟的是本端也可能在 192.168.40.0/24 网段里，直连会打到
// 「隔壁那台不相干的机器」上。跨班包 packet-in 会把发送方自报地址学进来，
// 所以这里直接拒掉私网地址，只保留 Tailscale(100.64/10) 与公网地址。
// nip.io / xip.io 这类「把 IP 写进域名」的形式也一并识别。
function isPrivateBase(base) {
  var host = '';
  try { host = new URL(String(base || '')).hostname; } catch (e) { return false; }
  var ip = '';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    ip = host;
  } else {
    // 192-168-40-17.nip.io -> 192.168.40.17
    var m = host.match(/^(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})\.(nip|xip)\.io$/i);
    if (m) ip = m[1] + '.' + m[2] + '.' + m[3] + '.' + m[4];
  }
  if (!ip) return false;
  var p = ip.split('.').map(function (x) { return parseInt(x, 10); });
  if (p.some(function (x) { return isNaN(x) || x < 0 || x > 255; })) return false;
  if (p[0] === 10) return true;                                  // 10.0.0.0/8
  if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;     // 172.16.0.0/12
  if (p[0] === 192 && p[1] === 168) return true;                 // 192.168.0.0/16
  if (p[0] === 127) return true;                                 // 回环
  if (p[0] === 169 && p[1] === 254) return true;                 // link-local
  return false;
}

function isUnusableBase(base) {
  // 专线是 172.16/12 内的私网地址，必须显式放行，否则会被 isPrivateBase 误杀。
  // 媒体/同步不走这条路径（它们读 PEER_MEDIA_BASES），所以放行不会烧计费流量。
  if (isWwnetBase(base)) return WWNET_DENY;
  return isPrivateBase(base);
}

function ensure() {
  if (ready) return;
  db.exec(`
CREATE TABLE IF NOT EXISTS xy_peer (
  server_id TEXT PRIMARY KEY,
  base_url TEXT NOT NULL,
  name TEXT,
  source TEXT,
  last_seen INTEGER NOT NULL
);
-- 同一个班可能有多个可达地址（局域网 / Tailscale / 公网域名）。
-- 只存一个 base 时，局域网先写进去而防火墙没放行，跨班会直接断掉；
-- 只存 Tailscale 时，又永远走 DERP 中继（实测 1000ms+，抢红包根本来不及）。
-- 这张表把候选地址全记下来，暖连接循环会实测每个地址的延迟，
-- 领取时优先用「最近测通且最快」的那个 —— 局域网一旦放行，自动切过去。
CREATE TABLE IF NOT EXISTS xy_peer_base (
  server_id TEXT NOT NULL,
  base_url TEXT NOT NULL,
  last_ok INTEGER NOT NULL DEFAULT 0,
  latency INTEGER NOT NULL DEFAULT 0,
  source TEXT,
  PRIMARY KEY (server_id, base_url)
);
`);
  ready = true;
  seedFromEnv();
  migrateLegacyBases();
}

// 老库只有 xy_peer 一个地址：搬进候选表，保证升级后行为不变
function migrateLegacyBases() {
  try {
    var rows = db.prepare('SELECT server_id, base_url, source FROM xy_peer').all();
    var ins = db.prepare('INSERT OR IGNORE INTO xy_peer_base (server_id, base_url, last_ok, latency, source) VALUES (?, ?, 0, 0, ?)');
    for (var i = 0; i < rows.length; i++) ins.run(rows[i].server_id, rows[i].base_url, 'legacy');
  } catch (e) { /* 忽略 */ }
}

// 候选地址：按「最近测通优先，其次延迟低」排序。
// 从未测通的排最后（不是排除 —— 万一暖连接循环还没跑到，仍要能试）。
function basesOf(serverIdRaw) {
  ensure();
  var id = String(serverIdRaw || '');
  if (!id) return [];
  var rows = db.prepare([
    'SELECT server_id, base_url, last_ok, latency FROM xy_peer_base WHERE server_id = ?',
    'ORDER BY last_ok DESC, CASE WHEN latency > 0 THEN latency ELSE 999999 END ASC'
  ].join('\n')).all(id);
  // 出口再滤一遍：历史脏行（局域网/回环/link-local）不必先清洗库
  return rows.filter(function (r) { return !isUnusableBase(r.base_url); });
}

function addBase(serverIdRaw, baseUrl, source) {
  ensure();
  var id = String(serverIdRaw || '').trim().slice(0, 32);
  var base = normalizeBase(baseUrl);
  if (!id || !base) return;
  if (isUnusableBase(base)) return;   // 计费专线/局域网私网永不入库
  if (id === serverId()) return;
  if (base === localBaseHint()) return;
  db.prepare('INSERT OR IGNORE INTO xy_peer_base (server_id, base_url, last_ok, latency, source) VALUES (?, ?, 0, 0, ?)')
    .run(id, base, String(source || 'seed').slice(0, 16));
}

// 暖连接 / 探测结果回填：ok=true 记测通时间与延迟；失败只清零 last_ok，保留地址
function markBaseResult(serverIdRaw, baseUrl, ok, latencyMs) {
  ensure();
  var id = String(serverIdRaw || '');
  var base = normalizeBase(baseUrl);
  if (!id || !base) return;
  try {
    if (ok) {
      db.prepare('UPDATE xy_peer_base SET last_ok = ?, latency = ? WHERE server_id = ? AND base_url = ?')
        .run(Date.now(), Math.max(0, Math.round(Number(latencyMs) || 0)), id, base);
    } else {
      db.prepare('UPDATE xy_peer_base SET last_ok = 0 WHERE server_id = ? AND base_url = ?').run(id, base);
    }
  } catch (e) { /* 忽略 */ }
}

function allBases() {
  ensure();
  var rows = db.prepare('SELECT server_id, base_url, last_ok, latency FROM xy_peer_base').all();
  return rows.filter(function (r) { return !isUnusableBase(r.base_url); });
}

// 最近多久内测通过算「可用」（暖连接 45s 一轮，给两轮余量）
var BASE_FRESH_MS = 120 * 1000;
// 挑「可用地址里延迟最低的」。不能直接用 basesOf 的第一条：
// 那一版按 last_ok DESC 排序，同一轮探测里**越慢的地址完成得越晚、last_ok 越新**，
// 结果正好选中慢的那条（局域网 5ms 反而输给 Tailscale 1000ms）。
function bestBaseOf(serverIdRaw) {
  var list = basesOf(serverIdRaw);
  var now = Date.now();
  var best = null;
  for (var i = 0; i < list.length; i++) {
    var row = list[i];
    if (!row.last_ok || now - row.last_ok > BASE_FRESH_MS) continue;
    if (!best || (row.latency || 999999) < (best.latency || 999999)) best = row;
  }
  return best;
}

function serverId() {
  var s = (config.relay && config.relay.serverId) || process.env.WALLET_SERVER_ID || '';
  if (s) return String(s).slice(0, 32);
  // 没配 serverId 时用 base 的 host 段兜底，保证不同实例不会撞成同一个 key
  return 'local';
}

function normalizeBase(base) {
  var b = String(base || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[A-Za-z0-9_.:\-\[\]]{3,120}$/.test(b)) return '';
  return b;
}

// 种子格式：id=base,id=base（也接受只有 base 的简写，id 用 host 代替）
// 同一个班可以配多个地址，用分号隔开：8i=http://192.168.40.23:9001;http://100.115.93.90:9001
// 第一个是主地址（向后兼容 xy_peer），其余进候选表由暖连接择优。
function seedFromEnv() {
  var raw = String(process.env.WALLET_PEERS || '').trim();
  if (!raw) return 0;
  var parts = raw.split(',');
  var n = 0;
  for (var i = 0; i < parts.length; i++) {
    var seg = parts[i].trim();
    if (!seg) continue;
    var id = '';
    var base = seg;
    var eq = seg.indexOf('=');
    if (eq > 0) {
      id = seg.slice(0, eq).trim();
      base = seg.slice(eq + 1).trim();
    }
    // 多地址：第一个是主地址，其余只进候选表
    var bases = base.split(';').map(function (b) { return b.trim(); }).filter(Boolean);
    if (!id) {
      try { id = new URL(bases[0]).hostname; } catch (e) { id = bases[0]; }
    }
    if (id === serverId()) continue;   // 别把自己记成 peer
    for (var bi = 0; bi < bases.length; bi++) {
      var b = normalizeBase(bases[bi]);
      if (!b) continue;
      if (bi === 0) {
        upsert(id, b, '', 'env');
      } else {
        addBase(id, b, 'env');
      }
    }
    n++;
  }
  return n;
}

function upsert(serverIdRaw, baseRaw, name, source) {
  ensure();
  var id = String(serverIdRaw || '').trim().slice(0, 32);
  var base = normalizeBase(baseRaw);
  if (!id || !base) return null;
  if (isUnusableBase(base)) return null;   // 计费专线/局域网私网永不入库
  if (id === serverId()) return null;
  // 防御：对端把「自己的地址」填成我们的（历史上踩过）—— 指向本班的 peer 毫无意义，
  // 而且会让口令探测打到自己的 404 上，所以直接丢弃。
  if (base === localBaseHint()) return null;
  var t = Date.now();
  db.prepare([
    'INSERT INTO xy_peer (server_id, base_url, name, source, last_seen)',
    'VALUES (?, ?, ?, ?, ?)',
    'ON CONFLICT(server_id) DO UPDATE SET',
    '  base_url = excluded.base_url,',
    '  name = COALESCE(NULLIF(excluded.name, \'\'), xy_peer.name),',
    '  source = excluded.source,',
    '  last_seen = excluded.last_seen'
  ].join('\n')).run(id, base, String(name || '').slice(0, 32), String(source || 'learn').slice(0, 16), t);
  // 学到的新地址进候选表（老地址保留，由暖连接循环择优）
  addBase(id, base, source || 'learn');
  return { server_id: id, base_url: base };
}

function list() {
  ensure();
  return db.prepare('SELECT server_id, base_url, name, source, last_seen FROM xy_peer ORDER BY last_seen DESC')
    .all().map(function (r) {
      // 对外一律给「当前最快且测通」的地址：xy_peer.base_url 只是种子里的主地址，
      // 可能正好是没放行的那条（局域网被防火墙拦）。公告转发、口令探测都走这个 base，
      // 死地址会让每次跨班操作白等到超时。
      var best = bestBaseOf(r.server_id);
      return {
        server_id: r.server_id,
        base_url: (best && best.base_url) || r.base_url,
        name: r.name || '',
        source: r.source || '',
        last_seen: r.last_seen
      };
    });
}

function byServer(id) {
  ensure();
  var r = db.prepare('SELECT * FROM xy_peer WHERE server_id = ?').get(String(id || ''));
  if (!r) return null;
  var best = bestBaseOf(r.server_id);
  return { server_id: r.server_id, base_url: (best && best.base_url) || r.base_url, name: r.name || '' };
}

// 猜一个 base 是不是本班（同 base 就不该走跨班）
function isMine(base) {
  ensure();
  var b = normalizeBase(base);
  if (!b) return true;
  var r = db.prepare('SELECT 1 FROM xy_peer WHERE base_url = ?').get(b);
  // 登记表里有它 → 明确是别人；没有则按「自己的」处理，走本班逻辑（本班会给出更准确的报错）
  return !r;
}

// ---- 本班对外基址 ----
// 没有配置时，任何一次带 Origin 的请求都能教会我们（平板访问的地址就是别人能访问的地址）
function localBaseHint() {
  if (process.env.WALLET_BASE) return normalizeBase(process.env.WALLET_BASE);
  return localBaseCache;
}

function learnLocalBase(base) {
  var b = normalizeBase(base);
  if (b) localBaseCache = b;
  return localBaseCache;
}

module.exports = {
  ensure: ensure,
  upsert: upsert,
  list: list,
  byServer: byServer,
  serverId: serverId,
  normalizeBase: normalizeBase,
  isMine: isMine,
  seedFromEnv: seedFromEnv,
  localBaseHint: localBaseHint,
  learnLocalBase: learnLocalBase,
  // 多地址候选（局域网 / Tailscale 并存，暖连接择优）
  addBase: addBase,
  basesOf: basesOf,
  bestBaseOf: bestBaseOf,
  allBases: allBases,
  markBaseResult: markBaseResult
};
