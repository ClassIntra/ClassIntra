// 视频 faststart 缓存
//
// 问题：手机/录屏软件导出的 MP4，moov（索引）常被写在文件尾部。
// 浏览器必须先拿到 moov 才能 seek，于是「拖动进度条」会变成「从头发下载到尾」，
// 40MB 的视频在校园网里就是几十秒到几分钟的等待。
//
// 解决：用 ffmpeg 做一次 -c copy 转封装（不转码、不损失画质），把 moov 挪到头部，
// 结果落到 Resources/.cache/faststart/。实测 44MB 约 1.7 秒，转一次永久受益。
//
// 设计取舍：
//   - 小文件同步等（最多 15 秒），用户第一次点开就能拖；大文件转后台，本次先发原片。
//   - 缓存 key 含 size+mtime，源文件被替换不会命中旧缓存。
//   - 缓存放独立目录，绝不覆盖用户原文件。

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var spawn = require('child_process').spawn;
var config = require('../config');

var CACHE_DIR = path.join(config.resourcesDir, '.cache', 'faststart');
// 超过这个大小就没必要让用户等：后台转，本次发原片
var SYNC_MAX_BYTES = 120 * 1024 * 1024;
// 同步等待上限（超时就让本次走原片，后台继续转）
var SYNC_TIMEOUT_MS = 15000;
// 缓存总量上限，超过就按最久未用清理
var CACHE_MAX_BYTES = 8 * 1024 * 1024 * 1024;

// 只处理 MP4 家族：faststart 是 MP4 的 moov 概念，webm/mkv 走这套只会白转一遍。
// 这几类容器本身也支持 Range seek，浏览器按块加载即可。
var VIDEO_EXT = /\.(mp4|m4v|mov)$/i;

var _ffmpegPath = null;
function findFFmpeg() {
  if (_ffmpegPath) return _ffmpegPath;
  var candidates = [
    process.env.CI_FFMPEG || '',
    path.join(process.env.USERPROFILE || process.env.HOME || '', 'ffmpeg', 'bin', 'ffmpeg.exe'),
    'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg'
  ];
  for (var i = 0; i < candidates.length; i++) {
    var p = candidates[i];
    if (!p) continue;
    try {
      if (fs.existsSync(p)) { _ffmpegPath = p; return _ffmpegPath; }
    } catch (e) {}
  }
  _ffmpegPath = 'ffmpeg'; // 交给 PATH
  return _ffmpegPath;
}

function ensureCacheDir() {
  try {
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
  } catch (e) {}
}

function isVideo(filePath) {
  return VIDEO_EXT.test(filePath || '');
}

// 读文件开头找 moov：faststart 过的文件 moov 一定在头部；
// 没找到就要转（moov 在尾部或中间）。
// 探测结果缓存：同一个文件每次播放都读 64KB 头太浪费
var _probeCache = Object.create(null);

function looksFaststart(filePath) {
  var key = filePath;
  try {
    var st = fs.statSync(filePath);
    key = filePath + '|' + st.size + '|' + Math.round(st.mtimeMs);
  } catch (e) { return true; }
  if (_probeCache[key] !== undefined) return _probeCache[key];

  var fd;
  var result = true;
  try {
    fd = fs.openSync(filePath, 'r');
    var buf = Buffer.alloc(64 * 1024);
    var n = fs.readSync(fd, buf, 0, buf.length, 0);
    result = buf.slice(0, n).indexOf('moov') !== -1;
  } catch (e) {
    result = true; // 读不了就别折腾，按可播处理
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (e2) {} }
  }
  _probeCache[key] = result;
  // 简单的容量控制，别让探测缓存自己变成内存泄漏
  var keys = Object.keys(_probeCache);
  if (keys.length > 3000) {
    for (var i = 0; i < 1000; i++) delete _probeCache[keys[i]];
  }
  return result;
}

function cacheKey(filePath, stat) {
  return crypto.createHash('md5')
    .update(filePath + '|' + stat.size + '|' + Math.round(stat.mtimeMs))
    .digest('hex').substring(0, 20);
}

// 同一文件并发请求只转一次
var _inflight = Object.create(null);

// 转失败的文件（损坏/格式怪）短时间内不再重试：
// 否则每次播放都拉起一次 ffmpeg，Windows 上还会弹控制台窗口
var _failed = Object.create(null);
var FAIL_RETRY_MS = 10 * 60 * 1000;

function remux(filePath, outPath) {
  if (_inflight[outPath]) return _inflight[outPath];
  // 临时文件必须保留 .mp4 扩展名：ffmpeg 靠后缀选封装器，
  // 写成 xxx.mp4.part 会直接报 "Unable to choose an output format"。
  var tmp = outPath.replace(/\.mp4$/i, '.part.mp4');
  var p = new Promise(function(resolve) {
    var ff = findFFmpeg();
    var args = ['-y', '-v', 'error', '-i', filePath, '-c', 'copy', '-movflags', '+faststart', tmp];
    var proc;
    try {
      // windowsHide 必须显式给：服务在后台跑，不加每次 spawn 都会弹一个控制台窗口
      proc = spawn(ff, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    } catch (e) {
      resolve(null);
      return;
    }
    var stderr = '';
    var done = false;
    var finish = function(ok) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (ok) {
        try { fs.renameSync(tmp, outPath); } catch (e) {
          try { fs.unlinkSync(tmp); } catch (e2) {}
          resolve(null);
          return;
        }
        resolve(outPath);
      } else {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e) {}
        resolve(null);
      }
    };
    var timer = setTimeout(function() {
      try { proc.kill('SIGKILL'); } catch (e) {}
      finish(false);
    }, 120000);
    proc.stderr.on('data', function(d) { if (stderr.length < 4000) stderr += d.toString(); });
    proc.on('error', function() { finish(false); });
    proc.on('exit', function(code) {
      if (code === 0) finish(true);
      else {
        console.warn('[faststart] ffmpeg 失败', code, stderr.slice(0, 300));
        finish(false);
      }
    });
  });
  _inflight[outPath] = p;
  p.then(function() { delete _inflight[outPath]; }, function() { delete _inflight[outPath]; });
  return p;
}

// 返回「适合播放」的文件路径：
//   - 已经是 faststart / 非视频 / 不存在的文件 → 原路径
//   - 有缓存 → 缓存路径
//   - 小文件 → 等转完（最多 15s）再返回缓存路径
//   - 大文件 → 后台转，本次返回原路径
function resolvePlayable(filePath) {
  return new Promise(function(resolve) {
    if (!filePath || !isVideo(filePath)) { resolve(filePath); return; }
    var stat;
    try { stat = fs.statSync(filePath); } catch (e) { resolve(filePath); return; }
    if (!stat.isFile() || stat.size === 0) { resolve(filePath); return; }
    if (looksFaststart(filePath)) { resolve(filePath); return; }

    ensureCacheDir();
    var key = cacheKey(filePath, stat);
    var out = path.join(CACHE_DIR, key + '.mp4');

    try {
      if (fs.existsSync(out) && fs.statSync(out).size > 0) { resolve(out); return; }
    } catch (e) {}

    if (_failed[key] && Date.now() - _failed[key] < FAIL_RETRY_MS) { resolve(filePath); return; }

    var job = remux(filePath, out);
    job.then(function(p) {
      if (p) return;
      _failed[key] = Date.now();
      var keys = Object.keys(_failed);
      if (keys.length > 2000) {
        for (var i = 0; i < 1000; i++) delete _failed[keys[i]];
      }
    });
    if (stat.size <= SYNC_MAX_BYTES) {
      var settled = false;
      var t = setTimeout(function() {
        if (settled) return;
        settled = true;
        resolve(filePath); // 等不及了，本次先发原片
      }, SYNC_TIMEOUT_MS);
      job.then(function(p) {
        if (settled) return;
        settled = true;
        clearTimeout(t);
        resolve(p || filePath);
      });
    } else {
      // 大文件：不阻塞本次请求
      resolve(filePath);
    }
  });
}

// 缓存目录别无限长：超过上限就按最久未访问腾地方
function sweep() {
  try {
    if (!fs.existsSync(CACHE_DIR)) return;
    var files = fs.readdirSync(CACHE_DIR).filter(function(f) { return /\.mp4$/.test(f); });
    var items = [];
    var total = 0;
    for (var i = 0; i < files.length; i++) {
      var p = path.join(CACHE_DIR, files[i]);
      try {
        var st = fs.statSync(p);
        items.push({ p: p, size: st.size, at: st.atimeMs || st.mtimeMs });
        total += st.size;
      } catch (e) {}
    }
    if (total <= CACHE_MAX_BYTES) return;
    items.sort(function(a, b) { return a.at - b.at; });
    for (var k = 0; k < items.length && total > CACHE_MAX_BYTES; k++) {
      try { fs.unlinkSync(items[k].p); total -= items[k].size; } catch (e) {}
    }
  } catch (e) {}
}

// 启动后一小时扫一次，之后每天一次
var _sweepDelay = setTimeout(sweep, 60 * 60 * 1000);
if (_sweepDelay.unref) _sweepDelay.unref();
var _sweepTimer = setInterval(sweep, 24 * 60 * 60 * 1000);
if (_sweepTimer.unref) _sweepTimer.unref();

module.exports = {
  resolvePlayable: resolvePlayable,
  isVideo: isVideo,
  looksFaststart: looksFaststart,
  CACHE_DIR: CACHE_DIR
};
