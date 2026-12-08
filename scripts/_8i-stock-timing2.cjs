// 8i 证券端到端实测（在 8i server 目录下跑）
var http = require('http');
var jwt = require('D:/NetWork/ClassIntra/server/src/utils/jwt');
var db = require('better-sqlite3')('./database/classintra.db', { readonly: true });

var u = db.prepare("SELECT * FROM users WHERE substr(user_id,3,2)='08' AND length(user_id)=6 AND is_admin=0 LIMIT 1").get();
if (!u) { console.log('无 8 班用户'); process.exit(1); }
var token = jwt.generateToken({
  user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
  is_admin: 0, is_class_admin: false, role: 'user',
  officer_permissions: '[]', officer_title: '', gender: '男'
});
console.log('测试用户', u.user_id, u.net_name);

var paths = ['/api/stock/overview', '/api/stock/market', '/api/stock/crypto/overview'];
var i = 0;
function next() {
  if (i >= paths.length) return;
  var p = paths[i++], t = Date.now();
  var req = http.request({ host: '127.0.0.1', port: 9001, path: p, method: 'GET',
    headers: { Authorization: 'Bearer ' + token } }, function (res) {
    var buf = [];
    res.on('data', function (d) { buf.push(d); });
    res.on('end', function () {
      var body = Buffer.concat(buf).toString('utf8');
      console.log(' ', p, res.statusCode, (Date.now() - t) + 'ms', body.length + 'B',
        res.statusCode === 200 ? 'OK' : body.slice(0, 200));
      next();
    });
  });
  req.on('error', function (e) { console.log(' ', p, 'ERR', e.message); next(); });
  req.setTimeout(30000, function () { req.destroy(new Error('30s timeout')); });
  req.end();
}
next();