// 断云缓存压测：hub 关掉后 8i 必须无感退回组网链路（不能报错、不能空白）
// 每 3 秒打一次本班 /api/stock/market，打印耗时与股票数。
// 观察点：hub 停服期间应仍 code=200 且 stocks=136（只是从 ~20ms 变 ~45ms）。
const fs = require('fs');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');

const env = {};
fs.readFileSync('D:\\NetWork\\ClassIntra\\server\\.env', 'utf8').split(/\r?\n/).forEach((l) => {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim());
  if (m) env[m[1]] = m[2];
});
function b64u(b) { return Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
const body = b64u(JSON.stringify({
  user_id: '251800', is_admin: 1, is_class_admin: 1, role: 'admin',
  iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600
}));
const tk = head + '.' + body + '.' + b64u(crypto.createHmac('sha256', env.JWT_SECRET).update(head + '.' + body).digest());

const ROUNDS = Number(process.argv[2] || 20);
const GAP = Number(process.argv[3] || 3000);

function hit() {
  return new Promise((resolve) => {
    const t0 = Date.now();
    http.get({
      host: '127.0.0.1', port: 9001, path: '/api/stock/market',
      headers: { Authorization: 'Bearer ' + tk, 'Accept-Encoding': 'gzip' }
    }, (res) => {
      const ch = [];
      res.on('data', (c) => ch.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(ch);
        let ok = false, n = 0, msg = '';
        try {
          const enc = String(res.headers['content-encoding'] || '');
          const txt = enc === 'gzip' ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
          const j = JSON.parse(txt);
          ok = j.code === 200; n = (j.data && j.data.list || []).length;
          msg = j.message ? String(j.message).slice(0, 50) : '';
        } catch (e) { msg = 'parse:' + e.message; }
        resolve({ ms: Date.now() - t0, code: res.statusCode, wire: raw.length, ok, n, msg });
      });
    }).on('error', (e) => resolve({ ms: Date.now() - t0, code: 0, err: e.message }));
  });
}

(async () => {
  const t = new Date().toISOString().substr(11, 8);
  console.log('start ' + t + '  rounds=' + ROUNDS + ' gap=' + GAP + 'ms');
  let okN = 0, failN = 0, sum = 0;
  for (let i = 1; i <= ROUNDS; i++) {
    const r = await hit();
    if (r.ok) { okN++; sum += r.ms; } else { failN++; }
    console.log(new Date().toISOString().substr(11, 8),
      '#' + String(i).padStart(2),
      'ms=' + String(r.ms).padStart(4),
      'code=' + r.code,
      'ok=' + (r.ok ? 'Y' : 'N'),
      'stocks=' + r.n,
      r.err ? 'ERR ' + r.err : (r.msg ? 'msg=' + r.msg : ''));
    if (i < ROUNDS) await new Promise((s) => setTimeout(s, GAP));
  }
  console.log('--- ok=' + okN + ' fail=' + failN + ' avg_ms=' + (okN ? Math.round(sum / okN) : 0) + ' ---');
})();