// 100 设备并发探针（隔离实例：独立端口 + 临时库，不碰生产 9001/10001/10011）
//
// 验证目标（对应本轮网络/并发优化）：
//   T1 100 个用户同时建立 WS 连接并完成鉴权
//   T2 100 个用户高频心跳（check-status）不触发 429 —— 限流按用户身份而不是 IP
//   T3 100 并发 REST 读（chat/groups、user/settings）零失败，p95 在预算内
//   T4 一条公共聊天消息能广播到全部 100 个在线连接
//   T5 全部结束后连接仍稳定（服务端未因压力断连/崩溃）
//
// 用法：node scripts/probe-concurrency-100.mjs
// 端口可用环境变量覆盖：PROBE_PORT / PROBE_WS_PORT / PROBE_RELAY_PORT
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const SERVER_DIR = join(REPO, 'server');
const requireFromServer = createRequire(join(SERVER_DIR, 'package.json'));
const jwt = requireFromServer('jsonwebtoken');
const WebSocket = requireFromServer('ws');
const Database = requireFromServer('better-sqlite3');

const NODE_BIN = existsSync('C:/Program Files/nodejs/node.exe') ? 'C:/Program Files/nodejs/node.exe' : process.execPath;

// ---------- 工具 ----------
function readEnvValue(key) {
  const text = readFileSync(join(SERVER_DIR, '.env'), 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const m = new RegExp('^\\s*' + key + '\\s*=\\s*(.*)$').exec(line);
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

async function pickPort(preferred) {
  for (const p of [preferred, preferred + 1000, preferred + 2000]) {
    if (await isPortFree(p)) return p;
  }
  throw new Error('no free port near ' + preferred);
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx];
}

const results = [];
function rec(name, ok, detail) {
  results.push({ name, ok });
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? ' — ' + detail : ''));
}

// ---------- 主流程 ----------
const PORT = await pickPort(Number(process.env.PROBE_PORT) || 9099);
const WS_PORT = await pickPort(Number(process.env.PROBE_WS_PORT) || 19001);
const RELAY_PORT = await pickPort(Number(process.env.PROBE_RELAY_PORT) || 19011);
const BASE = 'http://127.0.0.1:' + PORT;
const TMP = mkdtempSync(join(tmpdir(), 'ci-concurrency-'));
const DB_PATH = join(TMP, 'probe.db');
const OUT_LOG = join(TMP, 'server-out.log');
const ERR_LOG = join(TMP, 'server-err.log');
const JWT_SECRET = readEnvValue('JWT_SECRET');
if (!JWT_SECRET) {
  console.error('server/.env 缺少 JWT_SECRET，无法签发探针 token');
  process.exit(1);
}

console.log('隔离实例端口: HTTP=' + PORT + ' WS=' + WS_PORT + ' RELAY=' + RELAY_PORT);
console.log('临时库: ' + DB_PATH);

let child = null;
let db = null;
const wsClients = [];
let exitCode = 0;

function cleanup() {
  for (const c of wsClients) {
    try { c.terminate(); } catch (e) {}
  }
  try { if (db) db.close(); } catch (e) {}
  try { if (child) child.kill(); } catch (e) {}
}

try {
  child = spawn(NODE_BIN, ['src/app.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      PORT: String(PORT),
      WS_PORT: String(WS_PORT),
      RELAY_PORT: String(RELAY_PORT),
      DB_PATH,
      JWT_SECRET,
      JWT_EXPIRES_IN: '7d',
      NODE_ENV: 'production',
      NODE_OPTIONS: '',
      PYTHONPATH: '',
      WEB_PROXY_AUTOSTART: '0',
      TAILSCALE_ENABLED: 'false',
      RELAY_SERVERS: '',
      RELAY_SECRET: '',
      RELAY_SERVER_ID: 'probe-node',
      AUTH_CACHE_TTL_MS: '5000'
    },
    stdio: ['ignore', openSync(OUT_LOG, 'a'), openSync(ERR_LOG, 'a')]
  });

  let exited = false;
  child.on('exit', (code, signal) => { exited = true; if (code && code !== 0) console.error('服务进程退出 code=' + code + ' signal=' + signal); });

  // 等 HTTP 就绪
  let ready = false;
  for (let i = 0; i < 120 && !exited; i++) {
    try {
      const res = await fetch(BASE + '/', { signal: AbortSignal.timeout(1500) });
      if (res.status < 500) { ready = true; break; }
    } catch (e) {}
    await sleep(500);
  }
  if (!ready) {
    console.error('服务未在 60s 内就绪；错误日志末尾：');
    try { console.error(readFileSync(ERR_LOG, 'utf8').split(/\r?\n/).slice(-20).join('\n')); } catch (e) {}
    throw new Error('server not ready');
  }
  console.log('服务已就绪');

  // 等 users 表建好
  for (let i = 0; i < 60; i++) {
    try {
      db = new Database(DB_PATH);
      db.pragma('busy_timeout = 5000');
      const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
      if (row) break;
    } catch (e) {}
    await sleep(500);
  }
  if (!db) throw new Error('无法打开临时库');

  // 插入 100 个探针用户
  const insert = db.prepare(
    'INSERT OR REPLACE INTO users (net_name, real_name, user_id, gender, password_hash, status, is_admin, info_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const users = [];
  const insertAll = db.transaction(() => {
    for (let i = 1; i <= 100; i++) {
      const uid = '909' + String(i).padStart(3, '0');
      const netName = 'probe_' + String(i).padStart(3, '0');
      const realName = 'Probe User ' + String(i).padStart(3, '0');
      insert.run(netName, realName, uid, '', 'x', 'active', 0, '{}');
      const token = jwt.sign({
        user_id: uid,
        net_name: netName,
        real_name: realName,
        gender: '',
        is_admin: 0,
        is_class_admin: false,
        role: 'user',
        officer_permissions: '[]',
        officer_title: ''
      }, JWT_SECRET, { expiresIn: '2h' });
      users.push({ uid, netName, token });
    }
  });
  insertAll();
  rec('T0 临时库就绪并写入 100 个用户', users.length === 100, 'users=' + users.length);

  // ---------- T1: 100 个 WS 连接 ----------
  const connectStart = Date.now();
  const readyFlags = new Array(users.length).fill(false);
  let broadcastHits = 0;
  let senderAck = false;
  let broadcastContent = '';
  let multiHitsA = 0;
  let multiHitsB = 0;

  await Promise.all(users.map((u, idx) => new Promise((resolve, reject) => {
    const ws = new WebSocket('ws://127.0.0.1:' + WS_PORT + '/ws?token=' + encodeURIComponent(u.token));
    wsClients[idx] = ws;
    const timer = setTimeout(() => reject(new Error('ws connect timeout #' + idx)), 20000);
    ws.on('open', () => {
      ws.send(JSON.stringify({ type: 'connect', user_id: u.uid, token: u.token }));
    });
    ws.on('message', (raw) => {
      let data;
      try { data = JSON.parse(raw); } catch (e) { return; }
      if (data.type === 'connected') {
        readyFlags[idx] = true;
        clearTimeout(timer);
        resolve();
      }
      if (data.type === 'new_message' && data.message && String(data.message.content || '').indexOf('probe-broadcast-') === 0) {
        broadcastHits++;
      }
      if (data.type === 'new_message' && data.message && String(data.message.content || '').indexOf('probe-multi-') === 0 && idx === 0) {
        multiHitsA++;
      }
      // 服务端语义：发送方不收 new_message（避免自己消息弹通知），只收 message_sent 回执
      if (data.type === 'message_sent' && idx === 0) senderAck = true;
    });
    ws.on('error', (err) => { clearTimeout(timer); reject(err); });
  })));
  const connectedCount = readyFlags.filter(Boolean).length;
  rec('T1 100 个 WS 连接全部鉴权成功', connectedCount === 100, connectedCount + '/100，耗时 ' + (Date.now() - connectStart) + 'ms');

  // ---------- T2: 高频心跳（同一出口 IP，按用户限流） ----------
  async function getJson(pathname, token, timeoutMs = 5000) {
    const t0 = performance.now();
    try {
      const res = await fetch(BASE + pathname, {
        headers: { Authorization: 'Bearer ' + token },
        signal: AbortSignal.timeout(timeoutMs)
      });
      const text = await res.text();
      let body = null;
      try { body = JSON.parse(text); } catch (e) {}
      return { status: res.status, ms: performance.now() - t0, body };
    } catch (e) {
      return { status: 0, ms: performance.now() - t0, body: null, error: e.name };
    }
  }

  const hbLat = [];
  let hb429 = 0;
  let hbFail = 0;
  for (let round = 0; round < 6; round++) {
    const batch = await Promise.all(users.map((u) => getJson('/api/auth/check-status', u.token)));
    for (const r of batch) {
      hbLat.push(r.ms);
      if (r.status === 429) hb429++;
      else if (r.status !== 200) hbFail++;
    }
    await sleep(120);
  }
  hbLat.sort((a, b) => a - b);
  const hbP95 = pct(hbLat, 0.95);
  rec('T2 600 次心跳零 429（按用户限流）', hb429 === 0 && hbFail === 0,
    '429=' + hb429 + ' fail=' + hbFail + ' p50=' + pct(hbLat, 0.5).toFixed(1) + 'ms p95=' + hbP95.toFixed(1) + 'ms');
  rec('T2b 心跳 p95 < 300ms', hbP95 < 300, 'p95=' + hbP95.toFixed(1) + 'ms');

  // ---------- T3: 并发 REST 读 ----------
  const restLat = [];
  let restFail = 0;
  for (let round = 0; round < 3; round++) {
    const batch = await Promise.all(users.map(async (u) => {
      const a = await getJson('/api/chat/groups', u.token);
      const b = await getJson('/api/user/settings', u.token);
      return [a, b];
    }));
    for (const pair of batch) {
      for (const r of pair) {
        restLat.push(r.ms);
        if (r.status !== 200) restFail++;
      }
    }
  }
  restLat.sort((a, b) => a - b);
  const restP95 = pct(restLat, 0.95);
  rec('T3 600 次并发 REST 读零失败', restFail === 0, 'fail=' + restFail + ' p95=' + restP95.toFixed(1) + 'ms');

  // ---------- T4: 公共消息广播 ----------
  broadcastContent = 'probe-broadcast-' + Date.now();
  wsClients[0].send(JSON.stringify({ type: 'text', content: broadcastContent, msg_type: 'text' }));
  for (let i = 0; i < 40 && (broadcastHits < 99 || !senderAck); i++) await sleep(100);
  rec('T4 公共消息广播：99 个接收方 + 发送方回执', broadcastHits >= 99 && senderAck,
    'delivered=' + broadcastHits + '/99 ack=' + (senderAck ? 'yes' : 'no'));

  // ---------- T7: 同账号多端（第二连接不得踢掉第一连接，且两条都要收到消息） ----------
  const u0 = users[0];
  const second = new WebSocket('ws://127.0.0.1:' + WS_PORT + '/ws?token=' + encodeURIComponent(u0.token));
  wsClients.push(second);
  const secondReady = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 10000);
    second.on('open', () => second.send(JSON.stringify({ type: 'connect', user_id: u0.uid, token: u0.token })));
    second.on('message', (raw) => {
      let data;
      try { data = JSON.parse(raw); } catch (e) { return; }
      if (data.type === 'connected') { clearTimeout(timer); resolve(true); }
      if (data.type === 'new_message' && data.message && String(data.message.content || '').indexOf('probe-multi-') === 0) {
        multiHitsB++;
      }
    });
  });
  await sleep(1500);
  const bothAlive = secondReady && wsClients[0].readyState === WebSocket.OPEN && second.readyState === WebSocket.OPEN;
  rec('T7a 同账号第二连接不踢掉第一连接', bothAlive,
    'second=' + (secondReady ? 'connected' : 'failed') + ' first=' + wsClients[0].readyState + ' second=' + second.readyState);

  const multiContent = 'probe-multi-' + Date.now();
  wsClients[1].send(JSON.stringify({ type: 'text', content: multiContent, msg_type: 'text' }));
  for (let i = 0; i < 40 && (multiHitsA < 1 || multiHitsB < 1); i++) await sleep(100);
  rec('T7b 同账号两条连接都收到同一条消息', multiHitsA >= 1 && multiHitsB >= 1,
    'first=' + multiHitsA + ' second=' + multiHitsB);

  // ---------- T5: 稳定性 ----------
  const stillOpen = wsClients.filter((c) => c.readyState === WebSocket.OPEN).length;
  rec('T5 压力后 100 个连接仍然存活', stillOpen === wsClients.length, 'open=' + stillOpen + '/' + wsClients.length);

  // 服务端进程仍在运行
  rec('T6 服务进程未崩溃退出', !exited, exited ? '已退出' : 'running');

  const failed = results.filter((r) => !r.ok).length;
  console.log('\n===== 结论：' + (results.length - failed) + '/' + results.length + ' 通过 =====');
  if (failed) exitCode = 1;
} catch (err) {
  console.error('探针执行失败:', err && (err.stack || err.message || err));
  exitCode = 1;
} finally {
  cleanup();
  await sleep(800);
  try { rmSync(TMP, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) {}
}
process.exit(exitCode);