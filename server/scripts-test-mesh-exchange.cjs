// 组网统一交易所 · 双实例端到端验收（隔离库，绝不碰生产）
// 用法：node server/scripts-test-mesh-exchange.cjs
//
// 起两个真服务：主班（唯一盘口）+ 从班（代理），验证：
//   1) 从班学员入金 → 主班镜像账户到账，本班练习金等额注销；
//   2) 交易全部落在主班同一盘口：从班代理看到的价格 = 主班价格；
//   3) 卖出 + 出金 → 主班镜像清零，本班练习金等额回到学员；
//   4) 余额不足/越权/重复入金（同 ref）都不会多印钱；
//   5) 两端账本 I1–I13 仍然成立。

var fs = require('fs');
var os = require('os');
var path = require('path');
var { spawn } = require('child_process');

var REPO = path.resolve(__dirname, '..');
var SERVER = path.join(REPO, 'server');
var TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-mesh-exchange-'));
var MASTER_DB = path.join(TMP, 'master.db');
var MEMBER_DB = path.join(TMP, 'member.db');
var MASTER_PORT = 9201;
var MEMBER_PORT = 9202;
var SECRET = 'ci-mesh-exchange-secret';
var NODE = process.execPath;

var pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}
function eq(name, a, b) { ok(name + '（' + JSON.stringify(a) + '）', a === b, { got: a, want: b }); }
function near(name, a, b, tol) {
  var d = Math.abs(Number(a) - Number(b));
  ok(name + '（' + a + ' ≈ ' + b + '）', d <= (tol === undefined ? 1 : tol), { got: a, want: b });
}

var jwt = require(path.join(SERVER, 'node_modules/jsonwebtoken'));
function token(uid) {
  return jwt.sign({ user_id: uid, is_admin: 0, is_class_admin: false, role: 'user' }, SECRET, { expiresIn: '2h' });
}

async function call(base, method, p, tok, body) {
  var headers = { 'Content-Type': 'application/json' };
  if (tok) headers.Authorization = 'Bearer ' + tok;
  var r = await fetch(base + p, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined });
  var text = await r.text();
  var json = null;
  try { json = JSON.parse(text); } catch (e) { json = { raw: text.slice(0, 300) }; }
  return { status: r.status, body: json };
}

function startServer(tag, dbPath, port, wsPort, relayPort) {
  var log = path.join(TMP, tag + '.log');
  var out = fs.openSync(log, 'w');
  var child = spawn(NODE, ['src/app.js'], {
    cwd: SERVER,
    stdio: ['ignore', out, out],
    env: Object.assign({}, process.env, {
      PORT: String(port), WS_PORT: String(wsPort), RELAY_PORT: String(relayPort),
      DB_PATH: dbPath, RESOURCES_DIR: path.join(TMP, 'res-' + tag),
      JWT_SECRET: SECRET, RELAY_SECRET: SECRET, RELAY_SERVER_ID: 'ex-' + tag,
      NODE_ENV: 'test', STOCK_FORCE_TRADABLE: '1',
      XUEYUAN_WELCOME_YUAN: '1', XUEYUAN_DAILY_YUAN: '0.01',
      RELAY_SERVERS: '', TAILSCALE_ENABLED: 'false', STOCK_NOTIFY_SCAN_GAP: '0'
    })
  });
  return { child: child, log: log };
}

async function waitReady(base) {
  for (var i = 0; i < 80; i++) {
    try {
      var r = await fetch(base + '/api/xueyuan/config');
      if (r.status === 200 || r.status === 401) return true;
    } catch (e) { /* 未就绪 */ }
    await new Promise(function (r) { setTimeout(r, 500); });
  }
  return false;
}

function seedUser(dbPath, uid, name, isAdmin) {
  var Database = require(path.join(SERVER, 'node_modules/better-sqlite3'));
  var d = new Database(dbPath);
  d.prepare("INSERT OR IGNORE INTO users (user_id, net_name, real_name, password_hash, status, is_admin) VALUES (?, ?, ?, 'x', 'active', ?)")
    .run(uid, name, name, isAdmin ? 1 : 0);
  d.close();
}

function setMesh(dbPath, role, peers) {
  var Database = require(path.join(SERVER, 'node_modules/better-sqlite3'));
  var d = new Database(dbPath);
  var stmt = d.prepare('INSERT OR REPLACE INTO app_config (app_name, config_key, config_value, updated_at) VALUES (?, ?, ?, ?)');
  stmt.run('xueyuan-mesh', 'role', role, Date.now());
  stmt.run('xueyuan-mesh', 'peers', JSON.stringify(peers), Date.now());
  d.close();
}

function ledgerHealth(base, tok) {
  return call(base, 'GET', '/api/xy/admin/health', tok);
}

async function main() {
  console.log('\n=== 准备双实例 ===');
  var master = startServer('master', MASTER_DB, MASTER_PORT, 19201, 19211);
  var member = startServer('member', MEMBER_DB, MEMBER_PORT, 19202, 19212);
  var MB = 'http://127.0.0.1:' + MASTER_PORT;
  var SB = 'http://127.0.0.1:' + MEMBER_PORT;
  var readyM = await waitReady(MB);
  var readyS = await waitReady(SB);
  ok('主班服务就绪', readyM);
  ok('从班服务就绪', readyS);
  if (!readyM || !readyS) {
    console.log(fs.readFileSync(master.log, 'utf8').split('\n').slice(-20).join('\n'));
    console.log(fs.readFileSync(member.log, 'utf8').split('\n').slice(-20).join('\n'));
    process.exit(1);
  }

  var U = '250801';   // 08 班学员
  seedUser(MEMBER_DB, U, '从班学员');
  seedUser(MASTER_DB, '251899', '主班占位');
  seedUser(MEMBER_DB, '999999', '系统管理员', true);
  seedUser(MASTER_DB, '999999', '系统管理员', true);
  setMesh(MASTER_DB, 'master', [{ class: '08', base: SB }]);
  setMesh(MEMBER_DB, 'member', [{ class: '18', base: MB }]);

  var T = token(U);
  var TA = jwt.sign({ user_id: '999999', is_admin: 1, is_class_admin: true, role: 'admin' }, SECRET, { expiresIn: '2h' });
  // 触发练习金开户（stock overview → ensureTrader）
  var ov0 = await call(SB, 'GET', '/api/stock/crypto/overview', T);
  eq('从班交易所 overview 200', ov0.status, 200);
  // 练习金补足走应用主 overview（crypto overview 只开户不补足）
  var mainOv = await call(SB, 'GET', '/api/stock/overview', T);
  eq('证券主 overview 200', mainOv.status, 200);
  // 每月练习金在本班补足后自动入金：本班留 0，统一市场账户 3 万
  var info0 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  near('月度练习金自动入金 30000', info0.body.data.balance, 30000, 2);
  var w0 = await call(SB, 'GET', '/api/stock/wallet', T);
  var p0 = Number((w0.body.data && w0.body.data.account && w0.body.data.account.available_practice) || 0);
  near('本班练习金已清空（全部在统一市场）', p0, 0, 0.01);

  console.log('=== 1. 出金/入金桥往返 ===');
  var wd0 = await call(SB, 'POST', '/api/stock/crypto/withdraw', T, { amount: 100 });
  eq('出金 200', wd0.status, 200);
  eq('出金完成', wd0.body.data && wd0.body.data.done, true);
  var w1 = await call(SB, 'GET', '/api/stock/wallet', T);
  near('本班练习金回到 100', w1.body.data.account.available_practice, 100, 0.02);
  var dep = await call(SB, 'POST', '/api/stock/crypto/deposit', T, { amount: 100 });
  eq('再入金 200', dep.status, 200);
  eq('再入金完成', dep.body.data && dep.body.data.done, true);
  var info1 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  near('交易所余额回到 30000', info1.body.data.balance, 30000, 2);

  console.log('=== 1.5 A 股也在同一个市场 ===');
  var aov = await call(SB, 'GET', '/api/stock/overview', T);
  eq('从班 A 股总览（代理主班）200', aov.status, 200);
  near('A 股可用资金 = 交易所余额 30000', ((aov.body.data||{}).summary||{}).cash ? aov.body.data.summary.cash.available : -1, 30000, 3);
  var apos = await call(SB, 'GET', '/api/stock/positions', T);
  eq('从班持仓接口 200', apos.status, 200);
  var ark = await call(SB, 'GET', '/api/stock/rank', T);
  eq('从班排行接口 200', ark.status, 200);
  var apr = await call(SB, 'GET', '/api/stock/peer', T);
  eq('跨班对决（代理主班）200', apr.status, 200);
  var aac = await call(SB, 'GET', '/api/stock/achievements', T);
  eq('成就（代理主班）200', aac.status, 200);
  var arules = await call(SB, 'GET', '/api/stock/rules', T);
  eq('交易规则（代理主班）200', arules.status, 200);
  var anotify = await call(SB, 'GET', '/api/stock/notify', T);
  eq('通知（代理主班）200', anotify.status, 200);

  // 到价提醒必须落在主班（统一盘口/统一通知）：从班建 → 主班读 → 从班列 → 取消
  var aalert = await call(SB, 'POST', '/api/stock/alerts', T, {
    code: '000001', direction: 'above', target_price: 99999
  });
  eq('从班建到价提醒（代理主班）200', aalert.status, 200);
  var alertId = (aalert.body.data && aalert.body.data.alert && aalert.body.data.alert.id) || null;
  ok('提醒返回 id', !!alertId, aalert.body && aalert.body.data);
  var malerts = await call(MB, 'GET', '/api/stock/alerts', T);
  eq('主班可读到从班建的提醒 200', malerts.status, 200);
  ok('提醒确实落在主班（同库可读）',
    !!(malerts.body.data && Array.isArray(malerts.body.data.list) &&
       malerts.body.data.list.some(function (x) { return String(x.id) === String(alertId); })),
    malerts.body && malerts.body.data && malerts.body.data.list);
  if (alertId) {
    var acancel = await call(SB, 'POST', '/api/stock/alerts/' + alertId + '/cancel', T, {});
    eq('从班取消提醒（代理主班）200', acancel.status, 200);
  }
  var aw = await call(SB, 'GET', '/api/stock/wallet', T);
  eq('钱包标记统一市场', !!(aw.body.data && aw.body.data.unified && aw.body.data.unified.member), true);
  near('钱包显示统一余额 30000', aw.body.data.unified.balance, 30000, 2);
  var mdb = new (require(path.join(SERVER, 'node_modules/better-sqlite3')))(MASTER_DB, { readonly: true });
  var topup = mdb.prepare("SELECT COUNT(*) c FROM xy_ledger_transactions WHERE ref LIKE 'stock:practice:%'").get().c;
  mdb.close();
  eq('镜像账户没有领月度练习金', topup, 0);

  var invOut = await call(SB, 'POST', '/api/stock/invest', T, { direction: 'out', amount: 100 });
  eq('投资转出（统一市场→钱包）200', invOut.status, 200);
  eq('转出方向正确', invOut.body.data.direction, 'out');
  var invIn = await call(SB, 'POST', '/api/stock/invest', T, { direction: 'in', amount: 100 });
  eq('投资转入（钱包→统一市场）200', invIn.status, 200);
  var infoInv = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  near('往返后统一余额回到 30000', infoInv.body.data.balance, 30000, 2);

  console.log('=== 1.8 网络层：重复提交只成交一次 ===');
  var infoD0 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  // 对齐到 6 秒去重窗口的开头，确保两次请求落在同一桶
  await new Promise(function (r) { setTimeout(r, 6100 - (Date.now() % 6000)); });
  var d1 = await call(SB, 'POST', '/api/stock/crypto/buy', T, { code: 'XYC', amount: 5 });
  var d2 = await call(SB, 'POST', '/api/stock/crypto/buy', T, { code: 'XYC', amount: 5 });
  eq('重复提交返回同一结果', JSON.stringify(d1.body.data), JSON.stringify(d2.body.data));
  var infoD1 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  near('只扣一次钱', infoD0.body.data.balance - infoD1.body.data.balance, 5, 0.3);
  ok('交易所信息带主班延迟', typeof infoD1.body.data.latency_ms === 'number', infoD1.body.data.latency_ms);
  var nr1 = await call(SB, 'POST', '/api/stock/notify/read', T, { client_ref: 'test-nr-1' });
  var nr2 = await call(SB, 'POST', '/api/stock/notify/read', T, { client_ref: 'test-nr-1' });
  eq('带 client_ref 的重试返回同一结果', JSON.stringify(nr1.body.data), JSON.stringify(nr2.body.data));

  console.log('\n=== 2. 交易：从班代理 = 主班同一盘口 ===');
  var buy = await call(SB, 'POST', '/api/stock/crypto/buy', T, { code: 'XYC', amount: 10 });
  eq('从班买入 200', buy.status, 200);
  ok('成交返回价格', buy.body.data && buy.body.data.price > 0, buy.body.data && buy.body.data.price);
  var ovS = await call(SB, 'GET', '/api/stock/crypto/overview', T);
  var ovM = await call(MB, 'GET', '/api/stock/crypto/overview', T);
  eq('从班看到 1 个持仓', (ovS.body.data.my.spot || []).length, 1);
  eq('从班与主班是同一个价格', ovS.body.data.coins[0].price_e6, ovM.body.data.coins[0].price_e6);
  var info2 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  ok('余额随成交变化', info2.body.data.balance < 30000, info2.body.data.balance);

  var mstats = await call(SB, 'GET', '/api/stock/crypto/margin', T);
  eq('从班杠杆面板（代理主班）200', mstats.status, 200);
  eq('杠杆档位 2/3/5', ((mstats.body.data || {}).limits || {}).leverages.join(','), '2,3,5');
  var mpv = await call(SB, 'POST', '/api/stock/crypto/margin/preview', T, { code: 'XYC', margin: 100, leverage: 3 });
  eq('从班杠杆试算 200', mpv.status, 200);
  near('试算借款 200', (mpv.body.data || {}).debt, 200, 0.01);
  var ochain = await call(SB, 'GET', '/api/stock/crypto/options/chain?code=XYC', T);
  eq('从班期权链（代理主班）200', ochain.status, 200);
  eq('期权链 40 张', ((ochain.body.data || {}).items || []).length, 40);

  console.log('\n=== 3. 卖出 + 出金：主班镜像清零，本班练习金回流 ===');
  var pos = ovS.body.data.my.spot[0];
  var sell = await call(SB, 'POST', '/api/stock/crypto/sell', T, { code: 'XYC', qty: pos.qty });
  eq('从班卖出 200', sell.status, 200);
  var info3 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  var bal3 = Number(info3.body.data.balance);
  var wd = await call(SB, 'POST', '/api/stock/crypto/withdraw', T, { amount: Math.floor(bal3 * 100) / 100 });
  eq('出金 200', wd.status, 200);
  eq('出金完成', wd.body.data && wd.body.data.done, true);
  var info4 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  near('主班镜像余额清零', info4.body.data.balance, 0, 0.01);
  var w2 = await call(SB, 'GET', '/api/stock/wallet', T);
  near('本班练习金回流到 3 万附近', w2.body.data.account.available_practice, 30000, 10);

  console.log('\n=== 4. 边界：余额不足不会多印钱 ===');
  var bad = await call(SB, 'POST', '/api/stock/crypto/withdraw', T, { amount: 5000 });
  ok('余额不足出金被挂起（不发行）', bad.status === 200 && bad.body.data && bad.body.data.pending, bad.body.data);
  var info5 = await call(SB, 'GET', '/api/stock/crypto/exchange-info', T);
  near('镜像余额仍为 0', info5.body.data.balance, 0, 0.01);
  var badDep = await call(SB, 'POST', '/api/stock/crypto/deposit', T, { amount: 999999 });
  ok('超额入金被拒', badDep.status >= 400, badDep.status);

  console.log('=== 4.5 历史持仓迁移 ===');
  var Database2 = require(path.join(SERVER, 'node_modules/better-sqlite3'));
  var mdb2 = new Database2(MEMBER_DB);
  mdb2.prepare([
    'INSERT OR REPLACE INTO stock_positions',
    '(user_id, code, name, qty, available_qty, cost_cent, cost_cash_cent, cost_grant_cent, cost_practice_cent, opened_at, updated_at)',
    "VALUES (?, 'SH600000', '浦发银行', 100, 100, 100000, 0, 0, 100000, ?, ?)"
  ].join(' ')).run(U, Date.now(), Date.now());
  mdb2.prepare([
    'INSERT INTO stock_orders (user_id, code, name, side, order_type, price_cent, qty, status, created_at, updated_at)',
    "VALUES (?, 'SH600000', '浦发银行', 'buy', 'limit', 1000, 100, 'pending', ?, ?)"
  ].join(' ')).run(U, Date.now(), Date.now());
  mdb2.close();

  var { spawnSync } = require('child_process');
  var mig = spawnSync(process.execPath, ['scripts-migrate-stock-mesh.cjs'], {
    cwd: SERVER, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      DB_PATH: MEMBER_DB, RELAY_SECRET: SECRET, RELAY_SERVER_ID: 'ex-member'
    })
  });
  ok('迁移脚本执行成功', mig.status === 0, (mig.stderr || mig.stdout || '').slice(-300));
  var mdb3 = new Database2(MASTER_DB, { readonly: true });
  var migrated = mdb3.prepare('SELECT qty, available_qty FROM stock_positions WHERE user_id = ? AND code = ?')
    .get(U, 'SH600000');
  mdb3.close();
  ok('持仓已到主班镜像', !!migrated && migrated.qty === 100, migrated);
  var sdb3 = new Database2(MEMBER_DB, { readonly: true });
  var cancelled = sdb3.prepare("SELECT COUNT(*) c FROM stock_orders WHERE user_id = ? AND status = 'cancelled'").get(U).c;
  sdb3.close();
  eq('本班挂单已取消', cancelled, 1);
  // 重复执行不翻倍
  var mig2 = spawnSync(process.execPath, ['scripts-migrate-stock-mesh.cjs'], {
    cwd: SERVER, encoding: 'utf8',
    env: Object.assign({}, process.env, {
      DB_PATH: MEMBER_DB, RELAY_SECRET: SECRET, RELAY_SERVER_ID: 'ex-member'
    })
  });
  var mdb4 = new Database2(MASTER_DB, { readonly: true });
  var dup = mdb4.prepare('SELECT COUNT(*) c FROM stock_positions WHERE user_id = ? AND code = ?').get(U, 'SH600000').c;
  mdb4.close();
  eq('重复迁移不翻倍', dup, 1);

  console.log('\n=== 5. 两端账本守恒 ===');
  var hM = await ledgerHealth(MB, TA);
  var hS = await ledgerHealth(SB, TA);
  ok('主班 I1–I13 通过', hM.status === 200 && hM.body.data.ok, hM.body.data && hM.body.data.issues);
  ok('从班 I1–I13 通过', hS.status === 200 && hS.body.data.ok, hS.body.data && hS.body.data.issues);

  console.log('\n=== 结果 ===');
  console.log('通过 ' + pass + ' / 失败 ' + fail);
  try { master.child.kill(); } catch (e) {}
  try { member.child.kill(); } catch (e) {}
  setTimeout(function () { process.exit(fail ? 1 : 0); }, 500);
}

main().catch(function (e) {
  console.error('测试异常:', e && e.stack || e);
  process.exit(1);
});
