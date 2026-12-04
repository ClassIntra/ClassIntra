// 一次性：251800 违规所得充公（保留 100 万用于流通）
// ============================================================
// 背景：2026-12-02 学元综合指数永续，100 倍杠杆 + 浅 AMM 池拉盘平仓，
// 16 笔盈利共 510.1 万由发行方（clearing）凭空铸出，另有 247.6 万由银行真付。
// 账本上这些钱没有对应的对手方亏损 —— 是印出来的，直接推高了全班流通量。
//
// 本次处置：该账户保留 1,000,000 学元，其余划入系统银行（公有金库）。
// 只做「账户 → 银行」的搬运，不销毁、不改供给口径以外的任何东西；
// 银行收到的这部分会成为兑付/投放的库存现金，受供给上限约束。
//
// 用法（在 server/ 目录）：
//   node scripts/confiscate-251800.js            # 干跑，只打印将发生什么
//   node scripts/confiscate-251800.js --apply    # 真正记账
var path = require('path');
var ledger = require(path.join(__dirname, '../src/ledger/ledger'));

var UID = '251800';
var KEEP_CENT = 1000000 * 100;                    // 保留 100 万学元
var REF = 'admin:confiscate:' + UID + ':20261204';
var APPLY = process.argv.indexOf('--apply') >= 0;

var acc = ledger.findAccount('user', UID);
if (!acc) { console.log('没有这个账户'); process.exit(1); }

var before = ledger.balanceOf(acc.id, 'PRACTICE');
var take = Math.max(0, before - KEEP_CENT);
var bank = ledger.bankAccount();

console.log('账户        : ' + UID + ' (动账前 ' + (before / 100).toFixed(2) + ' 学元)');
console.log('保留        : ' + (KEEP_CENT / 100).toFixed(2) + ' 学元');
console.log('充公到银行  : ' + (take / 100).toFixed(2) + ' 学元');
console.log('幂等键      : ' + REF + (ledger.findTxByRef(REF) ? '（已执行过）' : ''));

if (take <= 0) { console.log('无可充公余额，结束'); process.exit(0); }
if (!APPLY) { console.log('\n[干跑] 加 --apply 才会真正记账'); process.exit(0); }

var tx = ledger.post({
  ref: REF,
  kind: 'adjust',
  initiator: 'admin',
  memo: '违规所得充公（251800 保留 100 万，其余划入系统银行）',
  payload: {
    reason: 'perp-manipulation-2026-12-02',
    user: UID,
    keep_cent: KEEP_CENT,
    take_cent: take
  },
  entries: [
    { account_id: acc.id, asset: 'PRACTICE', direction: -1, amount_cent: take },
    { account_id: bank.id, asset: 'PRACTICE', direction: 1, amount_cent: take }
  ]
});

var after = ledger.balanceOf(acc.id, 'PRACTICE');
console.log('\n完成 tx#' + tx.tx_id + (tx.duplicate ? '（幂等命中，未重复扣）' : ''));
console.log('账户余额    : ' + (after / 100).toFixed(2) + ' 学元');
console.log('银行现金    : ' + (ledger.balanceOf(bank.id, 'PRACTICE') / 100).toFixed(2) + ' 学元');
