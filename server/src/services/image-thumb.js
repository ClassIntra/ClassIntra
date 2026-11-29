// 通用图片缩略（供 /resources 下的历史图片使用）
//
// 背景：聊天里内联显示的图最大也就 ~800px 宽，但旧消息里的图是原图直出 ——
// 手机拍的 4MB 照片当 240px 缩略图用，弱网平板上要转好几秒。
//
// 这里按 ?w= 参数用 sharp 缩放并转 webp，结果落盘缓存：
//   4.5MB PNG → 约 80KB webp。首次生成约 50ms，之后直接读缓存。
//
// 只处理位图（不含 gif：sharp 默认取第一帧会把动图变静图）。

var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var config = require('../config');

var sharp = null;
try { sharp = require('sharp'); } catch (e) { sharp = null; }

var CACHE_DIR = path.join(config.resourcesDir, '.cache', 'thumbs');
var MAX_WIDTH = 1600;
var CACHE_MAX_BYTES = 3 * 1024 * 1024 * 1024;

var _inflight = Object.create(null);

function isBitmap(filePath) {
  return /\.(jpe?g|png|webp|bmp)$/i.test(filePath || '');
}

function ensureCacheDir() {
  try {
    if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
  } catch (e) {}
}

function cachePath(filePath, stat, width) {
  // v2：长截图改按高度限制，旧缓存不能复用
  var key = crypto.createHash('md5')
    .update(filePath + '|' + stat.size + '|' + Math.round(stat.mtimeMs) + '|w' + width + '|v4')
    .digest('hex').substring(0, 20);
  return path.join(CACHE_DIR, key + '_' + width + '.webp');
}

// 长截图（作业拍的长图、聊天记录拼接图）比例常在 10:1 以上。
// 聊天里靠 max-height 显示，宽度只剩几十像素 —— 按宽度缩毫无意义，
// 下载的却是几 MB 的长图。比例超过 6 就改成按高度限制。
var TALL_RATIO = 6;

function build(filePath, outPath, width) {
  if (_inflight[outPath]) return _inflight[outPath];
  var tmp = outPath + '.tmp';
  var p = sharp(filePath).metadata().then(function(meta) {
    var ratio = (meta && meta.width && meta.height) ? meta.height / meta.width : 1;
    var opts;
    if (ratio > TALL_RATIO) {
      // 长截图：不缩整张（缩完只有几十像素宽，显示时反而糊），
      // 直接裁顶部一段成 4:5 卡片 —— 和聊天里的固定卡片尺寸对齐，
      // 点开预览再看完整原图。
      opts = {
        width: width,
        // 3:4 与聊天里的卡片（240x320）一致，显示时不会被二次拉伸
        height: Math.round(width * 4 / 3),
        fit: 'cover',
        position: 'top',
        withoutEnlargement: true
      };
    } else {
      opts = { width: width, withoutEnlargement: true };
    }
    return sharp(filePath).rotate().resize(opts).webp({ quality: 80 }).toFile(tmp);
  }).then(function() {
    fs.renameSync(tmp, outPath);
    return outPath;
  }).catch(function(e) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e2) {}
    console.warn('[thumb] 生成失败:', path.basename(filePath), e && e.message);
    return null;
  });
  _inflight[outPath] = p;
  p.then(function() { delete _inflight[outPath]; }, function() { delete _inflight[outPath]; });
  return p;
}

// 返回 Promise<boolean>：true = 已经响应，false = 交给后续（原图/static）
function serve(req, res, filePath, width) {
  return new Promise(function(resolve) {
    if (!sharp || !isBitmap(filePath)) { resolve(false); return; }
    var w = parseInt(width, 10);
    if (!w || w < 16) { resolve(false); return; }
    if (w > MAX_WIDTH) w = MAX_WIDTH;

    var stat;
    try { stat = fs.statSync(filePath); } catch (e) { resolve(false); return; }
    if (!stat.isFile() || stat.size < 8 * 1024) { resolve(false); return; } // 小图不值得转

    ensureCacheDir();
    var out = cachePath(filePath, stat, w);

    try {
      if (fs.existsSync(out) && fs.statSync(out).size > 0) {
        pipeFile(req, res, out);
        resolve(true);
        return;
      }
    } catch (e) {}

    build(filePath, out, w).then(function(done) {
      if (!done) { resolve(false); return; }
      pipeFile(req, res, out);
      resolve(true);
    });
  });
}

function pipeFile(req, res, filePath) {
  var stat;
  try { stat = fs.statSync(filePath); } catch (e) {
    res.status(404).end();
    return;
  }
  var etag = 'W/"thumb-' + path.basename(filePath) + '-' + stat.size + '"';
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=604800, must-revalidate');
  res.removeHeader('Pragma');
  res.removeHeader('Expires');
  if (req.headers['if-none-match'] === etag) {
    res.removeHeader('Content-Type');
    res.status(304).end();
    return;
  }
  res.setHeader('Content-Length', stat.size);
  fs.createReadStream(filePath).pipe(res);
}

function sweep() {
  try {
    if (!fs.existsSync(CACHE_DIR)) return;
    var files = fs.readdirSync(CACHE_DIR).filter(function(f) { return /\.webp$/.test(f); });
    var total = 0;
    var items = [];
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

var _sweepDelay = setTimeout(sweep, 60 * 60 * 1000);
if (_sweepDelay.unref) _sweepDelay.unref();
var _sweepTimer = setInterval(sweep, 24 * 60 * 60 * 1000);
if (_sweepTimer.unref) _sweepTimer.unref();

module.exports = {
  serve: serve,
  isBitmap: isBitmap,
  CACHE_DIR: CACHE_DIR
};
