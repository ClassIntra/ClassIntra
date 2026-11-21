// 100 台设备并发实测（首屏风暴 + 稳态轮询）
//
// 为什么需要它：「100 台同时在线」是本校的真实场景（一个班 40+，两个班同堂更常见），
// 但压测不能只测单接口 —— 设备开机时会同时打 8~14 个接口 + 拉图标/脚本，
// 真正的压力来自「一堆请求抢同一批连接」，而不是某个接口慢。
//
// 用法：
//   node scripts/load-boot-100.mjs [base] [vus]
//   默认 http://127.0.0.1:9001 100 台
//   环境变量：CI_LOAD_USER（默认 251804，开发账号）
//
// 只打读接口，**不碰**会消费数据的端点（device-commands/pending、auth/check-status）。
// 每台设备一个独立 token：限流键取签名尾部，与真实一人一号一致，避免把配额打成一束。
//
// 预期（2026-11-22 实测，18i / 100 台）：开机风暴 1410 请求 4.0s 跑完，
// p50 16ms / p95 34ms / p99 140ms，0 失败 0 限流，服务端 CPU 0%。

import http from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');

const BASE = new URL(process.argv[2] || 'http://127.0.0.1:9001');
const VUS = Number(process.argv[3] || 100);
const USER = process.env.CI_LOAD_USER || '251804';

let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
if (!SECRET) { console.error('未读到 JWT_SECRET（server/.env）'); process.exit(2); }

const tokens = Array.from({ length: VUS }, (_, i) =>
  jwt.sign({ user_id: USER }, SECRET, { expiresIn: 3600 + i }));

const API = [
  '/api/user/settings',
  '/api/system/version',
  '/api/system/app-control',
  '/api/market/installed',
  '/api/assets/announcements',
  '/api/pet/state',
  '/api/countdown/events',
  '/api/calendar/events/for-countdown',
];
const STATIC = [
  '/resources/public/icons/120/Settings.webp',
  '/resources/public/icons/120/Chat.webp',
  '/resources/public/icons/120/Calendar.webp',
  '/resources/public/icons/120/Community.webp',
  '/market-static/pet/frontend/overlay.css?v=load',
  '/market-static/pet/frontend/overlay.js?v=load',
];

const lat = [];
const codes = new Map();
let inflight = 0, peak = 0;

function once(agent, path, token) {
  return new Promise((resolve) => {
    const headers = token ? { Authorization: 'Bearer ' + token } : {};
    const t0 = process.hrtime.bigint();
    inflight++; if (inflight > peak) peak = inflight;
    const done = (code) => {
      lat.push(Number(process.hrtime.bigint() - t0) / 1e6);
      codes.set(code, (codes.get(code) || 0) + 1);
      inflight--;
      resolve();
    };
    const req = http.request({ host: BASE.hostname, port: BASE.port, path, method: 'GET', agent, headers }, (res) => {
      res.on('data', () => {});
      res.on('end', () => done(res.statusCode));
    });
    req.on('error', (e) => done('ERR:' + (e.code || e.message)));
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const agents = Array.from({ length: VUS }, () => new http.Agent({ keepAlive: true, maxSockets: 6 }));

console.log(`目标 ${BASE.href}  VU=${VUS}  接口 ${API.length} 个 + 静态 ${STATIC.length} 个`);

// 预热连接，别把 TCP 握手算进首个请求
await Promise.all(agents.slice(0, 10).map((a, i) => once(a, '/api/health', tokens[i])));

console.log('\n[1/2] 开机风暴：全班同时亮屏（4s 内陆续上线）');
const t0 = Date.now();
await Promise.all(agents.map(async (agent, i) => {
  const jobs = [
    ...API.map((p) => () => once(agent, p, tokens[i])),
    ...STATIC.map((p) => () => once(agent, p, null)),
  ];
  await sleep(Math.floor((i / VUS) * 4000));
  await Promise.all(jobs.map((j) => j()));
}));
console.log(`      完成 ${lat.length} 个请求，用时 ${Date.now() - t0}ms，峰值并发 ${peak}`);

console.log('\n[2/2] 稳态 15s：每台每 2s 一轮轮询');
const before = lat.length;
const endAt = Date.now() + 15000;
await Promise.all(agents.map(async (agent, i) => {
  while (Date.now() < endAt) {
    const p = API[(i + ((Date.now() / 1000) | 0)) % API.length];
    await once(agent, p, tokens[i]);
    await sleep(2000);
  }
}));
const steady = lat.length - before;
console.log(`      ${steady} 个请求 / 15s = ${(steady / 15).toFixed(0)} req/s`);

const sorted = lat.slice().sort((a, b) => a - b);
const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
console.log('\n=== 延迟分布（' + sorted.length + ' 个请求）===');
console.log(`  p50 ${q(0.5).toFixed(0)}ms   p95 ${q(0.95).toFixed(0)}ms   p99 ${q(0.99).toFixed(0)}ms   max ${sorted[sorted.length - 1].toFixed(0)}ms`);
console.log('  状态码:', [...codes.entries()].map(([k, v]) => k + '×' + v).join('  '));
agents.forEach((a) => a.destroy());
