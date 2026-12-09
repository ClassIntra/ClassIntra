// 组网统一交易所 · 入金/出金桥 + 主班代理交易
// ============================================================
// 目标（2026-11-29 负责人拍板）：组网统一管理时，交易只有一个盘口。
// 难点：练习金 PRACTICE 是「封闭不可出域」资产，跨实例不能直接划转。
// 方案（券商入金/出金）：
//   入金：本班注销 PRACTICE（user → clearing）→ 主班镜像账户发行等额（clearing → mirror）；
//   出金：主班镜像账户注销（mirror → clearing）→ 本班给学员发行等额（clearing → user）。
// 两端各自单资产守恒；任一时刻全网 PRACTICE 总量不变。
//
// 交易本身全部在主班镜像账户上执行（同一个 crypto_pool / 同一个订单簿），
// 从班只做代理。镜像账户 = 主班上 password_hash 为空的同号用户，永远无法登录。
//
// 幂等与重试：每笔桥流水有唯一 ref；入金先本地注销再调主班，出金先主班注销再本地发行；
// 失败留 pending，由 info()/定时器重试（ref 相同，xy_mesh_log 与本地交易都幂等）。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var db = require('../utils/db');
var ledger = require('../ledger/ledger');
var units = require('../ledger/units');
var errors = require('../ledger/errors');
var http = require('http');
var zlib = require('zlib');
var cryptoHash = require('crypto');

var MAX_BRIDGE_CENT = 3000000;  // 单笔 3,000,000 单位 = 30,000 学元（月度练习金全额入金所需）
var FLOW_LIMIT = 20;
var INFO_TTL = 15000;

function mesh() { return require('./xy-mesh'); }
function role() { try { return mesh().getConfig().role; } catch (e) { return ''; } }
function isMember() { return role() === 'member'; }
function peer() {
  try {
    var c = mesh().getConfig();
    return c.role === 'member' && c.peers.length ? c.peers[0] : null;
  } catch (e) { return null; }
}

function fromCent(c) { return Math.round(Number(c) || 0) / 100; }
function classOf(uid) { return String(uid || '').substr(2, 2); }
function now() { return Date.now(); }

// ---------------- 云通道兜底（专线断开时接管） ----------------
// 商业专线（WiredWired）偶发断开/被限速时，从班的症状就是「与 18 班组网失败」。
// 阿里云 ci-hub 上跑着一条 STCP 私密隧道，把主班 9001 投到本机 127.0.0.1:17001
// （配置见 ci-tunnel/frpc-8i.toml）。
//
// 定位是**次级通道**，不是主力：
//   · 平时仍走专线 —— 74ms 且不限速，别为了 15ms 把 136KB 的行情快照塞进 3Mbps；
//   · 专线一断立刻接管 —— 这正是学生看到的「组网失败」。
//
// ⚠️ 只在「连接类失败」时切换（拒绝/不可达/DNS），这些错误意味着请求**从未发出**。
//    超时（ETIMEDOUT / 超时）绝不切换重发：请求可能已到达主班并成交，重发就是第二笔真单。
var CLOUD_PEER_BASE = String(process.env.XY_CLOUD_PEER || '').trim().replace(/\/+$/, '');
function cloudPeer() {
  return CLOUD_PEER_BASE ? { class: 'cloud', base: CLOUD_PEER_BASE } : null;
}
// 云缓存服务地址（阿里云 ci-hub 市场数据缓存，8.133.254.113:8080）
// 配置后，/market 等公共行情直接从云缓存拉取，不经过 mesh 命令、
// 不走专线、不走 STCP 隧道，延迟 ~5ms，专线流量为零。
var CLOUD_CACHE_BASE = String(process.env.CLOUD_CACHE_BASE || '').trim().replace(/\/+$/, '');
function cloudCache() {
  return CLOUD_CACHE_BASE ? { base: CLOUD_CACHE_BASE } : null;
}

// 云缓存直取（真正省流量的那一步）
// ---------------------------------------------
// 上面的 cloudPeer() 走的是「隧道转发」——请求照样落到主班，主班照样现算一份
// 136KB 行情，只是换了个中转站。它救的是「专线断了」，不是「主班太累」。
//
// 云缓存是另一回事：ci-hub 自己每 5 秒从主班拉一次 /market 存进内存，从班
// 40 个平板共用这同一份。效果是
//   · 主班被压的频率从「每个平板每次刷新」降到「固定 12 次/分钟」；
//   · 从班完全不占专线、也不占隧道；
//   · 主班重启/卡顿时云端仍有上一份快照可发（STALE），平板看到的是
//     「价格暂时没跳」而不是「组网失败」——这是体验上最值钱的一点。
//
// ⚠️ 只给**公共只读**路由用（响应里没有任何个人字段）。私有快照
//    /overview、/rank 绝不能走这里：云端不认识谁是谁。
var CLOUD_CACHE_ROUTES = { '/market': 1 };
// 本地缓存有效期：云端本身已有 5~7 秒滞后，本地再叠太久，「行情比真实慢
// 半分钟」就会被学生一眼看出来。取 5 秒，最坏 ~12 秒。
var CLOUD_CACHE_LOCAL_TTL = 5000;
var CLOUD_CACHE_TIMEOUT_MS = 3000;
var cloudCacheStat = {
  ok: 0, fail: 0, last_ms: null, last_age_ms: null,
  last_at: 0, last_err: '', down_until: 0
};
function markCloudCacheDown(err) {
  cloudCacheStat.fail++;
  cloudCacheStat.last_err = String(err || '').slice(0, 160);
  cloudCacheStat.last_at = Date.now();
  // 30 秒内不再尝试：否则隧道/云端真挂了时，每个请求都要先白等 3 秒超时，
  // 比直接回落到组网链路慢一个数量级。
  cloudCacheStat.down_until = Date.now() + 30000;
}
function cloudCacheGet(route) {
  var cc = cloudCache();
  if (!cc) return Promise.reject(new Error('未配置 CLOUD_CACHE_BASE'));
  var t0 = Date.now();
  return new Promise(function (resolve, reject) {
    var req = http.request(cc.base + '/api/stock' + route, {
      method: 'GET',
      headers: { 'Accept': 'application/json', 'Accept-Encoding': 'gzip' }
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var buf = Buffer.concat(chunks);
        var enc = String(res.headers['content-encoding'] || '').toLowerCase();
        var text;
        try {
          text = enc === 'gzip' ? zlib.gunzipSync(buf).toString('utf8') : buf.toString('utf8');
        } catch (e) { return reject(new Error('云缓存解压失败: ' + e.message)); }
        var parsed = null;
        try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
        if (!parsed || parsed.code !== 200) {
          return reject(new Error((parsed && parsed.message) || ('云缓存返回 ' + res.statusCode)));
        }
        cloudCacheStat.ok++;
        cloudCacheStat.last_ms = Date.now() - t0;
        cloudCacheStat.last_at = Date.now();
        var age = Number(res.headers['x-cache-age']);
        cloudCacheStat.last_age_ms = isFinite(age) ? age : null;
        resolve(parsed.data);
      });
    });
    req.setTimeout(CLOUD_CACHE_TIMEOUT_MS, function () {
      req.destroy(new Error('云缓存超时（' + CLOUD_CACHE_TIMEOUT_MS + 'ms）'));
    });
    req.on('error', reject);
    req.end();
  });
}
function isNeverConnected(msg) {
  return /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|ECONNRESET/i.test(String(msg || ''));
}
function sendMesh(peerObj, command, payload, opts) {
  var primary = peerObj || peer();
  if (!primary) return Promise.reject(new Error('本班未配置为组网从班，A 股由主班统一承载'));
  var fb = cloudPeer();
  var run = function (target) { return mesh().sendCommand(target, command, payload, opts); };
  if (!fb || fb.base === primary.base) return run(primary);

  // 专线劣化时翻转主备：云隧道优先，专线降为兜底。
  // 原逻辑只在「连接类失败」时才切云，但专线 100% 丢包时 TCP connect 是**超时**
  // （不是 refused），isNeverConnected 不命中 → 请求干挂 20 秒后直接抛「结果未知」，
  // 云隧道明明 74ms 可用却白白浪费。翻转后所有操作（含交易）先走云。
  // 安全性：两条路都打同一个 18i 实例，主班侧 withDedupe / xy_mesh_log 幂等兜底，
  // 不会重复成交；且只在**健康探测已确认专线劣化**时才翻转，平时仍以专线为主。
  var flip = primary.class !== 'cloud' && dedicatedDegraded() && cloudAvailable();
  var first = flip ? fb : primary;
  var second = flip ? primary : fb;
  return run(first).catch(function (e) {
    var msg = String((e && e.message) || e);
    if (!isNeverConnected(msg)) throw e;      // 业务错误 / 超时 → 原样抛出，不重试
    console.warn('[mesh-exchange]', (flip ? '云隧道连接失败，试专线兜底:' : '专线连接失败，切云隧道接管:'), msg);
    return run(second).catch(function (e2) {
      // 两路都失败时，把两段原因都带出来：只报「均失败」会把「一路断了
      // 但另一路其实通、只是主班业务拒绝」这种关键信息吞掉，排查时全无线索。
      var m2 = String((e2 && e2.message) || e2);
      throw new Error((flip ? '云隧道' : '专线') + '连接失败，' + (flip ? '专线' : '云隧道')
        + '接管后仍出错：' + m2 + '（第一路原因：' + msg + '）');
    });
  });
}

// ---------------- 双链路主动健康探测 ----------------
// 每 30 秒对专线与云隧道分别发一次 ping，记录延迟与连续失败次数。
// 用于两件事：
//  1. 前端管理卡显示双链路状态（rtt_ms / ok / consecutive_fails）；
//  2. sendMesh 预emptive 路由：专线连续失败 ≥2 次或延迟 > 300ms 时，
//     公共读取优先走云隧道，无需等到真正的请求失败才切换。
// 探测周期 60s → 20s：专线断开的瞬间，pathHealth 若不及时刷新，
// sendMesh 的翻转判断就会拿着上一轮的 ok:true 继续往死路上撞。
// ping 只有几十字节，20 秒一次的开销可以忽略。
var PATH_PROBE_INTERVAL_MS = 20000;
var pathHealth = {
  dedicated: { rtt_ms: null, ok: false, at: 0, consecutive_fails: 0 },
  cloud:     { rtt_ms: null, ok: false, at: 0, consecutive_fails: 0 }
};
function probePath(label, base) {
  var t0 = Date.now();
  return mesh().sendCommand({ class: label, base: base }, 'ping', {}).then(function () {
    var h = pathHealth[label];
    h.rtt_ms = Date.now() - t0;
    h.ok = true;
    h.at = Date.now();
    h.consecutive_fails = 0;
  }).catch(function (e) {
    var h = pathHealth[label];
    h.ok = false;
    h.at = Date.now();
    h.consecutive_fails = (h.consecutive_fails || 0) + 1;
    h.rtt_ms = null;
  });
}
// 专线延迟劣化阈值：超过此值视为「专线拥塞」，公共读取倾向云隧道。
var DEDICATED_LATENCY_WARN_MS = 300;
// 专线连续失败阈值：达到此次数视为专线不可用，公共读取强制走云隧道。
var DEDICATED_FAIL_THRESHOLD = 2;
function dedicatedDegraded() {
  var h = pathHealth.dedicated;
  if (h.consecutive_fails >= DEDICATED_FAIL_THRESHOLD) return true;
  if (h.rtt_ms != null && h.rtt_ms > DEDICATED_LATENCY_WARN_MS) return true;
  return false;
}
function cloudAvailable() {
  var h = pathHealth.cloud;
  return h.ok && h.consecutive_fails < DEDICATED_FAIL_THRESHOLD;
}
var healthProbeTimer = null;
function startHealthProbe() {
  if (healthProbeTimer) return;
  // 立即跑一次，不等首个周期
  var p = peer();
  var fb = cloudPeer();
  var chain = Promise.resolve();
  if (p) chain = chain.then(function () { return probePath('dedicated', p.base); });
  if (fb) chain = chain.then(function () { return probePath('cloud', fb.base); });
  healthProbeTimer = setInterval(function () {
    var chain2 = Promise.resolve();
    var p2 = peer();
    var fb2 = cloudPeer();
    if (p2) chain2 = chain2.then(function () { return probePath('dedicated', p2.base); });
    if (fb2) chain2 = chain2.then(function () { return probePath('cloud', fb2.base); });
    chain2.catch(function () { /* 探测失败不抛，定时器绝不能崩 */ });
  }, PATH_PROBE_INTERVAL_MS);
  if (healthProbeTimer.unref) healthProbeTimer.unref();
  return chain;
}
function pathStatus() {
  return {
    dedicated: Object.assign({}, pathHealth.dedicated),
    cloud: Object.assign({}, pathHealth.cloud),
    dedicated_degraded: dedicatedDegraded(),
    cloud_available: cloudAvailable(),
    cloud_cache: {
      configured: !!CLOUD_CACHE_BASE,
      base: CLOUD_CACHE_BASE || null,
      routes: Object.keys(CLOUD_CACHE_ROUTES),
      ok: cloudCacheStat.ok,
      fail: cloudCacheStat.fail,
      last_ms: cloudCacheStat.last_ms,
      last_age_ms: cloudCacheStat.last_age_ms,
      last_at: cloudCacheStat.last_at,
      last_err: cloudCacheStat.last_err,
      down: Date.now() < cloudCacheStat.down_until
    }
  };
}

function normalizeAmount(amountCent) {
  var n = Number(amountCent);
  if (!isFinite(n) || Math.floor(n) !== n || n <= 0) throw errors.of('BAD_AMOUNT', '金额必须是正整数');
  if (n > MAX_BRIDGE_CENT) throw errors.of('TX_TOO_LARGE', '单笔入金/出金不能超过 ' + fromCent(MAX_BRIDGE_CENT) + ' 学元');
  return n;
}

// ---------------- 网络层：幂等与延迟 ----------------
// 一次下单要跨一跳主班；客户端超时重试/双击如果没幂等，会变成两笔。
// 同一用户 + 同一路径 + 同一参数在 20 秒窗口内只执行一次，第二次回放结果。
// 20 秒 > 主班 HTTP 超时 15 秒（见 masterStockProxy），必须留足余量，否则
// 「执行成功但回包慢」时重试会掉进新时间桶 → 变成第二笔真单。
// ⚠️ 只影响 POST：GET 在 masterStockProxy 里直接 run()，不进幂等表（重复查询无害，
//    回放反而会让行情/余额陈旧）。下单 POST 带 client_ref 走 'stock-ref:' 无时间桶 key，
//    也不受本窗口约束 —— 本窗口只兜「没带 client_ref 的 POST」这条历史路径。
var DEDUPE_WINDOW_MS = 20000;

function ensureDedupe() {
  db.exec('CREATE TABLE IF NOT EXISTS xy_mesh_dedupe (key TEXT PRIMARY KEY, result_json TEXT, created_at INTEGER)');
  // 1% 概率顺手清掉 1 小时前的记录，避免表无限长
  if (Math.random() < 0.01) {
    try { db.prepare('DELETE FROM xy_mesh_dedupe WHERE created_at < ?').run(Date.now() - 3600000); } catch (e) { /* 忽略 */ }
  }
}

function dedupeKey(scope, uid, sig) {
  var h = cryptoHash.createHash('sha1').update(String(sig)).digest('hex');
  return scope + ':' + uid + ':' + h + ':' + Math.floor(Date.now() / DEDUPE_WINDOW_MS);
}

function waitDedupe(key, tries) {
  return new Promise(function (resolve) {
    var n = 0;
    (function poll() {
      var row = db.prepare('SELECT result_json FROM xy_mesh_dedupe WHERE key = ?').get(key);
      if (row && row.result_json) return resolve(JSON.parse(row.result_json));
      if (++n >= (tries || 10)) return resolve(null);
      setTimeout(poll, 200);
    })();
  });
}

function withDedupe(key, fn) {
  ensureDedupe();
  var ins = db.prepare('INSERT OR IGNORE INTO xy_mesh_dedupe (key, result_json, created_at) VALUES (?, NULL, ?)')
    .run(key, Date.now());
  if (ins.changes === 0) {
    return waitDedupe(key, 10).then(function (r) {
      if (r) return r;
      throw new Error('同一请求正在处理中，请稍后刷新查看结果（不要重复提交）');
    });
  }
  return Promise.resolve().then(fn).then(function (r) {
    db.prepare('UPDATE xy_mesh_dedupe SET result_json = ? WHERE key = ?').run(JSON.stringify(r), key);
    return r;
  }, function (e) {
    db.prepare('DELETE FROM xy_mesh_dedupe WHERE key = ?').run(key);
    throw e;
  });
}

function ensureFlows() {
  db.exec([
    'CREATE TABLE IF NOT EXISTS xy_mesh_exchange_flows (',
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  ref TEXT NOT NULL UNIQUE,',
    '  user_id TEXT NOT NULL,',
    '  kind TEXT NOT NULL,',
    '  amount_cent INTEGER NOT NULL,',
    "  status TEXT NOT NULL DEFAULT 'pending',",
    '  error TEXT,',
    '  created_at INTEGER NOT NULL,',
    '  updated_at INTEGER NOT NULL',
    ');',
    'CREATE INDEX IF NOT EXISTS idx_mesh_exchange_status ON xy_mesh_exchange_flows(status, id);',
    'CREATE INDEX IF NOT EXISTS idx_mesh_exchange_user ON xy_mesh_exchange_flows(user_id, id);'
  ].join('\n'));
}

function insertFlow(ref, uid, kind, amount) {
  ensureFlows();
  var t = now();
  db.prepare([
    'INSERT OR IGNORE INTO xy_mesh_exchange_flows',
    '(ref, user_id, kind, amount_cent, status, created_at, updated_at)',
    "VALUES (?, ?, ?, ?, 'pending', ?, ?)"
  ].join(' ')).run(ref, String(uid), kind, amount, t, t);
}

function markFlow(ref, status, error) {
  db.prepare('UPDATE xy_mesh_exchange_flows SET status = ?, error = ?, updated_at = ? WHERE ref = ?')
    .run(status, error ? String(error).slice(0, 300) : null, now(), String(ref));
}

function listFlows(uid, limit) {
  ensureFlows();
  return db.prepare([
    'SELECT ref, kind, amount_cent, status, error, created_at, updated_at',
    'FROM xy_mesh_exchange_flows WHERE user_id = ? ORDER BY id DESC LIMIT ?'
  ].join(' ')).all(String(uid), Math.min(Math.max(Number(limit) || FLOW_LIMIT, 1), 50)).map(function (r) {
    return {
      ref: r.ref,
      kind: r.kind,
      amount: fromCent(r.amount_cent),
      amount_cent: r.amount_cent,
      status: r.status,
      error: r.error || '',
      created_at: r.created_at,
      updated_at: r.updated_at
    };
  });
}

// ---------------- 主班侧：镜像账户 ----------------
// 镜像账户用学员本来的学号，但 password_hash 强制为空（永远无法登录）。
// 若主班已存在同号真实账号则拒绝：宁可失败，也不把两位同学的钱混进一个账户。
function ensureMirrorUser(uid, netName) {
  var id = String(uid || '');
  if (!/^\d{6}$/.test(id)) throw new Error('学号格式不正确');
  // ⚠️ 顺序很重要：**先认活人，再查墓碑**。
  // 墓碑的本意是「已删除的学号不许复活」，但如果这个学号此刻在 users 表里就是
  // status='active'（镜像行或真实行），那它显然没被删 —— 此时再拿墓碑拦人，
  // 就会把一整个班拒之门外（2026-12-02：42 个 8 班活跃学号被历史墓碑误标，
  // 主班一律回「该学号已被删除」，全班进不去证券）。
  var row = db.prepare('SELECT user_id, status, password_hash FROM users WHERE user_id = ?').get(id);
  var alive = !!(row && row.status === 'active');
  if (!alive) {
    // 墓碑拦截：已删除的学号不再建镜像行。否则从班残留的持仓/流水一旦重放，
    // 就会在主班造出一个「班同学」占位账号，并被中继快照同步回两端
    // （2026-11-28 250801「08班同学」复活事故）。
    try {
      var tomb = db.prepare('SELECT 1 FROM sync_tombstones WHERE data_type = ? AND record_id = ? LIMIT 1').get('users', id);
      if (tomb) throw new Error('该学号已被删除，不再建立交易所镜像账户');
    } catch (e) {
      if (e && e.message && e.message.indexOf('已被删除') >= 0) throw e;
      // 墓碑表查询本身出错不阻断正常入金
    }
  }
  if (row && row.password_hash) {
    // 同号真实账号 = 同一个人（学号按班级前缀全局唯一）。跨班钱包/中继可能
    // 已在主班建过真实账户，此时应合并使用，而不是拒绝整个统一市场。
    // 只允许「组网对端班级」或「本班」的学号，防止伪造他班学号。
    var allowed = mesh().getConfig().peers.map(function (p) { return p.class; });
    if (allowed.indexOf(classOf(id)) < 0 && classOf(id) !== mesh().localClassNo()) {
      throw new Error('学号不属于任何组网班级，拒绝镜像');
    }
    return ledger.openUser(id);
  }
  if (!row) {
    // 并发入金可能同时建镜像：INSERT OR IGNORE 后重新确认，避免唯一键竞态直接 500。
    db.prepare("INSERT OR IGNORE INTO users (user_id, net_name, real_name, password_hash, status) VALUES (?, ?, ?, '', 'active')")
      .run(id, netName || (classOf(id) + '班同学'), netName || '');
    var again = db.prepare('SELECT user_id, password_hash FROM users WHERE user_id = ?').get(id);
    if (again && again.password_hash) throw new Error('主班已存在同学号真实账号，无法建立交易所镜像');
  }
  if (netName) {
    db.prepare('UPDATE users SET net_name = ? WHERE user_id = ?').run(String(netName).slice(0, 40), id);
  }
  return ledger.openUser(id);
}

function mirrorBalance(uid) {
  var acc = ledger.findAccount('user', String(uid));
  return acc ? ledger.balanceOf(acc.id, 'PRACTICE') : 0;
}

// 余额查询（只读）：不建账户、不写任何东西。
function masterBalance(payload) {
  var uid = String(payload.user_id || '');
  if (!/^\d{6}$/.test(uid)) throw new Error('学号格式不正确');
  var bal = mirrorBalance(uid);
  return { balance_cent: bal, balance: fromCent(bal) };
}

function clearing() { return ledger.systemAccount('clearing'); }

// 入金到达主班：发行等额 PRACTICE 给镜像账户。
function masterDeposit(payload) {
  var uid = String(payload.user_id || '');
  var amt = normalizeAmount(payload.amount_cent);
  if (classOf(uid) !== String(payload.class_no || classOf(uid))) {
    throw new Error('入金学号与来源班级不匹配');
  }
  var acc = ensureMirrorUser(uid, payload.net_name);
  var c = clearing();
  ledger.post({
    ref: String(payload.ref) + ':issue',
    kind: 'adjust',
    initiator: 'mesh',
    memo: '组网统一交易所入金（' + classOf(uid) + ' 班）',
    entries: [
      { account_id: c.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: acc.id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
  return { balance_cent: ledger.balanceOf(acc.id, 'PRACTICE'), balance: fromCent(ledger.balanceOf(acc.id, 'PRACTICE')) };
}

// 出金离开主班：注销镜像账户的等额 PRACTICE，由从班给学员发行。
function masterWithdraw(payload) {
  var uid = String(payload.user_id || '');
  var amt = normalizeAmount(payload.amount_cent);
  var acc = ensureMirrorUser(uid, payload.net_name);
  var bal = ledger.balanceOf(acc.id, 'PRACTICE');
  if (bal < amt) throw new Error('交易所余额不足（可用 ' + fromCent(bal) + ' 学元）');
  var c = clearing();
  ledger.post({
    ref: String(payload.ref) + ':burn',
    kind: 'adjust',
    initiator: 'mesh',
    memo: '组网统一交易所出金（' + classOf(uid) + ' 班）',
    entries: [
      { account_id: acc.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: c.id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
  return { balance_cent: ledger.balanceOf(acc.id, 'PRACTICE'), balance: fromCent(ledger.balanceOf(acc.id, 'PRACTICE')) };
}

// ---------------- 主班侧：代理交易 ----------------
// 交易函数由证券应用在加载时注册到 global.__ciStockExchange（同进程）。
var METHODS = {
  overview: 'overview',
  // 轻量价格流：主班侧走 crypto.tick()，只出价不出持仓。
  // 从班侧由 proxy() 的共享读缓存合并（见 SHARED_READ），40 人 2s 轮询也只需 1 次上游。
  tick: 'tick',
  chart: 'chart',
  history: 'history',
  book: 'book',
  buy: 'buySpot',
  sell: 'sellSpot',
  perp_open: 'openPerp',
  perp_close: 'closePerp',
  perp_margin: 'addMargin',
  margin_stats: 'marginStats',
  margin_preview: 'marginPreview',
  margin_open: 'marginOpen',
  margin_close: 'marginClose',
  option_chain: 'optionChain',
  option_buy: 'optionBuy',
  option_list: 'optionList',
  // 彩票（2026-12-02）：组网统一管理时全校一套奖池、一套开奖，从班整体代理。
  lottery_overview: 'lotteryOverview',
  lottery_buy: 'lotteryBuy',
  lottery_quick: 'lotteryQuick',
  lottery_scratch_buy: 'lotteryScratchBuy',
  lottery_scratch_open: 'lotteryScratchOpen',
  lottery_mine: 'lotteryMine',
  lottery_scratch_mine: 'lotteryScratchMine',
  lottery_history: 'lotteryHistory',
  lottery_leaders: 'lotteryLeaders',
  lottery_daily: 'lotteryDaily',
  lottery_dice_overview: 'lotteryDiceOverview',
  lottery_dice_bet: 'lotteryDiceBet',
  lottery_dice_mine: 'lotteryDiceMine',
  // 信用页的存款 / 公益捐赠：从班本地练习金已全部入金，扣款必须落在主班镜像账户，
  // 否则从班学生存不进去、捐不了，光荣榜也各看各的。
  savings_overview: 'savingsOverview',
  savings_deposit: 'savingsDeposit',
  savings_claim: 'savingsClaim',
  savings_early: 'savingsEarly',
  savings_donate: 'savingsDonate',
  savings_board: 'savingsBoard',
  savings_history: 'savingsHistory'
};

function provider() {
  var p = global.__ciStockExchange;
  if (!p || typeof p.overview !== 'function') {
    throw new Error('证券应用未加载，主班暂时无法代理交易');
  }
  return p;
}

function masterCall(payload) {
  var method = String(payload.method || '');
  var fnName = METHODS[method];
  if (!fnName) throw new Error('不支持的交易所方法: ' + method);
  var uid = String(payload.user_id || '');
  if (!/^\d{6}$/.test(uid)) throw new Error('学号格式不正确');
  ensureMirrorUser(uid, payload.net_name);
  var p = provider();
  var fn = p[fnName];
  if (typeof fn !== 'function') throw new Error('主班交易所能力缺失: ' + method);
  var args = Array.isArray(payload.args) ? payload.args : [];
  var exec = function () {
    // 第一个参数固定是镜像学号；调用方不能自己指定别人。
    return fn.apply(p, [uid].concat(args));
  };
  // 会改持仓/余额的方法必须幂等：超时重试不能再成交一次。
  var mutating = ['buy', 'sell', 'perp_open', 'perp_close', 'perp_margin',
    'margin_open', 'margin_close', 'option_buy',
    'lottery_buy', 'lottery_quick', 'lottery_scratch_buy', 'lottery_scratch_open', 'lottery_daily',
    'lottery_dice_bet',
    'savings_deposit', 'savings_claim', 'savings_early', 'savings_donate'];
  if (mutating.indexOf(method) >= 0) {
    return withDedupe(dedupeKey('exchange', uid, method + ' ' + JSON.stringify(args)), exec);
  }
  return exec();
}

// ---------------- A 股（同一市场）代理 ----------------
// 从班的 A 股持仓/委托/排行也要落在主班，否则学员会有「A 股一个账户、
// 交易所另一个账户」。做法：主班用自己的私钥签发一个短期 JWT，再回环调用
// 本机 /api/stock/*，完全复用现有路由与撮合，不复制业务逻辑。
var STOCK_GET = /^\/(overview|orders|trades|positions|rank|ledger|report|peer|achievements|market|search|rules|notify|alerts|quote\/[\w.-]+|kline\/[\w.-]+|trends\/[\w.-]+|profile\/[\w.-]+|news(\/[\w.-]+)?)(\?|$)/;
var STOCK_POST = /^\/(order|order\/condition|order\/\d+\/cancel|orders\/cancel-all|notify\/read|alerts|alerts\/\d+\/cancel)(\?|$)/;

function masterStockProxy(payload) {
  var uid = String(payload.user_id || '');
  if (!/^\d{6}$/.test(uid)) throw new Error('学号格式不正确');
  var method = String(payload.method || 'GET').toUpperCase();
  var p = String(payload.path || '');
  var okPath = method === 'GET' ? STOCK_GET.test(p) : (method === 'POST' && STOCK_POST.test(p));
  if (!okPath) throw new Error('不允许代理的证券路径: ' + method + ' ' + p);
  var token = require('../utils/jwt').generateToken({
    user_id: uid, is_admin: 0, is_class_admin: 0, role: 'user'
  });
  var bodyText = payload.body ? JSON.stringify(payload.body) : '';
  var port = Number(process.env.PORT) || 9001;
  var run = function () {
    return new Promise(function (resolve, reject) {
      var req = http.request({
        host: '127.0.0.1', port: port, path: '/api/stock' + p, method: method,
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bodyText)
        }
      }, function (res) {
        var chunks = [];
        res.on('data', function (c) { chunks.push(c); });
        res.on('end', function () {
          var text = Buffer.concat(chunks).toString('utf8');
          var parsed = null;
          try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
          if (parsed && parsed.code === 200) return resolve(parsed.data);
          reject(new Error((parsed && parsed.message) || ('主班证券接口返回 ' + res.statusCode)));
        });
      });
      // 15 秒而非 5 秒：高峰期 30 人同时下单时，SQLite 写锁排队 + 事件循环阻塞
      // 很容易把单笔撮合推过 5 秒，旧值导致「大量买股票时全体报组网失败」。
      // 15 秒仍远小于 xy-mesh 的 NET_TIMEOUT(20s)，不会先被外层掐断。
      req.setTimeout(15000, function () { req.destroy(new Error('主班证券接口超时（15 秒）')); });
      req.on('error', reject);
      if (bodyText) req.write(bodyText);
      req.end();
    });
  };
  if (method !== 'POST') return run();
  // 前端下单会带 client_ref：失败重试永远命中同一条，不受时间窗口限制。
  var clientRef = payload.body && payload.body.client_ref;
  var key = clientRef ? ('stock-ref:' + uid + ':' + clientRef)
    : dedupeKey('stock', uid, method + ' ' + p + ' ' + bodyText);
  return withDedupe(key, run);
}

// 一次性迁移：从班历史 A 股持仓搬到主班镜像账户。
// 只搬持仓（钱已经在本班历史里花掉，不能重复扣款），不搬挂单（挂单由本班取消）。
// INSERT OR IGNORE：主班已有同标的持仓时不覆盖，重复执行安全。
function masterStockMigrate(payload) {
  var uid = String(payload.user_id || '');
  if (!/^\d{6}$/.test(uid)) throw new Error('学号格式不正确');
  ensureMirrorUser(uid, payload.net_name);
  var list = Array.isArray(payload.positions) ? payload.positions : [];
  if (list.length > 300) throw new Error('单次迁移持仓过多');
  var stmt = db.prepare([
    'INSERT OR IGNORE INTO stock_positions',
    '(user_id, code, name, qty, available_qty, cost_cent, cost_cash_cent, cost_grant_cent,',
    ' cost_practice_cent, opened_at, updated_at)',
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ].join(' '));
  var inserted = 0;
  var t = Date.now();
  list.forEach(function (x) {
    var code = String(x.code || '').trim();
    if (!/^[A-Za-z0-9.]{2,12}$/.test(code)) return;
    var qty = Math.floor(Number(x.qty));
    if (!isFinite(qty) || qty <= 0) return;
    var cost = Math.max(0, Math.floor(Number(x.cost_cent) || 0));
    var avail = Math.max(0, Math.floor(Number(x.available_qty == null ? qty : x.available_qty)));
    var r = stmt.run(
      uid, code, String(x.name || '').slice(0, 40), qty, Math.min(avail, qty), cost,
      Math.max(0, Math.floor(Number(x.cost_cash_cent) || 0)),
      Math.max(0, Math.floor(Number(x.cost_grant_cent) || 0)),
      Math.max(0, Math.floor(Number(x.cost_practice_cent) || cost)),
      Math.max(0, Math.floor(Number(x.opened_at) || t)), t
    );
    inserted += r.changes;
  });
  return { user_id: uid, received: list.length, inserted: inserted };
}

// 从班调用：把 A 股请求整体转给主班执行。
// 主路：HTTP 直连（Tailscale 100.x，约 290ms；8i 对称 NAT 走 DERP 中继）。
//       2026-12-01 起**禁止**走 wwnet 计费专线（172.21.180.0/24），
//       该网段在 peers.js 里是硬黑名单，见 WWNET_DENY_PREFIX。
// 备路：relay RPC（2026-11-30 加）—— HTTP 不通时，
//       经双向 WebSocket 中继转发同一份 stock_proxy 请求。relay 由主班主动
//       连从班建立（8i 对称 NAT，反向 TCP 不通），建连后消息双向流动。
// 两条路都落到对端同一个 masterStockProxy，业务语义完全一致。
// /market 单次 136KB（136 只股票 × 30 根分时 + 27 个板块），
// 前端原按 5s 轮询 —— 一个学生开着行情页就是 27KB/s，24h 上 GB。
// 已把前端降到 15s，这里再加 12s 缓存兜住多标签页/重复挂载：
// 行情快照本身按秒级更新，12s  lag 完全可接受；下单类 POST 一律不缓存。
var STOCK_CACHE_TTL = {
  '/market': 20000,      // 行情快照：20s（原 12s），再降 40% 上游请求
  '/overview': 8000,     // 私有快照：8s（原 5s）
  '/news': 60000,        // 新闻：60s（原 30s）
  '/rank': 30000          // 排行：30s（原 15s）
};
// 响应里**不含任何个人字段**的只读行情路由 —— 全班可以共享同一份缓存。
// 为什么这条很关键：缓存键原本是「路由 + 用户」，40 个同学打开行情页就是
// 40 次 136KB 的跨班请求（5.4MB），专线/隧道都被这一点点吃满；
// 而 /market 返回的只有 sectors/list/stale/quoted_at/session —— 人人完全一样。
// 键去掉 uid 后：40 人共享一份，且**并发的 40 个请求会命中同一个 Promise**
// （下面的 stockCache 存的就是 Promise，天然 single-flight），对端只被请求 1 次。
// ⚠️ 只能放纯公共数据。/overview（现金/持仓）、/rank（含「我」的名次标记）必须按人隔离。
var STOCK_PUBLIC_GET = { '/market': 1, '/news': 1 };
var stockCache = Object.create(null);

// 云隧道健康跟踪：记录最近一次连接失败时间，30秒内跳过云隧道直接走专线，
// 避免隧道下线时每个公共行情请求都先空跑一次再回落。
var cloudFailAt = 0;
function cloudOk() {
  var fb = cloudPeer();
  if (!fb) return false;
  if (Date.now() - cloudFailAt < 30000) return false;   // 冷却期内不走云
  return cloudAvailable();   // 健康探测确认云隧道可用
}
function markCloudFail() { cloudFailAt = Date.now(); }

function proxyStock(method, path, uid, body) {
  var p = peer();
  if (!p) return Promise.reject(new Error('本班未配置为组网从班，A 股由主班统一承载'));
  var m = String(method || 'GET').toUpperCase();
  var route = String(path || '');
  var args = {
    method: m,
    path: route,
    user_id: String(uid),
    body: body || null
  };
  if (m !== 'GET') clearUserCache(uid);   // 下单/撤单后私有快照立即失效

  // 路由策略：所有 GET 读操作优先走云隧道，省专线 ¥0.7/GB 流量；
  // 其余私有/交易类路由走专线。sendMesh 内已有连接失败后的互相兜底。
  var target = p;
  if (m === 'GET' && cloudOk()) {
    // 所有 GET 读操作都可走云隧道（云隧道只转发，不关心个人数据）
    target = cloudPeer();
  } else if (dedicatedDegraded() && cloudAvailable() && m === 'GET') {
    // 专线劣化：强制走云
    target = cloudPeer();
  }

  if (m === 'GET' && STOCK_CACHE_TTL[route]) {
    // 公共行情键不带 uid：全班共享一份，并发请求自动合并成一次对端访问
    var key = STOCK_PUBLIC_GET[route] ? route : route + '|' + uid;
    // 云缓存优先（仅公共只读路由）：一次 ~5ms 的云端读，主班完全不知道有人
    // 在看行情。云挂了就退回 mesh（专线/隧道），语义与原来一模一样，学生无感。
    var useCloudCache = !!(CLOUD_CACHE_ROUTES[route] && cloudCache()
      && Date.now() >= cloudCacheStat.down_until);
    var ttl = useCloudCache
      ? Math.min(STOCK_CACHE_TTL[route], CLOUD_CACHE_LOCAL_TTL)
      : STOCK_CACHE_TTL[route];
    var hit = stockCache[key];
    if (hit && Date.now() - hit.at < ttl) return hit.p;
    var pr = useCloudCache
      ? cloudCacheGet(route).catch(function (e) {
          markCloudCacheDown((e && e.message) || e);
          console.warn('[mesh-exchange] 云缓存不可用，退回组网链路:', cloudCacheStat.last_err);
          return sendMesh(target, 'stock_proxy', args);
        })
      : sendMesh(target, 'stock_proxy', args);
    pr = pr.catch(function (e) {
      if (target && target.class === 'cloud' && isNeverConnected(String((e && e.message) || e))) {
        markCloudFail();   // 云隧道挂了，30秒内不再优先走云
      }
      if (stockCache[key] && stockCache[key].p === pr) delete stockCache[key];
      throw e;
    });
    stockCache[key] = { at: Date.now(), p: pr };
    return pr;
  }
  return sendMesh(target, 'stock_proxy', args).catch(function (httpErr) {
    var msg = String((httpErr && httpErr.message) || httpErr);
    if (target && target.class === 'cloud' && isNeverConnected(msg)) {
      markCloudFail();   // 云隧道挂了，30秒内不再优先走云
    }
    // ⚠️ 超时类错误绝不能降级 relay 重发：请求可能已经到达主班并成交（只是回包慢），
    //    重发会变成第二笔真单（stock_orders 无 client_ref 唯一约束兜底）。这类错误
    //    直接抛回上层，让用户「刷新查看」实际结果，而不是赌一次可能重复的下单。
    // 只有连接类失败（隧道断 / 连接拒绝 / 主班压根没收到）才降级 relay RPC 兜底。
    var isTimeout = /超时|timeout|ETIMEDOUT|ECONNABORTED/i.test(msg);
    if (isTimeout) {
      throw new Error('交易已提交但结果未知（主班响应超时），请下拉刷新查看是否成交，不要重复提交');
    }
    // 连接类失败（隧道断/超时）→ 降级 relay RPC。
    // 只在「本班是从班」时降级；主班自己不该走这条路。
    try {
      var relayRpc = require('../utils/relay-rpc');
      console.warn('[mesh-exchange] stock_proxy 连接失败，降级 relay RPC:', msg);
      return relayRpc.call('stock_proxy', args);
    } catch (e) {
      throw httpErr;   // relay 模块都没加载成功，抛原始错误
    }
  });
}

// ---------------- 从班侧：入金 / 出金 / 代理 ----------------
var MEMO_IN = '转入组网统一交易所';
var MEMO_OUT = '组网统一交易所出金';

function randomRef(prefix) {
  return prefix + ':' + now().toString(36) + ':' + Math.random().toString(36).slice(2, 10);
}

function localBurn(uid, amt, ref) {
  var acc = ledger.findAccount('user', String(uid));
  if (!acc) acc = ledger.openUser(String(uid));
  var c = clearing();
  var bal = ledger.balanceOf(acc.id, 'PRACTICE');
  if (bal < amt) throw new Error('练习金不足（可用 ' + fromCent(bal) + ' 学元）');
  ledger.post({
    ref: ref + ':burn',
    kind: 'adjust',
    initiator: String(uid),
    memo: MEMO_IN,
    entries: [
      { account_id: acc.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: c.id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
}

function localIssue(uid, amt, ref) {
  var acc = ledger.findAccount('user', String(uid));
  if (!acc) acc = ledger.openUser(String(uid));
  var c = clearing();
  ledger.post({
    ref: ref + ':issue',
    kind: 'adjust',
    initiator: 'mesh',
    memo: MEMO_OUT,
    entries: [
      { account_id: c.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: acc.id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
}

function netNameOf(uid) {
  try {
    var u = db.prepare('SELECT net_name FROM users WHERE user_id = ?').get(String(uid));
    return (u && u.net_name) || '';
  } catch (e) { return ''; }
}

// 入金：先本地注销（失败可回滚），再调主班发行；主班失败留 pending 重试。
function deposit(uid, amountCent) {
  var p = peer();
  if (!p) return Promise.reject(new Error('本班未配置为组网从班，无法使用统一交易所'));
  var amt = normalizeAmount(amountCent);
  var ref = randomRef('mesh:dep');
  insertFlow(ref, uid, 'dep', amt);
  invalidate(uid);
  try {
    localBurn(uid, amt, ref);
  } catch (e) {
    markFlow(ref, 'done', e.message);   // 本地没扣钱，标记结束避免反复重试
    throw e;
  }
  return sendMesh(p, 'exchange_deposit', {
    user_id: String(uid), amount_cent: amt, net_name: netNameOf(uid),
    class_no: classOf(uid), ref: ref
  }, { ref: ref }).then(function (d) {
    markFlow(ref, 'done', null);
    return { done: true, balance: d && d.balance, pending: false };
  }).catch(function (e) {
    markFlow(ref, 'pending', e.message);
    return { done: false, pending: true, error: e.message };
  });
}

// 出金：先主班注销，再本地发行；本地失败留 pending 重试（主班侧已幂等）。
function withdraw(uid, amountCent) {
  var p = peer();
  if (!p) return Promise.reject(new Error('本班未配置为组网从班，无法使用统一交易所'));
  var amt = normalizeAmount(amountCent);
  var ref = randomRef('mesh:wd');
  insertFlow(ref, uid, 'wd', amt);
  invalidate(uid);
  return sendMesh(p, 'exchange_withdraw', {
    user_id: String(uid), amount_cent: amt, net_name: netNameOf(uid),
    class_no: classOf(uid), ref: ref
  }, { ref: ref }).then(function (d) {
    localIssue(uid, amt, ref);
    markFlow(ref, 'done', null);
    return { done: true, balance: d && d.balance, pending: false };
  }).catch(function (e) {
    markFlow(ref, 'pending', e.message);
    return { done: false, pending: true, error: e.message };
  });
}

// 重试未完成的桥流水；返回处理条数。由 info() 与定时器触发。
function retryPending(uid, limit) {
  ensureFlows();
  var rows = db.prepare([
    "SELECT * FROM xy_mesh_exchange_flows WHERE user_id = ? AND status = 'pending'",
    'ORDER BY id ASC LIMIT ?'
  ].join(' ')).all(String(uid), Math.min(Math.max(Number(limit) || 5, 1), 20));
  if (!rows.length) return Promise.resolve(0);
  var p = peer();
  if (!p) return Promise.resolve(0);
  var chain = Promise.resolve();
  var done = 0;
  rows.forEach(function (f) {
    chain = chain.then(function () {
      // 业务拒绝（4xx）= 永久失败（单笔超限、镜像拦截、超银行可付上限…），
      // 重试永远不可能成功；标记 failed 并 warn 一次，不再每 120s / 每次 info()
      // 无退避地刷屏（2026-12-09 8i 实证：一行「单笔兑付超过银行当前可付上限」
      // 每秒刷 8 次）。网络/5xx = 瞬时故障，仍标记 pending 照常重试。
      function terminal(e) {
        markFlow(f.ref, 'failed', e.message);
        console.warn('[mesh-exchange] 桥流水永久失败 ref=' + f.ref +
          ' kind=' + f.kind + ' amount=' + f.amount_cent + ' → ' + e.message);
      }
      function transient(e) {
        markFlow(f.ref, 'pending', e.message);
      }
      function settle(e) {
        if (e && e.isLedgerError === true && Number(e.httpStatus) >= 400 &&
            Number(e.httpStatus) < 500) terminal(e);
        else transient(e);
      }
      if (f.kind === 'dep') {
        return sendMesh(p, 'exchange_deposit', {
          user_id: f.user_id, amount_cent: f.amount_cent, net_name: netNameOf(f.user_id),
          class_no: classOf(f.user_id), ref: f.ref
        }, { ref: f.ref }).then(function () {
          markFlow(f.ref, 'done', null);
          done++;
        }).catch(settle);
      }
      // 出金：主班命令幂等，重复发回放首次结果；成功后补本地发行（同一 ref 也幂等）。
      return sendMesh(p, 'exchange_withdraw', {
        user_id: f.user_id, amount_cent: f.amount_cent, net_name: netNameOf(f.user_id),
        class_no: classOf(f.user_id), ref: f.ref
      }, { ref: f.ref }).then(function () {
        localIssue(f.user_id, f.amount_cent, f.ref);
        markFlow(f.ref, 'done', null);
        done++;
      }).catch(settle);
    });
  });
  return chain.then(function () { return done; });
}

var infoCache = {};

function invalidate(uid) { try { delete infoCache[String(uid)]; } catch (e) {} }
function info(uid) {
  var key = String(uid);
  var hit = infoCache[key];
  if (hit && now() - hit.at < INFO_TTL) return Promise.resolve(hit.data);
  var base = {
    role: role(),
    member: isMember(),
    max_amount: fromCent(MAX_BRIDGE_CENT),
    flows: listFlows(uid, 10)
  };
  try {
    var mh = mesh().meshHealth();
    base.latency_ms = mh.rtt_ms;
    base.peer_class = mh.peer;
    base.net_ok = mh.ok;
  } catch (e) { /* 未组网 */ }
  if (!isMember()) {
    base.balance = null;
    infoCache[key] = { at: now(), data: base };
    return Promise.resolve(base);
  }
  var p = peer();
  if (!p) {
    base.balance = null;
    base.pending = true;
    return Promise.resolve(base);
  }
  return retryPending(uid, 3).then(function () {
    return sendMesh(p, 'exchange_balance', { user_id: key }, { ref: 'mesh:bal:' + key + ':' + now() });
  }).then(function (d) {
    base.balance = d && typeof d.balance === 'number' ? d.balance : fromCent(d && d.balance_cent);
    base.balance_cent = d && d.balance_cent;
    base.flows = listFlows(uid, 10);
    base.pending = base.flows.some(function (f) { return f.status === 'pending'; });
    infoCache[key] = { at: now(), data: base };
    return base;
  }).catch(function (e) {
    base.balance = null;
    base.error = e.message;
    base.pending = true;
    return base;
  });
}

// 全量重试所有 pending 流水（后台定时器用）。
// 关键：pending 出金 = 主班已 burn、本地未 issue，学生不打开 app 时钱一直悬空。
// 只靠 info() 触发重试不够——学生可能再也不来做证券，钱就永久丢了。
function retryAllPending(limit) {
  if (!isMember()) return Promise.resolve(0);
  ensureFlows();
  var rows = db.prepare([
    "SELECT DISTINCT user_id FROM xy_mesh_exchange_flows WHERE status = 'pending'",
    'ORDER BY id ASC LIMIT ?'
  ].join(' ')).all(Math.min(Math.max(Number(limit) || 20, 1), 100));
  if (!rows.length) return Promise.resolve(0);
  var chain = Promise.resolve();
  var total = 0;
  rows.forEach(function (r) {
    chain = chain.then(function () {
      return retryPending(r.user_id, 5).then(function (n) { total += n; }).catch(function () {});
    });
  });
  return chain.then(function () { return total; });
}

// 后台兜底重试：每 60 秒扫一次 pending，保证网络抖动导致的悬空资金最终到账。
// 句柄挂 global + 启动前先 clear，遵循项目红线（市场应用热挂载会泄漏模块级定时器）。
var SWEEP_INTERVAL_MS = 120 * 1000;
function startRetrySweeper() {
  if (!isMember()) return;
  if (global.__ciMeshExchangeSweeper) clearInterval(global.__ciMeshExchangeSweeper);
  global.__ciMeshExchangeSweeper = setInterval(function () {
    try {
      retryAllPending(20).then(function (n) {
        if (n > 0) console.log('[mesh-exchange] 后台重试补回 ' + n + ' 笔悬空流水');
      }).catch(function () {});
    } catch (e) { /* 定时器绝不能抛 */ }
  }, SWEEP_INTERVAL_MS);
  if (global.__ciMeshExchangeSweeper.unref) global.__ciMeshExchangeSweeper.unref();
}

// ---- 只读行情的短 TTL 缓存（2026-12-02）----
// 背景：把组网命令切到计费专线后，账单仍一天跑掉 1.2GB。查 xy_mesh_log 发现
// 24 小时 22636 次 exchange_call，其中 90% 是行情轮询：
//   overview 9170 次 × 实测 10.9KB、chart 4975、book 6131、history 1129。
// 行情是「大流量 + 弱实时」，本该走 Tailscale；但当前 DERP 中继 1.5-14s，
// 挪过去会让证券再次「加载不出来」。所以在从班侧加短 TTL 缓存止血：
// 同一用户重复轮询直接命中本地，跨班请求量可降 60-80%。
// 交易类 method 一律不缓存 —— 持仓/余额必须实时，绝不能脏读。
var READ_CACHE_TTL = {
  tick: 1500,            // 纯价格流：1.5s（配合前端 1.5s 跳动）
  overview: 20000,       // 配合前端 15s 轮询（原 12s）
  book: 20000,
  chart: 60000,          // K 线本来就是 1 分钟一根（原 30s）
  history: 60000,
  option_chain: 120000,
  option_list: 120000,
  margin_stats: 30000,
  margin_preview: 30000
};
// 响应不含个人数据的读方法 —— 缓存键去掉 uid，全班共享同一份并发请求（single-flight）。
// tick 只返回 {code, price, change_pct, pool_*}，天然无个人字段，是最该共享的一条。
var SHARED_READ = { tick: 1 };
var readCache = Object.create(null);
var readCacheN = 0;

// overview 里带「我的持仓/余额」，是用户私有快照：一旦发生交易必须立刻失效，
// 否则买入后 12 秒内还看到旧持仓（契约测试就是这么抓出来的）。
function clearUserCache(uid) {
  var u = String(uid) + '|';
  Object.keys(readCache).forEach(function (k) { if (k.indexOf(u) === 0) delete readCache[k]; });
  var tail = '|' + String(uid);
  Object.keys(stockCache).forEach(function (k) { if (k.indexOf(tail) === stockCache[k].length - tail.length) delete stockCache[k]; });
}

function proxy(method, uid, args) {
  var m = String(method || '');
  var ttl = READ_CACHE_TTL[m];
  invalidate(uid);
  var p = peer();
  if (!p) return Promise.reject(new Error('本班未配置为组网从班，统一交易由主班承载'));
  var payload = {
    method: m,
    user_id: String(uid),
    net_name: netNameOf(uid),
    args: Array.isArray(args) ? args : []
  };

  // 路由策略：所有只读方法（tick + 公共/私有行情）优先走云隧道，省专线 ¥0.7/GB；
  // 专线劣化时强制走云，避免空跑专线。交易类（无 TTL）仅走专线，安全第一。
  var target = p;
  if (ttl && cloudOk()) {
    // 有 TTL 的都是读操作，可安全走云隧道
    target = cloudPeer();
  } else if (dedicatedDegraded() && cloudAvailable() && ttl) {
    // 专线劣化：强制走云
    target = cloudPeer();
  }

  if (!ttl) {
    // 交易类：先清该用户的私有快照缓存，再执行
    clearUserCache(uid);
    return sendMesh(target, 'exchange_call', payload).catch(function (e) {
      if (target && target.class === 'cloud' && isNeverConnected(String((e && e.message) || e))) {
        markCloudFail();
      }
      throw e;
    });
  }

  var key = SHARED_READ[m]
    ? (m + '|' + JSON.stringify(payload.args))      // 公共读：全班一份
    : (String(uid) + '|' + m + '|' + JSON.stringify(payload.args));
  var hit = readCache[key];
  if (hit && (Date.now() - hit.at) < ttl) return hit.p;   // 单飞：连未完成的请求一起复用

  var pr = sendMesh(target, 'exchange_call', payload).catch(function (e) {
    if (target && target.class === 'cloud' && isNeverConnected(String((e && e.message) || e))) {
      markCloudFail();
    }
    if (readCache[key] && readCache[key].p === pr) { delete readCache[key]; readCacheN--; }
    throw e;
  });
  if (!hit) readCacheN++;
  readCache[key] = { at: Date.now(), p: pr };
  // 惰性清理：超过 20 万条时扫一次，只留 2 分钟内的（TTL 最长 60s）
  if (readCacheN > 200000) {
    var now = Date.now();
    Object.keys(readCache).forEach(function (k) {
      if (now - readCache[k].at > 120000) { delete readCache[k]; readCacheN--; }
    });
  }
  return pr;
}

module.exports = {
  role: role,
  isMember: isMember,
  ensureMirrorUser: ensureMirrorUser,
  mirrorBalance: mirrorBalance,
  masterBalance: masterBalance,
  masterDeposit: masterDeposit,
  masterWithdraw: masterWithdraw,
  masterCall: masterCall,
  deposit: deposit,
  withdraw: withdraw,
  retryPending: retryPending,
  retryAllPending: retryAllPending,
  startRetrySweeper: startRetrySweeper,
  startHealthProbe: startHealthProbe,
  pathStatus: pathStatus,
  info: info,
  invalidate: invalidate,
  proxy: proxy,
  masterStockProxy: masterStockProxy,
  masterStockMigrate: masterStockMigrate,
  proxyStock: proxyStock,
  listFlows: listFlows,
  MAX_BRIDGE_CENT: MAX_BRIDGE_CENT
};
