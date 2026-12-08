// 后端核心：市场应用进程管理器（独立端口型后端的托管）
// ============================================================
// 有些第三方内容本质是独立服务（游戏联机服务器、算法服务等），无法表达为
// express router。manifest 声明 backend.process 后，由本管理器：
//   spawn 子进程（cwd=应用目录，注入 PORT/CI_APP_NAME 环境变量）
//   崩溃自动重启（指数退避，上限 5 次）
//   stdout/stderr 归因收集（[proc:<name>] 前缀进主日志）
//   停用/卸载时终止进程树（win32 用 taskkill /T /F）
// 主服务 dispatcher 将 mountPath 反代到 127.0.0.1:<port>（见 market-service.js）。
//
// 约束（保姆式简化，写进文档）：
//   - 仅信任模型同 market：安装即信任（与插件后端任意 require 同级攻击面）
//   - 反代仅 HTTP（WS 升级暂不支持，联机类走 HTTP 轮询或 HTTP 长连接）
//   - 开发者应只绑 127.0.0.1（外网暴露由部署者网络层控制）
//   - 端口冲突在安装期检测拒绝；进程存活状态可经 diagnostics 查询

var spawn = require('child_process').spawn;
var execFile = require('child_process').execFile;
var path = require('path');
var os = require('os');
var fs = require('fs');

var MAX_RESTARTS = 5;
var RESTART_BASE_MS = 3000;
// 跑满这么久就算「站稳了」：把连续崩溃计数清零。
// 否则计数只增不减，一个已稳定运行数日的应用某天正常重启 5 次后
// 会被判定为「连续崩溃 5 次」并永久放弃拉起 —— 与事实不符。
var STABLE_MS = 60000;
// 连续崩溃达到上限后的冷却期：不是放弃，而是放慢到「每分钟试一次」。
// 这样既不会崩溃循环刷屏，也不会让应用永久躺平、只能人工介入。
var RESTART_COOLDOWN_MS = 60000;

// name -> { proc, port, restarts, startedAt, lastExitCode, stopping }
var _running = {};
// 正在启动中的应用名集合：startApp 改成异步后，两处同时调用会各查一次端口、
// 各 spawn 一次 → 同端口双绑。用这个集合把启动流程串行化。
var _starting = {};

function log(name, level, chunk) {
  var text = String(chunk).replace(/\s+$/, '');
  if (!text) return;
  var tag = '[proc:' + name + ']';
  (level === 'err' ? console.error : console.log)(tag + ' ' + text);
}

function recordExit(name, code) {
  var rec = _running[name];
  if (!rec) return;
  rec.lastExitCode = code;
  rec.proc = null;
}

// ---- 端口占用治理 ----
// Windows 上 0.0.0.0 与 :: 可以同时绑同一端口：主服务重启（PM2 restart / 热重载）时
// 上一轮 spawn 的子进程会变成孤儿继续占着端口，新一轮又绑一份，于是同一端口两个进程
// 各自维护一份内存状态。客户端连着哪一边取决于它先解析到哪个地址族 —— 表现就是
// 「有时能进、有时一直卡在加载页、有时 ERR_CONNECTION_REFUSED」。
// 这里在 spawn 之前把端口收回来：只杀「命令行里出现本应用目录」的孤儿，
// 陌生进程不碰 —— 宁可报错让人看见，也不误杀别人的服务。

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// 列出监听该端口的 PID（仅 LISTENING 态 TCP）
//
// ⚠️ 全部改成异步 execFile（2026-12-08）：这些外部命令在 Windows 上要 100~800ms，
// powershell 甚至 1s 以上。旧实现用 execFileSync 同步等待，会把整个主服务的事件
// 循环冻住 —— 一次 reclaimPort 最坏要跑 netstat + powershell×N + taskkill + 24 次
// 150ms 轮询，实测能让 HTTP/WS 卡死数秒。这与「主线程频繁阻塞 5~8 秒」的表现完全
// 吻合，且发生在每次托管应用重启（包括被误杀的 arknights）时。
function listPortOwners(port) {
  if (process.platform !== 'win32') return Promise.resolve([]);
  return new Promise(function (resolve) {
    execFile('netstat', ['-ano', '-p', 'tcp'], {
      encoding: 'utf8', timeout: 8000, windowsHide: true, maxBuffer: 8 * 1024 * 1024
    }, function (err, out) {
      if (err && !out) return resolve([]);
      var text = String(out || '');
      var pids = [];
      var re = new RegExp(':' + port + '\\s+\\S+\\s+LISTENING\\s+(\\d+)', 'g');
      var m;
      while ((m = re.exec(text))) {
        var pid = Number(m[1]);
        if (pid && pids.indexOf(pid) === -1) pids.push(pid);
      }
      resolve(pids);
    });
  });
}

// 读取进程命令行（仅 win32；读不到返回 ''）
function processCommandLine(pid) {
  if (process.platform !== 'win32') return Promise.resolve('');
  return new Promise(function (resolve) {
    var ps = 'Get-CimInstance Win32_Process -Filter "ProcessId=' + pid + '" | Select-Object -ExpandProperty CommandLine';
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      encoding: 'utf8', timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024
    }, function (err, out) {
      resolve(err && !out ? '' : String(out || '').trim());
    });
  });
}

// 终止进程树。永不 reject：杀不掉由调用方重新探测端口来判定。
function killTree(pid) {
  if (process.platform !== 'win32') {
    try { process.kill(pid, 'SIGKILL'); } catch (e) {}
    return Promise.resolve();
  }
  return new Promise(function (resolve) {
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], {
      timeout: 8000, windowsHide: true
    }, function () { resolve(); });
  });
}

// ---- PID 文件 ----
// 命令行只给相对路径（`node game/server/index.js`），靠它认不出是哪个应用，
// 所以 spawn 成功后把真实 PID 落到 pidfile；重启时用 pidfile 认领孤儿进程。
// 只认「pidfile 里的 PID 且它确实在监听这个端口」——两者都对上才敢杀。
//
// 位置固定在 server/database/market-pids/，不放 os.tmpdir()：
// tmpdir 随「跑主服务的用户/会话」变化（pm2 daemon 用 iflytek、ssh 用 cideploy、
// 服务账户又是 SYSTEM），一旦两处不是同一个目录，写进去的和读出来的就不是一个文件，
// 孤儿认领会静默失效 —— 表现是端口被旧进程占着、新进程反复起不来。
function pidDir() {
  var dir = path.join(__dirname, '..', '..', 'database', 'market-pids');
  try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
  return dir;
}

function pidFilePath(name) {
  var safe = String(name).replace(/[^\w.-]/g, '_');
  return path.join(pidDir(), safe + '.pid');
}

// 旧版本把 pidfile 写在 os.tmpdir()。升级后仍可能残留一个「上一轮」的文件，
// 认领时一并看一眼，避免升级瞬间的孤儿没人管。
function legacyPidFilePath(name) {
  var safe = String(name).replace(/[^\w.-]/g, '_');
  return path.join(os.tmpdir(), 'classintra-market-' + safe + '.pid');
}

function writePidFile(name, info) {
  try {
    fs.writeFileSync(pidFilePath(name), JSON.stringify(info), 'utf8');
  } catch (e) {}
}

function readPidFile(name) {
  var candidates = [pidFilePath(name), legacyPidFilePath(name)];
  for (var i = 0; i < candidates.length; i++) {
    try {
      var raw = fs.readFileSync(candidates[i], 'utf8');
      var o = JSON.parse(raw);
      if (o && typeof o.pid === 'number') return o;
    } catch (e) {}
  }
  return null;
}

function clearPidFile(name) {
  var candidates = [pidFilePath(name), legacyPidFilePath(name)];
  for (var i = 0; i < candidates.length; i++) {
    try { fs.unlinkSync(candidates[i]); } catch (e) {}
  }
}

// 端口可用性回收。返回 Promise<{ ok, blockers:[pid] }>
async function reclaimPort(name, port, appDir) {
  var owners = (await listPortOwners(port)).filter(function(pid) { return pid !== process.pid; });
  if (!owners.length) return { ok: true, blockers: [] };

  var rec = readPidFile(name);
  // owner 校验：只有「本 supervisor 拉起的」或「owner 已不在（上一轮主服务重启）」
  // 才允许认领回收。别的活着的 supervisor（开发沙箱/另一实例）拉起的进程绝不碰，
  // 否则两个实例会互相把对方的子进程当孤儿杀掉，形成无限重启乒乓。
  var ownerAlive = false;
  if (rec && rec.owner) {
    try { process.kill(Number(rec.owner), 0); ownerAlive = true; } catch (e) {}
  }
  var mine = rec && Number(rec.port) === Number(port) && owners.indexOf(rec.pid) !== -1 &&
    (!rec.owner || rec.owner === process.pid || !ownerAlive) ? rec.pid : null;
  var blockers = owners.filter(function(pid) { return pid !== mine; });

  if (mine) {
    console.warn('[market-process] 回收孤儿进程:', name, 'pid=' + mine,
      '(上一轮的同应用进程仍占着端口 ' + port + ')');
    await killTree(mine);
    clearPidFile(name);
  } else if (rec && rec.owner && rec.owner !== process.pid && ownerAlive) {
    console.warn('[market-process] 端口 ' + port + ' 被另一个运行中的实例占用（owner pid=' +
      rec.owner + '），不抢占、不回收。请确认该实例是否应托管此应用。');
  }

  // ── pidfile 认领失败时的兜底（2026-12-07）─────────────────────────
  // 上面只杀「pidfile 里记的、且正在监听该端口」的那个 PID。但 exit 处理器
  // 一退出就把 pidfile 清了；若孤儿进程比 pidfile 活得久（例如 taskkill 失败、
  // 或主服务自己重启导致 pidfile 丢失），mine 就是 null → 整段回收被跳过 →
  // 端口永远 busy → 监护器无限「退出 code=1 → 重启 → 仍 busy」循环。
  // 实测 arknights 从 12:19 起每分钟重启 1~4 次，全班卫戍协议对局每次都被踢。
  //
  // 兜底原则：只回收**命令行确认是本项目 node 应用**的进程，绝不误杀别的软件。
  // 端口来自 manifest（应用专属），能占住它的基本只有上一轮自己的进程。
  var rest = blockers.filter(function(pid) { return pid !== mine; });
  for (var i = 0; i < rest.length; i++) {
    var pid = rest[i];
    var cmd = await processCommandLine(pid);
    var isOurNode = /node(\.exe)?/i.test(cmd) && /ClassIntra/i.test(cmd);
    if (!isOurNode) continue;   // 认不出/不是自家进程 → 不动，交给 blockers 报错
    console.warn('[market-process] 兜底回收占端口的 node 孤儿:', name, 'pid=' + pid,
      '(pidfile 已丢失，按命令行识别)');
    await killTree(pid);
    var idx = blockers.indexOf(pid);
    if (idx !== -1) blockers.splice(idx, 1);
  }
  if (!blockers.length) clearPidFile(name);

  if (blockers.length) return { ok: false, blockers: blockers };

  // taskkill 返回后端口通常立刻释放，但给系统一点时间，避免紧接着 bind 失败
  for (var j = 0; j < 24; j++) {
    var left = (await listPortOwners(port)).filter(function(p) { return p !== process.pid; });
    if (!left.length) return { ok: true, blockers: [] };
    await sleep(150);
  }
  var still = (await listPortOwners(port)).filter(function(p) { return p !== process.pid; });
  return { ok: still.length === 0, blockers: still };
}

// 端口暂被占用时的延后重试（不消耗 MAX_RESTARTS 预算：这不是应用崩溃，
// 而是上一轮同应用进程还在退出。最多重试 6 次、每次 10s，覆盖 PM2 重启窗口。）
function scheduleBusyRetry(manifest, appDir, name) {
  var rec = _running[name] || (_running[name] = { restarts: 0 });
  rec.busyRetries = (rec.busyRetries || 0) + 1;
  if (rec.busyRetries > 6) {
    console.error('[market-process] "' + name + '" 端口持续被占用，停止重试。请手动检查端口 '
      + (manifest.backend && manifest.backend.process ? manifest.backend.process.port : '') + '。');
    return;
  }
  setTimeout(function() {
    var still = _running[name];
    if (!still || still.stopping || still.proc) return;
    try {
      if (!isAppEnabledSafe(name)) return;
    } catch (e) {}
    startApp(manifest, appDir);
  }, 10000).unref();
}

// 启动（或重启）一个进程型应用。
// 异步化（2026-12-08）：端口回收要跑外部命令，绝不能同步阻塞主线程。
// 返回 Promise<boolean>，永不 reject（失败一律 resolve(false) 并记日志）。
async function startApp(manifest, appDir) {
  var name = manifest && manifest.name;
  if (_running[name] && _running[name].proc) return true; // 已在跑
  if (_starting[name]) return false;                      // 正在启动，避免双绑
  _starting[name] = true;
  try {
    return await _startAppInner(manifest, appDir);
  } catch (e) {
    console.error('[market-process] 启动异常:', name, (e && e.message) || e);
    return false;
  } finally {
    _starting[name] = false;
  }
}

async function _startAppInner(manifest, appDir) {
  var name = manifest.name;
  var procConf = manifest.backend && manifest.backend.process;
  if (!procConf) return false;
  if (_running[name] && _running[name].proc) return true; // 已在跑

  // 端口已被别人占着就不要 spawn，否则会双绑同一端口、状态分裂
  var claim = { ok: true, blockers: [] };
  try {
    claim = await reclaimPort(name, procConf.port, appDir);
  } catch (e) {
    console.warn('[market-process] 端口检查失败（跳过回收）:', name, e.message);
  }
  if (!claim.ok) {
    console.error('[market-process] 端口 ' + procConf.port + ' 被其他进程占用，暂不启动 "' + name +
      '"（占用 PID: ' + claim.blockers.join(', ') + '），10 秒后重试。');
    var recBusy = _running[name] || { restarts: 0 };
    recBusy.port = procConf.port;
    recBusy.lastError = '端口 ' + procConf.port + ' 被占用（PID ' + claim.blockers.join(', ') + '）';
    recBusy.proc = null;
    _running[name] = recBusy;
    scheduleBusyRetry(manifest, appDir, name);
    return false;
  }

  var command = procConf.command || ('node ' + procConf.entry);
  var parts = command.split(/\s+/);
  var cmd = parts[0];
  var args = parts.slice(1);
  var env = Object.assign({}, process.env, {
    CI_APP_NAME: name,
    PORT: String(procConf.port),
    CI_APP_DIR: appDir
  });
  var rec = _running[name] || { restarts: 0 };
  _running[name] = Object.assign(rec, {
    port: procConf.port,
    startedAt: Date.now(),
    stopping: false,
    lastError: null,
    busyRetries: 0,
    proc: null
  });
  var proc;
  try {
    // windowsHide：Windows 上不弹控制台窗口，输出全部走日志文件（后台静默运行）
    proc = spawn(cmd, args, { cwd: appDir, env: env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  } catch (e) {
    console.error('[market-process] 启动失败:', name, e.message);
    recordExit(name, -1);
    return false;
  }
  rec.proc = proc;
  if (proc.pid) {
    // owner 记录「谁拉起的这个进程」（= 发起 supervisor 的 pid）。
    // 同一台机器上可能同时存在多个主服务实例（例如开发沙箱在项目目录里另起一个
    // app.js，端口换到 21001 但市场应用端口没隔离）。它们共享这一份 pidfile，
    // 各自都把「监听该端口的进程」当成自己的孤儿回收 → 双方互杀 → 应用无限
    // 重启（卫戍协议表现为「服务器断开连接，正在重试」）。
    // 带 owner 后只回收「自己拉起的」或「owner 已死的」进程，互不误杀。
    writePidFile(name, {
      pid: proc.pid, port: procConf.port, startedAt: Date.now(), appDir: appDir,
      owner: process.pid
    });
  }
  proc.stdout.on('data', function(d) { log(name, 'out', d); });
  proc.stderr.on('data', function(d) { log(name, 'err', d); });
  proc.on('error', function(e) {
    console.error('[market-process] 进程错误:', name, e.message);
  });
  proc.on('exit', function(code) {
    var r = _running[name];
    var pf = readPidFile(name);
    if (pf && pf.pid === proc.pid) clearPidFile(name);
    recordExit(name, code);
    if (!r || r.stopping) return;
    // 存活超过 STABLE_MS 的进程算「站稳过」，连续崩溃计数归零再重新计。
    // 没有这一步，restarts 会跨越多日累积，最终把健康应用误判为顽固崩溃。
    var lived = r.startedAt ? (Date.now() - r.startedAt) : 0;
    if (lived >= STABLE_MS && r.restarts > 0) {
      console.log('[market-process] "' + name + '" 已稳定运行 ' + Math.round(lived / 1000) +
        's，崩溃计数重置（原 ' + r.restarts + ' 次）');
      r.restarts = 0;
    }
    if (r.restarts >= MAX_RESTARTS) {
      // 放弃「快速连续重启」，但不等于永久放弃：等一个冷却期再试一轮。
      // 否则一次短暂的系统抖动（内存紧张、端口被临时占用）就会让应用
      // 永久停在停止状态，只能靠人工重启主服务才能恢复。
      var cooldown = RESTART_COOLDOWN_MS;
      r.lastError = '连续崩溃 ' + r.restarts + ' 次，' + Math.round(cooldown / 1000) + 's 后重新尝试';
      console.error('[market-process] "' + name + '" 连续崩溃 ' + r.restarts + ' 次，' +
        Math.round(cooldown / 1000) + 's 后重新尝试（不计入放弃）');
      setTimeout(function() {
        var still = _running[name];
        if (!still || still.stopping) return;
        try {
          if (!isAppEnabledSafe(name)) return;
        } catch (e) {}
        console.warn('[market-process] "' + name + '" 冷却结束，重新拉起');
        still.restarts = 0;
        still.lastError = null;
        startApp(manifest, appDir);
      }, cooldown).unref();
      return;
    }
    r.restarts += 1;
    var delay = RESTART_BASE_MS * r.restarts;
    console.warn('[market-process] "' + name + '" 退出（code=' + code + '），' + delay + 'ms 后第 ' + r.restarts + ' 次重启');
    setTimeout(function() {
      // 重启前确认仍应运行（可能已被停用/卸载）
      var still = _running[name];
      if (!still || still.stopping) return;
      try {
        if (!isAppEnabledSafe(name)) {
          console.warn('[market-process] "' + name + '" 已停用，不再重启');
          return;
        }
      } catch (e) {}
      startApp(manifest, appDir);
    }, delay);
  });
  console.log('[market-process] 已启动:', name, '->', cmd, '(port ' + procConf.port + ')');
  return true;
}

function isAppEnabledSafe(name) {
  var db = require('../utils/db');
  var row = db.prepare('SELECT enabled FROM app_control WHERE app_name = ?').get(name);
  return !row || !!row.enabled;
}

// 停止进程树（幂等）。callback 在进程真正终止后调用（或立即，若未运行）
function stopApp(name, callback) {
  var rec = _running[name];
  if (!rec || !rec.proc) {
    // 主服务重启后 rec 是空的，但上一轮的子进程可能还活着 → 用 pidfile 认领它
    var orphan = readPidFile(name);
    var orphanDone = false;
    function finishOrphan() {
      if (orphanDone) return;
      orphanDone = true;
      clearPidFile(name);
      delete _running[name];
      if (callback) callback();
    }
    if (orphan && orphan.pid) {
      // killTree 现在是异步的：等进程真的退出（或 8s 超时）再回调，
      // 否则「停用 → 立刻启用」会在端口还没释放时重新 spawn。
      killTree(orphan.pid).then(finishOrphan);
      setTimeout(finishOrphan, 8000).unref();
      return;
    }
    finishOrphan();
    return;
  }
  rec.stopping = true;
  var pid = rec.proc.pid;
  var done = false;
  function finish() {
    if (done) return;
    done = true;
    delete _running[name];
    if (callback) callback();
  }
  rec.proc.once('exit', finish);
  if (process.platform === 'win32') {
    // Windows：taskkill 终止整棵进程树（子进程不残留）
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], function() { finish(); });
  } else {
    try { rec.proc.kill('SIGTERM'); } catch (e) {}
    setTimeout(function() {
      try { rec.proc.kill('SIGKILL'); } catch (e) {}
      finish();
    }, 3000).unref();
  }
  // 兜底：8s 后强制清理记录
  setTimeout(finish, 8000).unref();
}

// 停用/启用联动：停用杀进程，启用拉起（由 admin 启停路由调用）
function refreshProcessState(manifest, appDir, enabled) {
  if (!manifest || !manifest.backend || !manifest.backend.process) return;
  if (enabled) {
    startApp(manifest, appDir);
  } else {
    stopApp(manifest.name);
  }
}

// 状态查询（运行时检查器/诊断用）
function status() {
  var out = {};
  Object.keys(_running).forEach(function(name) {
    var r = _running[name];
    out[name] = {
      running: !!r.proc,
      port: r.port,
      restarts: r.restarts,
      pid: r.proc ? r.proc.pid : null,
      startedAt: r.startedAt,
      lastExitCode: r.lastExitCode === undefined ? null : r.lastExitCode,
      lastError: r.lastError || null
    };
  });
  return out;
}

// 端口占用探测（安装期防冲突）
function isPortFree(port) {
  var net = require('net');
  return new Promise(function(resolve) {
    var srv = net.createServer();
    srv.once('error', function() { resolve(false); });
    srv.once('listening', function() { srv.close(function() { resolve(true); }); });
    srv.listen(port, '127.0.0.1');
  });
}

module.exports = {
  startApp: startApp,
  stopApp: stopApp,
  refreshProcessState: refreshProcessState,
  status: status,
  isPortFree: isPortFree,
  // 端口治理的只读诊断：谁占着这个端口、是不是本应用的孤儿
  listPortOwners: listPortOwners,
  processCommandLine: processCommandLine,
  reclaimPort: reclaimPort
};
