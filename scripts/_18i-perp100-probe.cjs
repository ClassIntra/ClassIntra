// 真实浏览器验证 100× 合约开仓：前端是否已解除误拦 + 后端能否成交
// 用法：node scripts/_18i-perp100-probe.cjs [userId]
var http = require('http');
var { spawn } = require('child_process');
var path = require('path');
var fs = require('fs');

var REPO = 'D:/NetWork/Integration/ClassIntra';
var SERVER = path.join(REPO, 'server');
var CHROME = path.join(process.env.LOCALAPPDATA,
  'ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe');
var PORT = 9557;
var userId = process.argv[2] || '251819';

process.chdir(SERVER);
require(path.join(SERVER, 'node_modules/dotenv')).config({ path: './.env' });
var jwt = require(path.join(SERVER, 'src/utils/jwt'));
var db = require(path.join(SERVER, 'node_modules/better-sqlite3'))(
  path.join(SERVER, 'database/classintra.db'), { readonly: true });
var u = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
if (!u) { console.log('用户不存在'); process.exit(1); }
var token = jwt.generateToken({
  user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
  is_admin: u.is_admin, is_class_admin: false, role: 'user',
  officer_permissions: '[]', officer_title: '', gender: u.gender
});

var tmp = path.join(REPO, '.workbuddy/tmp/perp100');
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
      res.on('end', function () { try { resolve(JSON.parse(Buffer.concat(b).toString())); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}
var idc = 0;
function makeClient(wsUrl) {
  return new Promise(function (resolve, reject) {
    var ws = new WebSocket(wsUrl), pending = new Map(), listeners = [];
    ws.onopen = function () { resolve({ send: send, listeners: listeners }); };
    ws.onerror = function () { reject(new Error('ws error')); };
    ws.onmessage = function (ev) {
      var m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { var p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
      else if (m.method) listeners.forEach(function (fn) { fn(m); });
    };
    function send(method, params) {
      var id = ++idc;
      return new Promise(function (res, rej) { pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id: id, method: method, params: params || {} })); });
    }
  });
}

async function evaluate(page, expression) {
  var r = await page.send('Runtime.evaluate', { expression: expression, returnByValue: true, awaitPromise: true });
  return r.result && r.result.value;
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
  await page.send('Runtime.enable'); await page.send('Page.enable'); await page.send('Network.enable');

  await page.send('Page.navigate', { url: 'http://127.0.0.1:9001/login' });
  await sleep(2500);
  await evaluate(page,
    'localStorage.setItem("token",' + JSON.stringify(token) + ');' +
    'localStorage.setItem("user",' + JSON.stringify(JSON.stringify({
      user_id: u.user_id, net_name: u.net_name, real_name: u.real_name,
      is_admin: u.is_admin, is_class_admin: false, role: 'user', status: 'active'
    })) + ');""');

  await page.send('Page.navigate', { url: 'http://127.0.0.1:9001/stock' });
  await sleep(7000);

  // 1. 读后端下发的 limits
  var limits = await evaluate(page,
    '(function(){var c=JSON.parse(localStorage.getItem("__probe_limits")||"null");return c;})()');
  var lim = await evaluate(page,
    '(function(){var x=window.__XC_LIMITS__;return x?JSON.stringify(x):"NO_GLOBAL";})()');
  console.log('前端全局 limits:', String(lim).slice(0, 300));

  // 2. 直接通过 HTTP 验证后端：100× / 保证金 500 应当合法（不再报「最多押 300」）
  var r = await evaluate(page,
    '(async function(){' +
    'var t=localStorage.getItem("token");' +
    'var f=async function(p,b){var r=await fetch(p,{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+t},body:JSON.stringify(b||{})});return [r.status,await r.text()];};' +
    'var ov=await (await fetch("/api/stock/crypto/overview",{headers:{"Authorization":"Bearer "+t}})).json();' +
    'var L=ov.data.limits;' +
    'var resp=await f("/api/stock/crypto/perp/open",{code:"XYC",side:"long",margin:500,leverage:100});' +
    'return JSON.stringify({limits:L,status:resp[0],body:resp[1].slice(0,300)});' +
    '})()');
  console.log('\n=== 100× 保证金 500 学元 实测 ===');
  console.log(String(r).slice(0, 1000));

  await browser.send('Target.closeTarget', { targetId: created.targetId });
  child.kill(); process.exit(0);
})().catch(function (e) { console.log('探测失败:', e.message); try { child.kill(); } catch (x) {} process.exit(1); });
