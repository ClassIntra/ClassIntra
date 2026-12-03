// 用 CDP 真实加载证券页，捕获控制台错误与网络失败
// 用法：node scripts/_18i-page-probe.cjs [userId]
var http = require('http');
var { spawn } = require('child_process');
var path = require('path');
var fs = require('fs');

var REPO = 'D:/NetWork/Integration/ClassIntra';
var SERVER = path.join(REPO, 'server');
var CHROME = process.env.CHROME_BIN ||
  path.join(process.env.LOCALAPPDATA, 'ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe');
var PORT = 9555;

var userId = process.argv[2] || '251819';

process.chdir(SERVER);
require(path.join(SERVER, 'node_modules/dotenv')).config({ path: './.env' });
var jwt = require(path.join(SERVER, 'src/utils/jwt'));
var db = require(path.join(SERVER, 'node_modules/better-sqlite3'))(path.join(SERVER, 'database/classintra.db'), { readonly: true });

var u = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
if (!u) { console.log('用户不存在:', userId); process.exit(1); }
var token = jwt.generateToken({
  user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
  is_admin: u.is_admin, is_class_admin: false, role: 'user',
  officer_permissions: '[]', officer_title: '', gender: u.gender
});
console.log('账号:', u.user_id, u.net_name, '(admin=' + u.is_admin + ')');

var userInfo = JSON.stringify({
  user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
  is_admin: u.is_admin, is_class_admin: false, role: 'user',
  officer_permissions: '[]', officer_title: '', gender: u.gender, status: 'active'
});

var tmp = path.join(REPO, '.workbuddy/tmp/probe-profile');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

var child = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + tmp,
  '--window-size=1280,900',
  'about:blank'
], { stdio: ['ignore', 'ignore', 'ignore'] });

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function getJSON(p) {
  return new Promise(function (resolve, reject) {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, function (res) {
      var b = [];
      res.on('data', function (d) { b.push(d); });
      res.on('end', function () { try { resolve(JSON.parse(Buffer.concat(b).toString('utf8'))); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

// 极简 CDP 客户端（不依赖 ws 库：用原生 WebSocket，Node 22+ 自带）
var idc = 0;
function makeClient(wsUrl) {
  return new Promise(function (resolve, reject) {
    var ws = new WebSocket(wsUrl);
    var pending = new Map();
    var listeners = [];
    ws.onopen = function () { resolve({ ws: ws, pending: pending, listeners: listeners, send: send }); };
    ws.onerror = function (e) { reject(new Error('ws error')); };
    ws.onmessage = function (ev) {
      var msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        var p = pending.get(msg.id); pending.delete(msg.id);
        msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
      } else if (msg.method) {
        listeners.forEach(function (fn) { fn(msg); });
      }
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

  // 新建标签页走 Target.createTarget，拿 page 级 ws
  var browser = await makeClient(target.webSocketDebuggerUrl);
  var created = await browser.send('Target.createTarget', { url: 'about:blank' });
  var list = await getJSON('/json/list');
  var pageInfo = list.find(function (t) { return t.id === created.targetId; });
  var page = await makeClient(pageInfo.webSocketDebuggerUrl);

  var logs = [], errs = [], netFail = [];
  page.listeners.push(function (msg) {
    if (msg.method === 'Runtime.consoleAPICalled') {
      var txt = (msg.params.args || []).map(function (a) { return a.value !== undefined ? String(a.value) : (a.description || a.type); }).join(' ');
      logs.push(msg.params.type + ': ' + txt);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      var d = msg.params.exceptionDetails;
      errs.push((d.exception && d.exception.description) || d.text || 'unknown');
    } else if (msg.method === 'Network.loadingFailed') {
      netFail.push(msg.params.errorText + ' ' + (msg.params.type || ''));
    } else if (msg.method === 'Network.responseReceived') {
      var r = msg.params.response;
      if (r.status >= 400) netFail.push('HTTP ' + r.status + ' ' + r.url.slice(0, 120));
    }
  });

  await page.send('Runtime.enable');
  await page.send('Network.enable');
  await page.send('Page.enable');

  // 先到同源页面写好 localStorage + cookie，再进 /stock
  var origin = 'http://127.0.0.1:9001';
  await page.send('Page.navigate', { url: origin + '/login' });
  await sleep(2500);

  await page.send('Runtime.evaluate', {
    expression: 'localStorage.setItem("token",' + JSON.stringify(token) + ');' +
      'localStorage.setItem("user",' + JSON.stringify(userInfo) + ');' +
      'document.cookie="token=' + token + ';path=/";""',
    returnByValue: true
  });

  logs.length = 0; errs.length = 0; netFail.length = 0;

  await page.send('Page.navigate', { url: origin + '/stock' });
  await sleep(9000);

  var bodyText = await page.send('Runtime.evaluate', {
    expression: '(document.body && document.body.innerText || "").slice(0,1200)',
    returnByValue: true
  });
  var hasRoot = await page.send('Runtime.evaluate', {
    expression: 'JSON.stringify({app: !!document.querySelector("#app"), kids: (document.querySelector("#app")||{}).childElementCount || 0, url: location.href})',
    returnByValue: true
  });

  console.log('\n=== 页面状态 ===');
  console.log(hasRoot.result.value);
  console.log('\n=== 可见文本（前 900 字）===');
  console.log(String(bodyText.result.value || '(空)').slice(0, 900));

  console.log('\n=== 控制台错误 ===');
  if (!errs.length) console.log('(无)'); else errs.slice(0, 12).forEach(function (e) { console.log('  ✗ ' + e.split('\n').slice(0, 4).join('\n    ')); });

  console.log('\n=== 网络失败 ===');
  if (!netFail.length) console.log('(无)'); else netFail.slice(0, 15).forEach(function (e) { console.log('  ! ' + e); });

  console.log('\n=== 控制台日志（后 15 条）===');
  logs.slice(-15).forEach(function (l) { console.log('  ' + l.slice(0, 200)); });

  try { await browser.send('Target.closeTarget', { targetId: created.targetId }); } catch (e) {}
  child.kill();
  process.exit(0);
})().catch(function (e) {
  console.log('探测失败:', e.message);
  try { child.kill(); } catch (x) {}
  process.exit(1);
});