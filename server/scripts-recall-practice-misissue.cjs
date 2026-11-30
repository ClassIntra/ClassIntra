// 练习金纠错回收：把主班误发给外班真实账号的练习金收回
// ============================================================
// 背景（2026-11-30）：主班的 ensureMonthlyPractice 只挡了 password_hash 为空的镜像账户，
// 没挡「8 班真实账号」（有密码、能登录）。这 7 人 2026-11 在主班各白领一份练习金，
// 其中 4 人已通过「出金」把钱划回本班变成真学元（无法安全追回），
// 剩下 3 人的钱还挂在主班账户里，不收回就能继续套现。
//
// 规则：
//   · 只回收「仍挂在余额里」的部分，绝不产生负余额；
//   · 只回收主班 practice 发行额（ref like 'stock:practice:v2:<uid>:2026-11'）；
//   · 走 ledger.post 正规记账（PRACTICE → clearing），有 ref 可查、账本守恒；
//   · 默认 dry-run，加 --apply 才真的写。
//
// 用法（系统 Node，在 server 目录）：
//   node scripts-recall-practice-misissue.cjs           # 只看
//   node scripts-recall-practice-misissue.cjs --apply   # 执行

process.env.NODE_ENV = process.env.NODE_ENV || 'production';

var path = require('path');
var db = require('./src/utils/db');
var ledger = require('./src/ledger/ledger');

var APPLY = process.argv.indexOf('--apply') >= 0;
var MONTH = '2026-11';
var UIDS = ['250806', '250811', '250816', '250850', '250860', '250863', '250884'];

function main() {
  var clearing = ledger.systemAccount('clearing');
  var rows = [];

  UIDS.forEach(function (uid) {
    var user = ledger.findAccount('user', uid);
    if (!user) { rows.push({ uid: uid, issued: 0, bal: 0, recall: 0, note: '无账户' }); return; }

    var issued = db.prepare([
      'SELECT COALESCE(SUM(e.amount_cent), 0) AS s',
      'FROM xy_ledger_entries e',
      'JOIN xy_ledger_transactions t ON t.id = e.tx_id',
      "WHERE e.account_id = ? AND e.asset = 'PRACTICE' AND e.direction > 0",
      "  AND t.ref LIKE 'stock:practice:v2:%:" + MONTH + "'"
    ].join('\n')).get(user.id).s;

    var bal = ledger.balanceOf(user.id, 'PRACTICE');
    var recall = Math.min(issued, bal);
    rows.push({ uid: uid, issued: issued, bal: bal, recall: recall, note: recall > 0 ? '可回收' : (issued > 0 ? '已花掉/已出金' : '无错发') });
  });

  console.log('月份 ' + MONTH + (APPLY ? ' · 执行模式' : ' · 演练模式（不写入）'));
  console.log('uid       误发金额      当前余额      将回收        说明');
  var total = 0;
  rows.forEach(function (r) {
    total += r.recall;
    console.log(
      r.uid.padEnd(9),
      String(r.issued).padEnd(13),
      String(r.bal).padEnd(13),
      String(r.recall).padEnd(13),
      r.note
    );
  });
  console.log('');
  console.log('合计回收 ' + total + ' 分 = ' + (total / 100).toFixed(2) + ' 学元');

  if (!APPLY) { console.log('\n（演练结束。加 --apply 执行）'); return; }
  if (!total) { console.log('\n没有需要回收的金额，跳过。'); return; }

  var done = 0;
  rows.forEach(function (r) {
    if (!r.recall) return;
    var user = ledger.findAccount('user', r.uid);
    var ref = 'stock:practice:recall:' + r.uid + ':' + MONTH;
    // 幂等：已回收过就跳过
    var exist = db.prepare('SELECT id FROM xy_ledger_transactions WHERE ref = ?').get(ref);
    if (exist) { console.log('跳过（已回收过）', r.uid, ref); return; }
    try {
      var tx = ledger.post({
        ref: ref,
        kind: 'adjust',
        initiator: '@stock-recall',
        memo: '练习金纠错回收（主班误发给外班账号，本班已另行发放）',
        entries: [
          { account_id: user.id, asset: 'PRACTICE', direction: -1, amount_cent: r.recall },
          { account_id: clearing.id, asset: 'PRACTICE', direction: 1, amount_cent: r.recall }
        ]
      });
      done += r.recall;
      console.log('已回收', r.uid, r.recall, '分', 'tx=' + (tx && tx.id));
    } catch (e) {
      console.error('回收失败', r.uid, e.message);
    }
  });
  console.log('\n实际回收 ' + done + ' 分 = ' + (done / 100).toFixed(2) + ' 学元');
}

main();
