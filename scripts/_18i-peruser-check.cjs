// 18 班逐账号体检：crypto/overview + stock/overview，找出「只有某人打不开」的情况
// 用法：cd server && NODE_PATH=./node_modules node ../scripts/_18i-peruser-check.cjs
process.chdir('D:/NetWork/Integration/ClassIntra/server');
require('dotenv').config({ path: './.env' });
var http = require('http');
var S = 'D:/NetWork/Integration/ClassIntra/server/';
var jwt = require(S + 'src/utils/jwt');
var db = require(S + 'node_modules/better-sqlite3')('database/classintra.db', { readonly: true });

var users = db.prepare(
  "SELECT user_id, net_name FROM users WHERE substr(user_id,3,2)='18' AND length(user_id)=6 ORDER BY user_id LIMIT 40"
).all();
console.log('抽样账号数:', users.length);

var paths = ['/api/stock/crypto/overview', '/api/stock/overview'];
var i = 0, ui = 0, bad = [];

function tok(u) {
  return jwt.generateToken({
    user_id: u.user_id, net_name: u.net_name, real_name: u.net_name,
    is_admin: 0, is_class_admin: false, role: 'user',
    officer_permissions: '[]', officer_title: '', gender: '男'
  });
}

function step() {
  if (ui >= users.length) {
    console.log('\n=== 完成 ===');
    if (!bad.length) console.log('全部 ' + users.length + ' 个账号所有接口 200');
    else bad.forEach(function (b) { console.log('FAIL', b); });
    return;
  }
  if (i >= paths.length) { i = 0; ui++; return step(); }
  var u = users[ui], p = paths[i++];
  var t = Date.now();
  var req = http.request({
    host: '127.0.0.1', port: 9001, path: p, method: 'GET',
    headers: { Authorization: 'Bearer ' + tok(u) }
  }, function (res) {
    var buf = [];
    res.on('data', function (d) { buf.push(d); });
    res.on('end', function () {
      var body = Buffer.concat(buf).toString('utf8');
      if (res.statusCode !== 200) bad.push(u.user_id + ' ' + p + ' -> ' + res.statusCode + ' ' + body.slice(0, 120));
      step();
    });
  });
  req.on('error', function (e) { bad.push(u.user_id + ' ' + p + ' ERR ' + e.message); step(); });
  req.setTimeout(20000, function () { req.destroy(new Error('timeout')); });
  req.end();
}
step();