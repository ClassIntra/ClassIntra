// RELAY_SECRET 轮换助手（内网多机部署）
// ============================================================
// 生成 32 字节随机密钥，备份 server/.env 后替换 RELAY_SECRET。
// ⚠️ 脚本只改本机 .env，不会同步另一台服务器与 Cluss——必须人工同步后
//    再重启服务，否则跨班登录/支付/中继会全部失败。
//
// 用法：
//   node scripts/rotate-relay-secret.mjs --dry-run   # 只生成新值，不写入
//   node scripts/rotate-relay-secret.mjs             # 写入本机 .env
//
// 同步清单（写完后逐项执行）：
//   1. 把新值写到另一台服务器的 server/.env 的 RELAY_SECRET
//   2. 把新值写到 Cluss 侧的 RELAY_SECRET（如有）
//   3. 两台机器都执行 pm2 startOrReload ecosystem.config.js --only classintra-server --update-env
//   4. 跨班登录 + 跨班支付 + 中继状态冒烟

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

var ROOT = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
var ENV = path.join(ROOT, 'server/.env');
var DRY = process.argv.indexOf('--dry-run') !== -1;

var next = randomBytes(32).toString('base64url');
console.log('新 RELAY_SECRET（仅显示一次，请立即记录并同步）：');
console.log(next);

if (DRY) {
  console.log('\n--dry-run：未写入任何文件。');
  process.exit(0);
}

if (!fs.existsSync(ENV)) {
  console.error('未找到 server/.env');
  process.exit(1);
}

var backup = ENV + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-');
fs.copyFileSync(ENV, backup);
var text = fs.readFileSync(ENV, 'utf8');
var re = /^RELAY_SECRET=.*$/m;
if (re.test(text)) {
  text = text.replace(re, 'RELAY_SECRET=' + next);
} else {
  text = text.replace(/\r?\n?$/, '\nRELAY_SECRET=' + next + '\n');
}
fs.writeFileSync(ENV, text, 'utf8');
console.log('\n已写入 ' + path.relative(ROOT, ENV));
console.log('原文件备份：' + path.relative(ROOT, backup));
console.log('⚠ 尚未同步另一台服务器与 Cluss。同步并重启后再验证跨班功能。');
