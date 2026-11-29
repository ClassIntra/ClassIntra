var express = require('express');
var router = express.Router();
var path = require('path');
var fs = require('fs');
var config = require('../config');
var db = require('../utils/db');
var time = require('../utils/time');

var WALLPAPER_DIR = path.join(config.resourcesDir, 'public', 'wallpaper');
var WEATHER_ICONS_DIR = path.join(config.resourcesDir, 'public', 'weather-icons');
// 内置壁纸只在「内置」分类展示，不重复出现在「静态」里
var BUILTIN_WALLPAPERS = [
  'jplenio-sunset-7449868_1920.jpg', 'htoh-ice-2381291_1920.jpg',
  'couleur-water-3710420_1920.jpg', 'smiling_vivian-spring-2322682_1920.jpg',
  'photo-graphe-sky-3294543_1920.jpg', 'ptnorbert-star-trails-2234343_1920.jpg',
  'roshan_bhatia-flowers-7382926_1920.jpg', 'bessi-tree-736882_1920.jpg',
  'florianhoellmueller-mountains-4950252_1920.jpg', 'elg21-fog-4436636.jpg'
];

function setNoCache(res) {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
}

router.get('/wallpapers', function(req, res) {
  if (!fs.existsSync(WALLPAPER_DIR)) {
    fs.mkdirSync(WALLPAPER_DIR, { recursive: true });
  }

  fs.readdir(WALLPAPER_DIR, function(err, files) {
    if (err) {
      return res.json({ code: 200, data: { wallpapers: [], videos: [] } });
    }

    var wallpapers = [];
    var videos = [];
    var imageExts = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
    var videoExts = ['.mp4', '.webm', '.mov'];

    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (BUILTIN_WALLPAPERS.indexOf(file) !== -1) continue;
      var ext = path.extname(file).toLowerCase();
      var name = path.basename(file, ext);
      // URL 带 mtime 版本：文件被替换（如 4K→1080p 转码）后 URL 立即变化，
      // 浏览器不会拿着旧缓存当新片（/resources 是 SWR，光靠后台校验会滞后一次）
      var mtime = 0;
      try { mtime = Math.round(fs.statSync(path.join(WALLPAPER_DIR, file)).mtimeMs); } catch (e) {}
      var url = '/resources/public/wallpaper/' + encodeURIComponent(file) + '?v=' + mtime;

      if (imageExts.indexOf(ext) !== -1) {
        wallpapers.push({
          name: name,
          filename: file,
          url: url,
          type: 'image'
        });
      } else if (videoExts.indexOf(ext) !== -1) {
        videos.push({
          name: name,
          filename: file,
          url: url,
          type: 'video',
          poster: '/resources/public/wallpaper/Default.png'
        });
      }
    }

    setNoCache(res);
    res.json({ code: 200, data: { wallpapers: wallpapers, videos: videos } });
  });
});

router.get('/weather-icons', function(req, res) {
  if (!fs.existsSync(WEATHER_ICONS_DIR)) {
    return res.json({ code: 200, data: { icons: [] } });
  }

  fs.readdir(WEATHER_ICONS_DIR, function(err, files) {
    if (err) {
      return res.json({ code: 200, data: { icons: [] } });
    }

    var icons = [];
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var ext = path.extname(file).toLowerCase();
      if (['.png', '.svg', '.jpg'].indexOf(ext) !== -1) {
        var name = path.basename(file, ext).toLowerCase();
        icons.push({
          name: name,
          url: '/resources/public/weather-icons/' + file
        });
      }
    }

    setNoCache(res);
    res.json({ code: 200, data: { icons: icons } });
  });
});

router.get('/broadcasts', function(req, res) {
  try {
    var broadcasts = db.prepare('SELECT * FROM broadcasts ORDER BY created_at DESC LIMIT 20').all();
    for (var i = 0; i < broadcasts.length; i++) {
      if (broadcasts[i].created_at) broadcasts[i].created_at = time.toISOString(broadcasts[i].created_at);
    }
    setNoCache(res);
    res.json({ code: 200, data: broadcasts });
  } catch (e) {
    res.json({ code: 200, data: [] });
  }
});

// 定向公告（audience='users'）只进名单内的人；管理员全见。
// 未登录请求回空列表（与页面 requiresAuth 一致）。
router.get('/announcements', require('../middleware/auth').requireAuth, function(req, res) {
  try {
    // 定时中的公告（status='scheduled'）对学生不可见，到点由扫描器翻转为 published
    var announcements = db.prepare("SELECT * FROM announcements WHERE IFNULL(status, 'published') = 'published' ORDER BY pinned DESC, created_at DESC LIMIT 50").all();
    var uid = req.user ? String(req.user.user_id) : '';
    var isAdmin = !!(req.user && req.user.is_admin === 1);
    announcements = announcements.filter(function(a) {
      if (!a.audience || a.audience !== 'users') return true;
      if (isAdmin) return true;
      if (!uid) return false;
      var ids = [];
      try { ids = JSON.parse(a.audience_ids || '[]'); } catch (e) { ids = []; }
      return ids.indexOf(uid) !== -1;
    });
    for (var i = 0; i < announcements.length; i++) {
      if (announcements[i].created_at) announcements[i].created_at = time.toISOString(announcements[i].created_at);
    }
    setNoCache(res);
    res.json({ code: 200, data: announcements });
  } catch (e) {
    res.json({ code: 200, data: [] });
  }
});

// ── 已读回执上报（2026-11-24）──
// 学生打开公告全文/进入活动页时上报；PK(announcement_id, user_id) 天然幂等。
// 服务端校验可见性：非名单内的人不能给定向公告打已读。
router.post('/announcements/:id/read', require('../middleware/auth').requireAuth, function(req, res) {
  var id = Number(req.params.id);
  var a = db.prepare("SELECT id, audience, audience_ids FROM announcements WHERE id = ? AND IFNULL(status, 'published') = 'published'").get(id);
  if (!a) return res.status(404).json({ code: 404, message: '公告不存在' });
  var uid = req.user ? String(req.user.user_id) : '';
  if (!uid) return res.status(401).json({ code: 401, message: '未登录' });
  if (a.audience === 'users') {
    var ids = [];
    try { ids = JSON.parse(a.audience_ids || '[]'); } catch (e) { ids = []; }
    var isAdmin = !!(req.user.is_admin === 1);
    if (ids.indexOf(uid) === -1 && !isAdmin) {
      return res.status(403).json({ code: 403, message: '无权访问该公告' });
    }
  }
  db.prepare('INSERT OR IGNORE INTO announcement_reads (announcement_id, user_id) VALUES (?, ?)').run(id, uid);
  var c = db.prepare('SELECT COUNT(*) c FROM announcement_reads WHERE announcement_id = ?').get(id).c;
  res.json({ code: 200, data: { read_count: c } });
});

module.exports = router;
