// 组网银行 · 统一一家银行 + 政策只有主班能改（契约回归，独立临时库）
// 用法：node server/scripts-test-mesh-bank.cjs
//
// 验证五件事：
//   1) 主班 bank_state 暴露的聚合口径正确（含政策/银行/准备金/可贷）；
//   2) 从班镜像主班政策：get()/describe() 都用主班值，标记 source=mesh；
//   3) 从班本地直接改政策被拒；从班班管经中间件也被拒（政策唯一写入口=主班）；
//   4) 写政策只有主班班管放行，从班班管写被拒（但读放行），学生/未登录拒绝；
//   5) 从班放款受主班下发配额约束，不会两个班同时借空合并资金池。

var fs = require('fs');
var os = require('os');
var path = require('path');

var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-mesh-bank-'));
process.env.DB_PATH = path.join(tmpDir, 'mesh-bank.db');
process.env.NODE_ENV = 'test';
process.env.RELAY_SECRET = 'ci-mesh-bank-secret';
process.env.RELAY_SERVER_ID = 'ci-mesh-bank';

var realLog = console.log;
console.log = function () {};
var runner = require('./src/utils/migration-runner');
runner.runAll();
console.log = realLog;

var express = require('express');
var db = require('./src/utils/db');
var svc = require('./src/ledger/service');
var xyMesh = require('./src/services/xy-mesh');
var bankPolicy = require('./src/ledger/bank-policy');
var loan = require('./src/ledger/loan');
var meshBank = require('./src/services/mesh-bank-cache');
var treasury = require('./src/middleware/treasury');
svc.ensureReady();

var pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}
function eq(name, a, b) { ok(name + '（' + JSON.stringify(a) + '）', a === b, { got: a, want: b }); }
function throws(name, fn, re) {
  try { fn(); ok(name + '（未抛错）', false); }
  catch (e) { ok(name + '（' + e.message + '）', !re || re.test(e.message), e.message); }
}

var ADMIN = '991800';      // 18 班班管
var PEER_ADMIN = '990800'; // 08 班班管
var STUDENT = '991801';
var ins = db.prepare("INSERT INTO users (net_name, real_name, user_id, password_hash, status) VALUES (?, ?, ?, ?, 'active')");
ins.run('主班管', '主班管', ADMIN, 'x');
ins.run('从班管', '从班管', PEER_ADMIN, 'x');
ins.run('学生', '学生', STUDENT, 'x');
svc.ensureReady();

function nextCalled(req) {
  var called = false;
  treasury.requireBankPolicyAdmin(req, { status: function () { return this; }, json: function () { return this; } }, function () { called = true; });
  return called;
}
function resStatus(req) {
  var status = 0;
  treasury.requireBankPolicyAdmin(req, {
    status: function (s) { status = s; return this; },
    json: function () { return this; }
  }, function () {});
  return status;
}

async function main() {
  console.log('\n=== 1. 未组网：本班银行口径 ===');
  var s0 = xyMesh.bankState();
  eq('未组网角色为空', s0.role, '');
  ok('本班银行余额 > 0', s0.bank_cent > 0, s0.bank_cent);
  eq('政策 15 项完整', Object.keys(s0.policy).length, 15);

  console.log('\n=== 2. 主班：政策落库 + 聚合快照 ===');
  xyMesh.saveConfig({ role: 'master', peers: [{ class: '08', base: 'http://127.0.0.1:19998' }] });
  bankPolicy.update({ loanInterestPercent: 7 }, { operator: ADMIN, reason: '主班定价', origin_class: '18' });
  var s1 = xyMesh.bankState();
  eq('主班快照带最新政策', s1.policy.loanInterestPercent, 7);
  eq('主班快照角色', s1.role, 'master');
  ok('主班快照含准备金口径', typeof s1.reserved_cent === 'number' && s1.reserve_ratio >= 0, s1);

  console.log('\n=== 3. 从班：镜像主班政策（source=mesh）===');
  // 假主班：只回数据，不校验签名（签名链路由 scripts-test-xy-mesh.cjs 守护）
  var fake = express();
  fake.use(express.json());
  var calls = [];
  fake.post('/api/xueyuan/mesh/command', function (req, res) {
    var cmd = String((req.body && req.body.command) || '');
    calls.push(cmd);
    if (cmd === 'bank_state') {
      return res.json({
        code: 200, data: {
          class_no: '18', role: 'master',
          bank_cent: 5000000, used_cent: 0, reserved_cent: 500000,
          cap_cent: 4500000, available_cent: 4500000, reserve_ratio: 0.1,
          policy: Object.assign({}, s1.policy, { loanInterestPercent: 7 }),
          values: Object.assign({}, s1.policy, { loanInterestPercent: 7 }),
          mesh: { master_class: '18', quota_cent: 2000000, peer_classes: ['08'], members: [], consolidated: { bank_cent: 5000000, used_cent: 0, reserved_cent: 500000, cap_cent: 4500000, available_cent: 4500000, reserve_ratio: 0.1 } }
        }
      });
    }
    if (cmd === 'bank_policy_apply') {
      return res.json({ code: 200, data: {
        values: Object.assign({}, s1.policy, { loanInterestPercent: 9 }),
        fields: [], mesh: { master_class: '18', quota_cent: 2000000, consolidated: null, members: [] }
      } });
    }
    if (cmd === 'bank_policy_audit') {
      return res.json({ code: 200, data: { list: [{ id: 1, action: 'update', operator: ADMIN, reason: '主班定价', origin_class: '18' }] } });
    }
    res.json({ code: 200, data: {} });
  });
  var server = fake.listen(0, '127.0.0.1');
  await new Promise(function (r) { server.on('listening', r); });
  var port = server.address().port;

  xyMesh.saveConfig({ role: 'member', peers: [{ class: '18', base: 'http://127.0.0.1:' + port }] });
  var mb = await xyMesh.syncBankFromMaster();
  ok('从班同步到主班快照', !!mb && mb.master_class === '18', mb);
  eq('镜像政策生效', bankPolicy.get().loanInterestPercent, 7);
  var d = bankPolicy.describe();
  eq('describe 标记从班', d.mesh.role, 'member');
  eq('字段来源 = mesh', d.fields[0].source, 'mesh');
  eq('配额随快照下发', d.mesh.quota_cent, 2000000);
  ok('合并口径可见', !!d.mesh.consolidated && d.mesh.consolidated.bank_cent === 5000000, d.mesh.consolidated);

  console.log('\n=== 4. 政策唯一写入口：只有主班能改，从班不能 ===');
  throws('从班本地直接改被拒', function () {
    bankPolicy.update({ loanInterestPercent: 3 }, { operator: PEER_ADMIN, reason: '私自改' });
  }, /组网统一管理下/);
  var applied = await xyMesh.forwardPolicy('apply', {
    values: { loanInterestPercent: 9 }, reason: '两班共管调息', operator: PEER_ADMIN, origin_class: '08'
  });
  ok('转发主班成功', !!applied && applied.values, applied);
  eq('转发后本地立即镜像 9%', bankPolicy.get().loanInterestPercent, 9);
  var audit = await xyMesh.fetchPolicyAudit(10);
  eq('审计从主班读取', audit.length, 1);
  eq('审计记录来源班级', audit[0].origin_class, '18');

  console.log('\n=== 5. 鉴权：只有主班班管能写政策，从班只读；读全部班管可看 ===');
  eq('从班班管写被拒绝(只读)', resStatus({ method: 'POST', user: { user_id: PEER_ADMIN, is_class_admin: true } }), 403);
  eq('从班班管读放行', nextCalled({ method: 'GET', user: { user_id: PEER_ADMIN, is_class_admin: true } }), true);
  eq('普通学生拒绝', resStatus({ method: 'POST', user: { user_id: STUDENT, is_class_admin: false, is_admin: 0 } }), 403);
  eq('未登录拒绝', resStatus({ method: 'POST' }), 401);
  // 切回主班：本班班管放行
  xyMesh.saveConfig({ role: 'master', peers: [{ class: '08', base: 'http://127.0.0.1:19998' }] });
  eq('主班班管写放行', nextCalled({ method: 'POST', user: { user_id: ADMIN, is_class_admin: true } }), true);
  xyMesh.saveConfig({ role: 'member', peers: [{ class: '18', base: 'http://127.0.0.1:' + port }] });

  console.log('\n=== 6. 配额约束：从班不能借空合并池 ===');
  meshBank.set({ role: 'member', quota_cent: 50000, consolidated: d.mesh.consolidated, master_class: '18' });
  var pool = loan.poolInfo();
  eq('配额进入额度池口径', pool.mesh_quota_cent, 50000);
  ok('可贷不超过配额', pool.available_cent <= 50000, pool.available_cent);
  eq('本班银行仍单列', typeof pool.local_bank_cent, 'number');

  console.log('\n=== 7. 解绑恢复本班 ===');
  xyMesh.saveConfig({ role: '', peers: [] });
  bankPolicy.invalidate();
  eq('解绑后角色为空', bankPolicy.describe().mesh.role, '');
  eq('解绑后回到本班政策', bankPolicy.get().loanInterestPercent, 7); // 本班库里的值

  console.log('\n=== 结果 ===');
  console.log('通过 ' + pass + ' / 失败 ' + fail);
  server.close();
  process.exit(fail ? 1 : 0);
}

main().catch(function (e) {
  console.error('测试异常:', e && e.stack || e);
  process.exit(1);
});
