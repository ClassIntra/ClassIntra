// 生产健康探针（内网无人值守时用）
// ============================================================
// 定时拉取 /api/system/health 与 PM2 状态，异常写日志并可选推送 webhook。
// 配合 Windows 计划任务 / Linux crontab 使用；退出码 0=正常 1=异常。
//
// 用法：
//   node scripts/health-probe.mjs
//   OPS_WEBHOOK_URL=https://... node scripts/health-probe.mjs   # 可选告警
//
// 说明：内网通常没有企业微信/邮件网关，webhook 留空时只写本地日志，
//       由运维巡检时读取 logs/health-probe.log 即可。

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';

var require = createRequire(import.meta.url);
var ROOT = path.resolve(import.meta.dirname || path.dirname(new URL(import.meta.url).pathname), '..');
var BASE = process.env.PROBE_BASE_URL || 'http://127.0.0.1:' + (process.env.PORT || '9001');
var WEBHOOK = process.env.OPS_WEBHOOK_URL || '';
var LOG = path.join(ROOT, 'logs/health-probe.log');
var WATCH = ['classintra-server', 'classintra-https'];

function diskUsage() {
  try {
    var statfs = fs.statfsSync(ROOT);
    return Math.round((1 - statfs.bavail / statfs.blocks) * 100);
  } catch (e) {
    return null;
  }
}

function pm2State() {
  try {
    var pm2 = process.platform === 'win32' ? 'pm2.cmd' : 'pm2';
    // Windows 下 pm2 是 .cmd，整条命令走 shell 执行（不要把参数数组与 shell 混用）
    var raw = execSync(pm2 + ' jlist', { encoding: 'utf8', timeout: 10000, shell: true });
    var list = JSON.parse(raw);
    var out = {};
    for (var item of list) {
      if (WATCH.indexOf(item.name) === -1) continue;
      out[item.name] = {
        status: item.pm2_env && item.pm2_env.status,
        restarts: item.pm2_env && item.pm2_env.restart_time
      };
    }
    return out;
  } catch (e) {
    return { error: String(e && e.message || e) };
  }
}

function record(payload) {
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, JSON.stringify(payload) + '\n', 'utf8');
  if (!WEBHOOK) return;
  fetch(WEBHOOK, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '[ClassIntra 探针] ' + JSON.stringify(payload) })
  }).catch(function() {});
}

async function main() {
  var problems = [];
  var health = null;
  try {
    var res = await fetch(BASE + '/api/system/health', { signal: AbortSignal.timeout(8000) });
    var payload = await res.json();
    health = payload && payload.data ? payload.data : payload; // 接口统一包了一层 {code,data}
    if (res.status !== 200 || !health || health.status !== 'healthy') {
      problems.push('health 非健康: ' + JSON.stringify(health && health.checks));
    }
  } catch (e) {
    problems.push('health 请求失败: ' + String(e && e.message || e));
  }

  var pm2 = pm2State();
  for (var name of WATCH) {
    var st = pm2[name];
    if (!st) { problems.push('PM2 缺进程: ' + name); continue; }
    if (st.status !== 'online') problems.push(name + ' 状态=' + st.status);
    if (st.restarts > 10) problems.push(name + ' 重启次数过多=' + st.restarts);
  }

  var disk = diskUsage();
  if (disk !== null && disk >= 90) problems.push('磁盘占用 ' + disk + '%');

  var payload = {
    at: new Date().toISOString(),
    base: BASE,
    ok: problems.length === 0,
    problems: problems,
    health: health && health.checks,
    pm2: pm2,
    diskPercent: disk
  };
  record(payload);
  console.log(JSON.stringify(payload));
  if (problems.length) process.exitCode = 1;
}

main().catch(function(e) {
  record({ at: new Date().toISOString(), ok: false, problems: ['probe 自身异常: ' + String(e && e.message || e)] });
  process.exitCode = 1;
});
