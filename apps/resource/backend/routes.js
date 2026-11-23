var express = require('express');
var router = express.Router();
var path = require('path');
var fs = require('fs');
var auth = require('../../../server/src/middleware/auth');
var config = require('../../../server/src/config');

var RESOURCES_DIR = config.resourcesDir;

if (!fs.existsSync(RESOURCES_DIR)) {
  fs.mkdirSync(RESOURCES_DIR, { recursive: true });
}

var db = require('../../../server/src/utils/db');

// ── 可见性分层（2026-11-23）──
// 用户明确：班管就是系统管理员，一档，不存在单独的"班管策划视图"。
// 两档模型：
//   管理员（req.user.is_admin=1 = 库标记 OR 后缀 00，auth.js 已合并）：
//     全见——列表只藏系统条目，路径只拦 cloud，private/ 私有区可见
//   学生/officer：内容白名单（videos/music/photos，受可见性开关约束），
//     根下其余目录与散文件一律不可见
var STUDENT_VISIBLE_FOLDERS = ['videos', 'music', 'photos'];
var PRIVATE_FOLDER = 'private';

function getStudentVisibleFolders() {
  var visible = STUDENT_VISIBLE_FOLDERS.slice();
  try {
    var row = db.prepare('SELECT resource_settings_json FROM user_settings WHERE user_id = ?').get('__system__');
    if (row && row.resource_settings_json) {
      var settings = JSON.parse(row.resource_settings_json);
      // 兼容旧版 media_visible
      if (typeof settings.media_visible !== 'undefined' && typeof settings.video_visible === 'undefined' && typeof settings.music_visible === 'undefined') {
        if (settings.media_visible === false) {
          visible = visible.filter(function (n) { return n !== 'videos' && n !== 'music'; });
        }
      } else {
        if (settings.video_visible === false) {
          visible = visible.filter(function (n) { return n !== 'videos'; });
        }
        if (settings.music_visible === false) {
          visible = visible.filter(function (n) { return n !== 'music'; });
        }
      }
    }
  } catch (e) {}
  return visible;
}

function getHiddenFolders(req) {
  // 管理员（班管=系统管理员）：路径只拦 cloud，其余按路径直达
  if (req.user && req.user.is_admin === 1) {
    return ['cloud'];
  }
  // 学生/officer：白名单取反（含根目录散文件）。readdir 失败时退回已知
  // 杂物名单，宁可错藏不可漏出。
  try {
    return fs.readdirSync(RESOURCES_DIR).filter(function (name) {
      return getStudentVisibleFolders().indexOf(name) === -1;
    });
  } catch (e) {
    return ['public', 'cloud', 'app-data', 'engines', 'Pikafish', 'else', 's', 'temporary', 'private'];
  }
}

// ── 系统条目（2026-11-22）──
// 系统自管的内容（app-data 应用数据、public 构建期资产、cloud 云盘存储、
// close-screen.html 平板息屏页）不该混在内容列表里。它们对谁都列表不可见，
// 但管理员仍可按路径直达：path 级闸门（isPathVisibleTo → getHiddenFolders）
// 只拦 cloud，下载/预览/管控 API 不受影响。
var SYSTEM_ROOT_ENTRIES = ['app-data', 'public', 'cloud', 'close-screen.html'];

function getListHiddenFolders(req) {
  if (req.user && req.user.is_admin === 1) {
    return SYSTEM_ROOT_ENTRIES;
  }
  return getHiddenFolders(req);
}

// 段级闸门：隐藏必须同时约束显式 ?path= 请求，只藏根列表等于没藏。
// 传空串（根目录本身）视为可见。
function isPathVisibleTo(req, userPath) {
  var rel = normalizeRelPath(userPath);
  if (rel === null) return false;
  if (!rel) return true;
  return getHiddenFolders(req).indexOf(rel.split('/')[0]) === -1;
}

// ── 路径归一化（2026-10-22 修复「管控里移动 / 重命名报错」）──
// 前端面包屑计算属性拼出来的路径是 '/videos/a.mp4'（带前导斜杠），而
// path.resolve(ROOT, '/videos/a.mp4') 在 Windows 上等于 'D:\videos\a.mp4' ——
// 直接跳到 Resources 之外，所有写操作都被 isPathSafe 判成 403「禁止访问」。
// 现在所有入口统一归一化：剥前导 /、'\' 折成 '/'、丢掉空段与 '.'，
// 出现 '..' 一律视为非法（返回 null）。
function normalizeRelPath(userPath) {
  if (userPath === undefined || userPath === null) return '';
  var raw = String(userPath).replace(/\\/g, '/').replace(/^\/+/, '');
  if (!raw) return '';
  var parts = raw.split('/');
  var out = [];
  for (var i = 0; i < parts.length; i++) {
    var seg = parts[i];
    if (!seg || seg === '.') continue;
    if (seg === '..') return null;
    out.push(seg);
  }
  return out.join('/');
}

function isPathSafe(userPath) {
  var rel = normalizeRelPath(userPath);
  if (rel === null) return false;
  var root = path.resolve(RESOURCES_DIR);
  var resolved = path.resolve(root, rel);
  // 必须落在 Resources 根内；用分隔符边界比较，避免 'Resources2/x' 这种同前缀旁路
  if (resolved !== root && resolved.indexOf(root + path.sep) !== 0) return false;
  var basename = path.basename(rel);
  if (basename !== basename.replace(/[\r\n"\\]/g, '')) return false;
  return true;
}

function isNameSafe(name) {
  if (!name) return false;
  if (name !== name.replace(/[\r\n"\\]/g, '')) return false;
  if (name.indexOf('/') !== -1 || name.indexOf('\\') !== -1) return false;
  if (name === '.' || name === '..') return false;
  return true;
}

function getFullPath(userPath) {
  var rel = normalizeRelPath(userPath);
  if (rel === null) return path.resolve(RESOURCES_DIR);
  return path.resolve(RESOURCES_DIR, rel);
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  var entries = fs.readdirSync(src, { withFileTypes: true });
  for (var i = 0; i < entries.length; i++) {
    var srcPath = path.join(src, entries[i].name);
    var destPath = path.join(dest, entries[i].name);
    if (entries[i].isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function rmDirSync(dirPath) {
  var entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (var i = 0; i < entries.length; i++) {
    var fullPath = path.join(dirPath, entries[i].name);
    if (entries[i].isDirectory()) {
      rmDirSync(fullPath);
    } else {
      fs.unlinkSync(fullPath);
    }
  }
  fs.rmdirSync(dirPath);
}

function getFileType(ext) {
  var videoExts = ['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv'];
  var imageExts = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico'];
  var audioExts = ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'wma'];
  var docExts = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'];
  var textExts = ['txt', 'md', 'json', 'js', 'ts', 'css', 'html', 'htm', 'xml', 'py', 'java', 'c', 'cpp', 'vue', 'jsx', 'csv'];
  var archiveExts = ['zip', 'rar', '7z', 'tar', 'gz', 'bz2'];

  var lowerExt = (ext || '').toLowerCase();
  if (videoExts.indexOf(lowerExt) !== -1) return 'video';
  if (imageExts.indexOf(lowerExt) !== -1) return 'image';
  if (audioExts.indexOf(lowerExt) !== -1) return 'audio';
  if (docExts.indexOf(lowerExt) !== -1) return 'document';
  if (textExts.indexOf(lowerExt) !== -1) return 'text';
  if (archiveExts.indexOf(lowerExt) !== -1) return 'archive';
  return 'other';
}

function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  var units = ['B', 'KB', 'MB', 'GB'];
  var i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(1) + ' ' + units[i];
}

function buildBreadcrumb(dirPath) {
  if (!dirPath) return [{ name: '根目录', path: '' }];
  var parts = dirPath.split('/').filter(function(p) { return p; });
  var crumbs = [{ name: '根目录', path: '' }];
  var currentPath = '';
  for (var i = 0; i < parts.length; i++) {
    currentPath = currentPath ? currentPath + '/' + parts[i] : parts[i];
    crumbs.push({ name: parts[i], path: currentPath });
  }
  return crumbs;
}

router.use(auth.requireAuth);

// ── 快页注册表（2026-11-23）──
// 动态发现 Resources/quickpages/ 下的页面文件夹，与 admin 发布端共用一份实现。
// 公告端（学生公告页/管理端表单）从这里取页面清单，取代旧的直读 index.json。
var quickpageRegistry = require('../../../server/src/utils/quickpage-registry');

router.get('/quickpages', function(req, res) {
  res.json({ code: 200, data: { pages: quickpageRegistry.loadQuickpageRegistry() } });
});

// ── 快页上传（2026-11-23）──
// 班管自助发布通道：把 HTML/资源文件直接传进 quickpages/<页面文件夹>。
// 三道约束：仅管理员；仅限 quickpages/ 一层子文件夹之下（根目录与其它区拒收，
// 防止覆盖 index.json 或污染公共区）；扩展名白名单（静态页资源集）。
var multer = require('multer');
var QUICKPAGE_UPLOAD_EXTS = ['.html', '.htm', '.css', '.js', '.mjs', '.json', '.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif', '.ico', '.woff', '.woff2', '.ttf', '.mp3', '.mp4', '.ogg', '.wav', '.txt', '.md'];
var quickpageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 10 }
});

router.post('/upload', auth.requireAdmin, quickpageUpload.array('files', 10), function(req, res) {
  var rel = normalizeRelPath(req.body.path);
  if (rel === null) return res.status(400).json({ code: 400, message: '路径非法' });
  var segs = rel.split('/');
  if (segs[0].toLowerCase() !== 'quickpages' || segs.length < 2) {
    return res.status(400).json({ code: 400, message: '仅允许上传到 quickpages/ 下的页面文件夹' });
  }
  var fullDir = path.resolve(RESOURCES_DIR, rel);
  try {
    if (!fs.existsSync(fullDir) || !fs.statSync(fullDir).isDirectory()) {
      return res.status(400).json({ code: 400, message: '目标文件夹不存在，请先在列表里新建' });
    }
  } catch (e) {
    return res.status(400).json({ code: 400, message: '目标文件夹不可访问' });
  }
  var files = req.files || [];
  if (!files.length) return res.status(400).json({ code: 400, message: '没有收到文件' });
  var saved = [];
  var skipped = [];
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    var base = path.basename(String(f.originalname || '')).replace(/\\/g, '/').split('/').pop();
    if (!isNameSafe(base)) { skipped.push(String(f.originalname) + '（文件名不安全）'); continue; }
    if (QUICKPAGE_UPLOAD_EXTS.indexOf(path.extname(base).toLowerCase()) === -1) {
      skipped.push(base + '（类型不在白名单）');
      continue;
    }
    try {
      fs.writeFileSync(path.join(fullDir, base), f.buffer);
      saved.push(base);
    } catch (e2) {
      skipped.push(base + '（写入失败）');
    }
  }
  if (!saved.length) {
    return res.status(400).json({ code: 400, message: '没有可保存的文件：' + skipped.join('；') });
  }
  res.json({
    code: 200,
    message: '已保存 ' + saved.length + ' 个文件' + (skipped.length ? '，跳过 ' + skipped.length + ' 个' : ''),
    data: { saved: saved, skipped: skipped }
  });
});

// ── 流媒体转码路由（MKV → MP4 实时转码）──

var streamTranscoder = require('../../../server/src/services/stream-transcoder');
var _ffmpegAvailable = null;

function isFFmpegAvailable() {
  if (_ffmpegAvailable === null) {
    _ffmpegAvailable = streamTranscoder.checkFFmpeg();
  }
  return _ffmpegAvailable;
}

// 转码并返回渐进式 MP4 流
router.get('/stream', async function(req, res) {
  var filePath = req.query.path;
  if (!filePath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }
  if (!isPathSafe(filePath) || !isPathVisibleTo(req, filePath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(filePath);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  if (!isFFmpegAvailable()) {
    return res.status(500).json({
      code: 500,
      message: '服务器未安装 ffmpeg，无法播放 MKV 文件。请联系管理员安装 ffmpeg。'
    });
  }

  var mp4Path, hash;
  try {
    var result = streamTranscoder.start(fullPath);
    hash = result.hash;
    mp4Path = result.outputPath;
    // 异步等待 MP4 数据就绪（不阻塞事件循环）
    var ready = await streamTranscoder.waitForReady(hash, 262144, 120000);
    if (!ready) {
      return res.status(500).json({ code: 500, message: '转码超时，请重试' });
    }
    streamTranscoder.touch(hash);
  } catch (e) {
    if (e.statusCode === 503) {
      res.set('Retry-After', String(e.retryAfter || 3));
      return res.status(503).json({ code: 503, message: e.message, retryAfter: e.retryAfter || 3 });
    }
    if (e.statusCode === 404) {
      return res.status(404).json({ code: 404, message: e.message });
    }
    console.error('[stream] error:', e.message || e);
    return res.status(500).json({ code: 500, message: '转码启动失败' });
  }

  // 转码过程中文件持续增长 → 不设 Content-Length，用轮询流式推送
  res.set('Cache-Control', 'no-store');
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Content-Type', 'video/mp4');

  var fd = fs.openSync(mp4Path, 'r');
  var readPos = 0;
  var ended = false;

  // 清理：请求断开时停止
  req.on('close', function() {
    ended = true;
    try { fs.closeSync(fd); } catch (e) {}
    streamTranscoder.touch(hash);
  });

  // 轮询推送新数据
  function pushData() {
    if (ended) return;
    try {
      var stat = fs.fstatSync(fd);
      var available = stat.size;
      if (available > readPos) {
        var buf = Buffer.alloc(available - readPos);
        var bytesRead = fs.readSync(fd, buf, 0, buf.length, readPos);
        if (bytesRead > 0) {
          res.write(buf.slice(0, bytesRead));
          readPos += bytesRead;
        }
      }
    } catch (e) {
      ended = true;
      try { fs.closeSync(fd); } catch (e2) {}
      res.end();
      return;
    }
    // 检查 ffmpeg 是否已退出
    var task = streamTranscoder.getTask(hash);
    var ffDone = task ? (task._exitCode !== null && task._exitCode !== undefined) : false;
    if (ffDone && readPos >= (fs.fstatSync(fd).size || 0)) {
      ended = true;
      try { fs.closeSync(fd); } catch (e) {}
      res.end();
      return;
    }
    setTimeout(pushData, 250);
  }

  pushData();
});

router.get('/', function(req, res) {
  var dirPath = req.query.path || '';
  if (!isPathSafe(dirPath) || !isPathVisibleTo(req, dirPath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(dirPath);

  fs.readdir(fullPath, function(err, files) {
    if (err) {
      return res.status(404).json({ code: 404, message: '目录不存在' });
    }

    var fileList = [];
    var hiddenFolders = getListHiddenFolders(req);
    // 白名单只约束 Resources 根的直接子项；子目录内部不套用（避免误伤同名用户文件）
    var atResourceRoot = !normalizeRelPath(dirPath);
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (file.startsWith('.')) continue;
      if (atResourceRoot && hiddenFolders.indexOf(file) !== -1) continue;
      var filePath = path.join(fullPath, file);
      try {
        var stat = fs.statSync(filePath);
        var ext = path.extname(file).substring(1);
        fileList.push({
          name: file,
          is_dir: stat.isDirectory(),
          fileType: stat.isDirectory() ? 'folder' : getFileType(ext),
          size: stat.size,
          sizeFormatted: stat.isDirectory() ? '--' : formatSize(stat.size),
          modified: stat.mtime.toISOString(),
          extension: stat.isDirectory() ? '' : ext
        });
      } catch (e) {
        // skip
      }
    }

    fileList.sort(function(a, b) {
      if (a.is_dir && !b.is_dir) return -1;
      if (!a.is_dir && b.is_dir) return 1;
      return a.name.localeCompare(b.name);
    });

    var breadcrumbs = buildBreadcrumb(dirPath);

    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');

    res.json({
      code: 200,
      message: 'ok',
      data: {
        files: fileList,
        path: dirPath,
        breadcrumbs: breadcrumbs
      }
    });
  });
});

router.get('/search', function(req, res) {
  var query = (req.query.q || '').trim().toLowerCase();
  var typeFilter = req.query.type || '';
  var dirPath = req.query.path || '';

  if (!query) {
    return res.status(400).json({ code: 400, message: '搜索关键词不能为空' });
  }

  // 显式传入被隐藏的根目录时退回从根搜（白名单会在遍历层跳过它们），而不是拒绝
  var searchRoot = (isPathSafe(dirPath) && isPathVisibleTo(req, dirPath)) ? getFullPath(dirPath) : RESOURCES_DIR;
  var results = [];
  var hiddenFolders = getListHiddenFolders(req);
  // 白名单只约束 Resources 根的第一层；从子目录起搜或深入子目录后不再套用
  var restrictRootEntries = path.resolve(searchRoot) === path.resolve(RESOURCES_DIR);

  function searchDir(dir, relBase) {
    try {
      var items = fs.readdirSync(dir);
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        if (item.startsWith('.')) continue;
        if (restrictRootEntries && relBase === '' && hiddenFolders.indexOf(item) !== -1) continue;
        var itemPath = path.join(dir, item);
        var relPath = relBase ? relBase + '/' + item : item;
        try {
          var stat = fs.statSync(itemPath);
          if (stat.isDirectory()) {
            if (item.toLowerCase().indexOf(query) !== -1) {
              results.push({
                name: item,
                is_dir: true,
                fileType: 'folder',
                size: 0,
                sizeFormatted: '--',
                modified: stat.mtime.toISOString(),
                path: relPath
              });
            }
            searchDir(itemPath, relPath);
          } else {
            var ext = path.extname(item).substring(1);
            var fType = getFileType(ext);
            if (item.toLowerCase().indexOf(query) !== -1) {
              if (typeFilter && typeFilter !== fType) continue;
              results.push({
                name: item,
                is_dir: false,
                fileType: fType,
                size: stat.size,
                sizeFormatted: formatSize(stat.size),
                modified: stat.mtime.toISOString(),
                extension: ext,
                path: relPath
              });
            }
          }
        } catch (e) {
          // skip
        }
      }
    } catch (e) {
      // skip
    }
  }

  searchDir(searchRoot, dirPath);

  results.sort(function(a, b) {
    if (a.is_dir && !b.is_dir) return -1;
    if (!a.is_dir && b.is_dir) return 1;
    return a.name.localeCompare(b.name);
  });

  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({ code: 200, message: 'ok', data: { results: results, query: query } });
});

router.get('/download', function(req, res) {
  var filePath = req.query.path;
  if (!filePath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }
  if (!isPathSafe(filePath) || !isPathVisibleTo(req, filePath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(filePath);

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  var stat = fs.statSync(fullPath);
  if (stat.isDirectory()) {
    return res.status(400).json({ code: 400, message: '不能下载文件夹' });
  }

  var ext = path.extname(fullPath).substring(1).toLowerCase();
  var mimeMap = {
    'html': 'text/html', 'htm': 'text/html', 'css': 'text/css',
    'js': 'application/javascript', 'json': 'application/json',
    'txt': 'text/plain', 'md': 'text/markdown', 'csv': 'text/csv',
    'xml': 'application/xml', 'py': 'text/x-python', 'java': 'text/x-java-source',
    'c': 'text/x-c', 'cpp': 'text/x-c++src', 'vue': 'text/x-vue',
    'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg',
    'gif': 'image/gif', 'webp': 'image/webp', 'svg': 'image/svg+xml', 'bmp': 'image/bmp',
    'mp4': 'video/mp4', 'webm': 'video/webm', 'mkv': 'video/x-matroska',
    'avi': 'video/x-msvideo', 'mov': 'video/quicktime',
    'mp3': 'audio/mpeg', 'wav': 'audio/wav', 'ogg': 'audio/ogg',
    'flac': 'audio/flac', 'm4a': 'audio/mp4', 'aac': 'audio/aac',
    'pdf': 'application/pdf',
    'zip': 'application/zip', 'rar': 'application/x-rar-compressed',
    '7z': 'application/x-7z-compressed', 'tar': 'application/x-tar',
    'gz': 'application/gzip'
  };

  var mimeType = mimeMap[ext] || 'application/octet-stream';

  var fileName = path.basename(fullPath);
  var encodedName = encodeURIComponent(fileName);
  res.set('Content-Type', mimeType);
  res.set('Content-Length', stat.size);
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Content-Disposition', "attachment; filename=\"" + encodedName + "\"; filename*=UTF-8''" + encodedName);

  var fileStream = fs.createReadStream(fullPath);
  fileStream.pipe(res);
});

router.get('/raw', function(req, res) {
  var filePath = req.query.path;
  if (!filePath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }
  if (!isPathSafe(filePath) || !isPathVisibleTo(req, filePath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(filePath);

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  var stat = fs.statSync(fullPath);
  if (stat.isDirectory()) {
    return res.status(400).json({ code: 400, message: '不能预览文件夹' });
  }

  var ext = path.extname(fullPath).substring(1).toLowerCase();
  var mimeMap = {
    'html': 'text/html', 'htm': 'text/html', 'css': 'text/css',
    'js': 'application/javascript', 'json': 'application/json',
    'txt': 'text/plain', 'md': 'text/markdown', 'csv': 'text/csv',
    'xml': 'application/xml', 'py': 'text/x-python', 'java': 'text/x-java-source',
    'c': 'text/x-c', 'cpp': 'text/x-c++src', 'vue': 'text/x-vue',
    'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg',
    'gif': 'image/gif', 'webp': 'image/webp', 'svg': 'image/svg+xml', 'bmp': 'image/bmp', 'ico': 'image/x-icon',
    'mp4': 'video/mp4', 'webm': 'video/webm', 'mkv': 'video/x-matroska',
    'avi': 'video/x-msvideo', 'mov': 'video/quicktime',
    'mp3': 'audio/mpeg', 'wav': 'audio/wav', 'ogg': 'audio/ogg',
    'flac': 'audio/flac', 'm4a': 'audio/mp4', 'aac': 'audio/aac',
    'pdf': 'application/pdf',
    'zip': 'application/zip', 'rar': 'application/x-rar-compressed',
    '7z': 'application/x-7z-compressed', 'tar': 'application/x-tar',
    'gz': 'application/gzip',
    'woff': 'font/woff', 'woff2': 'font/woff2', 'ttf': 'font/ttf', 'otf': 'font/otf', 'eot': 'application/vnd.ms-fontobject'
  };

  var mimeType = mimeMap[ext] || 'application/octet-stream';

  res.set('Content-Type', mimeType);
  res.set('Content-Length', stat.size);
  res.set('Cache-Control', 'public, max-age=3600');
  res.set('Access-Control-Allow-Origin', '*');

  var fileStream = fs.createReadStream(fullPath);
  fileStream.pipe(res);
});

router.get('/preview', function(req, res) {
  var filePath = req.query.path;
  if (!filePath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }
  if (!isPathSafe(filePath) || !isPathVisibleTo(req, filePath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(filePath);

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  var ext = path.extname(fullPath).substring(1).toLowerCase();
  var textExts = ['txt', 'md', 'json', 'js', 'ts', 'css', 'xml', 'py', 'java', 'c', 'cpp', 'vue', 'jsx', 'csv'];
  var htmlExts = ['html', 'htm'];

  if (htmlExts.indexOf(ext) !== -1) {
    fs.readFile(fullPath, 'utf-8', function(err, content) {
      if (err) {
        return res.status(500).json({ code: 500, message: '读取文件失败' });
      }
      res.json({
        code: 200,
        data: {
          content: content,
          name: path.basename(fullPath),
          extension: ext,
          type: 'html'
        }
      });
    });
    return;
  }

  if (textExts.indexOf(ext) !== -1) {
    fs.readFile(fullPath, 'utf-8', function(err, content) {
      if (err) {
        return res.status(500).json({ code: 500, message: '读取文件失败' });
      }
      res.json({
        code: 200,
        data: {
          content: content,
          name: path.basename(fullPath),
          extension: ext,
          type: 'text'
        }
      });
    });
    return;
  }

  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.sendFile(fullPath);
});

router.delete('/file', auth.requireAdmin, function(req, res) {
  var filePath = req.body.path;
  if (!filePath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }
  if (!isPathSafe(filePath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(filePath);

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  try {
    var stat = fs.statSync(fullPath);
    var pathParts = filePath.split('/').filter(function(p) { return p; });
    if (stat.isDirectory() && pathParts.length <= 1) {
      return res.status(403).json({ code: 403, message: '禁止删除一级文件夹' });
    }
    if (stat.isDirectory()) {
      fs.rmSync(fullPath, { recursive: true });
    } else {
      fs.unlinkSync(fullPath);
    }
    res.json({ code: 200, message: '删除成功' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '删除失败' });
  }
});

router.patch('/rename', auth.requireAdmin, function(req, res) {
  var oldPath = req.body.old_path;
  // 去掉首尾空白：Windows 不允许文件名结尾带空格（会被静默裁掉），
  // 前端 trim 过一道，后端再兜一道，避免「提示成功但名字没变」。
  var newName = typeof req.body.new_name === 'string' ? req.body.new_name.trim() : '';

  if (!oldPath || !newName) {
    return res.status(400).json({ code: 400, message: '参数不完整' });
  }
  if (!isPathSafe(oldPath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }
  if (!isNameSafe(newName)) {
    return res.status(400).json({ code: 400, message: '文件名包含非法字符' });
  }

  var oldFullPath = getFullPath(oldPath);
  var dir = path.dirname(oldFullPath);
  var newFullPath = path.join(dir, newName);

  if (!fs.existsSync(oldFullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }
  // 改成同名 = 用户其实没改，按成功返回。此前报「目标名称已存在」，
  // 用户会以为是故障（同一个输入、两种结果，语义上是 no-op）。
  if (path.resolve(newFullPath) === path.resolve(oldFullPath)) {
    return res.json({ code: 200, message: '名称未变化' });
  }
  if (fs.existsSync(newFullPath)) {
    var isDir = false;
    try { isDir = fs.statSync(oldFullPath).isDirectory(); } catch (e) {}
    return res.status(400).json({ code: 400, message: '目标名称已存在' + (isDir ? '同名文件夹' : '同名文件') });
  }

  try {
    fs.renameSync(oldFullPath, newFullPath);
    res.json({ code: 200, message: '重命名成功' });
  } catch (e) {
    // Windows 上文件被播放器/预览占用会抛 EPERM/EBUSY；跨盘会抛 EXDEV
    // （Resources 一般同盘，但资源目录可外置到别的盘，必须兜住）。
    if (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EXDEV') {
      try {
        if (fs.statSync(oldFullPath).isDirectory()) {
          copyDirSync(oldFullPath, newFullPath);
          rmDirSync(oldFullPath);
        } else {
          fs.copyFileSync(oldFullPath, newFullPath);
          fs.unlinkSync(oldFullPath);
        }
        return res.json({ code: 200, message: '重命名成功' });
      } catch (e2) {
        if (e2.code === 'EPERM' || e2.code === 'EBUSY') {
          return res.status(423).json({ code: 423, message: '文件正被占用（可能正在播放或预览），请关闭后重试' });
        }
        return res.status(500).json({ code: 500, message: '重命名失败：' + (e2.code || e2.message || '未知错误') });
      }
    }
    if (e.code === 'EINVAL') {
      return res.status(400).json({ code: 400, message: '目标名称不合法' });
    }
    console.error('[resource] rename failed:', e.code, e.message);
    res.status(500).json({ code: 500, message: '重命名失败：' + (e.code || e.message || '未知错误') });
  }
});

router.post('/move', auth.requireAdmin, function(req, res) {
  var sourcePaths = req.body.source_paths;
  var targetDir = req.body.target_dir;

  // target_dir 允许空字符串 = 移回 Resources 根目录。
  // 旧代码用 `if (!targetDir)` 判空，把「移到根目录」当成「参数不完整」直接 400，
  // 于是用户一旦把文件挪进子文件夹就再也移不回来。
  if (!Array.isArray(sourcePaths) || sourcePaths.length === 0 || typeof targetDir !== 'string') {
    return res.status(400).json({ code: 400, message: '参数不完整' });
  }

  for (var i = 0; i < sourcePaths.length; i++) {
    if (!isPathSafe(sourcePaths[i]) || !isPathSafe(targetDir)) {
      return res.status(403).json({ code: 403, message: '禁止访问' });
    }
  }

  try {
    var targetDirFullPath = getFullPath(targetDir);
    if (!fs.existsSync(targetDirFullPath)) {
      return res.status(400).json({ code: 400, message: '目标目录不存在' });
    }
    if (!fs.statSync(targetDirFullPath).isDirectory()) {
      return res.status(400).json({ code: 400, message: '目标路径不是目录' });
    }

    for (var j = 0; j < sourcePaths.length; j++) {
      var sourceFullPath = getFullPath(sourcePaths[j]);
      var targetFullPath = path.join(targetDirFullPath, path.basename(sourceFullPath));

      if (path.resolve(sourceFullPath) === path.resolve(targetFullPath)) {
        return res.status(400).json({ code: 400, message: '源路径和目标路径相同' });
      }
      if (!fs.existsSync(sourceFullPath)) {
        return res.status(400).json({ code: 400, message: '源文件不存在: ' + path.basename(sourceFullPath) });
      }
      // 文件夹不能移动到它自己或自己的子孙目录里（Windows 上会抛 EINVAL，看不出原因）
      var srcResolved = path.resolve(sourceFullPath);
      var dstDirResolved = path.resolve(targetDirFullPath);
      try {
        if (fs.statSync(sourceFullPath).isDirectory() &&
            (dstDirResolved === srcResolved || dstDirResolved.indexOf(srcResolved + path.sep) === 0)) {
          return res.status(400).json({ code: 400, message: '不能把文件夹移动到它自己里面: ' + path.basename(sourceFullPath) });
        }
      } catch (statErr) {
        return res.status(400).json({ code: 400, message: '源文件无法读取: ' + path.basename(sourceFullPath) });
      }
      if (fs.existsSync(targetFullPath)) {
        return res.status(400).json({ code: 400, message: '目标位置已存在: ' + path.basename(sourceFullPath) });
      }

      try {
        fs.renameSync(sourceFullPath, targetFullPath);
      } catch (renameErr) {
        if (renameErr.code === 'EXDEV' || renameErr.code === 'EPERM') {
          if (fs.statSync(sourceFullPath).isDirectory()) {
            copyDirSync(sourceFullPath, targetFullPath);
            rmDirSync(sourceFullPath);
          } else {
            fs.copyFileSync(sourceFullPath, targetFullPath);
            fs.unlinkSync(sourceFullPath);
          }
        } else {
          throw renameErr;
        }
      }
    }
    res.json({ code: 200, message: '移动成功' });
  } catch (e) {
    console.error('[resource] move failed:', e.code, e.message);
    res.status(500).json({ code: 500, message: '移动失败: ' + (e.message || e.code || '') });
  }
});

router.post('/copy', auth.requireAdmin, function(req, res) {
  var sourcePaths = req.body.source_paths;
  var targetDir = req.body.target_dir;

  // 同 move：target_dir 允许空字符串 = 复制到 Resources 根目录
  if (!Array.isArray(sourcePaths) || sourcePaths.length === 0 || typeof targetDir !== 'string') {
    return res.status(400).json({ code: 400, message: '参数不完整' });
  }

  for (var i = 0; i < sourcePaths.length; i++) {
    if (!isPathSafe(sourcePaths[i]) || !isPathSafe(targetDir)) {
      return res.status(403).json({ code: 403, message: '禁止访问' });
    }
  }

  try {
    var copyTargetDirFull = getFullPath(targetDir);
    if (!fs.existsSync(copyTargetDirFull) || !fs.statSync(copyTargetDirFull).isDirectory()) {
      return res.status(400).json({ code: 400, message: '目标目录不存在' });
    }
    for (var j = 0; j < sourcePaths.length; j++) {
      var sourceFullPath = getFullPath(sourcePaths[j]);
      if (!fs.existsSync(sourceFullPath)) {
        return res.status(400).json({ code: 400, message: '源文件不存在: ' + path.basename(sourceFullPath) });
      }
      var targetFullPath = path.join(copyTargetDirFull, path.basename(sourceFullPath));
      // cpSync 默认 overwrite:true，会静默覆盖同名文件 —— 先挡一道，让用户看见
      if (fs.existsSync(targetFullPath)) {
        return res.status(400).json({ code: 400, message: '目标位置已存在: ' + path.basename(sourceFullPath) });
      }
      fs.cpSync(sourceFullPath, targetFullPath, { recursive: true });
    }
    res.json({ code: 200, message: '复制成功' });
  } catch (e) {
    console.error('[resource] copy failed:', e.code, e.message);
    res.status(500).json({ code: 500, message: '复制失败: ' + (e.code || e.message || '') });
  }
});

router.post('/create-folder', auth.requireAdmin, function(req, res) {
  var parentPath = req.body.parent_path || '';
  var folderName = req.body.folder_name;

  if (!folderName) {
    return res.status(400).json({ code: 400, message: '文件夹名称不能为空' });
  }
  if (!isNameSafe(folderName)) {
    return res.status(400).json({ code: 400, message: '文件夹名称包含非法字符' });
  }
  if (!isPathSafe(parentPath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = path.join(getFullPath(parentPath), folderName);

  if (fs.existsSync(fullPath)) {
    return res.status(400).json({ code: 400, message: '文件夹已存在' });
  }

  try {
    fs.mkdirSync(fullPath, { recursive: true });
    res.json({ code: 200, message: '创建成功' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '创建失败' });
  }
});

var IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.ico'];
var MEDIA_EXTS = ['.mp4', '.webm', '.mp3', '.wav', '.ogg', '.flac', '.m4a'];
var FONT_EXTS = ['.woff', '.woff2', '.ttf', '.otf', '.eot'];
var CODE_EXTS = ['.js', '.mjs', '.ts', '.wasm', '.json', '.css'];
var DATA_EXTS = ['.dat', '.bin', '.obj', '.gltf', '.glb', '.babylon', '.scene'];
var ASSET_EXTS = IMAGE_EXTS.concat(MEDIA_EXTS).concat(FONT_EXTS).concat(CODE_EXTS).concat(DATA_EXTS);

function rewriteExternalUrls(html, dirFullPath, baseHref) {
  var urlPattern = /(src|href|data-src|data-href)\s*=\s*["']([^"']+)["']/gi;
  var jsUrlPattern = /["']((https?:\/\/)[^"']+\.(png|jpg|jpeg|gif|webp|bmp|svg|mp4|webm|mp3|wav|ogg|css|js|woff2?|ttf|otf|eot|wasm|mjs|json|dat|bin|gltf|glb))["']/gi;

  var localFileCache = null;

  function getLocalFiles() {
    if (localFileCache) return localFileCache;
    localFileCache = {};
    try {
      _scanDir(dirFullPath, dirFullPath, localFileCache);
    } catch (e) {}
    return localFileCache;
  }

  function _scanDir(base, current, cache) {
    var entries = fs.readdirSync(current);
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var fullPath = path.join(current, entry);
      var stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        _scanDir(base, fullPath, cache);
      } else {
        var ext = path.extname(entry).toLowerCase();
        if (ASSET_EXTS.indexOf(ext) !== -1) {
          cache[entry.toLowerCase()] = path.relative(base, fullPath).replace(/\\/g, '/');
        }
      }
    }
  }

  html = html.replace(urlPattern, function(match, attr, url) {
    if (url.charAt(0) === '#' || url.charAt(0) === '/' || url.indexOf('data:') === 0 || url.indexOf('javascript:') === 0 || url.indexOf('mailto:') === 0) {
      return match;
    }
    if (url.indexOf('http://') !== 0 && url.indexOf('https://') !== 0) {
      return match;
    }
    var fileName = url.split('/').pop().split('?')[0].split('#')[0];
    if (!fileName) return match;
    var localFiles = getLocalFiles();
    var localPath = localFiles[fileName.toLowerCase()];
    if (localPath) {
      return attr + '="' + baseHref + encodeURIComponent(localPath).replace(/%2F/g, '/') + '"';
    }
    return match;
  });

  html = html.replace(jsUrlPattern, function(match, url, protocol, ext) {
    var fileName = url.split('/').pop().split('?')[0].split('#')[0];
    if (!fileName) return match;
    var localFiles = getLocalFiles();
    var localPath = localFiles[fileName.toLowerCase()];
    if (localPath) {
      return '"' + baseHref + encodeURIComponent(localPath).replace(/%2F/g, '/') + '"';
    }
    return match;
  });

  return html;
}

function rewriteCssLinks(html, htmlDirPath) {
  var linkPattern = /(<link\s[^>]*href\s*=\s*["'])([^"']+\.css)(["'][^>]*>)/gi;
  return html.replace(linkPattern, function(match, prefix, cssHref, suffix) {
    if (cssHref.indexOf('://') !== -1 || cssHref.indexOf('/api/resources/css-proxy') === 0) {
      return match;
    }
    var cssPath;
    if (cssHref.charAt(0) === '/') {
      cssPath = cssHref.substring(1);
    } else {
      cssPath = htmlDirPath + '/' + cssHref;
    }
    cssPath = path.normalize(cssPath).replace(/\\/g, '/');
    return prefix + '/api/resources/css-proxy?path=' + encodeURIComponent(cssPath) + suffix;
  });
}

router.get('/css-proxy', auth.requireAuth, function(req, res) {
  var filePath = req.query.path;
  if (!filePath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }
  if (!isPathSafe(filePath) || !isPathVisibleTo(req, filePath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(filePath);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  var ext = path.extname(fullPath).substring(1).toLowerCase();
  if (ext !== 'css') {
    return res.status(400).json({ code: 400, message: '仅支持CSS文件' });
  }

  var cssContent = fs.readFileSync(fullPath, 'utf-8');
  var dirPath = path.dirname(filePath);
  var fullDirPath = getFullPath(dirPath);

  var dirParts = dirPath.split(/[/\\]/);
  var encodedDirParts = [];
  for (var i = 0; i < dirParts.length; i++) {
    if (dirParts[i]) {
      encodedDirParts.push(encodeURIComponent(dirParts[i]));
    }
  }
  var baseHref = '/resources/' + encodedDirParts.join('/') + '/';

  cssContent = rewriteCssUrls(cssContent, fullDirPath, baseHref);

  res.set('Content-Type', 'text/css; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600');
  res.removeHeader('Cross-Origin-Embedder-Policy');
  res.removeHeader('Cross-Origin-Resource-Policy');
  res.send(cssContent);
});

function rewriteCssUrls(css, dirFullPath, baseHref) {
  var localFileCache = null;

  function getLocalFiles() {
    if (localFileCache) return localFileCache;
    localFileCache = {};
    try {
      _scanDir(dirFullPath, dirFullPath, localFileCache);
    } catch (e) {}
    return localFileCache;
  }

  function _scanDir(base, current, cache) {
    var entries = fs.readdirSync(current);
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var fp = path.join(current, entry);
      var st = fs.statSync(fp);
      if (st.isDirectory()) {
        _scanDir(base, fp, cache);
      } else {
        var e = path.extname(entry).toLowerCase();
        if (ASSET_EXTS.indexOf(e) !== -1) {
          cache[entry.toLowerCase()] = path.relative(base, fp).replace(/\\/g, '/');
        }
      }
    }
  }

  var cssUrlPattern = /url\(\s*["']?(https?:\/\/[^"')\s]+)["']?\s*\)/gi;
  css = css.replace(cssUrlPattern, function(match, url) {
    var fileName = url.split('/').pop().split('?')[0].split('#')[0];
    if (!fileName) return match;
    var localFiles = getLocalFiles();
    var localPath = localFiles[fileName.toLowerCase()];
    if (localPath) {
      return 'url("' + baseHref + encodeURIComponent(localPath).replace(/%2F/g, '/') + '")';
    }
    return match;
  });

  // 重写CSS中的相对路径url()
  var relativeUrlPattern = /url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/gi;
  var processedCss = css.replace(relativeUrlPattern, function(match, url) {
    if (url.indexOf('data:') === 0 || url.indexOf('http://') === 0 || url.indexOf('https://') === 0 || url.indexOf('#') === 0) {
      return match;
    }
    var resolvedUrl = url;
    if (url.charAt(0) !== '/' && !url.startsWith('../')) {
      // 相对路径：尝试在本地文件中查找
      var fileName = url.split('?')[0].split('#')[0];
      var localFiles = getLocalFiles();
      var localPath = localFiles[fileName.toLowerCase()];
      if (localPath) {
        return 'url("' + baseHref + encodeURIComponent(localPath).replace(/%2F/g, '/') + '")';
      }
    }
    return match;
  });
  return processedCss;
}

router.get('/html-proxy', auth.requireAuth, function(req, res) {
  var filePath = req.query.path;
  if (!filePath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }
  if (!isPathSafe(filePath) || !isPathVisibleTo(req, filePath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(filePath);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  var stat = fs.statSync(fullPath);
  if (stat.isDirectory()) {
    return res.status(400).json({ code: 400, message: '不能预览文件夹' });
  }

  var ext = path.extname(fullPath).substring(1).toLowerCase();
  if (ext !== 'html' && ext !== 'htm') {
    return res.status(400).json({ code: 400, message: '仅支持HTML文件预览' });
  }

  var dirPath = path.dirname(filePath);
  var htmlContent = fs.readFileSync(fullPath, 'utf-8');

  var dirParts = dirPath.split(/[/\\]/);
  var encodedDirParts = [];
  for (var i = 0; i < dirParts.length; i++) {
    if (dirParts[i]) {
      encodedDirParts.push(encodeURIComponent(dirParts[i]));
    }
  }
  var baseHref = '/resources/' + encodedDirParts.join('/') + '/';
  var hsBaseHref = '/api/resources/hs/' + (dirPath ? dirPath.replace(/\\/g, '/') + '/' : '');

  // 注入base标签解析相对路径资源
  if (htmlContent.match(/<head[^>]*>/i)) {
    htmlContent = htmlContent.replace(/<head[^>]*>/i, '$&<base href="' + baseHref + '">');
  } else if (htmlContent.match(/<html[^>]*>/i)) {
    htmlContent = htmlContent.replace(/<html[^>]*>/i, '$&<head><base href="' + baseHref + '"></head>');
  } else {
    htmlContent = '<base href="' + baseHref + '">' + htmlContent;
  }

  var fullDirPath = getFullPath(dirPath);
  htmlContent = rewriteExternalUrls(htmlContent, fullDirPath, baseHref);
  htmlContent = rewriteCssLinks(htmlContent, dirPath);

  // 注入WASM和多线程支持所需的meta标签
  var wasmSupportMeta = '<meta name="supported-csp" content="default-src * \'unsafe-inline\' \'unsafe-eval\' data: blob:;">';
  if (htmlContent.match(/<head[^>]*>/i)) {
    htmlContent = htmlContent.replace(/<head[^>]*>/i, '$&' + wasmSupportMeta);
  } else {
    htmlContent = wasmSupportMeta + htmlContent;
  }

  // 设置响应头：支持WASM SharedArrayBuffer、跨域资源加载、Worker线程
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Cross-Origin-Opener-Policy', 'same-origin');
  res.set('Cross-Origin-Embedder-Policy', 'require-corp');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, OPTIONS, HEAD');
  res.set('Access-Control-Allow-Headers', '*');
  res.set('Content-Security-Policy', "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; img-src * data: blob:; font-src * data:; media-src * blob:; style-src * 'unsafe-inline'; script-src * 'unsafe-inline' 'unsafe-eval'; worker-src * blob:; connect-src *;");
  res.removeHeader('X-Frame-Options');
  res.removeHeader('Referrer-Policy');
  res.send(htmlContent);
});

router.get('/hs/:path(*)', auth.requireAuth, function(req, res) {
  var requestedPath = req.params.path || '';
  if (!requestedPath) {
    return res.status(400).json({ code: 400, message: '文件路径不能为空' });
  }

  var normalizedPath = path.normalize(requestedPath).replace(/\\/g, '/');
  if (normalizedPath.startsWith('..')) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }
  if (!isPathSafe(normalizedPath) || !isPathVisibleTo(req, normalizedPath)) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }

  var fullPath = getFullPath(normalizedPath);
  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ code: 404, message: '文件不存在' });
  }

  var stat = fs.statSync(fullPath);
  if (stat.isDirectory()) {
    return res.status(400).json({ code: 400, message: '不能预览文件夹' });
  }

  var ext = path.extname(fullPath).substring(1).toLowerCase();
  var mimeMap = {
    'html': 'text/html', 'htm': 'text/html', 'css': 'text/css',
    'js': 'application/javascript', 'mjs': 'application/javascript',
    'json': 'application/json', 'txt': 'text/plain', 'md': 'text/markdown',
    'csv': 'text/csv', 'xml': 'application/xhtml+xml',
    'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg',
    'gif': 'image/gif', 'webp': 'image/webp', 'svg': 'image/svg+xml',
    'bmp': 'image/bmp', 'ico': 'image/x-icon',
    'mp4': 'video/mp4', 'webm': 'video/webm', 'mkv': 'video/x-matroska',
    'avi': 'video/x-msvideo', 'mov': 'video/quicktime',
    'mp3': 'audio/mpeg', 'wav': 'audio/wav', 'ogg': 'audio/ogg',
    'flac': 'audio/flac', 'm4a': 'audio/mp4', 'aac': 'audio/aac',
    'pdf': 'application/pdf',
    'wasm': 'application/wasm',
    'woff': 'font/woff', 'woff2': 'font/woff2', 'ttf': 'font/ttf',
    'otf': 'font/otf', 'eot': 'application/vnd.ms-fontobject',
    'data': 'application/octet-stream', 'bin': 'application/octet-stream',
    'dat': 'application/octet-stream', 'obj': 'model/obj',
    'glb': 'model/gltf-binary', 'gltf': 'model/gltf+json',
    'mpkg': 'application/vnd.apple.installer+xml',
    'swf': 'application/x-shockwave-flash',
    'webmanifest': 'application/manifest+json',
    'xhtml': 'application/xhtml+xml',
    'ts': 'application/typescript'
  };

  var mimeType = mimeMap[ext] || 'application/octet-stream';
  res.set('Content-Type', mimeType);
  res.set('Content-Length', stat.size);
  res.set('Cache-Control', 'public, max-age=3600');
  // 支持WASM跨域加载和SharedArrayBuffer
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, OPTIONS, HEAD, RANGE');
  res.set('Access-Control-Allow-Headers', '*');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  if (ext === 'wasm') {
    res.set('Accept-Ranges', 'bytes');
    res.set('Cross-Origin-Embedder-Policy', 'same-origin');
  }

  // 处理Range请求（WASM流式编译需要）
  var rangeHeader = req.headers.range;
  if (rangeHeader && (ext === 'wasm' || ext === 'mp4' || ext === 'webm')) {
    var parts = rangeHeader.replace(/bytes=/, '').split('-');
    var start = parseInt(parts[0], 10) || 0;
    var end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    var chunkSize = end - start + 1;
    if (start >= stat.size) {
      return res.status(416).set('Content-Range', 'bytes */' + stat.size).end();
    }
    res.status(206);
    res.set('Content-Range', 'bytes ' + start + '-' + end + '/' + stat.size);
    res.set('Content-Length', chunkSize);
    var fileStream = fs.createReadStream(fullPath, { start: start, end: end });
    fileStream.pipe(res);
  } else {
    var fileStream = fs.createReadStream(fullPath);
    fileStream.pipe(res);
  }
});

// CORS预检请求处理
router.options('/hs/:path(*)', auth.requireAuth, function(req, res) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Methods', 'GET, OPTIONS, HEAD, RANGE');
  res.set('Access-Control-Allow-Headers', '*');
  res.set('Access-Control-Max-Age', '86400');
  res.sendStatus(204);
});

module.exports = router;
