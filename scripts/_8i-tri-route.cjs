// 从 8i 实测到 18i 的三条路径（IPv4 / IPv6 / 专线）
// 用法：在 8i 上 node node_modules/_ci-route.cjs
var http = require('http');

var targets = [
  { name: 'Tailscale IPv4', host: '100.99.237.111' },
  { name: 'Tailscale IPv6', host: 'fd7a:115c:a1e0::9901:edbe' },
  { name: '计费专线',       host: '172.21.180.10' }
];

function probe(t) {
  return new Promise(function (resolve) {
    var t0 = Date.now();
    var req = http.request({
      host: t.host, port: 9001, path: '/api/system/version', method: 'GET', timeout: 12000
    }, function (res) {
      res.resume();
      res.on('end', function () {
        console.log('  ' + t.name.padEnd(16) + ' ' + t.host.padEnd(32) +
          ' HTTP ' + res.statusCode + ' ' + (Date.now() - t0) + 'ms');
        resolve();
      });
    });
    req.on('timeout', function () { req.destroy(new Error('timeout')); });
    req.on('error', function (e) {
      console.log('  ' + t.name.padEnd(16) + ' ' + t.host.padEnd(32) + ' FAIL ' + e.message);
      resolve();
    });
    req.end();
  });
}

(async function () {
  console.log('8i -> 18i 三路径实测:');
  for (var i = 0; i < targets.length; i++) await probe(targets[i]);
  process.exit(0);
})();