// 跨班红包 / 跨班找人（领取方一侧）
// ============================================================
// 红包的钱冻结在**发送者所在班**。跨班领取时：
//
//   1. 领取方班级落一条 pending（ref 幂等）—— 先记账再发请求，避免「钱过去了但没人认领」
//   2. POST 到发送方班级 /api/wallet/cross/packet/claim（HMAC 签名）
//   3. 发送方：分配金额 → 解冻 + 回收（钱离开那一本账）→ 记录领取（含 remote 标记）→ 回传金额
//   4. 领取方：mint 一笔等额给领取人（ref = xpacket:<班级>:<红包>:<学号>，天然幂等）
//
// 幂等性来自两端：
//   · 发送方 xy_packet_claim 有 (packet_id, user_id) 主键 → 重复请求返回同一金额
//   · 领取方 mint 的 ref 是确定的 → 重复 mint 不会加钱
// 因此「响应丢了」也能安全重试。
//
// 三种定位方式（locator，都放在信封的 code 字段里参与签名）：
//   · 'ABC123'      红包码（拼手气跨班红包）
//   · '新年快乐'    口令（口令红包；发送方按口令查找）
//   · 'pid:42'      发送方的红包 id（聊天卡片直带，指定红包用这个）
//
// 另提供 whois：按学号问「这个人在哪个班」，给转账选人用（xy_user_home 做缓存）。

var crypto = require('crypto');
var db = require('../utils/db');
var xy = require('./xueyuan');
var peers = require('./peers');
var crossPay = require('./cross-pay');
var yuanbao = require('./yuanbao');
var payCode = require('./pay-code');
var cashbook = require('../ledger/cashbook');

var RETRY_GAP = 10 * 1000;      // 后台重试基础间隔（指数退避：10s→20s→40s…上限 5 分钟）
var RETRY_TICK = 5 * 1000;      // 重试循环扫描频率
var MAX_ATTEMPTS = 30;          // 领取接口幂等，重试是安全的
var HINT_TTL = 30 * 60 * 1000;
// 卡片 base → 归属班。发送方浏览器的 origin 可能对别的班不可达（LAN/nip.io），
// 首次回退成功后记住「这张卡片该问谁」，之后同源卡片不再白等一次超时。
var hintCache = Object.create(null);
var ready = false;
var retryTimer = null;
var retrying = false;

function ensure() {
  if (ready) return;
  db.exec(`
CREATE TABLE IF NOT EXISTS xy_cross_packet (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  packet_id INTEGER,
  owner_server TEXT,
  owner_base TEXT NOT NULL,
  code TEXT NOT NULL,
  user_id TEXT NOT NULL,
  amount_cent INTEGER,
  cash_cent INTEGER NOT NULL DEFAULT 0,
  grant_cent INTEGER NOT NULL DEFAULT 0,
  legacy INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  sender_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_xy_cross_packet_user ON xy_cross_packet(user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_xy_cross_packet_status ON xy_cross_packet(status, updated_at);

CREATE TABLE IF NOT EXISTS xy_user_home (
  user_id TEXT PRIMARY KEY,
  server_id TEXT,
  base_url TEXT NOT NULL,
  name TEXT,
  last_seen INTEGER NOT NULL
);
`);
  // 老库没有按池拆分列：补账会按「整笔 CASH」入账，既污染兑付敞口又破坏 I2。
  // 迁移 038 负责正式升级，这里再兜一次底（服务可能被单独加载而没跑迁移）。
  addColumn('xy_cross_packet', 'cash_cent', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('xy_cross_packet', 'grant_cent', 'INTEGER NOT NULL DEFAULT 0');
  addColumn('xy_cross_packet', 'legacy', 'INTEGER NOT NULL DEFAULT 0');
  // 口令红包：领取人输入的口令必须原样带给发送方，不能拿 locator（红包码/pid）顶替。
  // 旧版 attempt() 把 row.code 当 phrase 发出去，口令红包必然「口令不对」→ 永远领不到，
  // 跨班口令红包彻底不可用（数据库里一片 failed）。这里把用户口令落库，重试也不丢。
  addColumn('xy_cross_packet', 'phrase', 'TEXT');
  ready = true;
}

function addColumn(table, col, decl) {
  try {
    var cols = db.prepare('PRAGMA table_info(' + table + ')').all();
    for (var i = 0; i < cols.length; i++) { if (cols[i].name === col) return; }
    db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + col + ' ' + decl);
  } catch (e) { /* 并发/已存在都忽略 */ }
}

function nowMs() { return Date.now(); }
function normCode(c) { return String(c || '').trim().toUpperCase(); }

// 领取人昵称（发给对方班展示用）。本班查不到（理论上不会）退学号尾号。
function userNameOf(uid) {
  try {
    var r = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(String(uid || ''));
    if (r) return r.net_name || r.real_name || String(uid).slice(-4);
  } catch (e) { /* 忽略 */ }
  return String(uid || '').slice(-4);
}

// ---- 签名（与 cross-pay 共用 RELAY_SECRET，但用独立 canonical）----
function canonical(p) {
  return [
    'xpk1',
    String(p.ts || ''),
    String(p.kind || ''),
    String(p.ref || ''),
    String(p.code || ''),
    String(p.claimer || ''),
    String(p.from_server || ''),
    String(p.from_base || ''),
    String(p.phrase || '')
  ].join('|');
}

function sign(p) { return crossPay.rawSign(canonical(p)); }

function envelope(kind, extra) {
  var p = {
    ts: nowMs(),
    kind: kind,
    ref: extra.ref || '',
    code: extra.code || '',
    claimer: extra.claimer || '',
    from_server: peers.serverId(),
    from_base: peers.localBaseHint() || '',
    phrase: extra.phrase || ''
  };
  // 领取人昵称：仅展示用途，不参与签名 canonical（老对端没有这个字段也能验签通过）。
  // 发送方看「谁领了」就靠它 —— 以前 receiveClaim 恒传 ''，remote_name 全部落空，
  // 跨班领取记录只能显示学号尾号（实测 8 条 remote_name 全为空串）。
  if (extra.claimer_name) p.claimer_name = String(extra.claimer_name).slice(0, 30);
  p.sig = sign(p);
  return p;
}

function pidLocator(packetId) { return 'pid:' + packetId; }
function isPid(s) { return /^pid:\d+$/.test(String(s || '')); }
function pidOf(s) { return parseInt(String(s).slice(4), 10); }

// 探测某班是否持有这个红包（locator：红包码 / 口令 / pid:xx）
// 用短超时：卡片里的 base 是**发送方浏览器的 origin**，跨班时往往是对方班局域网地址，
// 从本班不可达。旧版等满 8 秒超时才回退问登记表 —— 每笔跨班领取白等 8 秒，就是「特别慢」。
// probe 只读且带签名，问错地址最多多一次 404。1.5s 足够覆盖 VPN/局域网往返
//（Tailscale 实测 <100ms；配合 60s 负缓存，不可达地址也只会白等这一次）。
var PROBE_TIMEOUT = 1500;

async function probe(base, locator) {
  try {
    var body = envelope('probe', { code: locator });
    var r = await crossPay.postJson(base, '/api/wallet/cross/packet/probe', body, PROBE_TIMEOUT);
    if (r.status === 200 && r.body && r.body.code === 200 && r.body.data && r.body.data.packet) {
      // 地址可达且有这个红包
      return { ok: true, unreachable: false, data: r.body.data };
    }
    // 地址可达但没有这个红包（200 之外的 4xx 也算可达）——不算 dead hint
    return { ok: false, unreachable: false, data: null };
  } catch (e) {
    // 连接层失败：超时 / 拒绝 / DNS 解析失败 —— 这才是「地址从本班不可达」
    return { ok: false, unreachable: true, data: null, error: e && e.message };
  }
}

// 找到红包归属：显式给了 base 就直接问；否则问登记表里的所有班。
// 登记表为空时**降级**：从 RELAY_SERVERS 推导候选（relay 主机的 9001 主实例）。
// 背景：_xy_peer 只能靠 WALLET_PEERS 种子或历史往来「学习」，新装机/没配种子的班
// 这张表是空的 —— 跨班转账能通（地址随收款码 token 走）而跨班红包永远「对方班级
// 离线」。probe 只读且带 HMAC 签名，多问一个无主的地址只是多一次 404，无副作用；
// 一旦命中立即 upsert 进登记表，下次就是正路。
function relayCandidates() {
  var out = [];
  var raw = process.env.RELAY_SERVERS || '';
  String(raw).split(',').forEach(function (s) {
    var m = String(s || '').trim().match(/^wss?:\/\/([^\/:]+):(\d+)/);
    if (m && m[1]) {
      var base = 'http://' + m[1] + ':9001';
      if (out.indexOf(base) === -1 && base !== peers.localBaseHint()) out.push(base);
    }
  });
  return out;
}

// 「这个地址 60 秒内探测不到任何红包」的负缓存。
// 卡片 base 常是发送方浏览器的 origin（对方班局域网地址），从本班永远打不通；
// 旧版每笔领取都对同一个不可达地址白等一轮超时 —— 「跨班红包特别慢」的第二主因。
// 注意只缓存「连接失败/超时」这种确定性不可达，不缓存「红包不存在」：
// 后者可能只是这张卡片碰巧没找到，换个红包同一个地址还是应该再问。
var DEAD_HINT_TTL = 60 * 1000;
var deadHints = Object.create(null);

function rememberDeadHint(base) {
  var b = peers.normalizeBase(base || '');
  if (!b) return;
  deadHints[b] = nowMs();
}
function isDeadHint(base) {
  var b = peers.normalizeBase(base || '');
  if (!b) return false;
  var at = deadHints[b];
  if (!at) return false;
  if (nowMs() - at > DEAD_HINT_TTL) { delete deadHints[b]; return false; }
  return true;
}

async function resolveOwner(locator, baseHint, serverIdHint, opts) {
  ensure();
  var o = opts || {};
  var hint = peers.normalizeBase(baseHint || '');

  // ---- 第 0 步：已知归属班（卡片/调用方带 server_id）→ 直接问登记表里的地址 ----
  // 这是最快路径：红包卡片里就写着签发班级，一次 RTT 直接命中。
  // trustServerId=true（领取场景）：server_id 来自签发班 create() 的响应，权威可信
  // —— 红包必然在那个班，再 probe 一次纯属多一个往返。
  // SQLite AUTOINCREMENT 不复用 id，所以不存在「那个班有同 id 的其他红包」。
  // 地址择优：该班可能有多个地址（局域网 1-5ms / Tailscale 1000ms+），暖连接循环
  // 每 45s 实测一遍延迟 —— 有「最近测通」的用最快的，没有就并行问所有候选。
  var sid = String(serverIdHint || '').trim();
  var sidTriedBase = '';   // 第 0 步问过、但没命中的地址，第 2 步不再重复问
  if (sid && sid !== peers.serverId()) {
    var best = peers.bestBaseOf(sid);
    if (o.trustServerId && best) return { base_url: best.base_url, server_id: sid, packet: null };
    // 非直领路径：先问「最近实测最快」的地址，而不是 xy_peer 里那条主地址。
    // 主地址可能是局域网 IP（防火墙没放行）—— 白等 1.5s 探测超时才轮到别的候选。
    var known = best || peers.byServer(sid);
    if (known && known.base_url) {
      sidTriedBase = peers.normalizeBase(known.base_url);
      var kr = await probe(known.base_url, locator);
      if (kr.ok) {
        var kd = kr.data;
        return { base_url: known.base_url, server_id: (kd.packet && kd.packet.server_id) || kd.server_id || sid, packet: kd.packet };
      }
      if (kr.unreachable) rememberDeadHint(sidTriedBase);
    }
  }

  var list = peers.list();
  if (process.env.WALLET_DEBUG) {
    console.error('[packet-cross] resolve locator=' + locator + ' hint=' + (hint || '-') + ' peers=' + list.length);
  }

  // ---- 第 1 步：hint 重定向缓存（同源卡片上次问到了谁，这次直接问谁）----
  // hintCache[hint] = { base: 真正持有该源卡片的班, ... }。命中通常一次 RTT 就拿到红包。
  if (hint) {
    var cached = hintCache[hint];
    if (cached && nowMs() - cached.at > HINT_TTL) { delete hintCache[hint]; cached = null; }
    if (cached && cached.base && cached.base !== hint) {
      var dc = await probe(cached.base, locator);
      if (dc.ok) return { base_url: cached.base, server_id: (dc.data.packet && dc.data.packet.server_id) || dc.data.server_id || cached.server_id, packet: dc.data.packet };
      delete hintCache[hint];
    }
  }

  // ---- 第 2 步：所有候选**并行**探测（hint + 登记表 + relay 推导），不再串行白等 ----
  // 候选去重：hint 优先级最高（同 RTT 下先解它的 promise），其余按登记表排序。
  // pid 定位会撞号：并行问所有班时，若多个班都有同 id 红包，可能出现「猜错班」。
  // 规避：hint 命中的优先级最高（卡片本身就是发送班签的）；hint 没命中时，
  // 若有多个班都命中（罕见），优先返回 server_id 明确、且登记表里 last_seen 新的。
  var candidates = [];
  var seen = {};
  function addCandidate(base, serverId, priority) {
    var b = peers.normalizeBase(base || '');
    if (!b || seen[b]) return;
    seen[b] = true;
    if (b === peers.localBaseHint()) return;   // 自己不用问
    if (b === sidTriedBase) return;            // 第 0 步问过没命中，不重复问
    if (isDeadHint(b)) return;                 // 刚刚确认过不可达
    candidates.push({ base: b, server_id: serverId || '', priority: priority });
  }
  if (hint) addCandidate(hint, '', 0);
  // 每个班的所有候选地址都进池（局域网 + Tailscale 并存时都试，
  // 先命中的就是通的；暖连接循环随后会把慢地址沉到后面）
  if (peers.allBases) {
    var allB = peers.allBases();
    for (var ab = 0; ab < allB.length; ab++) {
      if (allB[ab].server_id === peers.serverId()) continue;
      // 最近测通且延迟低的优先（priority 1）；未知/失败的排后面（priority 1.5 → 用 1 保持同等）
      addCandidate(allB[ab].base_url, allB[ab].server_id, 1);
    }
  } else {
    for (var li = 0; li < list.length; li++) {
      if (list[li].server_id === peers.serverId()) continue;
      addCandidate(list[li].base_url, list[li].server_id, 1);
    }
  }
  var relays = relayCandidates();
  for (var ri = 0; ri < relays.length; ri++) addCandidate(relays[ri], '', 2);
  candidates.sort(function (a, b) { return a.priority - b.priority; });

  if (process.env.WALLET_DEBUG) {
    console.error('[packet-cross] parallel probing ' + candidates.length + ' candidates: ' +
      candidates.map(function (c) { return c.base + '#' + c.priority; }).join(', '));
  }

  // 一次性并行探测：probe 内部不发散错误，返回 { ok, unreachable }。
  // unreachable=true 的地址记进 60 秒负缓存，后续领取不再白等超时。
  //
  // ⚠️ 关键：不能 await Promise.all —— 那是「等最慢的一个」。
  //    卡片 origin 不可达时要 1.5s 才超时，而对端登记表地址 100ms 就应答了，
  //    旧写法为了等那个必然失败的探测，白拖 1.5s，正是「点了领取半天没反应」的主因。
  //    现在改为「首个成功命中即返回」：hint 命中优先级最高（给 250ms 宽限期，
  //    局域网内 hint 一般 <50ms 就回），宽限期内 hint 没动静就用先到的其它命中。
  var hintIndex = -1;
  for (var ci = 0; ci < candidates.length; ci++) { if (candidates[ci].priority === 0) { hintIndex = ci; break; } }

  var GRACE_MS = 250;
  var hit = await new Promise(function (resolve) {
    var settled = false;
    var left = candidates.length;
    var hintDone = hintIndex < 0;   // 没有 hint 候选 → 无需宽限
    if (!left) return resolve(null);
    function finish(v) { if (!settled) { settled = true; resolve(v); } }
    candidates.forEach(function (c, idx) {
      probe(c.base, locator).then(function (res) {
        var one = null;
        if (res.unreachable) {
          rememberDeadHint(c.base);
        } else if (res.ok) {
          var d = res.data;
          if (!c.server_id) peers.upsert(d.server_id || c.base, c.base, '', 'packet-fallback');
          one = { base_url: c.base, server_id: d.server_id || c.server_id || '', packet: d.packet, priority: c.priority };
        }
        if (idx === hintIndex) hintDone = true;
        if (!one) {
          if (--left === 0) finish(null);
          return;
        }
        if (idx === hintIndex) return finish(one);       // hint 命中：最高优先级，立即用
        if (hintDone) return finish(one);                // hint 已确定没命中 → 直接用先到的
        // hint 还没出结果：给 hint 一个宽限期，避免 pid 撞号时误选别的班
        setTimeout(function () { finish(one); }, GRACE_MS);
        // 宽限期内 hint 若命中，会由上面 finish(one) 抢先（settled 保护）
      }, function () {
        if (idx === hintIndex) hintDone = true;
        if (--left === 0 && !settled) finish(null);
      });
    });
  });

  if (!hit) return null;

  if (hint && hit.base_url !== hint) {
    hintCache[hint] = { base: hit.base_url, server_id: hit.server_id || '', at: nowMs() };
  }
  return { base_url: hit.base_url, server_id: hit.server_id, packet: hit.packet };
}

// probe 回来的归属是不是本班自己（base 可能只是本班的另一个访问别名）
function isSelfOwner(owner) {
  if (!owner) return false;
  var sid = String(owner.server_id || '');
  var mine = peers.serverId();
  if (sid && sid !== 'local' && sid === mine) return true;
  var base = peers.normalizeBase(owner.base_url || '');
  var local = peers.localBaseHint();
  return !!base && !!local && base === local;
}

// 红包预览（本班 / 外班同一个入口）。
// ⚠️ 以前 /wallet/packet/info 里有一段「只给了 code、没给 phrase 就立刻报不存在」的短路：
//    跨班拼手气红包恰恰只有 6 位 code、没有 phrase，于是**永远查不到外班红包**。
//    查找逻辑必须只有这一份，路由不再自己拼判断。
async function lookup(locatorRaw, viewerId, baseHint, serverIdHint) {
  ensure();
  var locator = String(locatorRaw || '').trim();
  if (!locator) throw new Error('缺少红包码或口令');

  var local = findLocalPacket(locator);
  if (local) {
    var pv = yuanbao.preview(local, viewerId);
    pv.cross = false;
    return pv;
  }
  var owner = await resolveOwner(locator, baseHint, serverIdHint);
  if (!owner) throw new Error('红包码不存在、已过期，或对方班级当前离线');
  var p = owner.packet || {};
  p.cross = true;
  p.server_id = owner.server_id || p.server_id || '';
  p.base_url = owner.base_url;
  return p;
}

// 对端领取成功后，在本班 mint 等额学元。pool 由发送方班级回传（cash/grant），
// ref 带池后缀保证两笔入账各自幂等；老对端不返回拆分会走 legacy（无后缀，保持旧 ref）。
function mintFor(row, amountCent, pool, packetId, note, senderName, refSuffix) {
  var ref = 'xpacket:' + (row.owner_server || row.owner_base) + ':' + packetId + ':' + row.user_id + (refSuffix || '');
  var isCash = pool === 'cash';
  var r = xy.mint({
    to: row.user_id,
    amountCent: amountCent,
    pool: isCash ? 'cash' : 'grant',
    kind: 'transfer',
    ref: ref,
    app: 'wallet',
    memo: '跨班红包 · ' + (note || senderName || '同学')
  });
  // CASH 是可兑付的真金。跨班 mint 等于本班多了一笔兑付义务，
  // 必须同步记进真金台账，否则 I2「账面现金 ≡ 负债」立刻被打破。
  if (isCash) {
    cashbook.record({
      tx_id: r && r.tx_id,
      type: 'cross_in',
      amount_cent: amountCent,
      ref: ref + ':cashbook',
      note: '跨班红包转入（对端已回收等额真金）'
    });
  }
  return r;
}

// 对一条 pending 记录再试一次：请求发送方 → 拿到金额 → 本地入账
// timeoutMs 可选：claimRemote 按剩余预算收紧，保证整笔领取不超过前端 10s。
var CLAIM_TIMEOUT = 6000;

async function attempt(row, timeoutMs) {
  ensure();
  // 口令优先用落库的（重试场景）；没存过的老记录退回旧行为（把 locator 当口令），
  // 至少拼手气/指定红包不受影响。新记录在 claimRemote 里都会带 phrase。
  var storedPhrase = String(row.phrase || '');
  var fallbackPhrase = isPid(row.code) ? '' : row.code;
  var payload = envelope('claim', {
    ref: row.ref,
    code: row.code,
    claimer: row.user_id,
    phrase: storedPhrase || fallbackPhrase,
    // 领取人昵称随请求带上（展示用，不参与签名）——发送方据此显示「谁领了」
    claimer_name: userNameOf(row.user_id)
  });

  var t0 = nowMs();
  var r;
  try {
    r = await crossPay.postJson(row.owner_base, '/api/wallet/cross/packet/claim', payload,
      Math.max(1000, Number(timeoutMs) || CLAIM_TIMEOUT));
  } catch (e) {
    var spent = nowMs() - t0;
    bumpAttempt(row.ref, '网络异常：' + (e.message || '未知'));
    // transient = 快速失败（连接拒绝/断链，几十毫秒就返回）→ 可以当场重试；
    // 超时类失败（等满 6s 才断）不是 transient —— 重试只会把整笔领取拖过前端 10s 限制。
    return { pending: true, message: '班级之间网络不稳定，红包正在自动重试', transient: spent < 1500 };
  }

  var body = r.body || {};
  if (r.status === 200 && body.code === 200 && body.data) {
    var d = body.data;
    var amountCent = Math.round(Number(d.amount_cent) || 0);
    if (!(amountCent > 0)) {
      markFailed(row.ref, '对端返回金额异常');
      throw new Error('对端返回金额异常');
    }
    if (d.server_id) peers.upsert(d.server_id, row.owner_base, '', 'packet');

    // 按发送方回传的资金池拆分入账；老对端没有拆分字段时按充值学元整笔入账，
    // 且沿用旧 ref，避免历史 pending 重试时重复发放。
    var cashCent = 0;
    var grantCent = 0;
    var legacy = typeof d.cash_cent === 'undefined' && typeof d.grant_cent === 'undefined';
    if (legacy) {
      cashCent = amountCent;
    } else {
      cashCent = Math.max(0, Math.round(Number(d.cash_cent) || 0));
      grantCent = Math.max(0, Math.round(Number(d.grant_cent) || 0));
      if (cashCent + grantCent !== amountCent) {   // 对端拆分异常时以金额正确优先
        cashCent = amountCent;
        grantCent = 0;
      }
    }
    // 先把「拿到多少钱、按什么池拆」落库，再入账。
    // 入账（幂等）：即使这一步失败，记录已是 assigned，后台会按同一份拆分补账。
    db.prepare([
      "UPDATE xy_cross_packet SET packet_id = ?, owner_server = ?,",
      "  amount_cent = ?, cash_cent = ?, grant_cent = ?, legacy = ?,",
      "  note = ?, sender_name = ?, status = 'assigned', error = NULL, updated_at = ? WHERE ref = ?"
    ].join('\n')).run(d.packet_id || null, d.server_id || row.owner_server || '',
      amountCent, cashCent, grantCent, legacy ? 1 : 0,
      String(d.note || '').slice(0, 40), String(d.sender_name || '').slice(0, 30), nowMs(), row.ref);

    var rowFor = { owner_server: d.server_id || row.owner_server, owner_base: row.owner_base, user_id: row.user_id };
    if (cashCent > 0) mintFor(rowFor, cashCent, 'cash', d.packet_id, d.note, d.sender_name, legacy ? '' : ':cash');
    if (grantCent > 0) mintFor(rowFor, grantCent, 'grant', d.packet_id, d.note, d.sender_name, legacy ? '' : ':grant');
    db.prepare("UPDATE xy_cross_packet SET status = 'paid', updated_at = ? WHERE ref = ?").run(nowMs(), row.ref);

    return {
      amount: xy.fromCent(amountCent),
      amount_cent: amountCent,
      duplicate: !!d.duplicate,
      note: d.note || '',
      sender_name: d.sender_name || '',
      packet_id: d.packet_id,
      remote: true
    };
  }

  // 4xx = 明确的业务拒绝（领完/过期/自己发/口令错/不是发给你/签名错），重试没意义
  if (r.status >= 400 && r.status < 500) {
    var msg = body.message || '领取失败';
    markFailed(row.ref, msg);
    var err = new Error(msg);
    err.terminal = true;
    throw err;
  }

  bumpAttempt(row.ref, body.message || ('对端返回 ' + r.status));
  return { pending: true, message: '对端暂时没有响应，红包正在自动重试' };
}

function bumpAttempt(ref, error) {
  try {
    db.prepare('UPDATE xy_cross_packet SET attempts = attempts + 1, error = ?, updated_at = ? WHERE ref = ?')
      .run(String(error || '').slice(0, 160), nowMs(), ref);
  } catch (e) { /* 忽略 */ }
}

function markFailed(ref, error) {
  try {
    db.prepare("UPDATE xy_cross_packet SET status = 'failed', error = ?, updated_at = ? WHERE ref = ?")
      .run(String(error || '').slice(0, 160), nowMs(), ref);
  } catch (e) { /* 忽略 */ }
}

function claimLocal(local, uid, phrase, locator) {
  if (String(local.sender) === uid) throw new Error('不能领自己发的红包');
  // 口令红包：用户输入的 phrase 优先；没输入时才用 locator 猜（口令当 locator 查的场景）。
  // 旧版 phrase || locator 把「红包码」当口令传给 yuanbao.claim，本班口令红包同样翻车。
  var res = yuanbao.claim(local.id, uid, 'wallet', {
    phrase: (phrase || '').trim() || (isPid(locator) ? '' : locator)
  });
  return {
    amount: res.amount, amount_cent: res.amount_cent, duplicate: !!res.duplicate,
    note: res.note || '', sender_name: yuanbao.userName(res.sender), local: true, kind: res.kind
  };
}

// ---- 对外：领取跨班红包 ----
// opts: { userId, code?, phrase?, packetId?, base? } —— 三选一
async function claimRemote(opts) {
  ensure();
  var uid = String(opts.userId || '');
  var locator = '';
  if (opts.packetId) locator = pidLocator(opts.packetId);
  else if (opts.code) locator = normCode(opts.code);
  else if (opts.phrase) locator = String(opts.phrase).trim();
  if (!locator) throw new Error('缺少红包定位信息');
  if (!isPid(locator) && locator.length > 24) throw new Error('红包码或口令太长');

  // 调用方明确给了对端地址 → 这个红包一定在外班。
  // 否则 pid:42 这种 locator 会先按「本班 id=42 的红包」命中一张完全无关的单子，
  // 领到别人的钱（两个班的 xy_packet.id 各自自增，撞号非常常见）。
  var hint = peers.normalizeBase(opts.baseHint || '');
  var forceRemote = !!hint && hint !== peers.localBaseHint();
  // 卡片带 server_id 且不是本班 → 一定外班（pid 撞号的规避同上）
  var sidHint = String(opts.serverId || '').trim();
  if (sidHint && sidHint !== peers.serverId()) forceRemote = true;

  var local = forceRemote ? null : findLocalPacket(locator);
  if (local) return claimLocal(local, uid, opts.phrase, locator);

  // 领取场景 trustServerId：卡片带的 server_id 权威可信（create 响应给的），
  // 跳过 probe 直接领取，省一个往返（Tailscale 上 ~280ms，抢红包就是拼这个）。
  var owner = await resolveOwner(locator, hint, sidHint, { trustServerId: true });
  if (!owner) throw new Error('红包不存在、已过期，或对方班级当前离线');

  // 卡片 base 可能是本班的另一个访问别名（LAN IP / nip.io / Tailscale）。
  // 这种情况必须按本班领取：走跨班会 burn + mint 两次，还会写一条假的
  // 真金 cross_in，I2「账面现金 ≡ 负债」立刻破。
  if (isSelfOwner(owner)) {
    var mine = findLocalPacket(locator);
    if (!mine) throw new Error('红包不存在或已过期');
    return claimLocal(mine, uid, opts.phrase, locator);
  }

  var ref = 'xq:' + uid + ':' + crypto.randomBytes(6).toString('hex');
  var t = nowMs();
  db.prepare([
    'INSERT INTO xy_cross_packet (ref, owner_server, owner_base, code, phrase, user_id, status, attempts, created_at, updated_at)',
    "VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)"
  ].join('\n')).run(ref, owner.server_id || '', owner.base_url, locator,
    String(opts.phrase || '').slice(0, 24), uid, t, t);

  var row = db.prepare('SELECT * FROM xy_cross_packet WHERE ref = ?').get(ref);
  // 整笔领取的时间预算：探测已经花掉一部分，剩余留给「首次尝试 + 当场重试」，
  // 总时长必须明显小于前端 axios 的 10s，否则用户看到超时但钱其实到了。
  var deadline = nowMs() + 8500;
  var out = await attempt(row, Math.min(CLAIM_TIMEOUT, deadline - nowMs()));

  // 直领用的是「暖连接实测最快」的地址，正常不会错；但拓扑会变（局域网刚被防火墙拦、
  // DHCP 换了 IP、对端换了端口）。瞬时失败（连接拒绝/断链，几十毫秒返回）说明地址死了，
  // 重新并行探测一次换到能通的地址再抢 —— 不能盯死一个地址把整笔领取拖到超时。
  if (out && out.pending && out.transient) {
    try {
      var owner2 = await resolveOwner(locator, '', sidHint, {});
      var base2 = owner2 && peers.normalizeBase(owner2.base_url);
      if (base2 && base2 !== peers.normalizeBase(row.owner_base)) {
        db.prepare([
          'UPDATE xy_cross_packet SET owner_base = ?,',
          "  owner_server = COALESCE(NULLIF(?, ''), owner_server) WHERE ref = ?"
        ].join('\n')).run(owner2.base_url, owner2.server_id || '', ref);
        row = db.prepare('SELECT * FROM xy_cross_packet WHERE ref = ?').get(ref);
        out = await attempt(row, Math.min(CLAIM_TIMEOUT, deadline - nowMs()));
      }
    } catch (e) { /* 探测失败就按原地址重试 */ }
  }

  // 首次尝试「瞬时失败」（连接被拒/断链，通常几十毫秒就返回）→ 当场再抢。
  // 旧版把 pending 丢给 60s 后台循环，学生盯着「正在自动重试」干等一分钟，
  // 红包早被别人抢完。对端幂等（同 ref 返回同一金额），当场重试完全安全。
  // 注意：超时类失败（等了 6s 才断）不再重试 —— 预算已经用掉，重试只会让前端先超时。
  for (var rt = 0; rt < 2 && out && out.pending && out.transient; rt++) {
    var remain = deadline - nowMs();
    if (remain < 1200) break;
    await new Promise(function (r2) { setTimeout(r2, 400); });
    var rowNow = db.prepare('SELECT * FROM xy_cross_packet WHERE ref = ?').get(ref);
    if (!rowNow || rowNow.status !== 'pending') break;
    try {
      out = await attempt(rowNow, Math.min(CLAIM_TIMEOUT, deadline - nowMs()));
    } catch (e) { break; }
  }
  if (out && out.pending) return out;
  return out;
}

// ---- 后台补账 ----
async function retryOnce() {
  ensure();
  if (retrying) return 0;
  retrying = true;
  var done = 0;
  try {
    // 1) 还没拿到金额的：重发请求（发送方幂等，重复请求返回同一金额）
    //    退避策略：尝试次数越多间隔越长（10s/20s/40s/80s…，上限 5 分钟），
    //    既不会像旧版那样 60s 一次让用户干等，也不会对持续离线的班疯狂重试。
    var pendingRows = db.prepare([
      "SELECT * FROM xy_cross_packet WHERE status = 'pending' AND attempts < ?",
      'ORDER BY id ASC LIMIT 10'
    ].join('\n')).all(MAX_ATTEMPTS);
    var now = nowMs();
    for (var i = 0; i < pendingRows.length; i++) {
      var pr = pendingRows[i];
      var backoff = Math.min(5 * 60 * 1000, RETRY_GAP * Math.pow(2, Math.min(pr.attempts, 5)));
      if (now - pr.updated_at < backoff) continue;
      try { await attempt(pr); done++; } catch (e) { /* 已记录 */ }
    }

    // 2) 已拿到金额但本地没入账成功的：补 mint（ref 幂等）
    var assigned = db.prepare([
      "SELECT * FROM xy_cross_packet WHERE status = 'assigned' AND updated_at <= ?",
      'ORDER BY id ASC LIMIT 20'
    ].join('\n')).all(nowMs() - 5000);
    for (var j = 0; j < assigned.length; j++) {
      var a = assigned[j];
      try {
        // 以前这里把 (packet_id, note, sender_name) 当成 (pool, packetId, note) 传进 mintFor，
        // 补账会按错误资产、错误 ref 再发一遍钱 —— 幂等失效 + 池子串账。
        // 现在一律复用落库时保存的拆分，与 attempt() 用完全相同的参数。
        var legacyRow = !!a.legacy;
        var cash = Math.max(0, Number(a.cash_cent) || 0);
        var grant = Math.max(0, Number(a.grant_cent) || 0);
        if (cash + grant !== (Number(a.amount_cent) || 0)) {
          cash = Number(a.amount_cent) || 0;
          grant = 0;
          legacyRow = true;
        }
        var rowFor = { owner_server: a.owner_server, owner_base: a.owner_base, user_id: a.user_id };
        if (cash > 0) mintFor(rowFor, cash, 'cash', a.packet_id, a.note, a.sender_name, legacyRow ? '' : ':cash');
        if (grant > 0) mintFor(rowFor, grant, 'grant', a.packet_id, a.note, a.sender_name, legacyRow ? '' : ':grant');
        db.prepare("UPDATE xy_cross_packet SET status = 'paid', updated_at = ? WHERE ref = ?").run(nowMs(), a.ref);
        done++;
      } catch (e) {
        bumpAttempt(a.ref, '入账失败：' + e.message);
      }
    }
  } catch (e) {
    console.error('[packet-cross] 重试失败:', e.message);
  } finally {
    retrying = false;
  }
  return done;
}

function startRetryLoop() {
  if (retryTimer) return;
  retryTimer = setInterval(function () {
    retryOnce().catch(function () { /* 已记录 */ });
  }, RETRY_TICK);
  if (retryTimer.unref) retryTimer.unref();
}

// 我跨班领到的（用于钱包「我领到的」合并展示）
function list(userId, limit) {
  ensure();
  var n = Math.min(Math.max(parseInt(limit, 10) || 10, 1), 50);
  return db.prepare([
    "SELECT * FROM xy_cross_packet WHERE user_id = ? AND status IN ('paid','assigned')",
    'ORDER BY id DESC LIMIT ?'
  ].join('\n')).all(String(userId), n).map(function (r) {
    return {
      id: r.packet_id,
      ref: r.ref,
      amount: xy.fromCent(r.amount_cent || 0),
      note: r.note || '',
      sender_name: r.sender_name || '',
      scope: 'cross',
      remote: true,
      created_at: r.updated_at
    };
  });
}

// ================= 发送方班级：处理对端请求 =================
// 返回 { code, message, data }，与 cross-pay.receive 保持同一种形状

var SIG_WINDOW = 5 * 60 * 1000;

function checkEnvelope(p) {
  var ts = parseInt(p && p.ts, 10) || 0;
  if (!ts || Math.abs(nowMs() - ts) > SIG_WINDOW) return { code: 400, message: '请求已过期（检查两个班级的时钟）' };
  if (!crossPay.rawVerify(canonical(p), p.sig)) return { code: 403, message: '签名校验失败' };
  return null;
}

function findLocalPacket(locator) {
  if (isPid(locator)) {
    return db.prepare('SELECT * FROM xy_packet WHERE id = ?').get(pidOf(locator)) || null;
  }
  return yuanbao.findByCode(locator) || yuanbao.findByPhrase(locator);
}

// 探测：这个红包是不是我的
function receiveProbe(payload) {
  ensure();
  var p = payload || {};
  var bad = checkEnvelope(p);
  if (bad) return bad;
  var packet = findLocalPacket(p.code);
  if (!packet) {
    // 口令查找失败时不能只说「不存在」——很可能是输错口令
    return { code: 404, message: isPid(p.code) ? '红包不存在' : '红包不存在、已领完，或口令不对' };
  }
  return {
    code: 200,
    message: 'ok',
    data: {
      server_id: peers.serverId(),
      packet: yuanbao.preview(packet, p.claimer || '')
    }
  };
}

// 领取：分配 + 解冻回收 + 记录（重复请求返回同一金额）
function receiveClaim(payload) {
  ensure();
  var p = payload || {};
  var bad = checkEnvelope(p);
  if (bad) return bad;
  var claimer = String(p.claimer || '').trim();
  if (!/^\d{4,12}$/.test(claimer)) return { code: 400, message: '领取人学号不合法' };
  if (p.from_server && p.from_base) peers.upsert(p.from_server, p.from_base, '', 'packet-in');

  var packet = findLocalPacket(p.code);
  if (!packet) return { code: 404, message: '红包不存在或已过期' };

  try {
    var phraseIn = String(p.phrase || '').trim() || (isPid(p.code) ? '' : String(p.code || '').trim());
    // 领取人昵称：优先用对端信封带来的（领取方最有发言权），
    // 其次查本班镜像用户；纯数字昵称等于没名字（学号当昵称的账号），
    // 都不算 —— 显示「外班同学」，别让发送方只看到一串学号。
    function looksLikeBareId(s) { return /^\d{4,12}$/.test(String(s || '').trim()); }
    var claimerName = String(p.claimer_name || '').trim();
    if (!claimerName || looksLikeBareId(claimerName)) {
      claimerName = '';
      try {
        var cu = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(claimer);
        var ln = cu ? (cu.net_name || cu.real_name || '') : '';
        if (ln && !looksLikeBareId(ln)) claimerName = String(ln);
      } catch (e2) { /* 忽略 */ }
    }
    if (!claimerName) claimerName = '外班同学 ' + claimer.slice(-4);
    var r = yuanbao.claimRemote(packet.id, claimer, p.from_server, claimerName, { phrase: phraseIn });
    return {
      code: 200,
      message: r.duplicate ? '已领取过（重复请求）' : '领取成功',
      data: {
        server_id: peers.serverId(),
        packet_id: r.packet_id,
        amount_cent: r.amount_cent,
        amount: r.amount,
        // 必须把按池拆分回传：领取方据此把真金记进 CASH、赠送记进 GRANT，
        // 并同步真金台账。以前漏了这两个字段，对方会把整笔当成 CASH 入账，
        // 既让赠金变成可提现，又让 I2 对不平。
        cash_cent: r.cash_cent || 0,
        grant_cent: r.grant_cent || 0,
        note: r.note || '',
        sender: r.sender,
        sender_name: r.sender_name || '',
        duplicate: !!r.duplicate,
        kind: r.kind || 'normal'
      }
    };
  } catch (e) {
    return { code: 400, message: e.message || '领取失败' };
  }
}

// 跨班领取记录查询（领取方调用）：看一眼「这个红包都有谁领了、各领多少」。
// 与本地 /packet/:id/claims 同一套权限：只有发送者或已领取人能看。
// 没有它，外班领到红包的同学点「查看谁领了」永远是空的（红包 id 在对方班级，本地查不到）。
function receiveClaims(payload) {
  ensure();
  var p = payload || {};
  var bad = checkEnvelope(p);
  if (bad) return bad;
  var viewer = String(p.claimer || '').trim();
  if (!/^\d{4,12}$/.test(viewer)) return { code: 400, message: '学号不合法' };
  var packet = findLocalPacket(p.code);
  if (!packet) return { code: 404, message: '红包不存在或已过期' };
  try {
    return { code: 200, message: 'ok', data: yuanbao.claims(packet.id, viewer) };
  } catch (e) {
    return { code: 403, message: e.message || '无权查看' };
  }
}

// 领取方：查外班红包的领取记录（先定位归属班，再走 HMAC 接口）
// opts: { userId, code?, phrase?, packetId?, base? }
async function claimsRemote(opts) {
  ensure();
  var uid = String(opts.userId || '');
  var locator = '';
  if (opts.packetId) locator = pidLocator(opts.packetId);
  else if (opts.code) locator = normCode(opts.code);
  else if (opts.phrase) locator = String(opts.phrase).trim();
  if (!locator) throw new Error('缺少红包定位信息');

  var hint = peers.normalizeBase(opts.baseHint || '');
  // 本班红包直接读本地领取记录
  var local = findLocalPacket(locator);
  if (local) return yuanbao.claims(local.id, uid);

  var owner = await resolveOwner(locator, hint, opts.serverId || '', { trustServerId: true });
  if (!owner) throw new Error('红包不存在、已过期，或对方班级当前离线');
  if (isSelfOwner(owner)) {
    var mine = findLocalPacket(locator);
    if (!mine) throw new Error('红包不存在或已过期');
    return yuanbao.claims(mine.id, uid);
  }

  var body = envelope('claims', { code: locator, claimer: uid });
  var r = await crossPay.postJson(owner.base_url, '/api/wallet/cross/packet/claims', body, 6000);
  if (r.status === 200 && r.body && r.body.code === 200 && r.body.data) return r.body.data;
  throw new Error((r.body && r.body.message) || '领取记录加载失败');
}

// 收款号解析（跨班）：返回完整收款码字符串
function receivePayCode(payload) {
  var p = payload || {};
  var bad = checkEnvelope(p);
  if (bad) return bad;
  var short = String(p.code || '').trim().toLowerCase();
  if (!/^[a-f0-9]{6,40}$/.test(short)) return { code: 400, message: '收款号格式不对' };
  var dbRow = db.prepare([
    'SELECT * FROM xy_pay_code WHERE token LIKE ? AND expires_at > ?',
    'ORDER BY created_at DESC LIMIT 1'
  ].join('\n')).get(short + '%', nowMs());
  if (!dbRow) return { code: 404, message: '本班没有这个收款号' };
  var u = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(dbRow.user_id);
  var view = payCode.issue(dbRow.user_id, dbRow.base_url);
  return {
    code: 200,
    message: 'ok',
    data: {
      server_id: peers.serverId(),
      user_id: dbRow.user_id,
      name: (u && (u.net_name || u.real_name)) || dbRow.user_id,
      short: dbRow.token.slice(0, 8),
      base_url: dbRow.base_url,
      code: view.code
    }
  };
}

// whois：这些学号里哪些是**本班真用户**（镜像用户不算，钱不能进不会登录的账号）
function receiveWhois(payload) {
  var p = payload || {};
  var bad = checkEnvelope(p);
  if (bad) return bad;
  var ids = String(p.code || '').split(',').map(function (x) { return x.trim(); })
    .filter(function (x) { return /^\d{4,12}$/.test(x); }).slice(0, 50);
  var found = [];
  for (var i = 0; i < ids.length; i++) {
    var u = db.prepare([
      'SELECT user_id, net_name, real_name FROM users',
      // 只排除停用：历史脏值状态（admin_promoted 等）不该让收款人凭空消失，
      // 否则转账会报「没找到这位同学所在的班级」（见 migrations/031）
      "WHERE user_id = ? AND IFNULL(status, '') <> 'disabled' AND password_hash IS NOT NULL AND password_hash <> ''"
    ].join('\n')).get(ids[i]);
    if (u) {
      found.push({ user_id: u.user_id, name: u.net_name || u.real_name || u.user_id });
    }
  }
  return { code: 200, message: 'ok', data: { server_id: peers.serverId(), found: found } };
}

// ================= 领取方：按人选人转账时，找到对方在哪个班 =================

function cacheHome(userId, serverId, baseUrl, name) {
  ensure();
  try {
    db.prepare([
      'INSERT INTO xy_user_home (user_id, server_id, base_url, name, last_seen)',
      'VALUES (?, ?, ?, ?, ?)',
      'ON CONFLICT(user_id) DO UPDATE SET server_id = excluded.server_id,',
      '  base_url = excluded.base_url, name = COALESCE(NULLIF(excluded.name, \'\'), xy_user_home.name),',
      '  last_seen = excluded.last_seen'
    ].join('\n')).run(String(userId), String(serverId || ''), String(baseUrl), String(name || '').slice(0, 32), nowMs());
  } catch (e) { /* 缓存失败不影响主流程 */ }
}

function cachedHome(userId) {
  ensure();
  var r = db.prepare('SELECT * FROM xy_user_home WHERE user_id = ?').get(String(userId));
  if (!r) return null;
  // 缓存 24 小时；对端换地址的情况交给重新 whois
  if (nowMs() - r.last_seen > 24 * 3600 * 1000) return null;
  return { server_id: r.server_id, base_url: r.base_url, name: r.name };
}

// 判断一个用户是不是**本班真用户**（镜像用户 password_hash 为空）
// 状态只排除「停用」：admin_promoted 之类的历史脏值不是封禁（见 migrations/031）
function isLocalUser(userId) {
  var u = db.prepare([
    "SELECT 1 FROM users WHERE user_id = ? AND IFNULL(status, '') <> 'disabled'",
    "AND password_hash IS NOT NULL AND password_hash <> ''"
  ].join('\n')).get(String(userId));
  return !!u;
}

// 问所有登记过的班：这个人是谁 / 在不在
async function whois(userId) {
  ensure();
  var uid = String(userId);
  var cached = cachedHome(uid);
  var list = peers.list();
  var tasks = list.map(function (p) {
    var body = envelope('whois', { code: uid });
    return crossPay.postJson(p.base_url, '/api/wallet/cross/whois', body).then(function (r) {
      if (r.status === 200 && r.body && r.body.code === 200 && r.body.data) {
        var hit = (r.body.data.found || [])[0];
        if (hit && hit.user_id === uid) {
          peers.upsert(r.body.data.server_id, p.base_url, '', 'whois');
          cacheHome(uid, r.body.data.server_id, p.base_url, hit.name);
          return { server_id: r.body.data.server_id, base_url: p.base_url, name: hit.name };
        }
      }
      return null;
    }).catch(function () { return null; });
  });
  var results = await Promise.all(tasks);
  for (var i = 0; i < results.length; i++) { if (results[i]) return results[i]; }
  return cached;   // 都没问到时退回缓存（宁可按旧地址试一次）
}

// 选人转账的跨班通道：不需要收款码，凭「对方是对方班的真用户」即可
// token 字段复用为 'user:<学号>'，接收方以此校验并 mint（见 cross-pay.receive）
async function payByUser(opts) {
  ensure();
  var uid = String(opts.userId || '');
  var to = String(opts.to || '');
  if (isLocalUser(to)) throw new Error('这个同学在本班，直接转账即可');

  var home = await whois(to);
  if (!home) throw new Error('没找到这位同学所在的班级（可能还没和那个班连通）');

  var meRow = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(uid);
  return crossPay.pay({
    userId: uid,
    to: to,
    token: 'user:' + to,
    base: home.base_url,
    fromBase: peers.localBaseHint(),
    amountCent: opts.amountCent,
    memo: opts.memo,
    link: opts.link,
    pool: opts.pool,
    fromName: opts.fromName || (meRow && (meRow.net_name || meRow.real_name)) || uid
  });
}

module.exports = {
  ensure: ensure,
  claimRemote: claimRemote,
  lookup: lookup,
  resolveOwner: resolveOwner,
  probe: probe,
  list: list,
  retryOnce: retryOnce,
  startRetryLoop: startRetryLoop,
  receiveProbe: receiveProbe,
  receiveClaim: receiveClaim,
  receiveClaims: receiveClaims,
  claimsRemote: claimsRemote,
  receivePayCode: receivePayCode,
  receiveWhois: receiveWhois,
  whois: whois,
  payByUser: payByUser,
  isLocalUser: isLocalUser,
  cachedHome: cachedHome,
  cacheHome: cacheHome,
  canonical: canonical,
  sign: sign
};
