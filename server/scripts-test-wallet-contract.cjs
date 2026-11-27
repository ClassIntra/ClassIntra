// 学元钱包 · 接口契约回归（独立临时库，绝不碰生产数据）
// 用法：node server/scripts-test-wallet-contract.cjs
//
// ---- 为什么需要这份测试 ----
// 之前所有测试都是「服务函数自己调自己」：传的入参恰好是函数声明里那几个字段。
// 于是「路由传 body.amount、服务只读 o.yuan」「前端只发红包码、路由却要求口令」
// 这类**跨边界的形状错配**一路全绿地进了生产。
//
// 本测试只做一件事：按 HTTP 路由 / 前端真实发送的字段形状调用服务，
// 并把跨班两阶段（发送方响应 → 领取方入账 → 后台补账）在同一进程里跑通。
// 覆盖：提现金额 / 本班红包 / 跨班红包预览与领取 / 资产拆分 / 真金台账 I2 /
//       补账幂等 / 跨班转账 / AA / 单位口径绊线。

var fs = require('fs');
var os = require('os');
var path = require('path');

var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-wallet-contract-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.NODE_ENV = 'test';
process.env.RELAY_SECRET = 'ci-contract-secret';
process.env.RELAY_SERVER_ID = 'ci-a';

var pass = 0;
var fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}
function eq(name, a, b) { ok(name + '（' + JSON.stringify(a) + '）', a === b, { got: a, want: b }); }
function throws(name, fn, re) {
  try { fn(); fail++; console.log('  ✗ ' + name + ' → 未抛错'); }
  catch (e) {
    var hit = !re || re.test(e.message);
    if (hit) { pass++; console.log('  ✓ ' + name + '（' + e.message + '）'); }
    else { fail++; console.log('  ✗ ' + name + ' → 错误信息不符: ' + e.message); }
  }
}

// 迁移日志很吵，只在建库期间静音
var realLog = console.log;
console.log = function () {};
var runner = require('./src/utils/migration-runner');
runner.runAll();
console.log = realLog;

var db = require('./src/utils/db');
var units = require('./src/ledger/units');
var svc = require('./src/ledger/service');
var inv = require('./src/ledger/invariants');
var cashbook = require('./src/ledger/cashbook');
var xy = require('./src/services/xueyuan');
var yuanbao = require('./src/services/yuanbao');
var packetCross = require('./src/services/packet-cross');
var crossPay = require('./src/services/cross-pay');
var peers = require('./src/services/peers');
var collect = require('./src/services/collect');

svc.ensureReady();

var A = '991801';   // 提现 / 收红包
var B = '991802';   // 本班发红包 / 跨班领取人
var S = '991803';   // 跨班发红包
var PEER_BASE = 'http://127.0.0.1:19999';

var ins = db.prepare("INSERT INTO users (net_name, real_name, user_id, password_hash, status) VALUES (?, ?, ?, 'x', 'active')");
[A, B, S].forEach(function (u, i) { ins.run('同学' + i, '测试' + i, u); });
[A, B, S].forEach(function (u) { xy.ensureAccount(u); });

function cash(u) { return svc.balanceOf(u).CASH; }
function grant(u) { return svc.balanceOf(u).GRANT; }
function healthy(label) {
  var r = inv.check();
  ok(label, r.ok, r.issues);
  return r;
}

// 记录跨班请求，供断言「领取方到底发了什么」
var requests = [];
var probeResponse = null;
var claimResponse = null;
function stubPostJson(base, urlPath, body) {
  requests.push({ base: base, path: urlPath, body: body });
  var isProbe = /\/probe$/.test(String(urlPath));
  return Promise.resolve({ status: 200, body: isProbe ? probeResponse : claimResponse });
}

async function main() {
  console.log('\n=== 0. 单位口径绊线 ===');
  var scale = units.scaleAudit();
  eq('1 元 = 1000 学元', scale.xueyuanPerYuan, 1000);
  eq('1 学元 = 100 账本单位', scale.unitsPerXueyuan, 100);
  eq('账本口径 1 元 = 100000 单位', scale.ledgerUnitsPerYuan, 100000);
  eq('钱包口径 1 元 = 100000 单位', scale.walletUnitsPerYuan, 100000);
  eq('口径已统一（倍差 1）', scale.unified, true);
  eq('toCent / fromCent 往返', xy.fromCent(xy.toCent(12.34)), 12.34);
  eq('yuanToCent 走同一份单位定义', xy.yuanToCent(1), units.yuanToUnits(1));
  eq('unitsToYuan 与钱包口径一致', units.unitsToYuan(100000), 1);

  console.log('\n=== 1. 提现：按前端真实字段形状 ===');
  xy.recharge({ user: A, operator: A, yuan: 1, requestId: 'rc:contract:1' });
  var w1 = xy.requestWithdraw({ user: A, amount: 1000, memo: '契约测试' });
  eq('提现成功（前端传学元 amount）', w1.withdraw.status, 'pending');
  eq('金额换算 = 100000 账本单位', w1.withdraw.amount_cent, xy.toCent(1000));
  throws('非法金额给出可读提示', function () {
    xy.requestWithdraw({ user: A, amount: 'abc' });
  }, /请填写大于 0 的学元数额/);
  throws('缺金额不给「整数分」黑话', function () {
    xy.requestWithdraw({ user: A });
  }, /请填写大于 0 的学元数额/);
  xy.cancelWithdraw(w1.withdraw.id, { user: A });
  var w2 = xy.requestWithdraw({ user: A, amountCent: xy.toCent(1000) });
  eq('内部 amountCent 通道仍可用', w2.withdraw.amount_cent, xy.toCent(1000));
  xy.cancelWithdraw(w2.withdraw.id, { user: A });
  healthy('提现后 I1–I9 全绿');

  console.log('\n=== 2. 本班红包：按路由形状 ===');
  xy.mint({ to: B, amountCent: xy.toCent(2000), pool: 'grant', kind: 'grant', ref: 'g:contract:B', operator: A });
  var beforeA = grant(A);
  var pkt = yuanbao.create(B, xy.toCent(500), 1, '本班测试', 'wallet', {});
  var got = yuanbao.claim(pkt.id, A, 'wallet', {});
  eq('领取金额正确', got.amount_cent, xy.toCent(500));
  eq('领取人赠送池增加', grant(A) - beforeA, xy.toCent(500));
  eq('本班红包不写真金台账',
    db.prepare("SELECT COUNT(*) c FROM xy_ledger_cashbook WHERE type LIKE 'cross_%'").get().c, 0);
  healthy('本班红包后 I1–I9 全绿');

  console.log('\n=== 2.5 红包资产池：pool 参数（前端真实形状） ===');
  // grant 红包：显式只发赠送学元（「发点投资本金给同学」场景）
  var gA0 = grant(A);
  var pktG = yuanbao.create(B, 300, 1, '赠金红包', 'wallet', { pool: 'grant' });
  var pg = JSON.parse(db.prepare('SELECT pool FROM xy_packet WHERE id = ?').get(pktG.id).pool);
  eq('grant 红包拆分全在赠送池', pg.grant, 300);
  eq('grant 红包没动充值池', pg.cash, 0);
  var gotG = yuanbao.claim(pktG.id, A, 'wallet', {});
  eq('领取人拿到的也是赠送学元', grant(A) - gA0, gotG.amount_cent);
  // cash 红包：显式只发充值学元（领取人拿到可提现的真金）。B 先充一点真金
  svc.recharge({ to: B, amount_cent: 5000, ref: 'rc:contract:B-cash' });
  var cA0 = cash(A);
  var pktC = yuanbao.create(B, 200, 1, '真金红包', 'wallet', { pool: 'cash' });
  var gotC = yuanbao.claim(pktC.id, A, 'wallet', {});
  eq('领取人拿到的是充值学元', cash(A) - cA0, gotC.amount_cent);
  throws('充值学元不足发 cash 红包要指路「自动」', function () {
    yuanbao.create(B, cash(B) + 500, 1, '超发', 'wallet', { pool: 'cash' });
  }, /选「自动」|充值学元不足/);
  throws('非法 pool 拒绝（与转账同款严格校验）', function () {
    yuanbao.create(B, 100, 1, 'x', 'wallet', { pool: 'silver' });
  }, /auto \/ cash \/ grant/);
  healthy('红包资产池后 I1–I9 全绿');

  console.log('\n=== 3. 跨班红包：预览 / 领取 / 补账 ===');
  // 发送方准备：CASH 与 GRANT 各一部分，才能验证按池拆分
  svc.recharge({ to: S, amount_cent: xy.toCent(100), ref: 'rc:contract:S' });
  xy.mint({ to: S, amountCent: xy.toCent(2000), pool: 'grant', kind: 'grant', ref: 'g:contract:S', operator: A });
  var xPkt = yuanbao.create(S, xy.toCent(1000), 1, '跨班测试', 'wallet', { scope: 'cross' });
  ok('跨班红包生成 6 位码', /^[A-Z0-9]{6}$/.test(xPkt.code || ''), xPkt.code);

  // 3.1 发送方一侧：模拟对端带签名请求
  var claimPayload = {
    ts: Date.now(), kind: 'claim', ref: 'ci:claim:1',
    code: String(xPkt.code).toUpperCase(), claimer: B,
    from_server: 'ci-b', from_base: PEER_BASE, phrase: ''
  };
  claimPayload.sig = packetCross.sign(claimPayload);
  var senderResp = packetCross.receiveClaim(claimPayload);
  eq('发送方领取成功', senderResp.code, 200);
  var sd = senderResp.data || {};
  eq('回传总额', sd.amount_cent, xy.toCent(1000));
  ok('回传按资产拆分（旧版这里两个字段全丢）',
    typeof sd.cash_cent === 'number' && typeof sd.grant_cent === 'number', sd);
  eq('拆分之和 = 总额', sd.cash_cent + sd.grant_cent, sd.amount_cent);
  ok('两种资产都出现', sd.cash_cent > 0 && sd.grant_cent > 0, sd);

  // 3.2 领取方一侧：预览（只给 code，不给 phrase —— 就是学生输入红包码的场景）
  var previewPacket = yuanbao.preview(
    db.prepare('SELECT * FROM xy_packet WHERE id = ?').get(xPkt.id), B);
  crossPay.postJson = stubPostJson;
  probeResponse = { code: 200, message: 'ok', data: { server_id: 'ci-b', packet: previewPacket } };
  peers.upsert('ci-b', PEER_BASE, '外班', 'contract');

  var codeOnly = await packetCross.lookup('ZZZZ99', B, '');
  eq('只有红包码也能查到外班红包', codeOnly.cross, true);
  eq('预览带回对端地址', codeOnly.base_url, PEER_BASE);
  eq('预览不泄漏口令', codeOnly.passphrase, '');
  var localInfo = await packetCross.lookup(String(xPkt.code).toUpperCase(), B, '');
  eq('本班仍优先走本地预览', localInfo.cross, false);

  // 3.3 领取方：完整走 claimRemote → attempt
  var cashBefore = cash(B);
  var grantBefore = grant(B);
  claimResponse = { code: 200, message: '领取成功', data: sd };
  var out = await packetCross.claimRemote({ userId: B, code: xPkt.code, baseHint: PEER_BASE });
  eq('跨班领取成功', out.amount_cent, sd.amount_cent);
  eq('CASH 按拆分入账', cash(B) - cashBefore, sd.cash_cent);
  eq('GRANT 按拆分入账', grant(B) - grantBefore, sd.grant_cent);
  eq('真金台账记入 cross_in',
    db.prepare("SELECT COALESCE(SUM(amount_cent),0) s FROM xy_ledger_cashbook WHERE type='cross_in'").get().s,
    sd.cash_cent);
  eq('真金台账记入 cross_out',
    db.prepare("SELECT COALESCE(SUM(amount_cent),0) s FROM xy_ledger_cashbook WHERE type='cross_out'").get().s,
    -sd.cash_cent);
  healthy('跨班领取后 I2 仍平（真金跨班不穿账）');

  // 3.4 后台补账必须幂等（旧版参数错位会再发一次钱）
  var row = db.prepare('SELECT * FROM xy_cross_packet ORDER BY id DESC LIMIT 1').get();
  ok('落库保存按池拆分', row && (row.cash_cent + row.grant_cent) === row.amount_cent, row);
  db.prepare("UPDATE xy_cross_packet SET status='assigned', updated_at = ? WHERE ref = ?")
    .run(Date.now() - 20000, row.ref);
  var cashAfter = cash(B);
  var grantAfter = grant(B);
  await packetCross.retryOnce();
  eq('补账不重复增加 CASH', cash(B), cashAfter);
  eq('补账不重复增加 GRANT', grant(B), grantAfter);
  eq('补账不重复写真金台账',
    db.prepare("SELECT COUNT(*) c FROM xy_ledger_cashbook WHERE type='cross_in'").get().c, 1);
  healthy('补账后 I1–I9 全绿');

  console.log('\n=== 3.5 本班红包被外班领取（聊天卡片跨班） ===');
  // 聊天消息在班级之间同步，混班群/跨班私聊里会出现「本班」红包卡片。
  // 旧实现按 scope 硬拒，外班同学点开只会看到「这个红包不支持跨班领取」。
  var cashS0 = cash(S);
  var grantS0 = grant(S);
  var localPkt = yuanbao.create(S, xy.toCent(1), 1, '本班卡片跨班领', 'wallet', {});
  var pidPayload = {
    ts: Date.now(), kind: 'claim', ref: 'ci:claim:local-1',
    code: 'pid:' + localPkt.id, claimer: B, from_server: 'ci-b', from_base: PEER_BASE, phrase: ''
  };
  pidPayload.sig = packetCross.sign(pidPayload);
  var pidResp = packetCross.receiveClaim(pidPayload);
  eq('外班凭卡片 pid 领本班红包成功', pidResp.code, 200);
  var pd = pidResp.data || {};
  eq('本班红包也回传资产拆分', pd.cash_cent + pd.grant_cent, pd.amount_cent);
  eq('发送方 CASH 减少', cash(S) - cashS0, -pd.cash_cent);
  eq('发送方 GRANT 减少', grant(S) - grantS0, -pd.grant_cent);
  var remoteClaim = db.prepare('SELECT remote FROM xy_packet_claim WHERE packet_id = ? AND user_id = ?')
    .get(localPkt.id, B);
  eq('领取记录标记为外班', remoteClaim && remoteClaim.remote, 1);
  healthy('本班红包跨班领取后 I1–I9 全绿');

  console.log('\n=== 3.6 卡片 base 不可达 / 本班别名 ===');
  var contractStub = crossPay.postJson;
  var previewOfCross = previewPacket;
  // 3.6a 卡片 base 打不通 → 回退到 xy_peer 登记表
  var refusedRequests = [];
  crossPay.postJson = function (base, urlPath, body) {
    refusedRequests.push({ base: base, path: urlPath });
    if (/\/probe$/.test(String(urlPath))) {
      if (base === 'http://127.0.0.1:1') return Promise.reject(new Error('connect ECONNREFUSED'));
      return Promise.resolve({ status: 200, body: { code: 200, message: 'ok', data: { server_id: 'ci-b', packet: previewOfCross } } });
    }
    return Promise.resolve({ status: 200, body: claimResponse });
  };
  var owner = await packetCross.resolveOwner(String(xPkt.code).toUpperCase(), 'http://127.0.0.1:1');
  ok('base 不可达时回退登记表找到对端', owner && owner.base_url === PEER_BASE, owner);
  eq('先问卡片地址，再问登记表', refusedRequests[0] && refusedRequests[0].base, 'http://127.0.0.1:1');
  ok('回退请求确实打到登记地址',
    refusedRequests.some(function (r) { return r.base === PEER_BASE; }), refusedRequests);
  var badHits = refusedRequests.filter(function (r) { return r.base === 'http://127.0.0.1:1'; }).length;
  var owner2 = await packetCross.resolveOwner(String(xPkt.code).toUpperCase(), 'http://127.0.0.1:1');
  ok('第二次同源卡片直接用记住的对端地址',
    owner2 && owner2.base_url === PEER_BASE &&
    refusedRequests.filter(function (r) { return r.base === 'http://127.0.0.1:1'; }).length === badHits,
    { owner2: owner2, badHits: refusedRequests.filter(function (r) { return r.base === 'http://127.0.0.1:1'; }).length });
  // 3.6b 卡片 base 是本班别名 → 必须按本班领取，不能自我跨班写假 cross_in
  var selfPkt = yuanbao.create(S, xy.toCent(1), 1, '本班别名', 'wallet', {});
  var crossIn0 = db.prepare("SELECT COUNT(*) c FROM xy_ledger_cashbook WHERE type='cross_in'").get().c;
  var claimCalls = [];
  crossPay.postJson = function (base, urlPath, body) {
    if (/\/claim$/.test(String(urlPath))) { claimCalls.push({ base: base, body: body }); }
    return Promise.resolve({
      status: 200,
      body: { code: 200, message: 'ok', data: { server_id: 'ci-a', packet: yuanbao.preview(db.prepare('SELECT * FROM xy_packet WHERE id = ?').get(selfPkt.id), B) } }
    });
  };
  var selfOut = await packetCross.claimRemote({ userId: B, packetId: selfPkt.id, baseHint: 'http://10.255.255.1:9001' });
  eq('本班别名走本班领取', selfOut.local, true);
  eq('本班别名领取金额正确', selfOut.amount_cent, xy.toCent(1));
  eq('没有发出跨班 claim 请求', claimCalls.length, 0);
  eq('没有写假的 cross_in 真金台账',
    db.prepare("SELECT COUNT(*) c FROM xy_ledger_cashbook WHERE type='cross_in'").get().c, crossIn0);
  healthy('本班别名领取后 I1–I9 全绿');
  crossPay.postJson = contractStub;

  console.log('\n=== 4. 跨班转账：CASH 入账同步负债 ===');
  var payPayload = {
    ts: Date.now(), ref: 'ci:crosspay:1', from: S, from_name: '外班',
    from_server: 'ci-b', from_base: PEER_BASE,
    token: 'user:' + A, amount_cent: xy.toCent(200), memo: '跨班转入',
    cash_cent: xy.toCent(200), grant_cent: 0
  };
  payPayload.sig = crossPay.sign(payPayload);
  var ca0 = cash(A);
  var pr = crossPay.receive(payPayload);
  eq('跨班转账入账成功', pr.code, 200);
  eq('CASH 到账', cash(A) - ca0, xy.toCent(200));
  healthy('跨班转账后 I2 仍平');

  console.log('\n=== 5. AA 收款：前端按学元传 per ===');
  var aa = collect.create({
    creator: A, title: '契约测试', members: [B],
    perCent: xy.toCent(100), expiresHours: 24
  });
  eq('AA 创建成功', aa.collect.status, 'open');
  eq('每人金额按学元换算', aa.collect.per_cent, xy.toCent(100));
  var bGrant0 = grant(B);
  var aGrant0 = grant(A);
  collect.pay(aa.collect.id, B);
  ok('付款后发起人收到学元', grant(A) >= aGrant0);
  ok('付款后付款人减少学元', grant(B) <= bGrant0);
  healthy('AA 后 I1–I9 全绿');

  console.log('\n=== 5.5 转账资产池：pool 参数（前端钱包真实形状） ===');
  // 前端形状：{ to, amount, pool: 'auto'|'cash'|'grant', pin 由路由层处理 }
  // 准备：A 有真金（跨班转入了 200 元），再给 A 一笔赠金
  svc.mintToUser ? null : null;
  var gA0 = grant(A);
  var inv = require('./src/ledger/invariants');
  // 用 issue 发赠金（skipQuota 走测试通道；issue 是 service 层导出，测试专用跳配额）
  try {
    svc.issue({ to: A, asset: 'GRANT', amount_cent: xy.toCent(50), ref: 'ci:grant:a2', skipQuota: true });
  } catch (e) {
    if (!/重复|duplicate/.test(e.message)) throw e;
  }
  gA0 = grant(A);
  var cA0 = cash(A);
  // grant：只动赠送学元
  var r1 = xy.transfer({ from: A, to: B, amountCent: xy.toCent(10), pool: 'grant', ref: 'ci:tr:g1' });
  eq('grant 转账只扣赠送', grant(A) - gA0, -xy.toCent(10));
  eq('grant 转账不碰充值', cash(A) - cA0, 0);
  ok('响应带拆分明细', r1.split && r1.split.cash === 0 && r1.split.grant === 10, r1.split);
  // cash：只动充值学元
  var r2 = xy.transfer({ from: A, to: B, amountCent: xy.toCent(20), pool: 'cash', ref: 'ci:tr:c1' });
  eq('cash 转账只扣充值', cash(A) - cA0, -xy.toCent(20));
  eq('cash 转账不碰赠送', grant(A) - gA0, -xy.toCent(10));
  // cash 不足时明确报错并指路
  throws('充值学元不足要指路「选自动」', function () {
    xy.transfer({ from: A, to: B, amountCent: cash(A) + xy.toCent(1), pool: 'cash', ref: 'ci:tr:c2' });
  }, /选「自动」|充值学元不足/);
  // auto：默认行为不变（充值优先）
  var cB = cash(A);
  var r3 = xy.transfer({ from: A, to: B, amountCent: xy.toCent(5), pool: 'auto', ref: 'ci:tr:a1' });
  eq('auto 只扣充值（充足时不碰赠送）', cash(A) - cB, -xy.toCent(5));
  throws('非法 pool 拒绝', function () {
    xy.transfer({ from: A, to: B, amountCent: xy.toCent(1), pool: 'silver', ref: 'ci:tr:x1' });
  }, /auto \/ cash \/ grant/);
  healthy('资产池转账后 I1–I9 全绿');

  console.log('\n=== 6. 金额输入防呆：随便填的数字不能进账本 ===');
  // 现场：转账金额输入 +67677891131366785024.00（带正号、20 位整数），
  // 旧实现能一路走到「输支付密码」，余额与额度校验还会给出与原因无关的提示。
  var HUGE = '+67677891131366785024.00';
  eq('超大金额换算不出账本单位', xy.toCent(HUGE), null);
  eq('科学计数法同样拦掉', xy.toCent('1e30'), null);
  eq('无符号超大金额也拦掉', xy.toCent('67677891131366785024.00'), null);
  throws('requireAmountCent 拒绝超大金额', function () {
    xy.requireAmountCent({ amount: HUGE }, '转账金额');
  }, /不合法/);
  throws('内部 amountCent 通道也拒绝超安全整数', function () {
    xy.requireAmountCent({ amountCent: 6.767789113136679e21 }, '转账金额');
  }, /不合法/);
  throws('转账服务拒绝未换算的脏金额', function () {
    xy.transfer({ from: A, to: B, amountCent: xy.toCent(HUGE), pool: 'grant', ref: 'ci:tr:huge' });
  }, /金额|单位/);

  // 合法边界仍然通得过（别把防呆做成误伤）
  eq('0.01 学元 = 1 账本单位', xy.requireAmountCent({ amount: '0.01' }, '转账金额'), 1);
  eq('12.34 学元 = 1234 账本单位', xy.requireAmountCent({ amount: '12.34' }, '转账金额'), 1234);
  eq('数字型入参同样可用', xy.requireAmountCent({ amount: 88 }, '转账金额'), xy.toCent(88));

  // 待收款转账：单据与余额都不得变动
  var ordersBefore = db.prepare("SELECT COUNT(*) AS n FROM xy_transfer_order WHERE from_user = ?").get(A).n;
  var balBefore = xy.viewAccount(A).balance_cent;
  throws('待收款转账创建前就被拦', function () {
    require('./src/services/transfer-order').create({
      from: A, to: B, amountCent: xy.toCent(HUGE), pool: 'grant'
    });
  }, /金额/);
  eq('没有留下任何 pending 单',
    db.prepare("SELECT COUNT(*) AS n FROM xy_transfer_order WHERE from_user = ?").get(A).n, ordersBefore);
  eq('付款人余额分文未动', xy.viewAccount(A).balance_cent, balBefore);
  throws('投资进出拒绝超大金额', function () {
    xy.investIn(A, 6.767789113136679e21);
  }, /不能超过|金额/);
  throws('AA 每人金额拒绝超大金额', function () {
    collect.create({ creator: A, title: '防呆测试', perCent: 6.767789113136679e21, members: [B] });
  }, /不能超过|金额/);
  healthy('金额防呆后 I1–I9 仍全绿');

console.log('\n=== 7. 跨班收款的业务 link 随签名 payload 传递 ===');
// deliver() 用的是模块内 postJson，外部替换导出属性拦不到；这里做绊线审计，
// 真正的核销行为由 scripts-test-collect.cjs 的 markCrossPaid 用例覆盖。
var crossSrc = fs.readFileSync(__dirname + '/src/services/cross-pay.js', 'utf8');
ok('出站 payload 携带业务 link', /link:\s*link/.test(crossSrc));
ok('收款班验签后自动核销收款单', /markCrossPaid/.test(crossSrc));

console.log('\n=== 结果 ===');
console.log('通过 ' + pass + ' / 失败 ' + fail);
  if (fail) process.exitCode = 1;
}

main().catch(function (e) {
  console.error('\n契约测试异常:', e && e.stack || e);
  process.exitCode = 1;
});
