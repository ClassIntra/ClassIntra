// 8 班交易所自查：签发本班 token → 打 8i 本机的 /api/stock/crypto/overview
// 用法（在 8i 的 server 目录下）：node node_modules/_ci-crypto.cjs
var http = require('http');
var jwt = require('../src/utils/jwt');
var db = require('better-sqlite3')('../database/classintra.db', { readonly: true });

var u = db.prepare("SELECT * FROM users WHERE user_id LIKE '08%' AND is_admin = 0 LIMIT 1").get();
if (!u) { console.log('没有 8 班普通用户'); process.exit(1); }
var token = jwt.generateToken({
  user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
  is_admin: u.is_admin, is_class_admin: false, role: 'user',
  officer_permissions: '[]', officer_title: '', gender: u.gender
});
console.log('测试用户:', u.user_id, u.net_name);

var paths = ['/api/stock/crypto/overview', '/api/stock/crypto/history?limit=20', '/api/stock/market'];
var i = 0;
function next() {
  if (i >= paths.length) return;
  var p = paths[i++];
  var t = Date.now();
  var req = http.request({
    host: '127.0.0.1', port: 9001, path: p, method: 'GET',
    headers: { Authorization: 'Bearer ' + token }
  }, function (res) {
    var buf = [];
    res.on('data', function (d) { buf.push(d); });
    res.on('end', function () {
      var body = Buffer.concat(buf).toString('utf8');
      console.log(p, res.statusCode, (Date.now() - t) + 'ms', body.length + 'B',
        res.statusCode === 200 ? 'OK' : body.slice(0, 200));
      next();
    });
  });
  req.on('error', function (e) { console.log(p, 'ERR', e.message); next(); });
  req.setTimeout(25000, function () { req.destroy(new Error('timeout')); });
  req.end();
}
next();