// 转出统一风控：支付密码 + 当日转出额度
// ============================================================
// 钱包（转账 / 红包 / 跨班）和学元内核接口（POST /api/xueyuan/transfer）共用这一套。
// 风控必须只有一个入口 —— 否则「换一个接口就能绕过支付密码和日额度」，
// 这正是 2026-11-05 排查时发现的第二个洞。
//
// 口径说明：
//   · 只统计「转给同学 / 发红包 / 跨班」的钱，不碰投资消费。
//     学生今天炒股花掉 1 万练习金不该让转账额度爆表（2026-11-04 生产踩坑）。
//   · 红包和跨班在**领取/成功之前不写分录**（只有冻结），只查 xy_entry 会漏掉，
//     所以补上「未领完的红包剩余」和「pending 跨班」：
//       红包：剩余 + 已领（负分录）= 今天发出的总额
//       跨班：pending + 已成功（负分录）= 今天发出的总额
//
// 编码约定：var / function

var db = require('../utils/db');
var ledger = require('../ledger/ledger');
var xy = require('./xueyuan');
var payPin = require('./pay-pin');

// 风控额度：单日转出总额 2000 元等值（1:1000 下为 2000000 学元）。
// 单笔上限在 xueyuan 里是 500 元等值；日累计是为了挡住「拆成很多笔」的异常行为。
var MAX_DAILY_OUT_CENT = xy.yuanToCent(2000);

function dayStartMs() {
  var d = new Date(Date.now() + 8 * 3600 * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 8 * 3600 * 1000;
}

function dailyOutCent(uid, opts) {
  try {
    var uidStr = String(uid);
    var start = dayStartMs();

    var acc = ledger.findAccount('user', uidStr);
    var settled = 0;
    if (acc) {
      settled = db.prepare([
        'SELECT COALESCE(SUM(e.amount_cent), 0) AS out',
        'FROM xy_ledger_entries e JOIN xy_ledger_transactions t ON t.id = e.tx_id',
        "WHERE e.account_id = ? AND e.created_at >= ? AND e.direction < 0 AND t.kind = 'transfer'"
      ].join('\n')).get(acc.id, new Date(start).toISOString()).out || 0;
    }

    var packets = db.prepare([
      'SELECT COALESCE(SUM(remaining_cent), 0) AS out FROM xy_packet',
      "WHERE sender = ? AND status = 'open' AND created_at >= ?"
    ].join('\n')).get(uidStr, start).out || 0;

    var cross = db.prepare([
      'SELECT COALESCE(SUM(amount_cent), 0) AS out FROM xy_cross_tx',
      "WHERE from_user = ? AND status = 'pending' AND created_at >= ?"
    ].join('\n')).get(uidStr, start).out || 0;

    // 待收款转账（2026-11-27）：发起时只冻结、不写 transfer 分录，
    // 所以必须单独统计，否则「拆成很多笔待收款」就能绕过当日额度。
    // 已收款的也算：冻结已经转成对方的入账，但仍是今天真实转出的钱。
    var pendingTransfers = 0;
    try {
      var hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'xy_transfer_order'").get();
      if (hasTable) {
        pendingTransfers = db.prepare([
          'SELECT COALESCE(SUM(amount_cent), 0) AS out FROM xy_transfer_order',
          "WHERE from_user = ? AND status IN ('pending', 'claimed') AND created_at >= ?"
        ].join('\n')).get(uidStr, start).out || 0;
      }
    } catch (e) { /* 老库没有该表时按 0 处理，不阻断转账 */ }

    return settled + packets + cross + pendingTransfers;
  } catch (e) {
    // 默认 fail-open：不因统计异常阻断学生正常转账（有支付 PIN 兜底），但必须留痕。
    // 机器对机器 / 无 PIN 的路径（Cluss 桥）必须传 { strict: true } 改 fail-closed：
    // 返回 0 等于「今天没花过钱」，异常期间可被连续刷过每日上限。
    console.error('[pay-guard] 日额度统计失败:', e.message);
    if (opts && opts.strict) {
      var err = new Error('日额度统计失败，暂时无法完成转账，请稍后重试');
      err.quota_error = true;
      throw err;
    }
    return 0;
  }
}

// 转账/红包/跨班共用的前置校验：支付密码 → 当日额度
function guardPay(uid, pin, amountCent) {
  var v = payPin.verify(uid, pin);
  if (!v.ok) {
    var err = new Error(v.error);
    err.pay_pin = v;
    throw err;
  }
  var used = dailyOutCent(uid);
  if (used + amountCent > MAX_DAILY_OUT_CENT) {
    var left = Math.max(0, MAX_DAILY_OUT_CENT - used);
    var e2 = new Error('今日转出额度只剩 ' + xy.fromCent(left).toFixed(2) + ' 学元（每日上限 ' + xy.fromCent(MAX_DAILY_OUT_CENT) + ' 学元）');
    e2.quota = true;
    throw e2;
  }
  return true;
}

module.exports = {
  MAX_DAILY_OUT_CENT: MAX_DAILY_OUT_CENT,
  dailyOutCent: dailyOutCent,
  guardPay: guardPay
};
