// 学元账本 · 证券资金原语
// ============================================================
// 证券只用练习金（PRACTICE）：封闭、不可兑付、不可转账、不可买实物。
// 这里只做资金搬运，不做撮合 —— 撮合、持仓、行情仍在 market-apps/stock。
//
// 账户布局：
//   user:<学号>             可用练习金
//   escrow:trading:<学号>   该用户的挂单冻结（按人分槽，解冻能精确定位）
//   clearing                发行 / 回收对手方
//
// 资金流：
//   冻结 reserve   user → escrow:trading:uid
//   解冻 release   escrow:trading:uid → user
//   买入结算 settleBuy  escrow:trading:uid → clearing(成本+手续费) + user(差额退回)
//   卖出结算 settleSell clearing → user(净额)；手续费不发行（等于回收）
//
// 为什么买入不直接给卖方：证券撮合在 stock 内部完成，买卖双方不一定同时在线，
// 用 clearing 做中央对手方，卖出时再发行给卖方 —— 练习金总量只受发行配额约束，
// 且永远不会流出 practice 域。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var ledger = require('./ledger');
var assets = require('./assets');
var supplyPolicy = require('./supply-policy');
var db = require('../utils/db');

function nowIso() { return new Date().toISOString(); }

function escrowIdOf(userId) {
  return ledger.systemAccount('escrow', 'trading:' + String(userId)).id;
}

function clearingId() {
  return ledger.systemAccount('clearing').id;
}

// 结算对手方：clearing（发行方）/ bank（系统银行，钱留下来可再投放）/ 显式账户 id。
// 默认仍是 clearing，保证既有调用方行为一字不变。
function counterpartyId(name) {
  var v = String(name == null ? '' : name).trim();
  if (!v || v === 'clearing') return clearingId();
  if (v === 'bank') return ledger.bankId();
  var n = Number(v);
  if (isFinite(n) && n > 0) return n;
  throw new Error('未知的结算对手方: ' + v);
}

// auto：银行账上够就由银行付，不够才回到发行方。
// 这是「钱要循环起来、但不能因为银行一时没钱就让交易失败」的折中：
// 早期银行只收了买家付进来的钱，一笔大额盈利可能一时兑不出来，由发行方兜底，
// 等手续费与亏损在银行里积起来之后，绝大多数兑付都会走银行。
function payoutSource(name, asset, amountCent) {
  var v = String(name == null ? '' : name).trim();
  if (v !== 'auto') return counterpartyId(v);
  var bankBal = ledger.balanceOf(ledger.bankId(), String(asset).toUpperCase());
  return bankBal >= amountCent ? ledger.bankId() : clearingId();
}

function positiveInt(n, label) {
  if (typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n || n <= 0) {
    throw new Error(label + '必须是正整数分');
  }
  return n;
}

function genRef(prefix) {
  return prefix + ':' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2, 8);
}

// 证券视角的账户视图。字段名沿用旧 xueyuan.viewAccount，方便 stock 直接读。
function view(userId) {
  var uid = String(userId == null ? '' : userId);
  var acc = ledger.findAccount('user', uid);
  if (!acc) {
    return {
      user_id: uid, exists: false,
      practice_cent: 0, available_practice_cent: 0, frozen_practice_cent: 0,
      cash_cent: 0, available_cash_cent: 0,
      grant_cent: 0, available_grant_cent: 0,
      balance: 0, practice: 0, cash: 0, grant: 0
    };
  }
  var b = ledger.userBalances(uid);
  var frozen = ledger.balanceOf(escrowIdOf(uid), 'PRACTICE');
  return {
    user_id: uid,
    exists: true,
    // 旧口径：practice_cent 是总额，available 是可用
    practice_cent: b.PRACTICE + frozen,
    available_practice_cent: b.PRACTICE,
    frozen_practice_cent: frozen,
    cash_cent: b.CASH,
    available_cash_cent: b.CASH,
    grant_cent: b.GRANT,
    available_grant_cent: b.GRANT,
    balance: b.CASH + b.GRANT + b.PRACTICE,
    practice: b.PRACTICE,
    cash: b.CASH,
    grant: b.GRANT
  };
}

// 冻结：下单时把练习金移进个人托管槽
function reserve(userId, amountCent, ref, memo) {
  var uid = String(userId);
  var amount = positiveInt(amountCent, '冻结金额');

  var user = ledger.accountOf('user', uid);
  var escrow = escrowIdOf(uid);

  var tx = ledger.post({
    ref: String(ref || genRef('hold')),
    kind: 'order_pay',
    initiator: uid,
    memo: memo || '证券下单冻结',
    entries: [
      { account_id: user.id, asset: 'PRACTICE', direction: -1, amount_cent: amount },
      { account_id: escrow, asset: 'PRACTICE', direction: 1, amount_cent: amount }
    ]
  });

  // 幂等短路意味着「这笔冻结根本没发生」。静默返回会让调用方以为冻结成功，
  // 后续成交结算时才发现托管里没钱 —— 那就是超卖。宁可当场报错。
  if (tx.duplicate) {
    throw new Error('冻结 ref 已被使用，本次冻结未生效: ' + ref);
  }

  return { tx_id: tx.tx_id, duplicate: false, view: view(uid) };
}

// 解冻：撤单 / 废单 / 部分未成交退回
function release(userId, amountCent, ref, memo) {
  var uid = String(userId);
  var amount = positiveInt(amountCent, '解冻金额');
  var escrow = escrowIdOf(uid);

  var tx = ledger.post({
    ref: String(ref || genRef('release')),
    kind: 'order_refund',
    initiator: uid,
    memo: memo || '证券解冻',
    entries: [
      { account_id: escrow, asset: 'PRACTICE', direction: -1, amount_cent: amount },
      { account_id: ledger.accountOf('user', uid).id, asset: 'PRACTICE', direction: 1, amount_cent: amount }
    ]
  });

  // 与 reserve 不同：解冻「已退过」是正常结果（撤单重试、结算失败后的补退、
  // 同一订单多条路径都来解冻），不能用抛错把调用方吓退 —— 一抛错，钱就卡在
  // 托管槽里，学生再买就报练习金不足。带确定性 ref 的重复解冻以 duplicate 静默返回。
  if (tx.duplicate) {
    return { tx_id: 0, duplicate: true, view: view(uid) };
  }

  return { tx_id: tx.tx_id, duplicate: false, view: view(uid) };
}

// 买入结算：冻结额里扣掉真实成本与手续费，差额退回可用
function settleBuy(opts) {
  var o = opts || {};
  var uid = String(o.userId == null ? o.user_id : o.userId);
  var hold = positiveInt(o.holdCent, '冻结额');
  var cost = Math.max(0, Math.floor(Number(o.costCent) || 0));
  var fee = Math.max(0, Math.floor(Number(o.feeCent) || 0));
  if (cost + fee > hold) throw new Error('成本与手续费超过冻结额（' + cost + '+' + fee + ' > ' + hold + '）');

  var back = hold - cost - fee;
  var escrow = escrowIdOf(uid);
  var userAcc = ledger.accountOf('user', uid).id;
  var base = String(o.ref || genRef('settle'));

  // 两步记账，不是一步净额：
  //   ① 整笔解冻（托管 → 账户）      ② 真正扣款（账户 → 发行方）
  // 一步净额（托管 −冻结、账户 +差额、发行方 +成本）算术上等价，
  // 但学生流水里「买入」那一行会变成**正数**，看起来像赚了钱。
  // 流水的可读性是账本的一部分，不能为了少一条分录牺牲它。
  var out = null;
  var run = db.transaction(function () {
    ledger.post({
      ref: base + ':release',
      kind: 'order_refund',
      initiator: uid,
      memo: '结算解冻',
      entries: [
        { account_id: escrow, asset: 'PRACTICE', direction: -1, amount_cent: hold },
        { account_id: userAcc, asset: 'PRACTICE', direction: 1, amount_cent: hold }
      ]
    });

    if (cost + fee > 0) {
      // 成本与手续费可以分开落账：证券的成本走撮合对手方（clearing），
      // 手续费是平台的经营收入，要落到 bank 才能在下一轮再投放出去。
      // 只有手续费、没有成本时不能写一条 0 金额分录（账本拒绝 amount<=0）。
      var body = [{ account_id: userAcc, asset: 'PRACTICE', direction: -1, amount_cent: cost + fee }];
      if (cost > 0) {
        body.push({ account_id: counterpartyId(o.sink), asset: 'PRACTICE', direction: 1, amount_cent: cost });
      }
      if (fee > 0) {
        body.push({ account_id: counterpartyId(o.feeSink || o.sink), asset: 'PRACTICE', direction: 1, amount_cent: fee });
      }
      out = ledger.post({
        ref: base,
        kind: 'order_settle',
        initiator: uid,
        memo: o.memo || '证券买入结算',
        payload: o.meta || null,
        entries: body
      });
    }
  });
  run();

  return {
    tx_id: out ? out.tx_id : 0,
    duplicate: out ? out.duplicate : false,
    back_cent: back,
    view: view(uid)
  };
}

// 卖出结算：净额从 clearing 发行给用户；手续费不发行（等于回收）
function settleSell(userId, netCent, opts) {
  var o = opts || {};
  var uid = String(userId);
  var net = positiveInt(netCent, '卖出净额');
  // 卖出费用（佣金 / 印花税 / 过户费）此前是「不印发」= 直接蒸发：
  // 毛额卖 1000、费用 5，只给卖方结 995，那 5 永远不存在。
  // 净额与供给都没错，但费用没有落到任何经营账户，银行一分钱收不到 ——
  // 于是「手续费回流银行」在卖出侧是断的。现在把费用单独落进 feeSink（默认 bank）：
  // 发行方付毛额、卖方拿净额、银行收费用。用户余额与供给口径完全不变。
  var fee = Math.max(0, Math.floor(Number(o.feeCent) || 0));
  var gross = net + fee;
  var entries = [
    { account_id: payoutSource(o.source, 'PRACTICE', gross), asset: 'PRACTICE', direction: -1, amount_cent: gross },
    { account_id: ledger.accountOf('user', uid).id, asset: 'PRACTICE', direction: 1, amount_cent: net }
  ];
  if (fee > 0) {
    entries.push({ account_id: counterpartyId(o.feeSink || 'bank'), asset: 'PRACTICE', direction: 1, amount_cent: fee });
  }

  var tx = ledger.post({
    ref: String(o.ref || genRef('sell')),
    kind: 'order_settle',
    initiator: uid,
    memo: o.memo || '证券卖出回款',
    payload: o.meta || null,
    entries: entries
  });

  return { tx_id: tx.tx_id, duplicate: tx.duplicate, fee_cent: fee, view: view(uid) };
}

// 发行练习金（月度补发 / 教学发放）。练习金不可兑付，所以不走充值配额。
function issue(userId, amountCent, opts) {
  var o = opts || {};
  var uid = String(userId);
  var amount = positiveInt(amountCent, '发放金额');
  assets.assertKnown('PRACTICE');

  // 供给上限：只有「发行」受约束（来源是 clearing），银行把自己的库存付出去不算发行。
  // 到顶就按剩余预算削减，一分不剩就整笔拒绝 —— 会计口径上这仍是 clearing 出钱，
  // 只是「印多少」第一次有了预算，不再随玩法无限膨胀。
  var sourceId = payoutSource(o.source, 'PRACTICE', amount);
  var isIssuance = (sourceId === clearingId());
  if (isIssuance) {
    var room = supplyPolicy.clampIssue(amount);
    if (room <= 0) {
      var st = supplyPolicy.status();
      // 从班拿不到主班口径（掉线/快照过期）时别报「已达上限」骗人，直说额度没同步
      if (st.role === 'member' && st.mesh_stale) {
        throw new Error('组网额度暂未同步（主班暂不可达），稍后会自动重试，本次不发行');
      }
      throw new Error('练习金流通量已达上限（' + st.circulation.toFixed(0) + ' / ' +
        (st.cap || 0).toFixed(0) + ' 学元），暂停发行');
    }
    if (room < amount) {
      console.warn('[Supply] 发行被预算削减：' + (amount / 100).toFixed(2) + ' → ' +
        (room / 100).toFixed(2) + ' 学元（' + (o.memo || '') + '）');
      amount = room;
    }
  }

  var tx = ledger.post({
    ref: String(o.ref || genRef('practice')),
    // 来源是 clearing = 真·发行（月度补发）；来源是 bank = 银行把收进来的钱再付出去，
    // 那是「投资收益 / 做市兑付」，不是发行 —— 科目必须分开，否则报表上分不清
    // 「今年到底印了多少钱」和「银行周转了多少」。
    kind: o.kind || (o.source === 'bank' ? 'profit' : 'practice'),
    initiator: o.operator || 'system',
    memo: o.memo || '发放练习金',
    entries: [
      { account_id: sourceId, asset: 'PRACTICE', direction: -1, amount_cent: amount },
      { account_id: ledger.accountOf('user', uid).id, asset: 'PRACTICE', direction: 1, amount_cent: amount }
    ]
  });

  return { tx_id: tx.tx_id, duplicate: tx.duplicate, issued_cent: amount, view: view(uid) };
}

// 托管槽总额（对账用）
function escrowTotalCent() {
  return require('../utils/db').prepare([
    'SELECT COALESCE(SUM(b.balance), 0) AS s',
    'FROM xy_ledger_balances b JOIN xy_ledger_accounts a ON a.id = b.account_id',
    "WHERE a.kind = 'escrow' AND a.owner_id LIKE 'trading:%' AND b.asset = 'PRACTICE'"
  ].join('\n')).get().s;
}

module.exports = {
  view: view,
  reserve: reserve,
  release: release,
  settleBuy: settleBuy,
  settleSell: settleSell,
  issue: issue,
  escrowIdOf: escrowIdOf,
  escrowTotalCent: escrowTotalCent,
  nowIso: nowIso,
  genRef: genRef
};
