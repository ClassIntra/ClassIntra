// 系统银行 · 水位守护（央行窗口）
// ============================================================
// 问题现场（2026-12-04）：全班练习金供给 932 万，银行现金只有 17.6 万（1.9%）。
// 银行是永续/期权/做市的对手方，也是放款人 —— 它一旦见底，学生赢了却兑不出来，
// 平仓直接报「市场兑付资金暂时不足」。而它自己赚的是「别人亏的钱」，天生薄。
//
// 这里做三件事，全部只动「对手方之间怎么摆水」，不动任何学生余额：
//   1. 观察：水位 = 银行 PRACTICE / 全班练习金供给，每 60 秒算一次；
//   2. 补足：低于 floor 时从发行方（clearing）划一笔到银行，补到 target；
//   3. 封顶：单次最多补 maxTopUp，且同分钟幂等（重启/并发不会补两遍）。
//
// 为什么这不算印钞：供给口径只认用户账户余额（clearing 是它的负数镜像）。
// 从 clearing 划到 bank，用户余额一分没变、总供给一分没变，变的只是
// 「这些钱记在谁名下、能不能立刻兑付」。真正会改变供给的是银行把它付给学生 ——
// 那本来就是对手方该付的盈亏。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var db = require('../utils/db');
var ledger = require('./ledger');
var supplyPolicy = require('./supply-policy');

function envNum(key, fallback) {
  var v = Number(process.env[key]);
  return isFinite(v) && v >= 0 ? v : fallback;
}

var FLOOR = envNum('XY_BANK_WATER_FLOOR', 0.03);        // 低于 3% 触发生效
var TARGET = envNum('XY_BANK_WATER_TARGET', 0.05);      // 补到 5%
// 单次最多补 50 万元。真实缺口由 supply×target 决定（现在约 48 万），
// 留这个上限只是防止「供给被异常拉大」时一次划出天量。
var MAX_TOPUP_YUAN = envNum('XY_BANK_WATER_MAX_TOPUP', 500000);
var ENABLED = String(process.env.XY_BANK_WATER_ENABLED || '1') !== '0';
// 上限：国库超过「流通 × 2」就是囤积了没有对应财富的虚钱（它们多是历史上凭空铸出、
// 后来被充公/回收进来的）。超过部分按 MAX → SWEEP_TO 销毁，回到发行方。
// 下限（3% 补到 5%）与上限一起，构成对称的水位区间。
var MAX_RATIO = envNum('XY_BANK_WATER_MAX', 2);
var SWEEP_TO_RATIO = envNum('XY_BANK_WATER_SWEEP_TO', 1.5);

// 供给：全班练习金（含挂单冻结在外面的部分，那也是学生的钱）
function supplyCent() {
  var row = db.prepare([
    'SELECT COALESCE(SUM(b.balance), 0) AS s',
    'FROM xy_ledger_balances b',
    'JOIN xy_ledger_accounts a ON a.id = b.account_id',
    "WHERE b.asset = 'PRACTICE' AND a.kind IN ('user', 'escrow')"
  ].join('\n')).get();
  return Math.max(0, Number(row && row.s) || 0);
}

function bankCent() {
  return Math.max(0, ledger.balanceOf(ledger.bankId(), 'PRACTICE'));
}

function status() {
  var supply = supplyCent();
  var bank = bankCent();
  return {
    supply_cent: supply,
    bank_cent: bank,
    ratio: supply > 0 ? bank / supply : 0,
    floor: FLOOR,
    target: TARGET,
    enabled: ENABLED,
    max_ratio: MAX_RATIO,
    sweep_to: SWEEP_TO_RATIO,
    healthy: supply > 0 ? bank / supply >= FLOOR : true
  };
}

// 从发行方划 waterCent 给银行。幂等键按分钟分桶：同一分钟重复调用只会生效一次。
function topUp(waterCent, reason) {
  var amt = Math.floor(Number(waterCent) || 0);
  var cap = Math.floor(MAX_TOPUP_YUAN * 100);
  if (cap > 0 && amt > cap) amt = cap;
  // 水位补足本质是「把兑付能力摆到银行账上」，它一旦付给学生就会变成流通量。
  // 所以它也吃供给预算：预算为 0 就不再往银行搬水，逼着经济靠存量自我循环。
  var room = supplyPolicy.clampIssue(amt);
  if (room < amt) {
    if (room <= 0) return { moved_cent: 0, skipped: 'supply-cap-reached' };
    amt = room;
  }
  if (amt <= 0) return { moved_cent: 0, skipped: 'nothing-to-move' };

  var bucket = Math.floor(Date.now() / 60000);
  var ref = 'bank:water:' + bucket;
  if (ledger.findTxByRef(ref)) return { moved_cent: 0, skipped: 'already-topped-up-this-minute' };

  var bank = ledger.bankAccount();
  var clearing = ledger.systemAccount('clearing');
  var tx = ledger.post({
    ref: ref,
    kind: 'adjust',
    initiator: 'system',
    memo: reason || '系统银行 · 水位补足（对手方兑付能力，不改学生余额）',
    payload: { purpose: 'bank-water', asset: 'PRACTICE', amount_cent: amt, supply_cent: supplyCent() },
    entries: [
      { account_id: clearing.id, asset: 'PRACTICE', direction: -1, amount_cent: amt },
      { account_id: bank.id, asset: 'PRACTICE', direction: 1, amount_cent: amt }
    ]
  });
  return { moved_cent: tx.duplicate ? 0 : amt, tx_id: tx.tx_id, duplicate: !!tx.duplicate };
}

// 补到指定水位（用于班管手动「注资到 5%」或首次铺底）
function topUpToRatio(ratio) {
  var supply = supplyCent();
  if (supply <= 0) return { moved_cent: 0, skipped: 'no-supply' };
  var target = Math.max(0, Math.min(1, Number(ratio) || TARGET));
  var want = Math.floor(supply * target) - bankCent();
  if (want <= 0) return { moved_cent: 0, skipped: 'already-above-target', status: status() };
  var r = topUp(want, '系统银行 · 手动注资到 ' + Math.round(target * 100) + '% 水位');
  r.status = status();
  return r;
}

// 国库回吐：把超过上限的部分销毁回发行方。只动国库，不碰任何学生余额。
function sweepExcess(reason) {
  var s = status();
  if (s.supply_cent <= 0) return { burned_cent: 0, skipped: 'no-supply' };
  if (s.ratio <= MAX_RATIO) return { burned_cent: 0, skipped: 'within-band' };
  var want = s.bank_cent - Math.floor(s.supply_cent * SWEEP_TO_RATIO);
  if (want <= 0) return { burned_cent: 0, skipped: 'nothing-to-burn' };

  var bucket = Math.floor(Date.now() / 60000);
  var ref = 'bank:sweep:' + bucket;
  if (ledger.findTxByRef(ref)) return { burned_cent: 0, skipped: 'already-swept-this-minute' };

  var bank = ledger.bankAccount();
  var clearing = ledger.systemAccount('clearing');
  var tx = ledger.post({
    ref: ref,
    kind: 'adjust',
    initiator: 'system',
    memo: reason || ('国库超配销毁（水位 ' + (s.ratio * 100).toFixed(0) + '% → ' +
      Math.round(SWEEP_TO_RATIO * 100) + '%）'),
    payload: { purpose: 'bank-sweep', amount_cent: want, ratio: Math.round(s.ratio * 1000) / 1000 },
    entries: [
      { account_id: bank.id, asset: 'PRACTICE', direction: -1, amount_cent: want },
      { account_id: clearing.id, asset: 'PRACTICE', direction: 1, amount_cent: want }
    ]
  });
  return { burned_cent: tx.duplicate ? 0 : want, tx_id: tx.tx_id };
}

function tick() {
  if (!ENABLED) return;
  try {
    var s = status();
    if (s.supply_cent <= 0) return;
    // 先看上限：国库囤得太多就销毁，再看下限：不够就补足
    if (s.ratio > MAX_RATIO) {
      var swept = sweepExcess();
      if (swept.burned_cent > 0) {
        console.log('[BankWater] 国库水位 ' + (s.ratio * 100).toFixed(0) + '% 超上限，销毁 ' +
          (swept.burned_cent / 100).toFixed(2) + ' 学元');
      }
      return;
    }
    if (s.ratio >= s.floor) return;
    var want = Math.floor(s.supply_cent * s.target) - s.bank_cent;
    var r = topUp(want, '系统银行 · 水位低于 ' + Math.round(s.floor * 100) + '%，自动补足到 ' +
      Math.round(s.target * 100) + '%');
    if (r.moved_cent > 0) {
      console.log('[BankWater] 银行水位 ' + (s.ratio * 100).toFixed(2) + '% → 补足 ' +
        (r.moved_cent / 100).toFixed(2) + ' 学元，现水位 ' +
        (status().ratio * 100).toFixed(2) + '%');
    }
  } catch (e) {
    console.error('[BankWater] 水位检查失败:', e.message);
  }
}

var timer = null;
function start() {
  if (timer) return timer;
  timer = setInterval(tick, 60 * 1000);
  if (timer.unref) timer.unref();
  tick();
  return timer;
}

module.exports = {
  supplyCent: supplyCent,
  bankCent: bankCent,
  status: status,
  topUp: topUp,
  topUpToRatio: topUpToRatio,
  sweepExcess: sweepExcess,
  maxRatio: function () { return MAX_RATIO; },
  tick: tick,
  start: start,
  config: function () { return { floor: FLOOR, target: TARGET, maxTopUpYuan: MAX_TOPUP_YUAN, enabled: ENABLED }; }
};
