/**
 * 给 Syncthing 的某个共享文件夹追加 ignore 规则（幂等）。
 * 用法: node scripts/ci-syncthing-ignore.cjs <apiKey> <folderId> <host:port> [pattern ...]
 *
 * 背景（2026-12-01）：.stignore 是「每台机器本地配置」，Syncthing 不会把它同步到对端。
 * 所以 18i 加了 logs/ 排除，8i 仍然会把 logs 同步回来，两端账本互相覆盖。
 * 必须两端各自调用本脚本设置。
 */
const http = require('http');

const apiKey = process.argv[2];
const folder = process.argv[3];
const hostPort = process.argv[4] || '127.0.0.1:8384';
const patterns = process.argv.slice(5);

if (!apiKey || !folder || patterns.length === 0) {
  console.error('用法: node ci-syncthing-ignore.cjs <apiKey> <folderId> [host:port] <pattern...>');
  process.exit(2);
}

const [host, portStr] = hostPort.split(':');
const port = Number(portStr) || 8384;

function req(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host, port, path, method,
      headers: Object.assign(
        { 'X-API-Key': apiKey },
        data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}
      )
    }, resp => {
      let s = '';
      resp.on('data', d => (s += d));
      resp.on('end', () => resolve({ code: resp.statusCode, body: s }));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  const g = await req('GET', '/rest/db/ignores?folder=' + encodeURIComponent(folder));
  if (g.code !== 200) {
    console.error('读取失败 HTTP ' + g.code + ': ' + g.body.slice(0, 200));
    process.exit(1);
  }
  const j = JSON.parse(g.body);
  const ig = j.ignore || [];
  const missing = patterns.filter(p => ig.indexOf(p) === -1);
  if (missing.length === 0) {
    console.log('IGNORE_ALREADY_SET 条数=' + ig.length);
    return;
  }
  const out = ig.concat(missing);
  const p = await req('POST', '/rest/db/ignores?folder=' + encodeURIComponent(folder), { ignore: out });
  if (p.code !== 200) {
    console.error('写入失败 HTTP ' + p.code + ': ' + p.body.slice(0, 200));
    process.exit(1);
  }
  const v = await req('GET', '/rest/db/ignores?folder=' + encodeURIComponent(folder));
  const vj = JSON.parse(v.body);
  const ok = missing.every(x => vj.ignore.indexOf(x) !== -1);
  console.log('IGNORE_ADDED ' + missing.join(',') + ' 验证=' + ok + ' 总条数=' + vj.ignore.length);
  process.exit(ok ? 0 : 1);
})().catch(e => {
  console.error('ERROR: ' + e.message);
  process.exit(1);
});
