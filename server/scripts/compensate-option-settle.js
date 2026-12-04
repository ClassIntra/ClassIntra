// 一次性：期权延迟结算的补偿
// ============================================================
// 现场：三张 XYC call（251803，#6/#7/#8）在 12-04 17:00 到期，但结算要等「有人打开
// 期权面板」才触发。今天 19:55 由撮合器兜底结算时，标的价已被修正（101.89 → 16.85），
// 而且当时的 TWAP 取的是「最近 6 根 K 线」（横跨 4.5 小时），算出 51.69 的均价，
// 每张只赔了 515.73 学元。
//
// 按到期时点的真实价（101.89）重算：内在 55.36/份 → 每张 5,535.54 学元，
// 未触及 50× 封顶（25,851）。差额按「结算延迟补偿」从银行补给该账户。
//
// 用法：node scripts/compensate-option-settle.js [--apply]
var path = require('path');
var db = require(path.join(__dirname, '../src/utils/db'));
var trading = require(path.join(__dirname, '../src/ledger/trading'));

var APPLY = process.argv.indexOf('--apply') >= 0;
var UID = '251803';
var PRICE_AT_EXPIRY_E6 = 101887029;   // 到期时点（17:00）的池价
var IDS = [6, 7, 8];

var total = 0;
IDS.forEach(function (id) {
  var r = db.prepare('SELECT * FROM crypto_option_positions WHERE id = ?').get(id);
  if (!r) return;
  var intrinsic = Math.max(0, PRICE_AT_EXPIRY_E6 - Number(r.strike_e6));
  var fair = Math.floor(intrinsic * 100 * Number(r.qty) / 1e6 * 100);
  var cap = Math.max(Math.round(Number(r.premium_cent) * 50), Math.floor(fair * 0.8));
  if (fair > cap) fair = cap;
  var gap = fair - Number(r.payout_cent || 0);
  console.log('  #' + id + ' 已赔 ' + (Number(r.payout_cent) / 100).toFixed(2) +
    ' / 应赔 ' + (fair / 100).toFixed(2) + ' / 差额 ' + (gap / 100).toFixed(2));
  if (gap > 0) total += gap;
});

console.log('合计补偿 ' + (total / 100).toFixed(2) + ' 学元 → ' + UID);
if (!APPLY) { console.log('[干跑] 加 --apply 才会入账'); process.exit(0); }
if (total <= 0) { console.log('无需补偿'); process.exit(0); }

var r = trading.issue(UID, total, {
  ref: 'option:compensate:20261204:' + UID,
  memo: '期权延迟结算补偿（到期价重算，差额补足）',
  source: 'bank',
  kind: 'profit',
  operator: 'admin'
});
console.log('完成 tx#' + r.tx_id + (r.duplicate ? '（幂等命中）' : '') +
  '，入账 ' + (Number(r.issued_cent) / 100).toFixed(2) + ' 学元');
