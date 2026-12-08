// 8i 云缓存链路实测探针（在 8i 本机运行）
// 对比三条路：
//   A. 127.0.0.1:18080  云缓存（STCP → 阿里云 ci-hub 内存快照）
//   B. 127.0.0.1:17001  STCP 直达主班 18i（现算一份）
//   C. 127.0.0.1:9001   本班自己的服务（最终学生拿到的速度）
// 用法：node _8i-cloudcache-probe.cjs
const fs = require('fs');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');

const ENV_PATH = 'D:\\NetWork\\ClassIntra\\server\\.env';
const env = {};
fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/).forEach((l) => {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim());
  if (m) env[m[1]] = m[2];
});

function b64u(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function token() {
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({
    user_id: '251800', is_admin: 1, is_class_admin: 1, role: 'admin',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600
  }));
  const sig = b64u(crypto.createHmac('sha256', env.JWT_SECRET).update(head + '.' + body).digest());
  return head + '.' + body + '.' + sig;
}

function get(port, path, headers) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const req = http.request({ host: '127.0.0.1', port, path, method: 'GET', headers: headers || {} }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        const enc = String(res.headers['content-encoding'] || '');
        let txt = raw;
        try { if (enc === 'gzip') txt = zlib.gunzipSync(raw); } catch (e) { /* ignore */ }
        let j = null;
        try { j = JSON.parse(txt.toString('utf8')); } catch (e) { /* ignore */ }
        resolve({
          ms: Date.now() - t0,
          code: res.statusCode,
          wire: raw.length,
          body: txt.length,
          cache: res.headers['x-cache'] || '',
          age: res.headers['x-cache-age'] || '',
          ok: !!(j && j.code === 200),
          n: j && j.data && Array.isArray(j.data.list) ? j.data.list.length : 0,
          stale: j && j.data ? !!j.data.stale : null,
          msg: j && j.message ? String(j.message).slice(0, 80) : '',
          text: txt.toString('utf8').slice(0, 300)
        });
      });
    });
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ms: Date.now() - t0, code: 0, err: e.message }));
    req.end();
  });
}

function line(tag, r) {
  if (r.err) return console.log(tag.padEnd(26), 'ERR', r.err);
  console.log(
    tag.padEnd(26),
    'code=' + r.code,
    'wire=' + String(r.wire).padStart(6) + 'B',
    'ms=' + String(r.ms).padStart(5),
    'cache=' + (r.cache || '-'),
    'age=' + (r.age || '-'),
    'stocks=' + r.n,
    'stale=' + (r.stale === null ? '-' : r.stale)
  );
}

(async () => {
  const tk = token();
  const gz = { Authorization: 'Bearer ' + tk, Accept: 'application/json', 'Accept-Encoding': 'gzip' };

  console.log('== A. 云缓存 127.0.0.1:18080（只读快照，无需鉴权）==');
  for (let i = 0; i < 3; i++) line('cloud #' + (i + 1), await get(18080, '/api/stock/market', { 'Accept-Encoding': 'gzip' }));

  console.log('\n== B. STCP 直达主班 127.0.0.1:17001（现算）==');
  for (let i = 0; i < 3; i++) line('stcp  #' + (i + 1), await get(17001, '/api/stock/market', gz));

  console.log('\n== C. 本班服务 127.0.0.1:9001（学生实际命中）==');
  for (let i = 0; i < 3; i++) line('local #' + (i + 1), await get(9001, '/api/stock/market', gz));

  console.log('\n== 云缓存健康 ==');
  const h = await get(18080, '/health', {});
  console.log(h.err ? 'ERR ' + h.err : 'health ms=' + h.ms + ' code=' + h.code + '\n' + h.text);
})();