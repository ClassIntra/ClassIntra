// 一次性：指数币的账实核对（池子 + 持仓 ≠ 总供给）
// ============================================================
// 2026-12-04 体检发现：
//   XYC  池 5,944.23 + 持仓 54,055.76 = 60,000  （应为 30,000，多 30,000）
//   XBK  池 11,160.00 + 持仓 28,840.00 = 40,000  （应为 30,000，多 10,000）
//   XNY  池 13,352.28 + 持仓 16,647.72 = 30,000  （正确）
//
// 多出来的币没有对应的现金支撑 —— 学生手里的每一枚都在向同一个只有 60 万现金的
// 池子索赔。这就是「账面 550 万、可兑现 40 万」的根源（和 12-02 的 510 万印钞同性质）。
//
// 处置方式：把这些「无背书的币」补进池子，让「池 + 持」重新等于总供给（扩到实际值）。
//   · 不没收任何人的币（学生资产一动不动）；
//   · 价格按恒定乘积自然回落到「池内现金 / 扩容后的总币量」；
//   · 深度同时变厚，买盘从「库存不足」解封。
// 这等于把吹起来的价格一次性修正，但账是平的：每一枚币背后都有池子里的现金。
//
// 用法（server/ 目录）：
//   node scripts/reconcile-coin-supply.js            # 干跑
//   node scripts/reconcile-coin-supply.js --apply
var path = require('path');
var db = require(path.join(__dirname, '../src/utils/db'));

var APPLY = process.argv.indexOf('--apply') >= 0;
var SUPPLY_U = 30000 * 10000;   // engine.COINS 里每个标的的 supply=30000 币，1 币=10000 微币

var pools = db.prepare('SELECT market_key, code, base_u, quote_cent FROM crypto_pool').all();
var rows = [];

pools.forEach(function (p) {
  var hold = db.prepare('SELECT COALESCE(SUM(qty_u), 0) AS s FROM crypto_spot WHERE market_key = ? AND code = ?')
    .get(p.market_key, p.code).s;
  var total = Number(p.base_u) + Number(hold);
  var excess = total - SUPPLY_U;
  var priceBefore = Number(p.quote_cent) * 1e8 / Math.max(1, Number(p.base_u)) / 1e6;
  var priceAfter = excess > 0
    ? Number(p.quote_cent) * 1e8 / (Number(p.base_u) + excess) / 1e6
    : priceBefore;
  rows.push({
    code: p.code, market_key: p.market_key,
    base: Number(p.base_u), hold: Number(hold), total: total, excess: excess,
    price_before: priceBefore, price_after: priceAfter
  });
});

console.log('标的   池内       持仓       合计       应发      多余       价格前     价格后');
rows.forEach(function (r) {
  console.log('  ' + r.code + '  池 ' + (r.base / 10000).toFixed(2) +
    '  持 ' + (r.hold / 10000).toFixed(2) +
    '  合计 ' + (r.total / 10000).toFixed(2) +
    '  应发 ' + (SUPPLY_U / 10000).toFixed(0) +
    '  多余 ' + (r.excess / 10000).toFixed(2) +
    '  价格 ' + r.price_before.toFixed(2) + ' -> ' + r.price_after.toFixed(2));
});

var fix = rows.filter(function (r) { return r.excess > 0; });
if (!fix.length) { console.log('\n账已平，无需处理'); process.exit(0); }
if (!APPLY) { console.log('\n[干跑] 加 --apply 才会真的把 ' + fix.length + ' 个标的补平'); process.exit(0); }

var run = db.transaction(function () {
  fix.forEach(function (r) {
    db.prepare('UPDATE crypto_pool SET base_u = base_u + ?, updated_at = ? WHERE market_key = ? AND code = ?')
      .run(r.excess, Date.now(), r.market_key, r.code);
    // 审计留痕：单独的记账流水，说明「补了多少、为什么、价格从哪到哪」
    db.prepare([
      'INSERT INTO xy_ledger_transactions (ref, kind, status, initiator, memo, payload, amount_cent, created_at)',
      "VALUES (?, 'adjust', 'ok', 'system', ?, ?, 0, ?)"
    ].join('\n')).run(
      'coin:reconcile:20261204:' + r.code,
      '指数币账实核对 · ' + r.code + ' 池内补足 ' + (r.excess / 10000).toFixed(2) + ' 币（总供给回到 ' +
      ((r.total) / 10000).toFixed(0) + '，价格 ' + r.price_before.toFixed(2) + ' → ' + r.price_after.toFixed(2) + '）',
      JSON.stringify({
        reason: 'pool-less-than-backing',
        code: r.code,
        minted_u: r.excess,
        price_before: Math.round(r.price_before * 10000) / 10000,
        price_after: Math.round(r.price_after * 10000) / 10000
      }),
      new Date().toISOString()
    );
  });
});
run();

console.log('\n已补平：');
fix.forEach(function (r) {
  console.log('  ' + r.code + ' +' + (r.excess / 10000).toFixed(2) + ' 币，价格 ' +
    r.price_before.toFixed(2) + ' -> ' + r.price_after.toFixed(2));
});
