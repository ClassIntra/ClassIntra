// 跨机轮换 RELAY_SECRET（本机 18i + 8i），只输出状态，不打印密钥
// ============================================================
// 同步范围：
//   1. 本机 server/.env            RELAY_SECRET
//   2. 8i    server/.env           RELAY_SECRET
//   3. 两端 pm2 classintra-server  startOrReload --update-env
//
// 前提：scripts/sync-env.host.local 写有 user@host（一行），SSH 免密可用；
//       8i 的 PM2 在 C:\Users\iflytek\AppData\Roaming\npm\pm2.cmd。
// Cluss 当前未在 8i 运行；若以后启用，需同步其 server/.env 的 CI_BRIDGE_SECRET。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

var ROOT = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
var LOCAL_ENV = path.join(ROOT, 'server/.env');
var HOST = (function() {
  try { return fs.readFileSync(path.join(ROOT, 'scripts/sync-env.host.local'), 'utf8').trim(); }
  catch (e) { return process.env.CI_8I_HOST || ''; }
})();
var REMOTE_ROOT = 'D:/NetWork/ClassIntra';
var REMOTE_PM2 = 'C:\\Users\\iflytek\\AppData\\Roaming\\npm\\pm2.cmd';
var SSH_ARGS = ['-o', 'StrictHostKeyChecking=no', '-o', 'ConnectTimeout=20'];

if (!HOST || HOST.indexOf('example-host') !== -1) {
  console.error('未配置 8i SSH 目标（scripts/sync-env.host.local）');
  process.exit(1);
}

function sh(cmd, args, opts) {
  return execFileSync(cmd, args, Object.assign({
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120000
  }, opts || {}));
}
function ssh(remote) { return sh('ssh', SSH_ARGS.concat([HOST, remote])); }
function scp(local, remote) { return sh('scp', SSH_ARGS.concat([local, HOST + ':' + remote])); }

function replaceEnv(text, key, value) {
  var re = new RegExp('^' + key + '=.*$', 'm');
  if (re.test(text)) return text.replace(re, key + '=' + value);
  return text.replace(/\r?\n?$/, '\n' + key + '=' + value + '\n');
}

function probe(url) {
  try {
    var res = JSON.parse(sh('curl', ['-s', '--max-time', '8', url + '/api/system/health']));
    return res && res.data && res.data.status === 'healthy';
  } catch (e) { return false; }
}

var next = randomBytes(32).toString('base64url');
var ts = Date.now();

console.log('[1/6] 备份并写入本机 .env ...');
var localText = fs.readFileSync(LOCAL_ENV, 'utf8');
fs.copyFileSync(LOCAL_ENV, LOCAL_ENV + '.bak-relay-' + ts);
fs.writeFileSync(LOCAL_ENV, replaceEnv(localText, 'RELAY_SECRET', next));

console.log('[2/6] 上传替换脚本与目标值到 8i ...');
var tmpDir = path.join(os.tmpdir(), 'ci-relay-' + ts);
fs.mkdirSync(tmpDir, { recursive: true });
var updater = path.join(tmpDir, 'updater.cjs');
var valueFile = path.join(tmpDir, 'value.txt');
fs.writeFileSync(valueFile, next, 'utf8');
fs.writeFileSync(updater, [
  "const fs=require('fs');",
  "const [envPath,valuePath]=process.argv.slice(2);",
  "const v=fs.readFileSync(valuePath,'utf8').trim();",
  "let t=fs.readFileSync(envPath,'utf8');",
  "fs.copyFileSync(envPath,envPath+'.bak-relay-'+Date.now());",
  "const re=/^RELAY_SECRET=.*$/m;",
  "t=re.test(t)?t.replace(re,'RELAY_SECRET='+v):t.replace(/\\r?\\n?$/,'\\nRELAY_SECRET='+v+'\\n');",
  "fs.writeFileSync(envPath,t);",
  "console.log('remote env updated');"
].join('\n'));
scp(updater, 'C:/Windows/Temp/_ci-relay-updater.cjs');
scp(valueFile, 'C:/Windows/Temp/_ci-relay-value.txt');

console.log('[3/6] 在 8i 写入新密钥 ...');
ssh('"C:\\Program Files\\nodejs\\node.exe" C:/Windows/Temp/_ci-relay-updater.cjs ' +
    REMOTE_ROOT + '/server/.env C:/Windows/Temp/_ci-relay-value.txt');

console.log('[4/6] 两端 reload（--update-env）...');
// Windows 下 pm2 是 .cmd，execFileSync 直接 spawn 会 ENOENT；必须走 shell。
sh('cmd', ['/c', 'pm2 startOrReload ecosystem.config.js --only classintra-server --update-env'], { cwd: ROOT, shell: true });
ssh('cd /d ' + REMOTE_ROOT + ' && "' + REMOTE_PM2 + '" startOrReload ecosystem.config.js --only classintra-server --update-env');

console.log('[5/6] 健康检查 ...');
var localOk = probe('http://127.0.0.1:9001');
var remoteOk = false;
try {
  var r = ssh('curl -s --max-time 8 http://127.0.0.1:9001/api/system/health');
  remoteOk = JSON.parse(r).data.status === 'healthy';
} catch (e) {}

console.log('[6/6] 结果：本机=' + (localOk ? 'OK' : 'FAIL') + ' 8i=' + (remoteOk ? 'OK' : 'FAIL'));
if (!localOk || !remoteOk) {
  console.error('⚠ 健康检查未全通过。两端 .env 已写入新值，原文件有 .bak-relay-* 备份。');
  console.error('   若跨班功能异常，检查 RELAY_SERVERS / 对端密钥是否一致，再回滚备份并 reload。');
  process.exitCode = 1;
} else {
  console.log('✅ 轮换完成。新密钥未打印，仅存于两端 .env；临时文件已清理。');
}
try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
