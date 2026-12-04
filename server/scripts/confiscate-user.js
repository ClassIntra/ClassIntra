// 一次性：违规/超额账户处置（保留定额，其余充公进系统银行）
// ============================================================
// 口径与 confiscate-251800.js 一致：只做「账户 → 银行」的搬运，不销毁、不改供给口径，
// 幂等键固定为 admin:confiscate:<uid>:<tag>，重复执行不会扣第二次。
//
// 用法（在 server/ 目录）：
//   node scripts/confiscate-user.js --uid=250800 --keep=1000000
//   node scripts/confiscate-user.js --uid=250800 --keep=1000000 --apply
// 可选：--reason=xxx（写进流水 payload 与 memo）
var path = require('path');
var ledger = require(path.join(__dirname, '../src/ledger/ledger'));

function arg(name, fallback) {
  var prefix = '--' + name + '=';
  for (var i = 2; i < process.argv.length; i++) {
    if (process.argv[i].indexOf(prefix) === 0) return process.argv[i].slice(prefix.length);
  }
  return fallback;
}

var UID = String(arg('uid', ''));
var KEEP_CENT = Math.floor(Number(arg('keep', '0')) * 100);
var REASON = String(arg('reason', 'perp-manipulation-2026-12'));
var APPLY = process.argv.indexOf('--apply') >= 0;
var REF = 'admin:confiscate:' + UID + ':20261204';

if (!UID) { console.log('必须提供 --uid=<学号>'); process.exit(1); }
if (!(KEEP_CENT >= 0)) { console.log('--keep 必须是学元金额'); process.exit(1); }

var acc = ledger.findAccount('user', UID);
if (!acc) { console.log('没有这个账户'); process.exit(1); }

var before = ledger.balanceOf(acc.id, 'PRACTICE');
var take = Math.max(0, before - KEEP_CENT);
var bank = ledger.bankAccount();

console.log('账户        : ' + UID + '（动账前 ' + (before / 100).toFixed(2) + ' 学元）');
console.log('保留        : ' + (KEEP_CENT / 100).toFixed(2) + ' 学元');
console.log('充公到银行  : ' + (take / 100).toFixed(2) + ' 学元');
console.log('幂等键      : ' + REF + (ledger.findTxByRef(REF) ? '（已执行过）' : ''));

if (take <= 0) { console.log('无可充公余额，结束'); process.exit(0); }
if (!APPLY) { console.log('\n[干跑] 加 --apply 才会真正记账'); process.exit(0); }

var tx = ledger.post({
  ref: REF,
  kind: 'adjust',
  initiator: 'admin',
  memo: '违规所得充公（' + UID + ' 保留 ' + (KEEP_CENT / 100).toFixed(0) + ' 万，其余划入系统银行）',
  payload: { reason: REASON, user: UID, keep_cent: KEEP_CENT, take_cent: take },
  entries: [
    { account_id: acc.id, asset: 'PRACTICE', direction: -1, amount_cent: take },
    { account_id: bank.id, asset: 'PRACTICE', direction: 1, amount_cent: take }
  ]
});

console.log('\n完成 tx#' + tx.tx_id + (tx.duplicate ? '（幂等命中，未重复扣）' : ''));
console.log('账户余额    : ' + (ledger.balanceOf(acc.id, 'PRACTICE') / 100).toFixed(2) + ' 学元');
console.log('银行现金    : ' + (ledger.balanceOf(bank.id, 'PRACTICE') / 100).toFixed(2) + ' 学元');
