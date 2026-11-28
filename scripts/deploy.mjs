// 一键更新 / 回滚（内网单机部署）
// ============================================================
// 更新流程：记录当前 commit → VACUUM 一致备份 → 构建 → PM2 reload(--update-env) → 健康探针。
// 失败时脚本**不会自动改 git**，只打印回滚命令，由运维显式执行（避免误伤工作区）。
//
// 用法：
//   node scripts/deploy.mjs                      # 正常更新
//   node scripts/deploy.mjs --rollback <commit>  # 回滚到指定 commit（需显式确认）
//
// 注意：pm2 restart 不重读 ecosystem 的 env，必须用 startOrReload --update-env。

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

var require = createRequire(import.meta.url);
var ROOT = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
var LOG_DIR = path.join(ROOT, 'logs');
var STATE_FILE = path.join(LOG_DIR, 'deploy-state.json');

function run(cmd, opts) {
  console.log('[deploy] $ ' + cmd);
  return execSync(cmd, Object.assign({
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15 * 60 * 1000
  }, opts || {}));
}

function git(args) {
  return run('git ' + args).trim();
}

function state() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { return {}; }
}

function saveState(obj) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(Object.assign(state(), obj), null, 2), 'utf8');
}

function backup() {
  console.log('[deploy] VACUUM 一致备份...');
  run('node scripts/backup-db.mjs --with-config', { stdio: 'inherit' });
}

function rebuild() {
  console.log('[deploy] 构建前端...');
  run('pnpm build', { stdio: 'inherit' });
}

function reload() {
  console.log('[deploy] PM2 reload（--update-env）...');
  for (var name of ['classintra-server', 'classintra-https']) {
    run('pm2 startOrReload ecosystem.config.js --only ' + name + ' --update-env', { stdio: 'inherit' });
  }
  run('pm2 save', { stdio: 'inherit' });
}

function probe() {
  console.log('[deploy] 健康探针...');
  try {
    run('node scripts/health-probe.mjs', { stdio: 'inherit' });
    return true;
  } catch (e) {
    return false;
  }
}

function deploy() {
  var before = git('rev-parse HEAD');
  var beforeShort = before.slice(0, 8);
  saveState({ previousCommit: before, previousShort: beforeShort, startedAt: new Date().toISOString() });

  backup();
  rebuild();
  reload();

  if (!probe()) {
    console.error('\n[deploy] ❌ 健康检查失败。数据库已备份，代码仍在新版本。');
    console.error('[deploy] 回滚命令（请确认后执行）：');
    console.error('  git checkout ' + beforeShort + ' && node scripts/deploy.mjs --rollback ' + beforeShort);
    process.exitCode = 1;
    return;
  }
  saveState({ lastSuccessCommit: before, lastSuccessAt: new Date().toISOString() });
  console.log('\n[deploy] ✅ 更新完成，健康探针通过。');
}

function rollback(target) {
  if (!/^[0-9a-f]{7,40}$/.test(target)) {
    console.error('[rollback] 需要合法的 commit hash');
    process.exit(1);
  }
  backup();
  console.log('[rollback] 切到 ' + target + ' ...');
  run('git checkout ' + target, { stdio: 'inherit' });
  rebuild();
  reload();
  if (!probe()) {
    console.error('[rollback] ❌ 回滚后健康探针仍失败，请查看 logs/health-probe.log');
    process.exitCode = 1;
    return;
  }
  saveState({ rolledBackTo: target, rolledBackAt: new Date().toISOString() });
  console.log('[rollback] ✅ 已回滚并通过健康检查。');
}

var args = process.argv.slice(2);
if (args[0] === '--rollback') rollback(args[1] || '');
else deploy();
