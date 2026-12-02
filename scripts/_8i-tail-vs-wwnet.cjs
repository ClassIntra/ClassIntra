// 在 8i 上执行：对比「行情走 Tailscale」与「走专线」的真实延迟/成功率。
// 各跑 N 次，输出成功率、延迟分布，用数据决定是否值得切。
require('dotenv').config({ path: 'D:/NetWork/ClassIntra/server/.env' });
require('D:/NetWork/ClassIntra/server/src/config');
const mesh = require('D:/NetWork/ClassIntra/server/src/services/xy-mesh');
const Database = require('better-sqlite3');
const db = new Database('D:/NetWork/ClassIntra/server/database/classintra.db', { readonly: true });
const u = db.prepare("SELECT user_id FROM users WHERE length(user_id)=6 AND substr(user_id,3,2)='08' AND password_hash != '' LIMIT 1").get();

const TAIL = String(process.env.PEER_MEDIA_BASES || '').split(',')[0].trim().replace(/\/+$/, '');
const WWNET = 'http://172.21.180.10:9001';
const N = 8;

function call(base, command, payload) {
  const t = Date.now();
  return mesh.sendCommand({ base: base, class: '18' }, command, payload).then(function (d) {
    return { ok: true, ms: Date.now() - t, bytes: Buffer.byteLength(JSON.stringify(d), 'utf8') };
  }).catch(function (e) {
    return { ok: false, ms: Date.now() - t, err: e.message.slice(0, 60) };
  });
}

function stats(label, arr) {
  const ok = arr.filter(function (x) { return x.ok; });
  const ms = ok.map(function (x) { return x.ms; }).sort(function (a, b) { return a - b; });
  const p = function (q) { return ms.length ? ms[Math.min(ms.length - 1, Math.floor(ms.length * q))] : '-'; };
  console.log('\n=== ' + label + ' ===');
  console.log('  成功率 ' + ok.length + '/' + arr.length +
    '  min ' + p(0) + 'ms  median ' + p(0.5) + 'ms  p90 ' + p(0.9) + 'ms  max ' + p(0.999) + 'ms');
  arr.forEach(function (x, i) {
    console.log('   #' + (i + 1) + ' ' + (x.ok ? 'OK ' + x.ms + 'ms ' + Math.round(x.bytes / 1024) + 'KB' : 'FAIL ' + x.ms + 'ms ' + x.err));
  });
}

(async function () {
  console.log('Tailscale 地址: ' + TAIL);
  console.log('专线地址:     ' + WWNET);
  console.log('测试账号:     ' + u.user_id + '  每通道 ' + N + ' 次');

  // /market 是大头：136KB
  const stockPayload = function () {
    return { method: 'GET', path: '/market', user_id: u.user_id, body: null };
  };
  const tailMarket = [];
  const wwMarket = [];
  for (let i = 0; i < N; i++) {
    tailMarket.push(await call(TAIL, 'stock_proxy', stockPayload()));
    wwMarket.push(await call(WWNET, 'stock_proxy', stockPayload()));
  }
  stats('stock_proxy /market 走 Tailscale', tailMarket);
  stats('stock_proxy /market 走专线', wwMarket);

  // crypto overview 10.9KB
  const xcPayload = function () {
    return { method: 'overview', user_id: u.user_id, net_name: '', args: [] };
  };
  const tailXc = [];
  const wwXc = [];
  for (let i = 0; i < N; i++) {
    tailXc.push(await call(TAIL, 'exchange_call', xcPayload()));
    wwXc.push(await call(WWNET, 'exchange_call', xcPayload()));
  }
  stats('exchange_call overview 走 Tailscale', tailXc);
  stats('exchange_call overview 走专线', wwXc);

  process.exit(0);
})();
