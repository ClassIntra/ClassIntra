// 事件循环阻塞探针（2026-12-07）
//
// 背景：现场出现「十几个毫不相干的接口耗时齐平在 5730ms」的现象 ——
// 说明 Node 单线程被同步操作冻住了，但阻塞期间日志一片空白，无法归因。
// 本探针用一个 1s 的心跳定时器测量「本该 1000ms 却过了多久」，
// 超阈值时把阻塞时长 + 堆内存 + WAL 体积写进日志，用于下次现场还原。
//
// 成本：每秒一次 Date.now()，可忽略；定时器 unref，不阻止进程退出。

var fs = require('fs');
var path = require('path');

var LAG_WARN_MS = 300;   // 超过这个值才记（正常抖动 < 50ms）
var LAG_ALERT_MS = 1000; // 超过这个值额外打一条大字告警

var _last = Date.now();
var _worst = 0;
var _worstAt = '';
var _startedAt = Date.now();

function walSizeMb() {
  try {
    var p = path.join(__dirname, '..', '..', 'database', 'classintra.db-wal');
    return (fs.statSync(p).size / 1048576).toFixed(1);
  } catch (e) { return '?'; }
}

function tick() {
  var now = Date.now();
  var lag = now - _last - 1000;
  _last = now;
  if (lag < LAG_WARN_MS) return;

  if (lag > _worst) {
    _worst = lag;
    _worstAt = new Date().toISOString();
  }
  var mem = {};
  try { mem = process.memoryUsage(); } catch (e) {}
  var heapMb = ((mem.heapUsed || 0) / 1048576).toFixed(0);
  var rssMb = ((mem.rss || 0) / 1048576).toFixed(0);
  var line = '[lag] 主线程阻塞 ' + lag + 'ms | pid=' + process.pid + ' heap=' + heapMb + 'MB rss=' + rssMb + 'MB wal=' + walSizeMb() + 'MB';
  try {
    if (lag >= LAG_ALERT_MS) console.error(line);
    else console.warn(line);
  } catch (e) { /* stdout 断了也不能让探针自己抛错 */ }
}

var _timer = setInterval(tick, 1000);
if (_timer.unref) _timer.unref();

// 启动留痕：重启后在日志里能看到探针确实挂上了，不必靠猜
try {
  console.log('[lag] 事件循环探针已启动 pid=' + process.pid + ' 阈值=' + LAG_WARN_MS + 'ms');
} catch (e) {}

function stats() {
  return {
    startedAt: new Date(_startedAt).toISOString(),
    worstLagMs: _worst,
    worstAt: _worstAt
  };
}

module.exports = { stats: stats, LAG_WARN_MS: LAG_WARN_MS, LAG_ALERT_MS: LAG_ALERT_MS };
