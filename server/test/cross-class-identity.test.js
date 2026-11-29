// 跨班身份判定回归守卫。
// users.status 在老库里可能是 NULL（基线表有默认值，但历史导入行不一定走默认值）。
// SQL 里 `status <> 'disabled'` 遇到 NULL 返回 NULL，等于把正常账号当成「不在本班」：
// 转账会走跨班通道却找不到所属班级，红包 whois 也查不到人。
// 判定口径必须是「只有明确的 disabled 才算停用」。
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');

var serverDir = path.resolve(__dirname, '..');
var files = [
  'src/routes/wallet.js',
  'src/services/cross-pay.js',
  'src/services/packet-cross.js'
];

test('跨班身份判定只排除明确的 disabled，NULL/历史脏值视为正常账号', function() {
  files.forEach(function(rel) {
    var src = fs.readFileSync(path.join(serverDir, rel), 'utf8');
    assert.doesNotMatch(src, /status\s*<>\s*'disabled'/, rel + ' 仍在用 NULL 不安全的停用判定');
  });
  var wallet = fs.readFileSync(path.join(serverDir, 'src/routes/wallet.js'), 'utf8');
  var crossPay = fs.readFileSync(path.join(serverDir, 'src/services/cross-pay.js'), 'utf8');
  var packetCross = fs.readFileSync(path.join(serverDir, 'src/services/packet-cross.js'), 'utf8');
  assert.match(wallet, /IFNULL\(status, ''\) <> 'disabled'/);
  assert.match(crossPay, /IFNULL\(status, ''\) <> 'disabled'/);
  assert.ok((packetCross.match(/IFNULL\(status, ''\) <> 'disabled'/g) || []).length >= 2);
});
