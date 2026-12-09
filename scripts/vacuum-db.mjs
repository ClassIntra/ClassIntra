#!/usr/bin/env node
/**
 * 一次性 VACUUM（停服窗口脚本）
 *
 * 用法：
 *   node scripts/vacuum-db.mjs            真正执行：停服 → 备份 → VACUUM → 校验 → 重启 → 探活
 *   node scripts/vacuum-db.mjs --dry-run  只做检查（不 停服、不 VACUUM）
 *
 * 为什么两个 pm2 应用都要停：
 *   classintra-server(9001) 与 classintra-https(9443) 是两个完整 express 实例，
 *   共用同一个 SQLite 文件；只停一个，另一个仍在写，VACUUM 会拿不到排他锁。
 *
 * 日志写到 logs/vacuum-<时间戳>.log，失败也会把服务拉起来。
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dbPath = path.join(root, 'server', 'database', 'classintra.db');
const backupDir = path.join(root, 'backup');
const APPS = ['classintra-server', 'classintra-https'];
const PORTS = [9001, 9443];
const dryRun = process.argv.includes('--dry-run');

// better-sqlite3 装在 server/ 下，从 scripts/ 解析不到，必须指定锚点
const require = createRequire(path.join(root, 'server', 'package.json'));
const Database = require('better-sqlite3');

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const logPath = path.join(root, 'logs', 'vacuum-' + stamp + '.log');
fs.mkdirSync(path.dirname(logPath), { recursive: true });

function log(msg) {
  const line = '[' + new Date().toISOString() + '] ' + msg;
  console.log(line);
  fs.appendFileSync(logPath, line + '\r\n');
}

function mb(bytes) { return (bytes / 1048576).toFixed(1) + ' MB'; }

function pm2Bin() {
  const npmDir = path.join(process.env.APPDATA || 'C:\\Users\\iflytek\\AppData\\Roaming', 'npm');
  const bin = path.join(npmDir, 'pm2.cmd');
  if (!fs.existsSync(bin)) throw new Error('找不到 pm2: ' + bin);
  return bin;
}

function pm2(args) {
  return execFileSync('cmd.exe', ['/c', pm2Bin(), ...args], { encoding: 'utf8', timeout: 180000 });
}

function portOpen(port) {
  return new Promise(function (resolve) {
    const s = net.createConnection({ host: '127.0.0.1', port: port });
    let settled = false;
    function done(v) { if (!settled) { settled = true; s.destroy(); resolve(v); } }
    s.setTimeout(800);
    s.once('connect', function () { done(true); });
    s.once('timeout', function () { done(false); });
    s.once('error', function () { done(false); });
  });
}

async function waitPorts(expectOpen, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    let ok = true;
    for (const p of PORTS) {
      const open = await portOpen(p);
      if (open !== expectOpen) { ok = false; break; }
    }
    if (ok) return true;
    await new Promise(function (r) { setTimeout(r, 700); });
  }
  return false;
}

async function httpOk(port) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(function () { ctl.abort(); }, 5000);
    const r = await fetch('http://127.0.0.1:' + port + '/', { signal: ctl.signal });
    clearTimeout(t);
    return r.status === 200;
  } catch (e) {
    return false;
  }
}

function stats() {
  const size = fs.statSync(dbPath).size;
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  const pages = db.pragma('page_count', { simple: true });
  const free = db.pragma('freelist_count', { simple: true });
  db.close();
  return { size: size, pages: pages, free: free, freeMB: (free * 4096) / 1048576 };
}

async function main() {
  log('=== VACUUM 开始' + (dryRun ? '（dry-run）' : '') + ' ===');
  if (!fs.existsSync(dbPath)) throw new Error('库文件不存在: ' + dbPath);

  const before = stats();
  log('VACUUM 前: 文件 ' + mb(before.size) + '，页 ' + before.pages + '，空闲页 ' + before.free + '（约 ' + before.freeMB.toFixed(1) + ' MB）');

  const need = before.size * 1.6;
  const freeDisk = (function () {
    try {
      const s = fs.statfsSync(path.parse(dbPath).root);
      return s.bavail * s.bsize;
    } catch (e) { return Infinity; }
  })();
  log('磁盘可用 ' + mb(freeDisk) + '，VACUUM 至少需要约 ' + mb(need));
  if (freeDisk < need) throw new Error('磁盘空间不足，放弃 VACUUM');

  if (dryRun) {
    log('dry-run：跳过停服/备份/VACUUM/重启');
    log('=== dry-run 结束 ===');
    return;
  }

  let stopped = false;
  try {
    log('停止 ' + APPS.join(' + ') + ' …');
    pm2(['stop', ...APPS]);
    stopped = true;

    if (!(await waitPorts(false, 40000))) {
      throw new Error('端口 ' + PORTS.join('/') + ' 在 40s 内没有释放');
    }
    log('端口已释放: ' + PORTS.join('/'));

    // 一致性备份（better-sqlite3 的 backup 会处理 WAL）
    fs.mkdirSync(backupDir, { recursive: true });
    const bak = path.join(backupDir, 'classintra.db.pre-vacuum-' + stamp);
    log('一致性备份 → ' + bak);
    const src = new Database(dbPath, { readonly: true, fileMustExist: true });
    await src.backup(bak);
    src.close();
    log('备份完成 ' + mb(fs.statSync(bak).size));

    log('执行 VACUUM …');
    const t0 = Date.now();
    const w = new Database(dbPath);
    w.pragma('journal_mode = WAL');
    w.exec('VACUUM');
    w.pragma('wal_checkpoint(TRUNCATE)');
    const ic = w.pragma('integrity_check', { simple: true });
    w.close();
    log('VACUUM 耗时 ' + ((Date.now() - t0) / 1000).toFixed(1) + 's，integrity_check=' + ic);
    if (ic !== 'ok') throw new Error('integrity_check 不是 ok: ' + ic);

    const after = stats();
    log('VACUUM 后: 文件 ' + mb(after.size) + '，页 ' + after.pages + '，空闲页 ' + after.free);
    log('回收 ' + mb(before.size - after.size));
  } finally {
    if (stopped) {
      log('启动 ' + APPS.join(' + ') + ' …');
      try { pm2(['start', ...APPS]); } catch (e) { log('pm2 start 失败: ' + e.message); }
      const up = await waitPorts(true, 60000);
      log(up ? '端口已恢复监听' : '警告：60s 内端口未恢复监听');
      const h1 = await httpOk(9001);
      const h2 = await httpOk(9443);
      log('探活 9001=' + (h1 ? 'OK' : 'FAIL') + ' 9443=' + (h2 ? 'OK' : 'FAIL'));
    }
  }
  log('=== VACUUM 结束，日志 ' + logPath + ' ===');
}

main().then(function () {
  process.exit(0);
}).catch(function (e) {
  log('失败: ' + (e && e.stack || e));
  process.exit(1);
});
