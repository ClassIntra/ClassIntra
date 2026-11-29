// 学元账本 · 系统银行政策（班管运行时调整）专项验收
// 用法：node server/scripts-test-bank-policy.cjs
//
// 验收四件事：
//   1) 白名单 + 硬边界 + 交叉约束，非法政策写不进去；
//   2) 改完立刻生效：准备金/额度/利率/开关都影响真实业务口径；
//   3) 每次改动有审计，恢复默认后业务回到 env 口径；
//   4) HTTP 端点全部挂 requireTreasury（财政权单一真相源）。

var fs = require('fs');
var os = require('os');
var path = require('path');

var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-bank-policy-'));
process.env.DB_PATH = path.join(tmpDir, 'policy.db');
process.env.NODE_ENV = 'test';
process.env.XUEYUAN_LOAN_POOL_YUAN = '20';

var db = require('./src/utils/db');
db.exec(fs.readFileSync(path.join(__dirname, 'src', 'ledger', 'schema.sql'), 'utf8'));
db.prepare("CREATE TABLE IF NOT EXISTS users (user_id TEXT PRIMARY KEY, net_name TEXT, real_name TEXT, password_hash TEXT)").run();
require('./src/migrations/057_bank_policy').up(db);
require('./src/migrations/058_bank_policy_origin').up(db);

var svc = require('./src/ledger/service');
var ledger = require('./src/ledger/ledger');
var loan = require('./src/ledger/loan');
var policy = require('./src/ledger/bank-policy');
svc.ensureReady();

var pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? ' → ' + JSON.stringify(extra) : '')); }
}
function eq(name, got, want) { ok(name + '（' + got + '）', got === want, { got: got, want: want }); }
function rejects(name, fn, fragment) {
  try { fn(); ok(name + '（未被拒绝）', false); }
  catch (e) { ok(name + ' → ' + e.message, !fragment || e.message.indexOf(fragment) >= 0, e.message); }
}

var U = '994001';
db.prepare("INSERT OR IGNORE INTO users (user_id, net_name, real_name, password_hash) VALUES (?, ?, ?, 'x')")
  .run(U, '政策测试', '政策测试');
ledger.openUser(U);
ledger.post({
  ref: 'bank-policy:fund:1', kind: 'adjust', initiator: 'test',
  memo: '测试注资', entries: [
    { account_id: ledger.systemAccount('clearing').id, asset: 'GRANT', direction: -1, amount_cent: 1000000 },
    { account_id: ledger.findAccount('user', U).id, asset: 'GRANT', direction: 1, amount_cent: 1000000 }
  ]
});

console.log('\n=== 1. 默认值与白名单 ===');
var d0 = policy.describe();
ok('政策表已就绪', d0.table_ready === true);
eq('默认贷款开关', d0.values.loanEnabled, true);
eq('默认准备金率', d0.values.loanBankReserveRatio, 0.1);
eq('默认周转贷利率', d0.values.loanInterestPercent, 5);
ok('默认全部来自 env', d0.fields.every(function (f) { return f.source === 'default'; }));
ok('汇率不在白名单', !d0.fields.some(function (f) { return f.key === 'yuanRate'; }));
rejects('未知字段被拒', function () {
  policy.update({ yuanRate: 1 }, { operator: 'test', reason: '试图改汇率' });
}, '不允许修改的政策字段');

console.log('\n=== 2. 边界与交叉约束 ===');
rejects('超范围利率被拒', function () {
  policy.update({ loanInterestPercent: 99 }, { operator: 'test', reason: '超范围' });
}, '必须在');
rejects('非数字被拒', function () {
  policy.update({ loanMaxYuan: 'abc' }, { operator: 'test', reason: '非数字' });
}, '必须是数字');
rejects('空操作人被拒', function () {
  policy.update({ loanInterestPercent: 6 }, { operator: '', reason: '没签名' });
}, '必须记录操作人');
rejects('空原因被拒', function () {
  policy.update({ loanInterestPercent: 6 }, { operator: 'test', reason: '' });
}, '必须填写原因');
rejects('交叉冲突被拒', function () {
  policy.update({ loanMinYuan: 30, loanMaxYuan: 20 }, { operator: 'test', reason: '冲突' });
}, '单笔最低不能大于单笔上限');
eq('被拒后利率仍是默认值', policy.value('loanInterestPercent'), 5);

console.log('\n=== 3. 改完立即生效 ===');
policy.update({ loanBankReserveRatio: 0.3 }, { operator: 'test', reason: '提高流动性留存' });
var info = loan.poolInfo();
eq('准备金率立即变化', info.reserve_ratio, 0.3);
eq('准备金金额按新比例', info.reserved_cent, Math.floor(info.bank_cent * 0.3));

policy.update({ loanInterestPercent: 8 }, { operator: 'test', reason: '课堂加息' });
eq('产品基准利率立即变化', loan.productOf('quick').base_rate, 8);
eq('学生视图利率同步', loan.summary(U).products.filter(function (p) { return p.id === 'quick'; })[0].rate, 8);
var applied = loan.apply(U, 100000, { ref: 'bank-policy:apply:1', product: 'quick' });
eq('新利率落到贷款记录', applied.loan.rate_percent, 8);
eq('利息按新利率计算', applied.loan.interest_cent, 8000);
var repaid = loan.repay(U, 108000, { ref: 'bank-policy:repay:1', full: true });
eq('还款分配利息一致', repaid.allocation.interest_cent, 8000);

policy.update({
  loanMaxYuan: 0.5, loanMinYuan: 0.05, loanBaseLimitYuan: 0.2, loanStepYuan: 0.05
}, { operator: 'test', reason: '临时收紧单笔' });
eq('学生视图上限同步（学元）', loan.summary(U).config.max, 500);
rejects('超限借款被挡', function () {
  loan.apply(U, 100000, { ref: 'bank-policy:apply:2', product: 'quick' });
}, '不能超过');
policy.update({ loanEnabled: false }, { operator: 'test', reason: '暂停新借款' });
var sum = loan.summary(U);
eq('开关关闭后不可借', sum.can_borrow, false);
rejects('关闭后申请被拒', function () {
  loan.apply(U, 100000, { ref: 'bank-policy:apply:3', product: 'quick' });
}, '贷款功能暂时关闭');

console.log('\n=== 4. 审计与恢复默认 ===');
var logs = policy.auditList(50);
ok('每次有效修改都有审计', logs.filter(function (x) { return x.action === 'update'; }).length >= 4);
ok('审计记录操作人与原因', logs.some(function (x) {
  return x.operator === 'test' && x.reason === '课堂加息' && x.before.loanInterestPercent === 5 && x.after.loanInterestPercent === 8;
}));
policy.reset([], { operator: 'test', reason: '恢复开学口径' });
var d1 = policy.describe();
ok('恢复后全部回到 default', d1.fields.every(function (f) { return f.source === 'default'; }));
eq('利率回到默认', d1.values.loanInterestPercent, 5);
eq('准备金回到默认', d1.values.loanBankReserveRatio, 0.1);
eq('开关回到默认', d1.values.loanEnabled, true);
ok('重置也有审计', policy.auditList(10).some(function (x) { return x.action === 'reset'; }));
eq('池口径回到默认', loan.poolInfo().reserve_ratio, 0.1);

console.log('\n=== 5. 端点财政权守卫 ===');
var routesSrc = fs.readFileSync(path.join(__dirname, 'src', 'routes', 'ledger.js'), 'utf8');
['/admin/bank-policy', '/admin/bank-policy/reset', '/admin/bank-policy/audit'].forEach(function (p) {
  var re = new RegExp("router\\.(get|post)\\('" + p.replace(/\//g, '\\/') + "',\\s*treasury\\.requireBankPolicyAdmin");
  ok(p + ' 挂 requireBankPolicyAdmin（政策唯一写入口）', re.test(routesSrc));
});
ok('发行端点仍挂 requireTreasury（不因政策权限扩大印钞权）',
  /router\.post\('\/issue',\s*treasury\.requireTreasury/.test(routesSrc));

console.log('\n=== 6. 账本守恒 ===');
var chk = require('./src/ledger/invariants').check({});
ok('I1–I13 全部通过', chk.ok, chk.issues.slice(0, 3));

console.log('\n=== 结果 ===');
console.log('通过 ' + pass + ' / 失败 ' + fail);
process.exit(fail ? 1 : 0);
