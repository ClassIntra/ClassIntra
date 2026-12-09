// 组网学元管理（xy-mesh）· 主班制
// ============================================================
// 需求（2026-11 负责人拍板）：班级组网（mesh）内指定一个「学元主班」，
// 主班班管在自家管控中心就能同时管理主班 + 从班两个班的充值与学元事务；
// 从班班管的学元管理整体隐藏并封锁（防止私自印钱 —— 参考 Cluss 的
// quota_lock 取证案例：某班管三天给自己充了 6666 元 ×2），
// 但从班班管的其他班级管理（用户/公告/资源…）完全不受影响。
//
// 架构（为什么这么做）：
//   · 学元账本绝不经中继同步（relay-sync 只同步聊天/帖子/资料），
//     每个班的钱只在本班实例上。所以「给从班学员充值」必须由从班实例
//     在自己的账本上入账 —— 主班只负责「替他操作」，不代记账。
//   · 通道复用跨班支付（cross-pay）已验证的一套：HMAC(RELAY_SECRET)
//     + 时间戳 ±5min 防重放 + ref 幂等。跨班资金一把钥匙，不新发密钥。
//   · 命令的请求/响应形状刻意与本地 /admin/* 路由同构，
//     前端只需在 URL 上分叉，业务校验（单笔上限/学期配额/镜像拦截）
//     在从班本地原样生效 —— 主班绕不过任何护栏。
//   · 配置存 app_config（app_name='xueyuan-mesh'），管理端可视化修改，
//     即时生效免重启；默认无配置 = 现状，两班独立各管各的。
//
// 安全边界：
//   · /mesh/command 只认 HMAC 签名，不吃 JWT —— 从班班管即使登录了
//     也伪造不出主班命令（没有 RELAY_SECRET 就没有写入权）。
//   · member 角色下，从班本班班管走 /admin/* 一律 403（requireTreasury 拦），
//     唯一写入口剩 mesh 签名命令这一条。
//   · 镜像用户（password_hash 为空）在任何命令里都不可入账，
//     钱进一个永远无人登录的账号等于锁死（与 cross-pay 同一条红线）。

var crypto = require('crypto');
var http = require('http');
var zlib = require('zlib');
var https = require('https');
var db = require('../utils/db');
var appConfig = require('../utils/app-config');
var constants = require('../utils/constants');
var errors = require('../ledger/errors');
var meshBank = require('./mesh-bank-cache');

var APP_NAME = 'xueyuan-mesh';
// 跨机链路（Tailscale 打洞）实测 connect 2~3s + 服务端 first byte 3~9s，
// 8 秒超时会让正常的 bank_state / bank_policy 轮询被误判为「连不上从班」。
// 资金桥靠 ref 幂等防重复，放宽超时不会产生双扣，只是慢请求能等到结果。
var NET_TIMEOUT = 20000;
var SIG_WINDOW = 5 * 60 * 1000;   // 与 cross-pay 同窗：两机时钟差 5 分钟内可用

// ---------------- 配置 ----------------
// peers 形状（JSON 存单键）：[{ class: '8', base: 'http://<本班地址>:9001' }]
//   master 视角 = 从班列表（可多个）；member 视角 = 仅一项，即主班。
// class 是两位班号（学号 YYCCNN 的 CC 段），base 是对端 9001 主实例基址。

function parsePeers(raw) {
  var out = [];
  try {
    var arr = JSON.parse(String(raw || '[]'));
    if (!Array.isArray(arr)) return out;
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i] || {};
      var cls = String(p.class || '').trim();
      var base = String(p.base || '').trim().replace(/\/+$/, '');
      if (/^\d{2}$/.test(cls) && /^https?:\/\/[A-Za-z0-9_.:\-\[\]]{3,120}$/.test(base)) {
        out.push({ class: cls, base: base });
      }
    }
  } catch (e) { /* 坏配置按空处理，绝不让学元管理整体挂掉 */ }
  return out;
}

function getConfig() {
  var vals = appConfig.readValues(APP_NAME);
  var role = String(vals.role || '').trim();
  if (role !== 'master' && role !== 'member') role = '';
  return { role: role, peers: parsePeers(vals.peers) };
}

function saveConfig(patch) {
  var cur = getConfig();
  var next = {
    role: patch.role !== undefined ? String(patch.role || '').trim() : cur.role,
    peers: patch.peers !== undefined ? JSON.stringify(parsePeers(JSON.stringify(patch.peers))) : JSON.stringify(cur.peers)
  };
  if (next.role !== 'master' && next.role !== 'member' && next.role !== '') {
    throw new Error('mesh 角色只能是 master / member / 空');
  }
  if (next.role === 'member' && parsePeers(next.peers).length !== 1) {
    throw new Error('从班（member）必须且只能配置一个主班地址');
  }
  if (next.role === 'master' && parsePeers(next.peers).length < 1) {
    throw new Error('主班（master）至少要配置一个从班地址');
  }
  appConfig.saveValues(APP_NAME, { role: next.role, peers: next.peers });
  ensureBankSync();
  // 配置变化后立刻同步一次：从班拉新主班政策，主班刷新合并口径；解绑则清空缓存。
  if (next.role === 'member' || next.role === 'master') tickBank();
  else meshBank.clear();
  try { require('../ledger/bank-policy').invalidate(); } catch (e) { /* 尚未加载则无需清 */ }
  return getConfig();
}

// ---------------- 组网银行（统一一家银行，主从平等共管） ----------------
// 组网统一管理时，全网只有一个银行口径：
//   · 政策：两个班班管都能改，改动写主班库并下发给所有成员，对全网生效；
//   · 资金：主班把各从班的 bank 余额合并计算可贷额（分支行模型），
//     从班按主班下发的配额放款，避免两个班在同一时刻各借走全部可贷额；
//   · 交易：两个班的手续费/亏损/利息本来就回流各自 bank，合并后属于同一家银行。
// 主班只是「承载方」，不是上级；审计记录 origin_class，谁改的一目了然。
var MASTER_WRITE_COMMANDS = {
  bank_policy_apply: 1, bank_policy_reset: 1, supply_state: 1,
  exchange_deposit: 1, exchange_withdraw: 1, exchange_call: 1,
  stock_proxy: 1, stock_migrate: 1
};
var _localClass = null;
var _localClassAt = 0;
var bankSnap = null;
var bankSnapAt = 0;
// 组网流通量缓存（主班视角：本地 + 各班上报，20 秒刷新一次）
var meshCircCent = 0;
var meshCircAt = 0;
var supplyWarnAt = 0;
var bankInflight = null;
var syncStarted = false;
var bankTimer = null;
var rttStats = {};

function localClassNo() {
  if (_localClass !== null && Date.now() - _localClassAt < 60000) return _localClass;
  try {
    var row = db.prepare([
      "SELECT substr(owner_id, 3, 2) AS cc, COUNT(*) AS n",
      "FROM xy_ledger_accounts WHERE kind = 'user' AND length(owner_id) = 6",
      'GROUP BY cc ORDER BY n DESC LIMIT 1'
    ].join('\n')).get();
    _localClass = row && row.cc ? String(row.cc) : '';
  } catch (e) { _localClass = ''; }
  _localClassAt = Date.now();
  return _localClass;
}

// 本班银行快照：只暴露聚合口径，不含任何学员身份。
function bankState() {
  var loan = require('../ledger/loan');
  var bp = require('../ledger/bank-policy');
  var info = loan.poolInfo();
  var d = bp.describe();
  var cfg = getConfig();
  return {
    class_no: localClassNo(),
    role: cfg.role,
    // 本班流通中的练习金（学生 + 挂单托管）。组网后两个班各报各的，
    // 主班加起来才是「两个班加起来」的真实货币总量。
    circulation_cent: (function () {
      try { return require('../ledger/supply-policy').localCirculationCent(); } catch (e) { return 0; }
    })(),
    bank_cent: info.local_bank_cent != null ? info.local_bank_cent : info.bank_cent,
    used_cent: info.used_cent,
    reserved_cent: info.reserved_cent,
    cap_cent: info.cap_cent,
    available_cent: info.available_cent,
    reserve_ratio: info.reserve_ratio,
    policy: d.values,
    values: d.values,
    policy_updated_at: d.updated_at,
    at: Date.now()
  };
}

function zeroConsolidated() {
  return { bank_cent: 0, used_cent: 0, reserved_cent: 0, cap_cent: 0, available_cent: 0, reserve_ratio: 0 };
}

// 主班：把本地 + 各从班的 bank_state 合并成一家银行。
// 失败的对端标记 online:false 并给出原因，不阻塞其它班的数据。
function getMeshBankSummary(opts) {
  var o = opts || {};
  var cfg = getConfig();
  if (cfg.role !== 'master') {
    return Promise.resolve(bankSummary());
  }
  if (!o.force && bankSnap && Date.now() - bankSnapAt < 20000) return Promise.resolve(bankSnap);
  if (bankInflight) return bankInflight;

  var local = bankState();
  // 流通量口径：上次快照里各班报上来的数（变动很慢，月度补足级别），
  // 用来给每个从班算「除你之外的全世界流通量」，让它自己算剩余额度，避免双记账。
  var sp0 = null;
  try { sp0 = require('../ledger/supply-policy'); } catch (e) { sp0 = null; }
  var lastMembers = (bankSnap && bankSnap.members) || [];
  function lastCircOf(cls) {
    for (var i = 0; i < lastMembers.length; i++) {
      if (String(lastMembers[i].class_no) === String(cls)) return Number(lastMembers[i].circulation_cent) || 0;
    }
    return 0;
  }
  bankInflight = Promise.all(cfg.peers.map(function (p) {
    var other = Number(local.circulation_cent) || 0;
    cfg.peers.forEach(function (q) {
      if (String(q.class) !== String(p.class)) other += lastCircOf(q.class);
    });
    return sendCommand(p, 'bank_state', {
      supply_cap_cent: sp0 ? sp0.capCent() : 0,
      supply_other_cent: other
    }).then(function (d) {
      return {
        class_no: p.class, online: true,
        bank_cent: Number(d.bank_cent) || 0,
        used_cent: Number(d.used_cent) || 0,
        reserved_cent: Number(d.reserved_cent) || 0,
        circulation_cent: (d && d.circulation_cent != null)
          ? (Number(d.circulation_cent) || 0)
          : lastCircOf(p.class),   // 对端版本旧、没报流通量：沿用上次已知，别当成 0
        circulation_reported: !!(d && d.circulation_cent != null)
      };
    }).catch(function (e) {
      return {
        class_no: p.class, online: false, error: String(e.message || e),
        bank_cent: 0, used_cent: 0, reserved_cent: 0,
        circulation_cent: lastCircOf(p.class), circulation_reported: false
      };
    });
  })).then(function (members) {
    var units = require('../ledger/units');
    var bank = Number(local.bank_cent) || 0;
    var used = Number(local.used_cent) || 0;
    var reserved = Number(local.reserved_cent) || 0;
    members.forEach(function (m) {
      if (!m.online) return;
      bank += m.bank_cent; used += m.used_cent; reserved += m.reserved_cent;
    });
    var online = members.filter(function (m) { return m.online; }).length;
    var ratio = Number(local.policy && local.policy.loanBankReserveRatio);
    if (!isFinite(ratio)) ratio = 0.1;
    var declaredReserve = Math.floor(bank * ratio);
    if (declaredReserve > reserved) reserved = declaredReserve;
    var poolCap = units.yuanToUnits(Number(local.policy && local.policy.loanPoolYuan) || 0);
    var cap = Math.min(poolCap, Math.max(0, bank - reserved) + used);
    var available = Math.max(0, cap - used);
    var quota = online > 0 ? Math.floor(available / (online + 1)) : null;
    var snap = {
      role: 'master',
      master_class: local.class_no,
      members: [{
        class_no: local.class_no, online: true, local: true,
        bank_cent: local.bank_cent, used_cent: local.used_cent, reserved_cent: local.reserved_cent,
        circulation_cent: Number(local.circulation_cent) || 0
      }].concat(members),
      consolidated: {
        bank_cent: bank, used_cent: used, reserved_cent: reserved,
        cap_cent: cap, available_cent: available, reserve_ratio: ratio
      },
      quota_cent: quota,
      peer_classes: cfg.peers.map(function (p) { return p.class; }),
      fetched_at: Date.now()
    };
    bankSnap = snap;
    bankSnapAt = Date.now();
    meshCircAt = Date.now();
    var missing = [];
    snap.members.forEach(function (m) {
      if (m.online && !m.local && !m.circulation_reported) missing.push(m.class_no);
    });
    if (missing.length && Date.now() - (supplyWarnAt || 0) > 60 * 1000) {
      supplyWarnAt = Date.now();
      console.warn('[Supply] 从班 ' + missing.join('/') + ' 未上报流通量（对端版本较旧？），' +
        '当前按上次已知值计入 —— 更新从班后总量才准');
    }
    meshCircCent = 0;
    snap.members.forEach(function (m) {
      // 只累加「别的班」：本班由 supply-policy 直接读库，算进来会双计
      if (m.online && !m.local) meshCircCent += Number(m.circulation_cent) || 0;
    });
    meshBank.set({
      role: 'master',
      mesh_extra_bank_cent: Math.max(0, bank - (Number(local.bank_cent) || 0)),
      quota_cent: null,
      consolidated: snap.consolidated,
      master_class: snap.master_class
    });
    return snap;
  }).catch(function (e) {
    console.warn('[xy-mesh] 合并银行口径失败:', e.message);
    return bankSnap || { role: 'master', members: [], consolidated: zeroConsolidated(), quota_cent: null, fetched_at: Date.now() };
  }).then(function (r) {
    bankInflight = null;
    return r;
  });
  return bankInflight;
}

// ---------------- 货币总量（组网口径） ----------------
// 主班：本地流通 + 各班上报的流通（20 秒缓存，由 bank_state 轮询刷新）。
// 从班：主班下发的 {cap, other} 快照；超过 30 分钟没刷新就当作不可用（宁可不发，不可超发）。
function supplyMeshInfo() {
  var cfg = getConfig();
  if (cfg.role === 'master') {
    return {
      role: 'master',
      members_cent: Number(meshCircCent) || 0,
      at: meshCircAt || 0,
      incomplete: (bankSnap && bankSnap.members || []).some(function (m) {
        return m.online && !m.local && !m.circulation_reported;
      }),
      classes: (bankSnap && bankSnap.members) ? bankSnap.members.map(function (m) {
        return { class_no: m.class_no, online: !!m.online, circulation_cent: Number(m.circulation_cent) || 0 };
      }) : []
    };
  }
  if (cfg.role === 'member') {
    var vals = appConfig.readValues(APP_NAME);
    var snap = null;
    try { snap = vals.mesh_supply ? JSON.parse(vals.mesh_supply) : null; } catch (e) { snap = null; }
    if (!snap) {
      ensureSupplySync();
      return { role: 'member', member_cap_cent: null, member_other_cent: null, at: 0, stale: true };
    }
    var stale = (Date.now() - (Number(snap.at) || 0)) > 30 * 60 * 1000;
    if (stale) ensureSupplySync();
    return {
      role: 'member',
      member_cap_cent: Number(snap.cap_cent) || 0,
      member_other_cent: Number(snap.other_cent) || 0,
      at: Number(snap.at) || 0,
      stale: stale
    };
  }
  return { role: cfg.role || 'none' };
}

// 从班主动问一次主班的全局额度（异步、去抖 60 秒），失败就等下一轮 bank_state。
var supplySyncAt = 0;
var supplySyncInflight = null;
function ensureSupplySync() {
  var cfg = getConfig();
  if (cfg.role !== 'member' || !cfg.peers.length) return;
  if (supplySyncInflight) return;
  if (Date.now() - supplySyncAt < 120 * 1000) return;
  supplySyncAt = Date.now();
  supplySyncInflight = sendCommand(cfg.peers[0], 'supply_state', {}).then(function (d) {
    try {
      appConfig.saveValues(APP_NAME, {
        mesh_supply: JSON.stringify({
          cap_cent: Math.max(0, Number(d && d.cap_cent) || 0),
          other_cent: Math.max(0, Number(d && d.mesh_cent) || 0),
          at: Date.now()
        })
      });
    } catch (e) { /* 忽略：下一轮再试 */ }
    return d;
  }).catch(function () {
    return null;
  }).then(function (r) {
    supplySyncInflight = null;
    return r;
  });
}

// 写政策的响应也带上当前合并口径：否则从班拿到 values 后会把本地的
// consolidated/quota 覆盖成 null（曾实测 quota 掉回 0）。
function attachMeshSnapshot(d) {
  if (!d || !d.mesh) return d;
  if (!bankSnap) {
    getMeshBankSummary({}).catch(function (e) { console.warn('[xy-mesh] 写政策后刷新合并口径失败:', e.message); });
    return d;
  }
  d.mesh.consolidated = bankSnap.consolidated;
  d.mesh.quota_cent = bankSnap.quota_cent;
  d.mesh.members = bankSnap.members;
  d.mesh.peer_classes = bankSnap.peer_classes;
  return d;
}

// 把主班下发的 describe/快照写进本地 config + 进程缓存。
function applyMasterBank(d) {
  var cfg = getConfig();
  var peer = cfg.peers[0] || {};
  var mesh = (d && d.mesh) || {};
  var prev = null;
  try {
    var old = appConfig.readValues(APP_NAME).master_bank;
    prev = old ? JSON.parse(old) : null;
  } catch (e) { prev = null; }
  var mb = {
    policy: (d && d.values) || {},
    quota_cent: mesh.quota_cent == null ? null : Number(mesh.quota_cent),
    consolidated: mesh.consolidated || (d && d.consolidated) || null,
    members: mesh.members || (d && d.members) || [],
    master_class: mesh.master_class || (d && d.class_no) || peer.class || '',
    peer_classes: mesh.peer_classes || [peer.class || ''],
    fetched_at: Date.now()
  };
  // 主班偶尔只回政策（如重置响应没带聚合），不要把已有的合并口径清空。
  if (prev) {
    if (mb.quota_cent == null && prev.quota_cent != null) mb.quota_cent = Number(prev.quota_cent);
    if (!mb.consolidated && prev.consolidated) mb.consolidated = prev.consolidated;
    if (!mb.members.length && prev.members && prev.members.length) mb.members = prev.members;
    if (!mb.peer_classes.length && prev.peer_classes) mb.peer_classes = prev.peer_classes;
  }
  try { appConfig.saveValues(APP_NAME, { master_bank: JSON.stringify(mb) }); }
  catch (e) { console.warn('[xy-mesh] 保存主班银行快照失败:', e.message); }
  meshBank.set({
    role: 'member',
    quota_cent: mb.quota_cent,
    consolidated: mb.consolidated,
    master_class: mb.master_class
  });
  // 政策缓存 2 秒，同步/转发后必须立即失效，否则本班还会按旧政策放款。
  try { require('../ledger/bank-policy').invalidate(); } catch (e) { /* bank-policy 未加载时无缓存可清 */ }
  return mb;
}

// 从班：拉主班银行快照（政策 + 配额 + 合并口径）。
function syncBankFromMaster() {
  var cfg = getConfig();
  if (cfg.role !== 'member' || !cfg.peers.length) {
    if (cfg.role !== 'master') meshBank.clear();
    return Promise.resolve(null);
  }
  return sendCommand(cfg.peers[0], 'bank_state', {}).then(function (d) {
    return applyMasterBank(d);
  });
}

// 从班班管改政策：转发给主班（唯一写入口），成功后立即把新政策写回本地。
function forwardPolicy(kind, payload) {
  var cfg = getConfig();
  if (cfg.role !== 'member' || !cfg.peers.length) {
    return Promise.reject(new Error('当前实例不是组网从班，无法转发银行政策'));
  }
  var cmd = kind === 'reset' ? 'bank_policy_reset' : 'bank_policy_apply';
  return sendCommand(cfg.peers[0], cmd, payload || {}).then(function (d) {
    applyMasterBank(d);
    return d;
  });
}

// 从班看审计：政策落在主班库，审计也得从主班取，否则从班永远看到空列表。
function fetchPolicyAudit(limit) {
  var cfg = getConfig();
  if (cfg.role === 'member' && cfg.peers.length) {
    return sendCommand(cfg.peers[0], 'bank_policy_audit', { limit: limit || 20 })
      .then(function (d) { return (d && d.list) || []; });
  }
  return Promise.resolve(require('../ledger/bank-policy').auditList(limit));
}

// 同步读缓存：给管理端 GET 用，不阻塞页面。
function bankSummary() {
  ensureBankSync();
  var cfg = getConfig();
  if (cfg.role === 'member') {
    var vals = appConfig.readValues(APP_NAME);
    var mb = null;
    try { mb = vals.master_bank ? JSON.parse(vals.master_bank) : null; } catch (e) { mb = null; }
    if (!mb) return { role: 'member', syncing: true, master_class: (cfg.peers[0] || {}).class || '', members: [], consolidated: null };
    return {
      role: 'member',
      master_class: mb.master_class || '',
      members: mb.members || [],
      consolidated: mb.consolidated || null,
      quota_cent: mb.quota_cent == null ? null : Number(mb.quota_cent),
      peer_classes: mb.peer_classes || [],
      fetched_at: mb.fetched_at || 0,
      syncing: false
    };
  }
  if (cfg.role === 'master') {
    if (!bankSnap || Date.now() - bankSnapAt > 20000) {
      getMeshBankSummary({}).catch(function (e) { console.warn('[xy-mesh] 刷新合并银行失败:', e.message); });
    }
    if (!bankSnap) {
      return { role: 'master', syncing: true, members: [], consolidated: null, peer_classes: cfg.peers.map(function (p) { return p.class; }) };
    }
    return Object.assign({}, bankSnap, { syncing: false });
  }
  return { role: '', syncing: false };
}

function tickBank() {
  var cfg = getConfig();
  if (cfg.role === 'member') {
    syncBankFromMaster().catch(function (e) { console.warn('[xy-mesh] 同步主班银行失败:', e.message); });
  } else if (cfg.role === 'master') {
    getMeshBankSummary({}).catch(function (e) { console.warn('[xy-mesh] 合并银行失败:', e.message); });
  } else {
    meshBank.clear();
  }
}

// 幂等启动：热重载不会叠加定时器；定时器 unref，不阻塞进程退出。
function ensureBankSync() {
  if (syncStarted) return;
  syncStarted = true;
  var t = setTimeout(tickBank, 2000);
  if (t.unref) t.unref();
  bankTimer = setInterval(tickBank, 120000);
  if (bankTimer.unref) bankTimer.unref();
}

function secret() {
  var s = process.env.RELAY_SECRET || '';
  if (!s) throw new Error('组网学元未配置共享密钥（RELAY_SECRET）');
  return s;
}

function nowMs() { return Date.now(); }
function makeRef() {
  return 'mesh:' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2, 10);
}

// ---------------- 签名（字段顺序固定，防 JSON 键序差异） ----------------
function canonical(ts, ref, command, payloadJson) {
  return [String(ts), String(ref), String(command), String(payloadJson)].join('|');
}

function rawSign(text) {
  return crypto.createHmac('sha256', secret()).update(String(text)).digest('hex');
}

function rawVerify(text, sig) {
  var a = Buffer.from(String(sig || ''), 'utf8');
  var b = Buffer.from(rawSign(text), 'utf8');
  if (a.length !== b.length) return false;
  try { return crypto.timingSafeEqual(a, b); } catch (e) { return false; }
}

// ---------------- 幂等审计表（服务层 ensure，与 xy_cross_tx 同模式） ----------------
var logReady = false;
function ensureLog() {
  if (logReady) return;
  db.exec(`
CREATE TABLE IF NOT EXISTS xy_mesh_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  command TEXT NOT NULL,
  payload_json TEXT,
  status TEXT NOT NULL,
  result_json TEXT,
  error TEXT,
  operator TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_xy_mesh_log_created ON xy_mesh_log(created_at);
`);
  logReady = true;
  ensurePruneSweeper();
}

// ---------------- 审计表保留策略（2026-12-08）----------------
// 背景：行情轮询曾一天写 5.9 万行 / 185MB（result_json 平均 3.4KB），
// 表无限增长到 935MB，拖慢检查点与备份。只读命令本身幂等，重试重算即可，
// 因此：
//   1) 只读命令（ping / bank_state / stock_proxy GET / exchange_call 只读方法）
//      不再落审计库 —— 这是 90% 的写入量；
//   2) 历史遗留的只读行按 3 天保留，分批删除，避免一次性长事务；
//   3) 资金类命令（入金/出金/买卖/彩票等）永久保留 —— 它们是重试幂等的
//      最后一道防线，绝不能因清理而让重试二次入账。
// 只读审计只留 24 小时：它们不再被写入，历史行除了「昨天出过什么错」之外
// 没有价值；资金类命令则永久保留（见下方 pruneReadLog 的 WHERE 条件）。
//
// 批量必须小：删除一条要更新 ref 唯一索引 + created_at 索引，实测约 40µs/行。
// 5000 行一批会阻塞主线程约 200ms，四批连跑就是 800ms —— 这正是本次要消灭的
// 卡顿。1000 行/30s ≈ 40ms/次，同时仍有 2000 行/分钟的清理能力，远超实际增速。
var LOG_READ_RETENTION_MS = 24 * 3600 * 1000;
var LOG_PRUNE_BATCH = 1000;
var READ_EXCHANGE_METHODS = [
  'overview', 'tick', 'chart', 'history', 'book',
  'margin_stats', 'margin_preview', 'option_chain', 'option_list',
  'lottery_overview', 'lottery_mine', 'lottery_history', 'lottery_leaders',
  'lottery_scratch_mine', 'lottery_dice_overview', 'lottery_dice_mine'
];

// 纯只读命令判定：返回 true 表示「不写审计库、也不需要幂等回放」。
// 判定必须保守：拿不准的一律按可写处理（继续落库），宁可多写不可漏记。
// 复用下方 READ_COMMANDS（组网里「不要求从班身份」的查询命令，本就不改状态）。
function isReadOnlyCommand(command, payload) {
  if (command === 'stock_proxy') {
    var m = String((payload && payload.method) || 'GET').toUpperCase();
    return m === 'GET';
  }
  if (command === 'exchange_call') {
    var em = String((payload && payload.method) || '');
    return READ_EXCHANGE_METHODS.indexOf(em) !== -1;
  }
  return READ_COMMANDS[command] === 1;
}

function pruneReadLog() {
  var cutoff = Date.now() - LOG_READ_RETENTION_MS;
  // 只读命令集合与 isReadOnlyCommand 保持同源：READ_COMMANDS 是组网里
  // 「不要求从班身份」的查询命令，天然不改状态。
  var readCmds = Object.keys(READ_COMMANDS);
  var cmdMarks = readCmds.map(function () { return '?'; }).join(',');
  var marks = READ_EXCHANGE_METHODS.map(function () { return '?'; }).join(',');
  var sql = [
    'DELETE FROM xy_mesh_log WHERE id IN (',
    '  SELECT id FROM xy_mesh_log',
    '   WHERE created_at < ?',
    '     AND (',
    '       command IN (' + cmdMarks + ')',
    "       OR (command = 'stock_proxy'",
    "           AND COALESCE(CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.method') END, 'GET') = 'GET')",
    "       OR (command = 'exchange_call'",
    "           AND CASE WHEN json_valid(payload_json) THEN json_extract(payload_json, '$.method') END IN (" + marks + '))',
    '     )',
    '   LIMIT ?',
    ')'
  ].join('\n');
  var stmt = db.prepare(sql);
  var args = [cutoff].concat(readCmds).concat(READ_EXCHANGE_METHODS).concat([LOG_PRUNE_BATCH]);
  return stmt.run.apply(stmt, args).changes;
}

var pruneStarted = false;
function ensurePruneSweeper() {
  if (pruneStarted) return;
  pruneStarted = true;
  var t = setInterval(function () {
    try {
      // 每次只删一批（1000 行 ≈ 40ms），绝不连跑多批：清理是后台杂务，
      // 不能因为积压多就在某一拍里连续占用主线程几百毫秒。
      var n = pruneReadLog();
      if (n > 0) console.log('[xy-mesh] 清理只读审计 ' + n + ' 条');
    } catch (e) { /* 定时器绝不能抛，清理失败下轮再试 */ }
  }, 30 * 1000);
  if (t.unref) t.unref();
}

// ---------------- 发起端（主班 → 从班） ----------------
function postJson(base, urlPath, body, headers) {
  return new Promise(function (resolve, reject) {
    var url;
    try { url = new URL(base + urlPath); } catch (e) { return reject(new Error('对端地址不合法: ' + base)); }
    var mod = url.protocol === 'https:' ? https : http;
    var data = Buffer.from(JSON.stringify(body || {}), 'utf8');
    var req = mod.request({
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + (url.search || ''),
      method: 'POST',
      timeout: NET_TIMEOUT,
      headers: Object.assign({
        'Content-Type': 'application/json',
        'Content-Length': data.length,
        // 2026-12-05：跨机隧道一直没带这个头，等于每次把 136KB 的行情快照
        // 原样塞过去 —— 而 18i 明明开着 compression，压完只有 25KB（-81%）。
        // 一行头换来 5 倍流量下降，专线/隧道都直接受益。
        'Accept-Encoding': 'gzip'
      }, headers || {})
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var raw = Buffer.concat(chunks);
        var enc = String(res.headers['content-encoding'] || '').toLowerCase();
        var text;
        try {
          text = enc === 'gzip' ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
        } catch (e) {
          return reject(new Error('对端响应解压失败（' + enc + '）: ' + e.message));
        }
        var parsed = null;
        try { parsed = JSON.parse(text); } catch (e) { /* 非 JSON 当原始文本 */ }
        resolve({ status: res.statusCode, body: parsed, text: text });
      });
    });
    req.on('timeout', function () { req.destroy(new Error('对端响应超时（' + (NET_TIMEOUT / 1000) + ' 秒）')); });
    req.on('error', reject);
    req.end(data);
  });
}

// 主班把一条命令发给某个从班。失败直接抛错给管理端展示，
// 班管重试即可 —— ref 幂等保证重试不会二次入账。
function sendCommand(peer, command, payload, opts) {
  ensureLog();
  var o = opts || {};
  var ts = String(nowMs());
  // 允许调用方指定 ref：资金桥重试必须复用同一个 ref，才能命中 xy_mesh_log 幂等。
  var ref = String(o.ref || makeRef());
  var payloadJson = JSON.stringify(payload || {});
  var sig = rawSign(canonical(ts, ref, command, payloadJson));
  var t0 = nowMs();
  var mark = function (ok) {
    rttStats[peer.class || peer.base] = { ms: nowMs() - t0, at: Date.now(), ok: !!ok };
  };
  return postJson(peer.base, '/api/xueyuan/mesh/command', {
    command: command,
    payload: payload || {}
  }, {
    'X-XY-Mesh-Ts': ts,
    'X-XY-Mesh-Ref': ref,
    'X-XY-Mesh-Sig': sig
  }).then(function (r) {
    if (r.status === 200 && r.body && r.body.code === 200) { mark(true); return r.body.data; }
    mark(false);
    var msg = (r.body && r.body.message) || ('对端返回 ' + r.status);
    // 对端 4xx = 业务拒绝（单笔超限、余额不足、镜像拦截…），对端 /mesh/command
    // 已经按业务口径回过 400 了，这里必须把状态沿下来：否则从班上层拿到的是
    // 一条裸 Error，落成 500 + 整条堆栈 —— 学生只看到「服务器内部错误」，
    // 日志里还每秒刷一屏（2026-12-09 8i 实证）。
    if (r.status >= 400 && r.status < 500) {
      throw errors.of('BUSINESS_RULE', '组网命令失败（' + peer.class + ' 班）: ' + msg);
    }
    throw new Error('组网命令失败（' + peer.class + ' 班）: ' + msg);
  }, function (e) {
    mark(false);
    throw e;
  });
}

// 网络层健康：给管理端/交易所卡片显示「主班延迟」，超时一眼可见。
function meshHealth() {
  var cfg = getConfig();
  var p = cfg.peers[0] || null;
  if (!p) return { role: cfg.role, peer: '', rtt_ms: null, ok: false, at: 0 };
  var r = rttStats[p.class || p.base] || {};
  return { role: cfg.role, peer: p.class, rtt_ms: r.ms || null, ok: !!r.ok, at: r.at || 0 };
}

// ---------------- 接收端（从班校验 + 执行） ----------------
function verifyHeaders(req) {
  var ts = Number(req.headers['x-xy-mesh-ts'] || 0);
  var ref = String(req.headers['x-xy-mesh-ref'] || '');
  var sig = String(req.headers['x-xy-mesh-sig'] || '');
  if (!ts || !ref || !sig) throw new Error('缺少组网签名头');
  if (Math.abs(nowMs() - ts) > SIG_WINDOW) throw new Error('组网命令已过期（时钟差超过 5 分钟）');
  var body = req.body || {};
  var payloadJson = JSON.stringify(body.payload || {});
  if (!rawVerify(canonical(ts, ref, body.command, payloadJson), sig)) {
    throw new Error('组网签名校验失败');
  }
  return { ref: ref, command: String(body.command || ''), payload: body.payload || {} };
}

// 只读命令：连通测试与查询，不要求对端自认从班（ping 是配置排障的手段，
// 若连 ping 都要求 member，漏配的那台就永远无法被发现）。
var READ_COMMANDS = {
  ping: 1, students: 1, overview: 1, health: 1, recharges: 1, withdrawals: 1,
  goods_list: 1, orders_list: 1, bank_state: 1, bank_policy_audit: 1,
  exchange_balance: 1
};

// 写命令要求对端已把自己配置为从班。防「两端配置漂移」：
// 主班单边配好、从班忘了配时，从班班管的学元管理还开着 —— 双头收钱必出对账事故。
// 让写命令显式失败并指路，比静默双通道更安全。
function assertMemberRole(command) {
  if (READ_COMMANDS[command]) return;
  var role = getConfig().role;
  if (role !== 'member') {
    throw new Error('本班未配置为组网从班（member），无法执行主班写命令；请在本班管控中心「组网学元配置」选「学元从班」并填主班地址');
  }
}

// 反向写命令（从班 → 主班）：只有主班才是银行的唯一落库方。
// 从班班管与主班班管权限平等，但数据必须写在一处，否则两台各改各的必然漂移。
function assertMasterRole(command) {
  if (getConfig().role !== 'master') {
    throw new Error('组网银行政策只能落在主班：本班不是组网主班，请把修改转发给主班');
  }
}

// 命令分发。返回值形状与本地 /admin/* 路由的 data 字段同构。
function dispatch(command, payload) {
  var xy = require('./xueyuan');      // 惰性 require，避免服务层循环依赖
  var svc = require('../ledger/service');
  var dbx = require('../utils/db');

  switch (command) {
    case 'ping':
      return { pong: true, server_id: require('./peers').serverId(), time: nowMs() };

    // 从班学员账号（学元视角）：只回真用户（password_hash 非空）。
    // 镜像用户不回传，主班自然没法给「永远不会有人登录的账号」充值。
    case 'students': {
      var rows = dbx.prepare(
        "SELECT user_id, net_name, real_name, status FROM users WHERE password_hash != '' ORDER BY user_id ASC"
      ).all();
      var list = [];
      for (var i = 0; i < rows.length; i++) {
        var u = rows[i];
        var bal = { cash: 0, grant: 0 };
        try {
          var b = svc.balanceOf(u.user_id);
          bal.cash = b.CASH || 0;
          bal.grant = b.GRANT || 0;
        } catch (e) { /* 未开户按 0 展示 */ }
        list.push({
          user_id: u.user_id,
          net_name: u.net_name,
          real_name: u.real_name,
          status: u.status,
          cash: bal.cash,
          grant: bal.grant
        });
      }
      return { list: list };
    }

    case 'overview':
      return { summary: xy.summary({ recentLimit: payload.recentLimit || 10 }), audit: xy.audit() };

    case 'health':
      return xy.health({ days: payload.days || 30 });

    // —— 组网银行：只读快照 / 平等共管写入 ——
    // bank_state 供主班聚合与从班镜像；只含聚合口径，不含任何学员身份。
    case 'bank_state': {
      var st = bankState();
      // 主班随车下发供给口径：cap 是全局上限，other 是「除本班之外」的流通量。
      // 从班据此算自己的剩余额度（cap - other - 本班流通），不需要主班代记账。
      if (payload && (payload.supply_cap_cent != null || payload.supply_other_cent != null)) {
        try {
          appConfig.saveValues(APP_NAME, {
            mesh_supply: JSON.stringify({
              cap_cent: Math.max(0, Number(payload.supply_cap_cent) || 0),
              other_cent: Math.max(0, Number(payload.supply_other_cent) || 0),
              at: Date.now()
            })
          });
        } catch (e) { /* 存不下来就退回本班口径，不阻塞银行同步 */ }
      }
      var cfgB = getConfig();
      if (cfgB.role === 'master') {
        st.members = bankSnap ? bankSnap.members : [];
        st.consolidated = bankSnap ? bankSnap.consolidated : null;
        st.quota_cent = bankSnap ? bankSnap.quota_cent : null;
        st.mesh = {
          role: 'master',
          master_class: st.class_no,
          peer_classes: cfgB.peers.map(function (p) { return p.class; }),
          members: st.members,
          consolidated: st.consolidated,
          quota_cent: st.quota_cent,
          synced_at: new Date().toISOString()
        };
      }
      return st;
    }

    // 从班问「现在还剩多少发行额度」：主班按本地 + 各班上报的流通量现算。
    case 'supply_state': {
      var spx = require('../ledger/supply-policy');
      var stx = spx.status();
      return {
        cap_cent: spx.capCent(),
        local_cent: spx.localCirculationCent(),
        mesh_cent: Number(meshCircCent) || 0,
        circulation_cent: Number(stx.circulation_cent) || 0,
        budget_cent: Number(stx.budget_cent) || 0,
        at: Date.now(),
        role: 'master'
      };
    }

    // 从班班管改政策 → 主班代为落库（主班是承载方，不是上级）。
    case 'bank_policy_apply': {
      var bpA = require('../ledger/bank-policy');
      return attachMeshSnapshot(bpA.update(payload.values || {}, {
        operator: payload.operator,
        reason: payload.reason,
        origin_class: payload.origin_class || localClassNo()
      }));
    }

    case 'bank_policy_reset': {
      var bpR = require('../ledger/bank-policy');
      return attachMeshSnapshot(bpR.reset(payload.keys || [], {
        operator: payload.operator,
        reason: payload.reason,
        origin_class: payload.origin_class || localClassNo()
      }));
    }

    case 'bank_policy_audit':
      return { list: require('../ledger/bank-policy').auditList(payload.limit) };

    // —— 组网统一交易所（主班承载唯一盘口）——
    // 从班只能通过签名命令入金/出金/代理交易；镜子账户由 mesh-exchange 维护。
    case 'exchange_balance':
      return require('./mesh-exchange').masterBalance(payload);

    case 'exchange_deposit':
      return require('./mesh-exchange').masterDeposit(payload);

    case 'exchange_withdraw':
      return require('./mesh-exchange').masterWithdraw(payload);

    case 'exchange_call':
      return require('./mesh-exchange').masterCall(payload);

    case 'stock_proxy':
      return require('./mesh-exchange').masterStockProxy(payload);

    case 'stock_migrate':
      return require('./mesh-exchange').masterStockMigrate(payload);

    case 'recharges':
      return { list: xy.listRecharges({ user: payload.user, limit: payload.limit || 30 }) };

    case 'withdrawals':
      return {
        list: xy.listWithdrawals({ status: payload.status, user: payload.user, limit: payload.limit || 30 }),
        pending: xy.listWithdrawals({ status: 'pending', limit: 100 })
      };

    // —— 交易体系（班级小铺）：与 /api/xy 的 goods/orders 管理面同构 ——
    // 主班班管可跨班上架/下架商品、处理从班订单（履约/结算/退款）。
    // 资金动作全部落在从班本地账本（svc.orders 内部走 post() 唯一写入口），
    // 状态机天然防重（settled 订单再结算会被拒），mesh 层只做鉴权与转发。

    case 'goods_list':
      return svc.goods.list({ status: payload.status || 'on_shelf', limit: payload.limit || 50 });

    case 'goods_create':
      return svc.goods.create({
        name: String(payload.name || '').trim(),
        price_cent: Number(payload.price_cent),
        cost_cent: Number(payload.cost_cent || 0),
        kind: payload.kind || 'digital',
        seller: payload.seller || 'platform',
        allowLoss: !!payload.allow_loss
      });

    case 'goods_status':
      return svc.goods.setStatus(Number(payload.id), payload.status);

    case 'orders_list':
      // mesh 命令等价班管视角：看全班全部状态的订单
      return svc.orders.list({
        buyer: null,
        status: payload.status || null,
        limit: payload.limit || 30
      });

    case 'order_fulfill':
      return svc.orders.fulfill(Number(payload.id), {
        ref: String(payload.ref || makeRef()),
        initiator: String(payload.operator || 'mesh')
      });

    case 'order_settle':
      return svc.orders.settle(Number(payload.id), {
        ref: String(payload.ref || makeRef()),
        initiator: String(payload.operator || 'mesh')
      });

    case 'order_refund':
      return svc.orders.refund(Number(payload.id), {
        ref: String(payload.ref || makeRef()),
        initiator: String(payload.operator || 'mesh'),
        reason: payload.reason
      });

    // —— 以下为写操作。形状与本地 admin 路由一致，护栏全部本地生效 ——。

    case 'recharge': {
      var ids = Array.isArray(payload.userIds) ? payload.userIds : [];
      if (!ids.length) throw new Error('请选择要充值的账号');
      if (ids.length > 50) throw new Error('一次最多为 50 个账号充值');
      // 与本地路由同构：优先收人民币元（yuan），兼容学元分（amountCent）
      var amountCent;
      if (payload.yuan !== undefined && payload.yuan !== null && payload.yuan !== '') {
        amountCent = xy.yuanToCent(payload.yuan);
        if (amountCent === null) throw new Error('人民币金额不合法');
      } else {
        amountCent = Number(payload.amountCent);
      }
      if (!(amountCent > 0)) throw new Error('充值金额必须大于 0');
      if (amountCent > xy.LIMITS.MAX_RECHARGE_CENT) {
        throw new Error('单人单次充值不能超过 ' + xy.centToYuan(xy.LIMITS.MAX_RECHARGE_CENT) + ' 元');
      }
      var reqId = String(payload.requestId || '').slice(0, 40) ||
        (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
      var done = [];
      var skipped = [];
      for (var k = 0; k < ids.length; k++) {
        var uid = String(ids[k] || '').trim();
        try {
          var u = dbx.prepare('SELECT user_id, net_name, status, password_hash FROM users WHERE user_id = ?').get(uid);
          if (!u) { skipped.push({ user_id: uid, reason: '账号不存在' }); continue; }
          if (!u.password_hash) { skipped.push({ user_id: uid, reason: '外班镜像账号不能充值' }); continue; }
          if (u.status === 'disabled') { skipped.push({ user_id: uid, reason: '账号已停用，不能充值' }); continue; }
          var r = xy.recharge({
            user: uid,
            amountCent: amountCent,
            operator: String(payload.operator || 'mesh'),
            method: String(payload.method || 'cash').slice(0, 20),
            memo: String(payload.memo || '').slice(0, 80) || '组网主班代充',
            requestId: reqId + ':' + uid
          });
          done.push({ user_id: uid, net_name: u.net_name, amount: xy.fromCent(amountCent), yuan: xy.centToYuan(amountCent), duplicate: !!r.duplicate });
        } catch (e) {
          skipped.push({ user_id: uid, reason: e.message });
        }
      }
      if (!done.length && skipped.length) {
        throw new Error('充值未生效：' + skipped[0].reason + '（' + skipped[0].user_id + '）');
      }
      return { done: done, skipped: skipped, request_id: reqId, rate: xy.yuanRate() };
    }

    case 'recharge_revoke':
      return xy.revokeRecharge({
        rechargeId: String(payload.rechargeId || ''),
        operator: String(payload.operator || 'mesh'),
        reason: String(payload.reason || '')
      });

    case 'withdraw_review':
      return xy.reviewWithdraw(String(payload.id || ''), payload.approve !== false, {
        reviewer: String(payload.reviewer || 'mesh'),
        memo: String(payload.memo || '').slice(0, 80)
      });

    // 批量发放/扣减：形状与本地 /admin/grant /admin/deduct 同构
    //（{ userIds, amountCent, memo, requestId, operator } → { done, skipped }），
    // 前端从班视角复用同一套提交逻辑，只在 URL 上分叉。
    case 'grant':
    case 'deduct': {
      var gids = Array.isArray(payload.userIds) ? payload.userIds : [];
      if (!gids.length) throw new Error('请选择要操作的账号');
      if (gids.length > 200) throw new Error('一次最多处理 200 个账号');
      var gAmt = (payload.amount !== undefined && payload.amount !== null && payload.amount !== '')
        ? xy.toCent(payload.amount)   // 与本地路由同构：收学元数
        : Number(payload.amountCent);
      if (!(gAmt > 0)) throw new Error('金额不合法');
      if (gAmt > xy.LIMITS.MAX_GRANT_CENT) {
        throw new Error('单人单次发放不能超过 ' + xy.fromCent(xy.LIMITS.MAX_GRANT_CENT) + ' 学元');
      }
      var gReq = String(payload.requestId || '').slice(0, 40) ||
        (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
      var gOp = String(payload.operator || 'mesh');
      var gMemo = String(payload.memo || '').slice(0, 80) || (command === 'grant' ? '组网教师发放' : '组网教师扣减');
      var gDone = [];
      var gSkipped = [];
      for (var gi = 0; gi < gids.length; gi++) {
        var guid = String(gids[gi] || '').trim();
        try {
          var gu = dbx.prepare('SELECT user_id, net_name, status, password_hash FROM users WHERE user_id = ?').get(guid);
          if (!gu) { gSkipped.push({ user_id: guid, reason: '账号不存在' }); continue; }
          if (!gu.password_hash) { gSkipped.push({ user_id: guid, reason: '外班镜像账号不能操作' }); continue; }
          if (command === 'grant') {
            if (gu.status === 'disabled') { gSkipped.push({ user_id: guid, reason: '账号已停用，不能发放' }); continue; }
            xy.ensureAccount(guid);
            var gg = xy.grant({
              to: guid,
              amountCent: gAmt,
              ref: 'grant:' + gReq + ':' + guid,
              operator: gOp,
              memo: gMemo,
              meta: { request_id: gReq }
            });
            gDone.push({ user_id: guid, net_name: gu.net_name, amount: xy.fromCent(gAmt), duplicate: !!gg.duplicate });
          } else {
            var gb = xy.burn({
              from: guid,
              amountCent: gAmt,
              kind: 'admin_deduct',
              ref: 'deduct:' + gReq + ':' + guid,
              operator: gOp,
              memo: gMemo,
              meta: { request_id: gReq }
            });
            gDone.push({ user_id: guid, net_name: gu.net_name, amount: -xy.fromCent(gAmt), duplicate: !!gb.duplicate });
          }
        } catch (ge) {
          gSkipped.push({ user_id: guid, reason: ge.message });
        }
      }
      if (!gDone.length && gSkipped.length) {
        throw new Error((command === 'grant' ? '发放' : '扣减') + '未生效：' + gSkipped[0].reason + '（' + gSkipped[0].user_id + '）');
      }
      return { done: gDone, skipped: gSkipped, request_id: gReq };
    }

    case 'refund': {
      var toUid = String(payload.userId || '').trim();
      var fromUid = String(payload.from || '').trim();
      if (!toUid || !fromUid) throw new Error('请填写收款人与退款方学号');
      // 与本地路由同构：优先人民币元，兼容学元分
      var rAmt;
      if (payload.yuan !== undefined && payload.yuan !== null && payload.yuan !== '') {
        rAmt = xy.yuanToCent(payload.yuan);
      } else {
        rAmt = Number(payload.amountCent);
      }
      if (!(rAmt > 0)) throw new Error('退款金额不合法');
      return xy.refund({
        to: toUid,
        from: fromUid,
        amountCent: rAmt,
        pool: payload.pool === 'grant' ? 'grant' : 'cash',
        reason: payload.reason,
        operator: String(payload.operator || 'mesh'),
        ref: 'refund:' + String(payload.requestId || makeRef()),
        app: 'wallet'
      });
    }

    default:
      throw new Error('未知的组网命令: ' + command);
  }
}

// HTTP 入口：验签 → ref 幂等 → 执行 → 审计落库。
// 幂等命中时回放首次结果（管理端超时重试不会二次入账）。
function handleCommand(req) {
  ensureLog();
  var v = verifyHeaders(req);
  if (MASTER_WRITE_COMMANDS[v.command]) assertMasterRole(v.command);
  else assertMemberRole(v.command);
  // 只读命令不落审计、也不做幂等回放：它们天然幂等，重试重算即可。
  // 这是 90% 的写入量（行情轮询），继续落库会让表无限膨胀。
  var readOnly = isReadOnlyCommand(v.command, v.payload);
  if (!readOnly) {
    var seen = db.prepare('SELECT status, result_json, error FROM xy_mesh_log WHERE ref = ?').get(v.ref);
    if (seen) {
      if (seen.status === 'ok') return { code: 200, message: 'ok', data: JSON.parse(seen.result_json || 'null') };
      throw new Error('该命令此前已失败（' + (seen.error || '未知') + '），请换新请求重试');
    }
  }
  var operator = String((v.payload && v.payload.operator) || '');

  function logOk(data) {
    if (!readOnly) {
      db.prepare('INSERT INTO xy_mesh_log (ref, command, payload_json, status, result_json, operator, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(v.ref, v.command, JSON.stringify(v.payload).slice(0, 4000), 'ok', JSON.stringify(data).slice(0, 8000), operator, nowMs());
    }
    return { code: 200, message: 'ok', data: data };
  }
  function logErr(err) {
    if (!readOnly) {
      db.prepare('INSERT INTO xy_mesh_log (ref, command, payload_json, status, error, operator, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(v.ref, v.command, JSON.stringify(v.payload).slice(0, 4000), 'err', String(err && err.message || err).slice(0, 500), operator, nowMs());
    }
    return err;
  }

  try {
    var data = dispatch(v.command, v.payload);
    // A 股代理等命令需要回环 HTTP，dispatch 返回 Promise：
    // 必须等它完成再落审计与回包，否则 JSON.stringify(Promise) 会变成 "{}"。
    if (data && typeof data.then === 'function') {
      return data.then(function (d) { return logOk(d); }, function (err) { throw logErr(err); });
    }
    return logOk(data);
  } catch (err) {
    throw logErr(err);
  }
}

// 管理端连通性测试（系统管理员保存配置前先 ping 对端）
function testPeer(base) {
  return sendCommand({ base: String(base || '').trim().replace(/\/+$/, ''), class: '?' }, 'ping', {});
}

// 从班封锁判定：member 角色下本班班管不得触碰学元管理。
// 独立成纯函数方便契约测试；系统管理员豁免（排障需要）。
function blockTreasury(userId) {
  if (constants.isSystemAdmin(userId)) return false;
  try {
    return getConfig().role === 'member';
  } catch (e) {
    return false;   // 配置读取失败按未组网处理，不放大故障
  }
}

// 最近组网命令审计（系统管理员的配置卡展示用）：只给排障要看的几列
function listLog(limit) {
  ensureLog();
  var n = Math.max(1, Math.min(100, Number(limit) || 20));
  return db.prepare(
    'SELECT ref, command, status, operator, error, created_at FROM xy_mesh_log ORDER BY id DESC LIMIT ?'
  ).all(n);
}

module.exports = {
  APP_NAME: APP_NAME,
  getConfig: getConfig,
  saveConfig: saveConfig,
  sendCommand: sendCommand,
  handleCommand: handleCommand,
  testPeer: testPeer,
  blockTreasury: blockTreasury,
  listLog: listLog,
  isSystemAdmin: constants.isSystemAdmin,
  // —— 组网银行（统一一家银行，主从平等共管）——
  bankState: bankState,
  bankSummary: bankSummary,
  getMeshBankSummary: getMeshBankSummary,
  syncBankFromMaster: syncBankFromMaster,
  forwardPolicy: forwardPolicy,
  fetchPolicyAudit: fetchPolicyAudit,
  ensureBankSync: ensureBankSync,
  localClassNo: localClassNo,
  meshHealth: meshHealth,
  // —— 货币总量（两个班一起看）——
  supplyMeshInfo: supplyMeshInfo,
  ensureSupplySync: ensureSupplySync
};
