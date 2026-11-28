// 一次性迁移：把从班本地 A 股持仓搬到主班镜像账户
// 用法（在从班服务器上）：node scripts-migrate-stock-mesh.cjs [--dry]
//
// 背景：8i 在统一市场之前是独立撮合，学生已有本地持仓。切到主班后
// /overview 代理主班，如果不迁移，这些持仓会「凭空消失」。
//
// 只搬持仓，不搬挂单：挂单依赖本班撮合，统一后无法执行，统一取消并写明原因。
// 持仓按原数量/成本搬过去，不重复扣钱（当年买入时钱已在本班花掉）。
// INSERT OR IGNORE：重复执行不会翻倍。

var path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
var db = require('./src/utils/db');
var mesh = require('./src/services/xy-mesh');

var DRY = process.argv.indexOf('--dry') >= 0;

function now() { return Date.now(); }

function main() {
  var cfg = mesh.getConfig();
  if (cfg.role !== 'member' || !cfg.peers.length) {
    console.error('本机不是组网从班（role=' + cfg.role + '），无需迁移');
    process.exit(1);
  }
  var peer = cfg.peers[0];

  var rows = db.prepare([
    'SELECT p.*, u.net_name FROM stock_positions p',
    'LEFT JOIN users u ON u.user_id = p.user_id',
    'WHERE p.qty > 0 ORDER BY p.user_id, p.code'
  ].join(' ')).all();

  var byUser = {};
  rows.forEach(function (r) {
    if (!byUser[r.user_id]) byUser[r.user_id] = { net_name: r.net_name || '', list: [] };
    byUser[r.user_id].list.push({
      code: r.code, name: r.name, qty: r.qty, available_qty: r.available_qty,
      cost_cent: r.cost_cent, cost_cash_cent: r.cost_cash_cent,
      cost_grant_cent: r.cost_grant_cent, cost_practice_cent: r.cost_practice_cent,
      opened_at: r.opened_at
    });
  });
  var users = Object.keys(byUser);
  console.log('待迁移：' + users.length + ' 位学员 / ' + rows.length + ' 条持仓 → ' + peer.base);

  var pending = db.prepare("SELECT COUNT(*) c FROM stock_orders WHERE status IN ('pending','armed')").get().c;
  console.log('本班待处理挂单：' + pending + ' 张（迁移后统一取消）');
  if (DRY) {
    users.forEach(function (uid) {
      console.log('  [dry] ' + uid + ' (' + (byUser[uid].net_name || '') + ') ' + byUser[uid].list.length + ' 条');
    });
    process.exit(0);
  }

  var chain = Promise.resolve();
  var done = 0, failed = 0, inserted = 0;
  users.forEach(function (uid) {
    chain = chain.then(function () {
      var u = byUser[uid];
      return mesh.sendCommand(peer, 'stock_migrate', {
        user_id: uid, net_name: u.net_name, positions: u.list
      }).then(function (d) {
        done++;
        inserted += Number(d && d.inserted) || 0;
        console.log('  ✓ ' + uid + ' ' + u.list.length + ' 条，主班新增 ' + ((d && d.inserted) || 0));
      }).catch(function (e) {
        failed++;
        console.error('  ✗ ' + uid + ' 迁移失败：' + e.message);
      });
    });
  });

  chain.then(function () {
    var t = now();
    var r = db.prepare([
      'UPDATE stock_orders SET status = ?, reason = ?, updated_at = ?',
      "WHERE status IN ('pending','armed')"
    ].join(' ')).run('cancelled', '组网统一市场迁移：本班挂单取消，请在主班市场重新下单', t);
    console.log('\n完成：成功 ' + done + ' 人 / 失败 ' + failed + ' 人 / 主班新增持仓 ' + inserted + ' 条');
    console.log('本班取消挂单：' + r.changes + ' 张');
    process.exit(failed ? 1 : 0);
  }).catch(function (e) {
    console.error('迁移异常：', e && e.stack || e);
    process.exit(1);
  });
}

main();
