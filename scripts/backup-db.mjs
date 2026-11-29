// 生产数据库一致快照备份
// ============================================================
// 本库启用 WAL（server/src/utils/db.js），直接复制 .db 会漏掉尚未 checkpoint
// 的提交，得到不一致快照。这里用 SQLite VACUUM INTO 生成原子一致副本。
//
// 用法：
//   node scripts/backup-db.mjs                 # 只备 DB
//   node scripts/backup-db.mjs --with-config   # 连同 .env / keys / version.json
//
// 保留策略：最近 7 份自动清理；每月 1 号那份永久保留。
// 退出码：0 成功，1 失败（可用于计划任务/监控判断）。

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

var ROOT = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
// better-sqlite3 装在 server/ 下，从 server/package.json 起解析而非脚本自身目录
var require = createRequire(path.join(ROOT, 'server/package.json'));
var Database = require('better-sqlite3');
var DB_PATH = process.env.DB_PATH || path.join(ROOT, 'server/database/classintra.db');
var BACKUP_DIR = process.env.BACKUP_DIR || path.join(ROOT, 'backup');
var WITH_CONFIG = process.argv.indexOf('--with-config') !== -1;
var KEEP_DAILY = 7;

function stamp() {
  var d = new Date();
  function p(n) { return String(n).padStart(2, '0'); }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes());
}

function main() {
  if (!fs.existsSync(DB_PATH)) throw new Error('数据库不存在: ' + DB_PATH);
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  var name = 'classintra_' + stamp() + '.db';
  var dst = path.join(BACKUP_DIR, name);

  var src = new Database(DB_PATH, { readonly: true });
  try {
    // VACUUM INTO 不受 WAL 影响，目标为一致快照
    src.exec("VACUUM INTO '" + dst.replace(/\\/g, '/').replace(/'/g, "''") + "'");
  } finally {
    src.close();
  }

  // 校验快照可读且结构完整
  var check = new Database(dst, { readonly: true });
  var result;
  try {
    result = check.prepare('PRAGMA integrity_check').get();
  } finally {
    check.close();
  }
  if (!result || result.integrity_check !== 'ok') throw new Error('备份校验失败: ' + JSON.stringify(result));

  var copied = [dst];
  if (WITH_CONFIG) {
    var extras = [
      ['server/.env', 'env_' + stamp()],
      ['server/version.json', 'version_' + stamp() + '.json']
    ];
    var keyDir = path.join(ROOT, 'server/keys');
    if (fs.existsSync(keyDir)) {
      extras.push(['server/keys', 'keys_' + stamp()]);
    }
    for (var pair of extras) {
      var from = path.join(ROOT, pair[0]);
      if (!fs.existsSync(from)) continue;
      var to = path.join(BACKUP_DIR, pair[1]);
      fs.cpSync(from, to, { recursive: true });
      copied.push(to);
    }
  }

  // 清理：保留最近 KEEP_DAILY 份，但每月 1 号那份留着
  var all = fs.readdirSync(BACKUP_DIR)
    .filter(function(f) { return /^classintra_\d{4}-\d{2}-\d{2}_\d{4}\.db$/.test(f); })
    .sort();
  var keep = {};
  for (var i = 0; i < all.length; i++) {
    var day = all[i].slice(11, 21); // YYYY-MM-DD
    var monthDay = day.slice(8, 10);
    if (monthDay === '01') continue;
    keep[day] = all[i]; // 同一天保留最后一份
  }
  var days = Object.keys(keep).sort();
  while (days.length > KEEP_DAILY) {
    var old = keep[days.shift()];
    try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch (e) {}
  }

  console.log(JSON.stringify({
    ok: true,
    backup: path.relative(ROOT, dst),
    bytes: fs.statSync(dst).size,
    integrity: 'ok',
    alsoCopied: copied.slice(1).map(function(p) { return path.relative(ROOT, p); })
  }));
}

try {
  main();
} catch (e) {
  console.error('[backup] 失败: ' + (e && e.message || e));
  process.exit(1);
}
