// ClassIntra 服务常驻守护 v3（18i）
// 由 WMI（Win32_Process.Create）或登录启动项拉起，父进程不在任何 AI 会话的 Job Object 里。
// 每 20 秒探测核心端口，缺失即补位；开机/登录后 5 分钟内只观察，把窗口让给
// start-classintra.cmd 的 pm2 resurrect（避免两边同时抢端口）。
//
// 覆盖：9001 app.js / 9443 app-https.js / 10121 tunnel-gateway / 6186 pcagent
//       9110 captive-web / 云隧道 frpc-18i（7001 可达才补）
// 只做端口探测与缺失补位，不碰业务数据。
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execSync } = require('child_process');

const SERVER_DIR = 'D:/NetWork/Integration/ClassIntra/server';
const TUNNEL_DIR = 'D:/NetWork/Integration/ClassIntra/ci-tunnel';
const IR_DIR = 'C:/Users/iflytek/Documents/IR';
const NOVNC_DIR = 'D:/NetWork/noVNC/pcagent';
const FRPC = path.join(TUNNEL_DIR, 'frp_0.72.0_windows_amd64', 'frpc.exe');
const LOG = path.join(TUNNEL_DIR, 'server-guard.log');
const LOCK = path.join(TUNNEL_DIR, 'server-guard.lock');

const BOOT_GRACE_SEC = 300;   // 开机 5 分钟内让 pm2 先走完自己的 resurrect 窗口
const RETRY_GAP_MS = 25000;   // 同一服务两次拉起的最小间隔，防抖

// ---- 单实例锁 ----
try {
  if (fs.existsSync(LOCK)) {
    var oldPid = Number(fs.readFileSync(LOCK, 'utf8').trim());
    if (oldPid && oldPid !== process.pid) {
      try { process.kill(oldPid, 0); console.log('guard already running pid=' + oldPid); process.exit(0); } catch (e) {}
    }
  }
  fs.writeFileSync(LOCK, String(process.pid), 'utf8');
} catch (e) {}

function log(msg) {
  var line = new Date().toISOString() + ' ' + msg;
  try { fs.appendFileSync(LOG, line + '\r\n'); } catch (e) {}
}

function probe(port, host) {
  return new Promise(function (resolve) {
    var s = net.connect(port, host || '127.0.0.1');
    s.setTimeout(2500);
    s.on('connect', function () { s.destroy(); resolve(true); });
    s.on('timeout', function () { s.destroy(); resolve(false); });
    s.on('error', function () { resolve(false); });
  });
}

// 子进程日志重定向：guard 起来的东西也必须留下可查的 stdout/stderr
function stdioTo(name) {
  try {
    var f = path.join(TUNNEL_DIR, 'guard-' + name + '.log');
    var fd = fs.openSync(f, 'a');
    return ['ignore', fd, fd];
  } catch (e) {
    return 'ignore';
  }
}

var lastSpawn = {};

function spawnSvc(key, bin, args, cwd, title) {
  var now = Date.now();
  if (lastSpawn[key] && now - lastSpawn[key] < RETRY_GAP_MS) return false;
  lastSpawn[key] = now;
  try {
    var child = spawn(bin, args, {
      cwd: cwd,
      detached: true,
      stdio: stdioTo(key),
      windowsHide: true
    });
    child.unref();
    log('STARTED ' + title + ' pid=' + child.pid);
    return true;
  } catch (e) {
    log('START_FAIL ' + title + ' ' + e.message);
    return false;
  }
}

var NODE_BIN = 'C:/Program Files/nodejs/node.exe';
var PY_BIN = 'C:/Users/iflytek/AppData/Local/Programs/Python/Python313/python.exe';
var PM2_BIN = 'C:/Users/iflytek/AppData/Roaming/npm/pm2.cmd';

// 维护暂停开关：存在该文件时 guard 只观察不启动。
// vacuum-db.mjs / 手工维护 在停服前创建，恢复后删除。
var PAUSE_FILE = path.join(TUNNEL_DIR, 'guard-pause');

// pm2 管理的服务必须交给 pm2 启动（pm2 是唯一属主）；
// guard 自己再 spawn 一份会和 pm2 抢端口，造成双进程 + 崩溃重启循环。
var SERVICES = [
  { key: 'app',         port: 9001,  title: 'app.js',            pm2: 'classintra-server' },
  { key: 'https',       port: 9443,  title: 'app-https.js',      pm2: 'classintra-https' },
  { key: 'gateway',     port: 10121, title: 'tunnel-gateway.js', pm2: 'tunnel-gateway' },
  { key: 'pcagent',     port: 6186,  title: 'pcagent',           pm2: 'pcagent' },
  // captive-web 不在 pm2 里，由 guard 直接拉起
  { key: 'captive-web', port: 9110,  title: 'captive-web',       bin: NODE_BIN, args: [path.join(IR_DIR, 'web-server.js')], cwd: IR_DIR }
];

// 让 pm2 启动指定应用；pm2 守护进程不在时 pm2 会顺带把它拉起来。
// 必须显式指定 PM2_HOME：guard 由计划任务以 SYSTEM 身份运行，
// 不指定就会连到 systemprofile 下的另一个 daemon，等于再造一份服务。
//
// ⚠️ 2026-12-09 实证教训：这里以前写的是 `pm2 start "<name>"`，它只在
// daemon 的**内存应用列表**里按名字查找。daemon 一旦被重建（列表为空），
// 就报 "Process <name> not found"，守护永远拉不起来 —— 18i 上 9001/9443/10121
// 全停、guard 每 20 秒刷 PM2_START_FAIL 就是这么来的。
// ecosystem.config.js 才是权威清单：按 --only 启动不依赖任何内存状态；
// 应用已在列表里时先 restart 最轻，失败再按 ecosystem 补位。
var PM2_HOME = 'C:/Users/iflytek/.pm2';
var ECOSYSTEM = 'D:/NetWork/Integration/ClassIntra/ecosystem.config.js';
function runPm2(args) {
  var env = Object.assign({}, process.env, { PM2_HOME: PM2_HOME });
  try {
    execSync('"' + PM2_BIN + '" ' + args, { encoding: 'utf8', windowsHide: true, timeout: 90000, env: env });
    return true;
  } catch (e) {
    log('PM2_CMD_FAIL ' + args + ' :: ' + String(e.message || '').split('\n')[0]);
    return false;
  }
}
function pm2Start(name) {
  if (runPm2('restart "' + name + '"')) { log('PM2_RESTART ' + name); return true; }
  if (runPm2('start "' + ECOSYSTEM + '" --only "' + name + '"')) { log('PM2_START ' + name); return true; }
  log('PM2_START_FAIL ' + name);
  return false;
}

function tunnelFrpcAlive() {
  try {
    var out = execSync('wmic process where "name=\'frpc.exe\'" get CommandLine /format:list', { encoding: 'utf8', windowsHide: true });
    return /frpc-18i\.toml/i.test(out);
  } catch (e) {
    return false;
  }
}

var ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    // 系统刚启动时把窗口让给 start-classintra.cmd（pm2 resurrect + 130s 轮询）
    var booting = os.uptime() < BOOT_GRACE_SEC;
    var paused = fs.existsSync(PAUSE_FILE);
    var downList = [];

    for (var i = 0; i < SERVICES.length; i++) {
      var svc = SERVICES[i];
      var ok = await probe(svc.port);
      if (ok) continue;
      if (booting) { downList.push(svc.key + '(boot-grace)'); continue; }
      if (paused) { downList.push(svc.key + '(paused)'); continue; }
      if (svc.pm2) {
        // pm2 属主：委托 pm2 启动，绝不自己 spawn 第二份
        log(svc.port + ' DOWN -> pm2 start ' + svc.pm2);
        pm2Start(svc.pm2);
      } else {
        log(svc.port + ' DOWN -> start ' + svc.title);
        spawnSvc(svc.key, svc.bin, svc.args, svc.cwd, svc.title);
      }
      downList.push(svc.key);
    }

    // 云隧道：云端 7001 可达、但本机没有隧道 frpc 时才补（不碰 chmlfrp 公网映射）
    var cloud = await probe(7001, '8.133.254.113');
    if (cloud && !tunnelFrpcAlive()) {
      if (booting) {
        downList.push('frpc(boot-grace)');
      } else if (paused) {
        downList.push('frpc(paused)');
      } else {
        log('tunnel frpc missing -> start frpc-18i');
        spawnSvc('frpc', FRPC, ['-c', path.join(TUNNEL_DIR, 'frpc-18i.toml')], TUNNEL_DIR, 'frpc-18i');
        downList.push('frpc');
      }
    }

    if (downList.length) log('ROUND down=[' + downList.join(',') + ']');
  } finally {
    ticking = false;
  }
}

log('guard v3 started pid=' + process.pid + ' uptime=' + Math.round(os.uptime()) + 's');
tick();
setInterval(tick, 20000);
