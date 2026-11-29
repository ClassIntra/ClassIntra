// 待收款转账（对齐微信：先发出，对方点收款才到账）
// ============================================================
// 为什么不再即时到账：
//   旧版转错人只能指望对方主动退回，收款人也没有任何「我确认一下」的动作。
//   新版把转账拆成三段：
//     1) 发起：splitPool 校验 → xueyuan.hold 冻结（真实分录，钱离开可用余额）
//        → xy_transfer_order 落一条 pending
//     2) 收款：POST /wallet/transfer/:id/claim → 托管账户 → 收款人（kind=transfer）
//     3) 退回：付款人撤回 / 24 小时过期 → 托管账户 → 付款人（解冻）
//
// 资金安全：
//   · 冻结走 xueyuan.hold 的 escrow:hold:<学号>，与红包/提现共用同一套「真冻结」；
//   · 收款分录 ref = wt:claim:<id>，账本幂等，重复点只会返回同一笔；
//   · 状态流转全部带 WHERE status='pending' 守卫，并发点两次只有一次生效。
//
// 跨班转账仍走 packet-cross 的两阶段实时通道（对端班级不在线时无法等待确认，
// 强行做待收款会变成「钱发出去了但收款人永远不知道」）—— 路由里分流。
//
// 编码约定：var / function

var crypto = require('crypto');
var db = require('../utils/db');
var xy = require('./xueyuan');
var ledger = require('../ledger/ledger');
var walletNotify = require('./wallet-notify');

var TTL = 24 * 3600 * 1000;      // 24 小时未收自动退回（与红包一致）
var MAX_MEMO = 40;
var ready = false;

function ensure() {
  if (ready) return;
  db.exec([
    'CREATE TABLE IF NOT EXISTS xy_transfer_order (',
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  ref TEXT NOT NULL,',
    '  from_user TEXT NOT NULL,',
    '  to_user TEXT NOT NULL,',
    '  amount_cent INTEGER NOT NULL,',
    '  cash_cent INTEGER NOT NULL DEFAULT 0,',
    '  grant_cent INTEGER NOT NULL DEFAULT 0,',
    '  memo TEXT,',
    "  status TEXT NOT NULL DEFAULT 'pending',",
    '  created_at INTEGER NOT NULL,',
    '  expire_at INTEGER NOT NULL,',
    '  claimed_at INTEGER,',
    '  returned_at INTEGER',
    ');',
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_xy_transfer_order_ref ON xy_transfer_order(ref);',
    'CREATE INDEX IF NOT EXISTS idx_xy_transfer_order_to ON xy_transfer_order(to_user, status, created_at);',
    'CREATE INDEX IF NOT EXISTS idx_xy_transfer_order_from ON xy_transfer_order(from_user, status, created_at);',
    'CREATE INDEX IF NOT EXISTS idx_xy_transfer_order_expire ON xy_transfer_order(status, expire_at);'
  ].join('\n'));
  ready = true;
}

function nowMs() { return Date.now(); }

function userRow(uid) {
  return db.prepare('SELECT user_id, net_name, real_name, status FROM users WHERE user_id = ?')
    .get(String(uid));
}

function userNameOf(uid) {
  var r = userRow(uid);
  return (r && (r.net_name || r.real_name)) || String(uid);
}

function poolOf(row) {
  var cash = Number(row.cash_cent) || 0;
  var grant = Number(row.grant_cent) || 0;
  if (cash > 0 && grant > 0) return 'auto';
  if (grant > 0) return 'grant';
  return 'cash';
}

// 面板只需要「谁、多少、备注、还剩多久」；余额一律以账本为准，不在这里算。
function view(row, viewerId) {
  if (!row) return null;
  var mine = String(row.from_user) === String(viewerId) ? 'out' : 'in';
  return {
    id: row.id,
    mine: mine,
    from: row.from_user,
    from_name: userNameOf(row.from_user),
    to: row.to_user,
    to_name: userNameOf(row.to_user),
    amount: xy.fromCent(row.amount_cent),
    amount_cent: row.amount_cent,
    cash: xy.fromCent(row.cash_cent),
    grant: xy.fromCent(row.grant_cent),
    pool: poolOf(row),
    memo: row.memo || '',
    status: row.status,
    created_at: row.created_at,
    expire_at: row.expire_at,
    expire_in: Math.max(0, Number(row.expire_at || 0) - nowMs()),
    claimed_at: row.claimed_at || 0,
    returned_at: row.returned_at || 0
  };
}

function get(id, viewerId) {
  ensure();
  var row = db.prepare('SELECT * FROM xy_transfer_order WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!row) throw new Error('转账不存在');
  if (viewerId && String(row.from_user) !== String(viewerId) && String(row.to_user) !== String(viewerId)) {
    throw new Error('这笔转账不属于你，无法查看');
  }
  return row;
}

// 发起转账：冻结 → 落单 → 通知收款人
function create(opts) {
  ensure();
  var o = opts || {};
  var from = String(o.from || '');
  var to = String(o.to || '').trim();
  var amountCent = Math.round(Number(o.amountCent) || 0);
  var memo = String(o.memo || '').slice(0, MAX_MEMO);

  if (!from) throw new Error('转出账户非法');
  if (from === to) throw new Error('不能给自己转账');
  if (!/^\d{4,12}$/.test(to)) throw new Error('学号格式不对');
  if (!(amountCent > 0)) throw new Error('金额至少 0.01 学元');
  // 单笔上限必须先于「拆池/冻结」判断：否则大额转账会先撞到「赠送学元不足」，
  // 用户看到的是一句余额不足，而真正的原因是超过单笔限额。
  var maxCent = Number(xy.LIMITS && xy.LIMITS.MAX_TRANSFER_CENT) || 0;
  if (maxCent > 0 && amountCent > maxCent) {
    throw new Error('单笔转账不能超过 ' + xy.fromCent(maxCent) + ' 学元');
  }

  var peer = userRow(to);
  if (!peer) throw new Error('没找到这个学号');
  // 只拦停用：历史脏值状态（admin_promoted 等）不是封禁，不能让正常同学收不了钱
  if (peer.status === 'disabled') throw new Error('这个学号已被停用，暂时收不了钱');

  // 收款方没打开过钱包也要能收：先替他懒开户（开户赠金由服务层幂等）
  try { xy.ensureAccount(to); } catch (e) { /* 交给下面的冻结/入账报具体原因 */ }

  var ref = o.ref ? String(o.ref).slice(0, 80)
    : ('wt:' + from + ':' + crypto.randomBytes(8).toString('hex'));

  // 幂等：同一个 request_id 重放直接返回原单，不再二次冻结
  var exist = db.prepare('SELECT * FROM xy_transfer_order WHERE ref = ?').get(ref);
  if (exist) return { duplicate: true, order: view(exist, from) };

  var parts = xy.splitPool(from, amountCent, o.pool || 'grant');
  var now = nowMs();
  var id = 0;
  var tx = db.transaction(function () {
    // 冻结与落单必须同生共死：任何一步失败，钱都不能悬空
    if (parts.cash > 0) {
      xy.hold(from, parts.cash, {
        pool: 'cash',
        memo: '转账给 ' + (peer.net_name || peer.real_name || to) + '（待收款）',
        ref: 'wt:hold:' + ref + ':cash'
      });
    }
    if (parts.grant > 0) {
      xy.hold(from, parts.grant, {
        pool: 'grant',
        memo: '转账给 ' + (peer.net_name || peer.real_name || to) + '（待收款）',
        ref: 'wt:hold:' + ref + ':grant'
      });
    }
    id = Number(db.prepare([
      'INSERT INTO xy_transfer_order',
      '  (ref, from_user, to_user, amount_cent, cash_cent, grant_cent, memo, status, created_at, expire_at)',
      "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
    ].join('\n')).run(
      ref, from, to, amountCent, parts.cash, parts.grant, memo, now, now + TTL
    ).lastInsertRowid);
  });
  tx();

  var row = db.prepare('SELECT * FROM xy_transfer_order WHERE id = ?').get(id);
  // 通知失败绝不能影响资金主流程（wallet-notify 内部已静默）
  walletNotify.transferIncoming(to, from, amountCent, memo, id);
  return { duplicate: false, order: view(row, from) };
}

function claimLedger(row) {
  var entries = [];
  var fromAcc = { kind: 'escrow', owner: 'hold:' + row.from_user };
  var toAcc = { kind: 'user', owner: row.to_user };
  if (Number(row.cash_cent) > 0) {
    entries.push({ account: fromAcc, asset: 'CASH', direction: -1, amount_cent: row.cash_cent });
    entries.push({ account: toAcc, asset: 'CASH', direction: 1, amount_cent: row.cash_cent });
  }
  if (Number(row.grant_cent) > 0) {
    entries.push({ account: fromAcc, asset: 'GRANT', direction: -1, amount_cent: row.grant_cent });
    entries.push({ account: toAcc, asset: 'GRANT', direction: 1, amount_cent: row.grant_cent });
  }
  var note = row.memo ? (' · ' + row.memo) : '';
  ledger.post({
    ref: 'wt:claim:' + row.id,
    kind: 'transfer',
    initiator: row.from_user,
    // 这条分录挂在收款人账上，文案必须以收款人视角写；
    // 用发送人视角的「转账给 X」会让收款人以为钱又转出去了。
    memo: '收到 ' + userNameOf(row.from_user) + ' 的转账' + note,
    entries: entries
  });
}

// 收款：托管 → 收款人。重复点只返回同一单（duplicate=true），不会重复入账。
function claim(userId, id) {
  ensure();
  var uid = String(userId || '');
  var row = db.prepare('SELECT * FROM xy_transfer_order WHERE id = ?').get(parseInt(id, 10) || 0);
  if (!row) throw new Error('转账不存在');
  if (String(row.to_user) !== uid) throw new Error('这笔转账不是给你的');
  if (row.status === 'claimed') {
    return { duplicate: true, amount: xy.fromCent(row.amount_cent), order: view(row, uid) };
  }
  if (row.status === 'returned' || row.status === 'cancelled') {
    throw new Error('这笔转账已退回给付款人，不能再收');
  }
  if (nowMs() > Number(row.expire_at || 0)) {
    try { sweepExpired(); } catch (e) { /* 清理失败也要给出明确文案 */ }
    throw new Error('这笔转账已超过 24 小时，已退回给付款人');
  }

  var at = nowMs();
  var tx = db.transaction(function () {
    var upd = db.prepare("UPDATE xy_transfer_order SET status = 'claimed', claimed_at = ? WHERE id = ? AND status = 'pending'")
      .run(at, row.id);
    if (!upd.changes) throw new Error('这笔转账已经被处理过了');
    claimLedger(row);
  });
  try {
    tx();
  } catch (e) {
    // 并发下另一个请求先收了：返回「已收过」而不是报错，刷新即可
    var now = db.prepare('SELECT * FROM xy_transfer_order WHERE id = ?').get(row.id);
    if (now && now.status === 'claimed' && String(now.to_user) === uid) {
      return { duplicate: true, amount: xy.fromCent(now.amount_cent), order: view(now, uid) };
    }
    throw e;
  }

  walletNotify.transferClaimed(row.from_user, uid, row.amount_cent, row.memo, row.id);
  var done = db.prepare('SELECT * FROM xy_transfer_order WHERE id = ?').get(row.id);
  return { duplicate: false, amount: xy.fromCent(done.amount_cent), order: view(done, uid) };
}

// 退回：托管 → 付款人。撤回与过期共用，保证只有「pending」能动钱。
function refundRow(row, status, memoText) {
  var at = nowMs();
  var tx = db.transaction(function () {
    var upd = db.prepare('UPDATE xy_transfer_order SET status = ?, returned_at = ? WHERE id = ? AND status = \'pending\'')
      .run(status, at, row.id);
    if (!upd.changes) return false;
    if (Number(row.cash_cent) > 0) {
      xy.release(row.from_user, row.cash_cent, {
        pool: 'cash',
        ref: 'wt:return:' + row.id + ':cash',
        memo: memoText
      });
    }
    if (Number(row.grant_cent) > 0) {
      xy.release(row.from_user, row.grant_cent, {
        pool: 'grant',
        ref: 'wt:return:' + row.id + ':grant',
        memo: memoText
      });
    }
    return true;
  });
  return tx();
}

function cancel(userId, id) {
  ensure();
  var uid = String(userId || '');
  var row = get(id, uid);
  if (String(row.from_user) !== uid) throw new Error('只有发起人可以撤回');
  if (row.status === 'claimed') throw new Error('对方已经收款，不能撤回了');
  if (row.status !== 'pending') return { duplicate: true, order: view(row, uid) };

  var okDone = refundRow(row, 'cancelled', '转账撤回');
  var now = db.prepare('SELECT * FROM xy_transfer_order WHERE id = ?').get(row.id);
  return { duplicate: !okDone, order: view(now, uid) };
}

// 过期巡检：24 小时没被收走的单原路退回，并告诉付款人钱回来了。
function sweepExpired() {
  ensure();
  var now = nowMs();
  var rows = db.prepare([
    "SELECT * FROM xy_transfer_order WHERE status = 'pending' AND expire_at <= ? ORDER BY id ASC LIMIT 50"
  ].join('\n')).all(now);
  var done = [];
  for (var i = 0; i < rows.length; i++) {
    try {
      if (refundRow(rows[i], 'returned', '转账超时未收，自动退回')) done.push(rows[i]);
    } catch (e) {
      console.error('[transfer] 过期退回失败 #' + rows[i].id + ':', e.message);
    }
  }
  for (var j = 0; j < done.length; j++) {
    try {
      walletNotify.transferReturned(done[j].from_user, done[j].id, done[j].amount_cent, done[j].memo);
    } catch (e) { /* 通知尽力而为 */ }
  }
  return done.length;
}

function list(userId) {
  ensure();
  var uid = String(userId || '');
  try { sweepExpired(); } catch (e) { /* 读接口不因清理失败而挂 */ }

  var incoming = db.prepare([
    "SELECT * FROM xy_transfer_order WHERE to_user = ? AND status = 'pending'",
    'ORDER BY created_at DESC LIMIT 30'
  ].join('\n')).all(uid);
  var outgoing = db.prepare([
    'SELECT * FROM xy_transfer_order WHERE from_user = ?',
    'ORDER BY created_at DESC LIMIT 30'
  ].join('\n')).all(uid);

  return {
    incoming: incoming.map(function (r) { return view(r, uid); }),
    outgoing: outgoing.map(function (r) { return view(r, uid); }),
    counts: counts(uid)
  };
}

function counts(userId) {
  ensure();
  var uid = String(userId || '');
  var inc = db.prepare([
    "SELECT COUNT(*) AS n, COALESCE(SUM(amount_cent), 0) AS cent FROM xy_transfer_order",
    "WHERE to_user = ? AND status = 'pending'"
  ].join('\n')).get(uid);
  var out = db.prepare([
    "SELECT COUNT(*) AS n, COALESCE(SUM(amount_cent), 0) AS cent FROM xy_transfer_order",
    "WHERE from_user = ? AND status = 'pending'"
  ].join('\n')).get(uid);
  return {
    incoming: inc.n || 0,
    incoming_amount: xy.fromCent(inc.cent || 0),
    outgoing: out.n || 0,
    outgoing_amount: xy.fromCent(out.cent || 0)
  };
}

module.exports = {
  ensure: ensure,
  create: create,
  claim: claim,
  cancel: cancel,
  get: get,
  list: list,
  counts: counts,
  sweepExpired: sweepExpired,
  TTL: TTL,
  MAX_MEMO: MAX_MEMO,
  view: view
};
