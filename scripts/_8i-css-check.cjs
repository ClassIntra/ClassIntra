// 检查 8i 服务端 CSS 里是否还残留断网提示字样
var http = require('http');
var css = 'index-BQGoat8h.css';
var needle = '网络不稳定，正在重连';
http.get({ host: '127.0.0.1', port: 9001, path: '/assets/' + css }, function (res) {
  var s = '';
  res.on('data', function (d) { s += d; });
  res.on('end', function () {
    console.log('status=' + res.statusCode + ' size=' + s.length);
    console.log('残留字样=' + (s.indexOf(needle) >= 0));
  });
}).on('error', function (e) { console.log('ERR', e.message); });