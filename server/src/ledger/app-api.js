// 学元账本 · 第三方应用能力面
// ============================================================
// 分层约定：
//   apps/          系统应用（钱包、管理端）→ 直接调 src/ledger/*，可访问全部资产
//   market-apps/   第三方应用（证券、桌宠…）→ 只能调本文件，且**只能碰 PRACTICE**
//
// 为什么要有这一层：第三方应用和主进程同进程，直接 require 内部服务就能
// 拿到 CASH / GRANT，等于把「印钱」和「提现」的钥匙交给插件。这里把能力
// 收窄成「练习金 + 自己域内的结算」，资产名写死，不暴露 asset 参数。
//
// ⚠️ 两个例外（都只碰 GRANT，永远碰不到 CASH）：
//    1) invest()：学生要把赠金投进沙盘、把赚的撤出到钱包花。
//    2) loan*()：学元证券的「信用」页。借出/还入都是 GRANT，能力面只开放
//       本人视图、申请、还款、明细；限额/调分/拉黑/核销属于班管后台，绝不暴露。
//    两个例外都写死在能力面里，第三方拿不到 CASH，也不能指定收款方。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var ledger = require('./ledger');
var trading = require('./trading');
var invest = require('./invest');
var loan = require('./loan');

// 已接入的第三方应用白名单。新增应用要在这里显式登记。
var APPS = {
  stock: { label: '学元证券', asset: 'PRACTICE', loan: true },
  // 拾光物语（原「拾光群岛」）：跨班同学的游戏世界。走赠送学元通道（GRANT 不可购买、无真钱风险），
  // 服务端限额兜底 —— 「游戏里的礼物不该要支付密码，但也不能没有闸门」。
  shiguang: { label: '拾光物语', asset: 'PRACTICE' }
};

function assertApp(appId) {
  var id = String(appId || '').trim();
  var cfg = APPS[id];
  if (!cfg) throw new Error('未登记的第三方应用: ' + (id || '(空)'));
  return { id: id, cfg: cfg };
}

function traderAccount(appId, userId) {
  var a = assertApp(appId);
  if (!ledger.findAccount('user', userId)) {
    throw new Error('账户不存在，请先开户: ' + userId);
  }
  return a;
}

// 练习金视图：字段名与旧 xueyuan.viewAccount 对齐，方便应用少改
function practiceAccount(appId, userId) {
  assertApp(appId);
  var uid = String(userId == null ? '' : userId);
  var acc = ledger.findAccount('user', uid);
  if (!acc) {
    return {
      user_id: uid, exists: false,
      practice_cent: 0, available_practice_cent: 0, frozen_practice_cent: 0,
      cash_cent: 0, grant_cent: 0, balance: 0
    };
  }
  var b = ledger.userBalances(uid);
  var frozen = ledger.balanceOf(trading.escrowIdOf(uid), 'PRACTICE');
  return {
    user_id: uid,
    exists: true,
    practice_cent: b.PRACTICE + frozen,
    available_practice_cent: b.PRACTICE,
    frozen_practice_cent: frozen,
    // 第三方拿不到真钱口径：这两个字段恒为 0，避免应用误用
    cash_cent: 0,
    grant_cent: 0,
    balance: b.PRACTICE
  };
}

function ensureTrader(appId, userId) {
  assertApp(appId);
  var existed = !!ledger.findAccount('user', userId);
  ledger.openUser(userId);
  return { created: !existed, account: practiceAccount(appId, userId) };
}

function reserve(appId, userId, amountCent, ref, memo) {
  traderAccount(appId, userId);
  return trading.reserve(userId, amountCent, ref, memo);
}

function release(appId, userId, amountCent, ref, memo) {
  traderAccount(appId, userId);
  return trading.release(userId, amountCent, ref, memo);
}

function settleBuy(appId, opts) {
  var o = opts || {};
  traderAccount(appId, o.userId);
  var r = trading.settleBuy({
    userId: o.userId,
    holdCent: o.holdCent,
    costCent: o.costCent,
    feeCent: o.feeCent,
    ref: o.ref,
    memo: o.memo,
    sink: o.sink,
    feeSink: o.feeSink,
    meta: { app: String(appId) }
  });
  // 兼容旧口径：证券要按「成本来自哪个池」记持仓。
  // 第三方只能拿到练习金，所以成本恒为 practice。
  // 总成本 = 成交额 + 手续费（调用方分别传 costCent / feeCent，不含费的成交额）
  r.spent = {
    cash_cent: 0,
    grant_cent: 0,
    practice_cent: Math.max(0, Math.floor(Number(o.costCent) || 0)) +
      Math.max(0, Math.floor(Number(o.feeCent) || 0))
  };
  return r;
}

function settleSell(appId, userId, netCent, opts) {
  var o = opts || {};
  traderAccount(appId, userId);
  return trading.settleSell(userId, netCent, {
    ref: o.ref,
    memo: o.memo,
    source: o.source,
    // 卖出费用单独落账（默认进银行）。老调用方不传 = 行为与以前一字不差。
    feeCent: Math.max(0, Math.floor(Number(o.feeCent) || 0)),
    feeSink: o.feeSink,
    meta: { app: String(appId) }
  });
}

// 发行练习金：练习金不可兑付，不占用充值配额，但必须带稳定 ref（月度补发）
// 发行练习金：练习金不可兑付，不占用充值配额，但必须带稳定 ref（月度补发）。
// opts.source = 'bank' 时改为「银行付款」（投资收益 / 做市兑付），不再新增发行量。
function issue(appId, userId, amountCent, ref, memo, opts) {
  var o = opts || {};
  var a = traderAccount(appId, userId);
  if (a.cfg.asset !== 'PRACTICE') throw new Error('该应用不允许发行资产');
  var r = trading.issue(userId, amountCent, {
    ref: ref,
    operator: 'app:' + a.id,
    memo: memo,
    source: o.source,
    kind: o.kind
  });
  r.view = practiceAccount(appId, userId);
  return r;
}

// ---- 赠送学元通道（2026-11-14 拾光群岛接入）----
// 游戏内同学间的礼物：GRANT 资产可转账、不可购买（I9），无真钱风险，
// 因此免支付密码 —— 但单笔与单日都有硬闸门，防止任何形式的刷分。
function giftGrant(appId, from, to, amountCent, opts) {
  assertApp(appId);
  if (amountCent > 200) throw new Error('单次最多赠 2 学元');
  var xy = require('../services/xueyuan');
  // 双向懒开户（与钱包转账同一先例）：从没碰过学元的同学也能在游戏里收送礼物
  try { xy.ensureAccount(String(from)); } catch (e) { /* 交给 transfer 报具体原因 */ }
  try { xy.ensureAccount(String(to)); } catch (e) { /* 交给 transfer 报具体原因 */ }
  var o = opts || {};
  var ref = 'shiguang-gift:' + from + ':' + to + ':' + String(o.ref || Date.now());
  var r = xy.transfer({
    from: String(from),
    to: String(to),
    amountCent: amountCent,
    pool: 'grant',
    ref: ref,
    app: 'shiguang',
    memo: String(o.memo || '拾光物语·田间赠礼').slice(0, 40)
  });
  return r;
}

// 完整账户视图（含赠送学元余额）—— 仅服务端内部使用，响应里只透出学元口径
function accountView(appId, userId) {
  assertApp(appId);
  var xy = require('../services/xueyuan');
  var v = xy.viewAccount(String(userId));
  return {
    exists: !!v.exists !== false,
    grant_cent: v.grant_cent || 0,
    grant: (v.grant_cent || 0) / 100
  };
}

var KIND_LABEL = {
  practice: '练习金发放',
  order_pay: '买入冻结',
  order_settle: '交易结算',
  order_refund: '解冻退回',
  adjust: '账目调整'
};

// 流水：**返回 { list, next_before_id }**，与 wallet 的 /ledger 同形。
// 第三方应用的前端是按这个形状写的（列表 + 滚动加载游标 + 每行余额快照），
// 直接甩一个裸数组会让「有流水」变成 0 条 —— 契约比实现更容易被踩坏。
function history(appId, userId, limit, beforeId) {
  assertApp(appId);
  var acc = ledger.findAccount('user', userId);
  if (!acc) return { list: [], next_before_id: 0 };
  var n = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  var before = parseInt(beforeId, 10) || 0;

  var rows = require('../utils/db').prepare([
    'SELECT e.id, e.tx_id, e.asset, e.direction, e.amount_cent, e.created_at,',
    '       t.kind, t.memo,',
    '  (SELECT COALESCE(SUM(e2.direction * e2.amount_cent), 0)',
    '     FROM xy_ledger_entries e2',
    '    WHERE e2.account_id = e.account_id AND e2.id <= e.id',
    "      AND (CASE WHEN e.asset = 'PRACTICE' THEN e2.asset = 'PRACTICE' ELSE e2.asset <> 'PRACTICE' END)",
    '  ) AS balance_after',
    'FROM xy_ledger_entries e JOIN xy_ledger_transactions t ON t.id = e.tx_id',
    'WHERE e.account_id = ? AND (? = 0 OR e.id < ?)',
    'ORDER BY e.id DESC LIMIT ?'
  ].join('\n')).all(acc.id, before, before, n);

  var list = rows.map(function (r) {
    var deltaCent = r.direction * r.amount_cent;
    return {
      id: r.id,
      tx_id: r.tx_id,
      asset: r.asset,
      pool: String(r.asset).toLowerCase(),
      pool_label: r.asset === 'PRACTICE' ? '练习金' : (r.asset === 'CASH' ? '充值学元' : '赠送学元'),
      delta_cent: deltaCent,
      delta: deltaCent / 1000,          // 学元，供旧 UI 直接显示
      balance_after: r.balance_after / 1000,
      kind: r.kind,
      kind_label: KIND_LABEL[r.kind] || r.kind,
      memo: r.memo,
      created_at: r.created_at
    };
  });

  return {
    list: list,
    next_before_id: list.length === n ? list[list.length - 1].id : 0
  };
}

// 投资进出：赠金 ⇄ 练习金。方向写死，不接受 asset / to 参数。
// 返回练习金视图，方便应用刷新余额而不必再调一次。
function investMove(appId, userId, direction, amountCent, ref) {
  assertApp(appId);
  var dir = String(direction || '');
  if (dir !== 'in' && dir !== 'out') throw new Error('direction 只能是 in 或 out');
  var uid = String(userId == null ? '' : userId);
  var cent = Math.floor(Number(amountCent));
  if (!isFinite(cent) || cent <= 0) throw new Error('金额不合法');
  var r = invest.move(uid, cent, dir, { ref: ref });
  return {
    direction: r.direction,
    amount_cent: r.amount_cent,
    account: practiceAccount(appId, uid)
  };
}

// 可转入沙盘的赠金额度（只读）。第三方能看见「有多少可投」，但拿不到 CASH，
// 也不能直接改 GRANT —— 唯一改动入口是上面的 investMove()。
function grantAvailable(appId, userId) {
  assertApp(appId);
  var acc = ledger.findAccount('user', userId);
  if (!acc) return 0;
  // 冻结的赠金已转到 escrow 账户，用户账户余额就是可用额。
  return Math.max(0, ledger.balanceOf(acc.id, 'GRANT'));
}

// 「补足到目标练习金」的资产基数，由平台定义，第三方只提供持仓市值。
// 规则：可用练习金 + 持仓市值 + 累计撤出。第三项是关键 —— 主动撤到钱包
// 的钱不是亏损，不能因为学生把钱拿走就再补一次（否则可反复套取赠金）。
function topUpBase(appId, userId, holdingValueCent) {
  assertApp(appId);
  var acc = practiceAccount(appId, userId);
  return Math.max(0, acc.available_practice_cent || 0) +
    Math.max(0, Math.floor(Number(holdingValueCent) || 0)) +
    invest.withdrawnOutCent(String(userId == null ? '' : userId));
}

// 累计撤出到钱包的金额（供应用展示 / 审计）。
function withdrawnOut(appId, userId) {
  assertApp(appId);
  return invest.withdrawnOutCent(String(userId == null ? '' : userId));
}

// ---------- 信用 / 贷款（学元证券专用） ----------
// 只暴露学生本人的四件事：看、借、还、明细；班管的核销/限额/调分/拉黑
// 绝不在这里出现。金额入参是账本单位，ref 统一加 app 前缀，防止跨应用撞号。
function loanApp(appId) {
  var a = assertApp(appId);
  if (!a.cfg.loan) throw new Error('该应用未开通信用能力');
  return a;
}

function loanUser(appId, userId) {
  var a = loanApp(appId);
  var uid = String(userId == null ? '' : userId);
  if (!uid) throw new Error('缺少用户标识');
  return { app: a, uid: uid };
}

function loanRef(a, kind, ref) {
  var r = String(ref == null ? '' : ref).trim();
  if (!r) throw new Error('必须提供 ref（幂等键）');
  return 'app:' + a.id + ':' + kind + ':' + r;
}

function loanCall(fn) {
  try {
    return fn();
  } catch (e) {
    e.isLoanError = true;
    throw e;
  }
}

function loanSummary(appId, userId) {
  var x = loanUser(appId, userId);
  return loanCall(function () { return loan.summary(x.uid); });
}

function loanAlert(appId, userId) {
  var x = loanUser(appId, userId);
  return loanCall(function () { return loan.alert(x.uid); });
}

function loanDetail(appId, userId, loanId) {
  var x = loanUser(appId, userId);
  return loanCall(function () { return loan.detail(loanId, x.uid); });
}

function loanApply(appId, userId, amountCent, opts) {
  var x = loanUser(appId, userId);
  var o = opts || {};
  var cent = Math.floor(Number(amountCent));
  if (!isFinite(cent) || cent <= 0) {
    var e = new Error('金额不合法');
    e.isLoanError = true;
    throw e;
  }
  var ref = loanRef(x.app, 'loan', o.ref);
  return loanCall(function () {
    return loan.apply(x.uid, cent, {
      ref: ref,
      product: o.product,
      installments: o.installments,
      auto_repay: !!o.auto_repay
    });
  });
}

function loanRepay(appId, userId, amountCent, opts) {
  var x = loanUser(appId, userId);
  var o = opts || {};
  var cent = o.full ? null : Math.floor(Number(amountCent));
  if (!o.full && (!isFinite(cent) || cent <= 0)) {
    var e = new Error('还款金额不合法');
    e.isLoanError = true;
    throw e;
  }
  var ref = loanRef(x.app, 'loanrepay', o.ref);
  return loanCall(function () {
    return loan.repay(x.uid, cent, { ref: ref, full: !!o.full });
  });
}

// 学生自己开关「每日津贴自动还款」。津贴预支是强制的，关不掉（内核会拦）。
function loanSetAutoRepay(appId, userId, loanId, on) {
  var x = loanUser(appId, userId);
  return loanCall(function () {
    var v = loan.setAutoRepay(x.uid, loanId, !!on, {
      operator: 'app:' + x.app.id,
      reason: on ? '学生开启津贴自动还款' : '学生关闭津贴自动还款'
    });
    return { loan: v, summary: loan.summary(x.uid), alert: loan.alert(x.uid) };
  });
}

// 用证券里的练习金直接还贷。三步在同一个事务里：
//   练习金作废 → 等额发赠金 → 赠金还进 clearing。
// 少了这一步，投资贷学生就得先「撤出到钱包」再去钱包还款 —— 而钱包已经没有
// 贷款入口了，等于把人逼进死角。
// 练习金流出照常计入 withdrawnOut（补足基数），否则平台会在下月把还贷的钱补回来。
function loanRepayFromPractice(appId, userId, opts) {
  var x = loanUser(appId, userId);
  var o = opts || {};
  var ref = loanRef(x.app, 'loanrepay', o.ref);
  return loanCall(function () {
    var db = require('../utils/db');
    var dup = db.prepare('SELECT * FROM xy_ledger_loan_repays WHERE ref = ?').get(ref);
    if (dup) {
      var dupLoan = db.prepare('SELECT * FROM xy_ledger_loans WHERE id = ?').get(dup.loan_id);
      if (!dupLoan || String(dupLoan.user_id) !== x.uid) throw new Error('重复的还款号');
      return {
        duplicate: true,
        repaid_cent: dup.amount_cent,
        repaid: dup.amount_cent / 100,
        loan: loan.view(dupLoan),
        summary: loan.summary(x.uid),
        alert: loan.alert(x.uid),
        account: practiceAccount(appId, x.uid)
      };
    }

    var sum = loan.summary(x.uid);
    if (!sum.active) throw new Error('没有待还的贷款');
    var amt = o.full ? sum.active.remaining_cent : Math.floor(Number(o.amountCent));
    if (!isFinite(amt) || amt <= 0) throw new Error('还款金额不合法');
    if (amt > sum.active.remaining_cent) {
      throw new Error('还款金额超过应还（应还 ' + sum.active.remaining + ' 学元）');
    }

    var run = db.transaction(function () {
      invest.move(x.uid, amt, 'out', { ref: ref + ':invest' });
      return loan.repay(x.uid, amt, { ref: ref });
    });
    var r = run();
    return {
      duplicate: !!r.duplicate,
      repaid_cent: r.repaid_cent,
      repaid: r.repaid,
      allocation: r.allocation,
      loan: r.loan,
      summary: loan.summary(x.uid),
      alert: loan.alert(x.uid),
      account: practiceAccount(appId, x.uid)
    };
  });
}

// 练习金付给系统银行（杠杆利息 / 借款偿还 / 期权权利金）。
// 只允许 PRACTICE、只能流向银行、金额必须为正 —— 不提供任意账户转账能力。
function payBank(appId, userId, amountCent, ref, memo, opts) {
  var a = traderAccount(appId, userId);
  var uid = String(userId);
  var amt = Math.floor(Number(amountCent));
  if (!isFinite(amt) || amt <= 0) throw new Error('金额必须是正整数');
  if (!String(ref || '').trim()) throw new Error('必须提供 ref（幂等键）');
  var acc = ledger.findAccount('user', uid);
  var bank = ledger.bankAccount();
  var bal = ledger.balanceOf(acc.id, 'PRACTICE');
  if (bal < amt) throw new Error('练习金不足（可用 ' + Math.round(bal) / 100 + ' 学元）');
  var o = opts || {};
  var tx = ledger.post({
    ref: String(ref),
    kind: o.kind || 'fee',
    initiator: 'app:' + a.id,
    memo: memo || '练习金支出',
    entries: [
      { account_id: acc.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: bank.id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
  return { tx_id: tx.tx_id, duplicate: tx.duplicate, view: practiceAccount(appId, uid) };
}

// ---------- 应用专户（2026-12-02 彩票接入） ----------
// 为什么要有：彩票是封闭经济，必须做到「收多少、派多少、留存永远 >= 0」。
// 如果购票款进共享银行、奖金从银行出，银行被贷款/其他应用抽干时彩票可能兑不出，
// 或者要靠 clearing 印钱兜底 —— 前者体验差，后者是平台亏本。
// 专户把彩票资金隔离出来：购票 user → app 专户，派奖 app 专户 → user，
// 专户是 platform 账户（allow_negative=0），余额不足时账本直接拒绝，物理上不可能透支。
// 只有 PRACTICE，不涉及充值/赠金，也不改变任何既有调用方的行为。
// pocket（分账钱包）：同一个应用里有多条**互不相通**的资金闭环时用它隔开。
// 为什么必须有：彩票拿 app:stock 主专户余额当「返奖准备金」（lottery.reserveCent），
// 对赌盘的注单一进主专户，彩票就会以为准备金凭空变多，开出自己兑不出的奖 ——
// 池子是封闭的，账却串了。pocket 让每个玩法自己收自己派，谁也别想花别人的钱。
// 不传 pocket 时行为与以前一字不差（老调用方零改动）。
function appEscrowOwner(appId, pocket) {
  var a = assertApp(appId);
  var p = String(pocket == null ? '' : pocket).trim();
  if (!p) return 'app:' + a.id;
  if (!/^[a-z0-9_\-]{1,24}$/.test(p)) throw new Error('pocket 名不合法: ' + p);
  return 'app:' + a.id + ':' + p;
}

function appEscrowAccount(appId, pocket) {
  return ledger.systemAccount('platform', appEscrowOwner(appId, pocket));
}

function appBalance(appId, pocket) {
  assertApp(appId);
  return Math.max(0, ledger.balanceOf(appEscrowAccount(appId, pocket).id, 'PRACTICE'));
}

// 银行可兑付余额（只读）。issue({source:'bank'}) 是从 platform/bank 真实出钱，
// 而 bank 是 allow_negative=0 的经营账户 —— 攒一个「银行付不起」的奖池，
// 到开奖那一刻就会 INSUFFICIENT_BALANCE，并把调用它的整页接口一起拖垮
// （2026-12-03 交易所 overview 400 就是这么来的：池 3738.92 / 银行 1710.54）。
// 因此凡是「先记账、后兑付」的奖池，累积时就必须拿这个数当上限。
function bankBalance() {
  return Math.max(0, ledger.balanceOf(ledger.bankId(), 'PRACTICE'));
}

// 收入：用户练习金 → 应用专户
function payApp(appId, userId, amountCent, ref, memo, opts) {
  var o = opts || {};
  var a = traderAccount(appId, userId);
  var uid = String(userId);
  var amt = Math.floor(Number(amountCent));
  if (!isFinite(amt) || amt <= 0) throw new Error('金额必须是正整数');
  var r = String(ref == null ? '' : ref).trim();
  if (!r) throw new Error('必须提供 ref（幂等键）');
  var acc = ledger.findAccount('user', uid);
  var bal = ledger.balanceOf(acc.id, 'PRACTICE');
  if (bal < amt) throw new Error('练习金不足（可用 ' + Math.round(bal) / 100 + ' 学元）');
  var tx = ledger.post({
    ref: r,
    kind: 'fee',
    initiator: 'app:' + a.id,
    memo: memo || '应用支出',
    entries: [
      { account_id: acc.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: appEscrowAccount(appId, o.pocket).id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
  return { tx_id: tx.tx_id, duplicate: tx.duplicate, balance_cent: appBalance(appId, o.pocket) };
}

// 平台向应用专户注资：只允许 bank → app 专户，用于历史资金迁移/风险准备金。
// 不发行新钱（银行余额真实扣减），也不改变任何既有调用方。
function fundApp(appId, amountCent, ref, memo, opts) {
  var o = opts || {};
  var a = assertApp(appId);
  var amt = Math.floor(Number(amountCent));
  if (!isFinite(amt) || amt <= 0) throw new Error('金额必须是正整数');
  var r = String(ref == null ? '' : ref).trim();
  if (!r) throw new Error('必须提供 ref（幂等键）');
  var bank = ledger.bankAccount();
  var slot = appEscrowAccount(appId, o.pocket);
  var bal = ledger.balanceOf(bank.id, 'PRACTICE');
  if (bal < amt) throw new Error('银行余额不足（可用 ' + Math.round(bal) / 100 + ' 学元）');
  var tx = ledger.post({
    ref: r,
    kind: 'adjust',
    initiator: 'platform',
    memo: memo || '应用专户注资',
    entries: [
      { account_id: bank.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: slot.id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
  return { tx_id: tx.tx_id, duplicate: tx.duplicate, balance_cent: appBalance(appId, o.pocket) };
}

// 支出：应用专户 → 用户练习金。专户余额不足时抛错，调用方负责稍后重试。
function payFromApp(appId, userId, amountCent, ref, memo, opts) {
  var o = opts || {};
  var a = traderAccount(appId, userId);
  var uid = String(userId);
  var amt = Math.floor(Number(amountCent));
  if (!isFinite(amt) || amt <= 0) throw new Error('金额必须是正整数');
  var r = String(ref == null ? '' : ref).trim();
  if (!r) throw new Error('必须提供 ref（幂等键）');
  var slot = appEscrowAccount(appId, o.pocket);
  var bal = ledger.balanceOf(slot.id, 'PRACTICE');
  if (bal < amt) throw new Error('应用专户余额不足（可用 ' + Math.round(bal) / 100 + ' 学元）');
  var tx = ledger.post({
    ref: r,
    kind: 'profit',
    initiator: 'app:' + a.id,
    memo: memo || '应用中奖',
    entries: [
      { account_id: slot.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: ledger.accountOf('user', uid).id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
  return { tx_id: tx.tx_id, duplicate: tx.duplicate, balance_cent: appBalance(appId, o.pocket) };
}

module.exports = {
  APPS: APPS,
  practiceAccount: practiceAccount,
  ensureTrader: ensureTrader,
  reserve: reserve,
  release: release,
  settleBuy: settleBuy,
  settleSell: settleSell,
  issue: issue,
  payBank: payBank,
  appEscrowOwner: appEscrowOwner,
  appEscrowAccount: appEscrowAccount,
  appBalance: appBalance,
  bankBalance: bankBalance,
  payApp: payApp,
  payFromApp: payFromApp,
  fundApp: fundApp,
  giftGrant: giftGrant,
  accountView: accountView,
  invest: investMove,
  withdrawnOut: withdrawnOut,
  topUpBase: topUpBase,
  grantAvailable: grantAvailable,
  history: history,
  loanSummary: loanSummary,
  loanAlert: loanAlert,
  loanDetail: loanDetail,
  loanApply: loanApply,
  loanRepay: loanRepay,
  loanSetAutoRepay: loanSetAutoRepay,
  loanRepayFromPractice: loanRepayFromPractice
};
