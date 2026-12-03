// 点进「交易所 / 彩票 / 持仓 / 委托」各 tab，抓渲染错误
// 用法：node scripts/_18i-tab-probe.cjs [userId]
var http = require('http');
var { spawn } = require('child_process');
var path = require('path');
var fs = require('fs');

var REPO = 'D:/NetWork/Integration/ClassIntra';
var SERVER = path.join(REPO, 'server');
var CHROME = process.env.CHROME_BIN ||
  path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe');
var PORT = 9556;
var userId = process.argv[2] || '251819';

process.chdir(SERVER);
require(path.join(SERVER, 'node_modules/dotenv')).config({ path: './.env' });
var jwt = require(path.join(SERVER, 'src/utils/jwt'));
var db = require(path.join(SERVER, 'node_modules/better-sqlite3'))(path.join(SERVER, 'database/classintra.db'), { readonly: true });

var u = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
if (!u) { console.log('用户不存在'); process.exit(1); }
var token = jwt.generateToken({
  user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
  is_admin: u.is_admin, is_class_admin: false, role: 'user',
  officer_permissions: '[]', officer_title: '', gender: u.gender
});
var userInfo = JSON.stringify({
  user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
  is_admin: u.is_admin, is_class_admin: false, role: 'user',
  officer_permissions: '[]', officer_title: '', gender: u.gender, status: 'active'
});
console.log('账号:', u.user_id, u.net_name);

var tmp = path.join(REPO, '.workbuddy/tmp/probe2');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

var child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + PORT, '--user-data-dir=' + tmp, '--window-size=1280,900', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore'] });

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function getJSON(p) {
  return new Promise(function (resolve, reject) {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, function (res) {
      var b = []; res.on('data', function (d) { b.push(d); });
      res.on('end', function () { try { resolve(JSON.parse(Buffer.concat(b).toString('utf8'))); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
var idc = 0;
function makeClient(wsUrl) {
  return new Promise(function (resolve, reject) {
    var ws = new WebSocket(wsUrl);
    var pending = new Map(), listeners = [];
    ws.onopen = function () { resolve({ send: send, listeners: listeners }); };
    ws.onerror = function () { reject(new Error('ws error')); };
    ws.onmessage = function (ev) {
      var msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        var p = pending.get(msg.id); pending.delete(msg.id);
        msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
      } else if (msg.method) listeners.forEach(function (fn) { fn(msg); });
    };
    function send(method, params) {
      var id = ++idc;
      return new Promise(function (res, rej) {
        pending.set(id, { resolve: res, reject: rej });
        ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
      });
    }
  });
}

(async function () {
  var target = null;
  for (var i = 0; i < 40; i++) {
    try { var v = await getJSON('/json/version'); if (v.webSocketDebuggerUrl) { target = v; break; } } catch (e) {}
    await sleep(400);
  }
  if (!target) { console.log('浏览器未就绪'); child.kill(); process.exit(1); }
  var browser = await makeClient(target.webSocketDebuggerUrl);
  var created = await browser.send('Target.createTarget', { url: 'about:blank' });
  var list = await getJSON('/json/list');
  var page = await makeClient(list.find(function (t) { return t.id === created.targetId; }).webSocketDebuggerUrl);

  var errs = [], netFail = [], modal = [];
  page.listeners.push(function (msg) {
    if (msg.method === 'Runtime.exceptionThrown') {
      var d = msg.params.exceptionDetails;
      errs.push((d.exception && d.exception.description) || d.text || 'unknown');
    } else if (msg.method === 'Network.loadingFailed') {
      netFail.push(msg.params.errorText);
    } else if (msg.method === 'Network.responseReceived') {
      var r = msg.params.response;
      if (r.status >= 400) netFail.push('HTTP ' + r.status + ' ' + r.url.replace('http://127.0.0.1:9001', ''));
    }
  });
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Page.enable');

  await page.send('Page.navigate', { url: 'http://127.0.0.1:9001/login' });
  await sleep(2500);
  await page.send('Runtime.evaluate', {
    expression: 'localStorage.setItem("token",' + JSON.stringify(token) + ');' +
      'localStorage.setItem("user",' + JSON.stringify(userInfo) + ');' +
      'document.cookie="token=' + token + ';path=/";""'
  });
  await page.send('Page.navigate', { url: 'http://127.0.0.1:9001/stock' });
  await sleep(6000);

  var tabs = ['交易所', '持仓', '委托', '彩票', '信用', '榜单'];
  for (var t = 0; t < tabs.length; t++) {
    errs.length = 0; netFail.length = 0;
    var clicked = await page.send('Runtime.evaluate', {
      expression: '(function(){var n=[].slice.call(document.querySelectorAll(".nav-item,.nav a,.nav div,button"));' +
        'var el=n.filter(function(x){return (x.textContent||"").trim().indexOf(' + JSON.stringify(tabs[t]) + ')===0});' +
        'if(!el.length) return "NOT_FOUND"; el[0].click(); return "CLICKED";})()',
      returnByValue: true
    });
    await sleep(3500);
    var txt = await page.send('Runtime.evaluate', {
      expression: '((document.querySelector(".main")||document.body).innerText||"").replace(/\\s+/g," ").slice(0,260)',
      returnByValue: true
    });
    console.log('\n=== ' + tabs[t] + ' [' + clicked.result.value + '] ===');
    console.log('  文本: ' + txt.result.value);
    if (errs.length) errs.slice(0, 5).forEach(function (e) { console.log('  ✗ ' + e.split('\n').slice(0, 3).join(' | ')); });
    var nf = netFail.filter(function (x) { return x.indexOf('403') === -1; });
    if (nf.length) nf.slice(0, 6).forEach(function (e) { console.log('  ! ' + e); });
  }

  try { await browser.send('Target.closeTarget', { targetId: created.targetId }); } catch (e) {}
  child.kill();
  process.exit(0);
})().catch(function (e) { console.log('探测失败:', e.message); try { child.kill(); } catch (x) {} process.exit(1); });