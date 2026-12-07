var crashLogger = require('./utils/crash-logger');
crashLogger.installCrashHandlers();

var errorsLib = require('./core/errors');
var globalErrorHandler = errorsLib.globalErrorHandler;

// 显式钉到 server/.env：PM2 已设 cwd=server/，但手动从项目根 `node src/app.js`
// 启动时 dotenv 会去找根目录的 .env（不存在）→ 密钥静默为空。不依赖 cwd 更稳。
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
var express = require('express');
var path = require('path');
var fs = require('fs');
var cookieParser = require('cookie-parser');
var cors = require('cors');
var helmet = require('helmet');
var morgan = require('morgan');
var compression = require('compression');
var rateLimit = require('./middleware/rate-limit').createRateLimiter;
var config = require('./config');
var initDb = require('./utils/init-db');

initDb.initDatabase();

// 事件循环阻塞探针：抓「十几个无关接口耗时齐平」的主线程冻结（见模块注释）
require('./utils/event-loop-probe');

var app = express();
var PORT = process.env.PORT || 9001;

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginResourcePolicy: false,
  originAgentCluster: false,
  // 关闭 X-Frame-Options：阅读器切网后要用全屏 iframe 直接内嵌本站（同网段直连），
  // 有 SAMEORIGIN 会被浏览器拒之门外；本站仅在局域网/隧道网关后提供，隧道不下发本应用
  frameguard: false
}));
var corsOrigins = process.env.CORS_ORIGINS || '';
var corsOptions;
if (corsOrigins) {
  var originList = corsOrigins.split(',').map(function(s) { return s.trim(); });
  corsOptions = {
    origin: function(origin, callback) {
      if (!origin || originList.indexOf(origin) !== -1) callback(null, true);
      else callback(null, false);
    },
    credentials: true
  };
} else {
  // 未配置 CORS_ORIGINS 时禁止跨域（同源访问不受影响，避免任意网站携带凭证跨域访问）
  corsOptions = { origin: false, credentials: false };
}
app.use(cors(corsOptions));
// 请求观测：关联 ID（响应头 X-Request-Id，日志可归因）+ 慢请求告警（>1.5s 打 warn）
// 放在 morgan 之前，保证 req.requestId 在一切日志/处理器中可用
app.use(function(req, res, next) {
  try {
    req.requestId = require('crypto').randomBytes(6).toString('hex');
    res.setHeader('X-Request-Id', req.requestId);
  } catch (e) {}
  var t0 = Date.now();
  res.on('finish', function() {
    var dur = Date.now() - t0;
    if (dur > 1500 && req.path.indexOf('/api/') === 0) {
      console.warn('[Slow] ' + req.method + ' ' + req.originalUrl.split('?')[0] +
        ' ' + res.statusCode + ' ' + dur + 'ms rid=' + (req.requestId || '-'));
    }
  });
  next();
});
// 日志格式：字段顺序与原来的 dev 格式一致，末尾追加 rid，
// 使任意一行访问日志都能直接和响应头 X-Request-Id / [Slow] 告警对上。
// ⚠️ 不要退回 morgan('dev')：dev 是预定义格式，无法插入自定义 token，
//    那样每条普通请求就没有 rid，排障时只能靠时间戳猜。
morgan.token('rid', function(req) { return (req && req.requestId) || '-'; });
// ⚠️ 不要用内置 :url：extractToken 接受 ?token=，图片/下载这类裸链接带 7 天 JWT，
// 原样记进 pm2 日志等于把凭据写进明文文件。这里对敏感 query 值脱敏。
morgan.token('safe-url', function(req) {
  var u = (req && (req.originalUrl || req.url)) || '';
  return String(u).replace(/([?&](?:token|access_token|refresh_token|secret|key|password|pwd)=)[^&]*/gi, '$1[REDACTED]');
});
// 高频轮询日志降噪：100 台设备时 check-status（心跳）、device-commands（指令兜底）、
// chat/realtime poll、pet state、拾光 10Hz 同步会刷掉访问日志的 90% +，每秒上千行写盘。
// 这些请求的成功路径本身有独立指标（[Slow] 告警、sync-prof），不需要逐条留痕；
// 失败（>=400）仍照常记录。要临时恢复逐条记录：CI_LOG_POLL=1。
var QUIET_LOG_RE = /^\/api\/(?:auth\/check-status|device-commands\/pending|chat\/poll|realtime\/poll|pet\/state|shiguang\/v5\/sync)(?:\/|$)/;
var LOG_QUIET_POLL = process.env.CI_LOG_POLL !== '1';
app.use(morgan(':method :safe-url :status :response-time ms - :res[content-length] rid=:rid', {
  skip: function(req, res) {
    return LOG_QUIET_POLL && res.statusCode < 400 && QUIET_LOG_RE.test(req.path);
  }
}));
// 关停期拒新：gracefulShutdown 触发后新 API 请求返回 503（客户端重试语义），
// 静态资源照常放行，让已打开的页面不至于白屏
app.use(function(req, res, next) {
  if (isShuttingDown && req.path.indexOf('/api/') === 0) {
    return res.status(503).json({ code: 503, message: '服务器正在维护重启，请稍后重试' });
  }
  next();
});
// Gzip 压缩：SVG 是 XML 文本格式，压缩率极高（70-90%），显著减小图标传输体积
app.use(compression({
  // 压缩级别 6：平衡 CPU 与压缩率
  level: 6,
  // 仅对大于 1KB 的响应启用压缩（跳过极小文件）
  threshold: 1024,
  // 确保 SVG 文本格式被压缩（image/svg+xml 默认在白名单中，此处显式声明）
  filter: function(req, res) {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  }
}));
// 敏感认证操作（登录/注册/刷新token）严格限流：60/min
app.use('/api/auth/login', rateLimit({ max: 60, windowMs: 60000, message: '登录请求过于频繁，请稍后再试' }));
app.use('/api/auth/register', rateLimit({ max: 60, windowMs: 60000, message: '注册请求过于频繁，请稍后再试' }));
app.use('/api/auth/refresh-token', rateLimit({ max: 60, windowMs: 60000, message: '请求过于频繁，请稍后再试' }));
// 心跳/状态查询（check-status/ban-info）宽松限流：300/min（前端2秒轮询=30/min/标签页，多标签页容错）
app.use('/api/auth', rateLimit({ max: 300, windowMs: 60000, message: '请求过于频繁，请稍后再试' }));
app.use('/api/admin', rateLimit({ max: 200, windowMs: 60000 }));
// ai-chat/community/chat 的 rateLimit 由 manifest.backend.rateLimit 声明，route-aggregator 自动应用

app.use(function(req, res, next) {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());

// Bot 媒体库：物理目录迁移至 Resources/cloud/botmedia（用户可查看并可经 /cloud/save-from-url 转存云盘），
// 保留旧 URL /resources/botmedia 指向同一目录以兼容历史消息
app.use('/resources/botmedia', express.static(path.join(config.resourcesDir, 'cloud', 'botmedia'), {
  maxAge: '0',
  immutable: false,
  setHeaders: function(res, filePath) {
    // ⚠️ 这个挂载在 /resources 之前，会先截胡 /resources/botmedia/* ——
    // 下面 /resources 的 SWR 策略覆盖不到它，必须单独设。
    // bot 生图/生视频动辄几 MB，no-store 等于每次重看聊天记录都重新下载。
    res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
  }
}));

// 旧消息里的视频/图片都挂在 /resources 下（不是 /api/cloud/files），
// 需要在 static 之前做两件事：
//   1) 视频 magic-faststart：moov 在尾部的 MP4 拖动进度条要整段重下；
//   2) 图片 ?w= 缩略转 webp：4MB 原图当 240px 缩略图用，弱网要转好几秒。
var videoFaststart = require('./services/video-faststart');
var imageThumb = require('./services/image-thumb');

// ── /resources 敏感段护栏（2026-11-22）──
// 此前整个 Resources 静态区对未登录完全可取，经公网隧道也一样裸奔。按顶层段拦截：
//   - 内部/杂物段（app-data/engines/Pikafish/else/s/temporary 及点缓存目录）一律 403
//   - cloud 段要求登录：auth 有 cookie 兜底（auth.js「替带不了头的请求兜底」），
//     同源 <img>/<video> 自动带 cookie，旧消息媒体不受影响；botmedia 在上面已单独
//     挂载，不经过这道闸；public/ 的品牌/壁纸资产登录页也要用，保持未登录可取
var RESOURCE_INTERNAL_SEGMENTS = ['app-data', 'engines', 'pikafish', 'else', 's', 'temporary', '.cache', '.cdn-cache'];
app.use('/resources', function(req, res, next) {
  var seg1 = (req.path.split('/')[1] || '').toLowerCase();
  if (RESOURCE_INTERNAL_SEGMENTS.indexOf(seg1) !== -1) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }
  // 组网媒体回源（2026-11-29）：对端用共享中继密钥拉取 botmedia 字节。
  // 回源 token 签的是虚拟账号 __peer_media__，过不了 requireAuth 的
  // 「账号不存在或已注销」检查 → 401，导致跨班生图/视频永远回源失败。
  // 只放行 botmedia 子路径 + 密钥必须匹配（与 /api/cloud/peer-fetch 同一信任模型），
  // 不放宽任何普通用户资源。
  if (seg1 === 'cloud' && /^\/cloud\/botmedia\//.test(req.path)) {
    var relaySecret = (config.relay && config.relay.secret) || '';
    var suppliedSecret = req.get('X-Relay-Secret') || '';
    if (relaySecret && suppliedSecret === relaySecret) return next();
  }
  if (seg1 === 'cloud' || seg1 === 'private') {
    return require('./middleware/auth').requireAuth(req, res, function() {
      // private 是班管私有区（不让学生看的内容 + 上线前过目）：
      // 仅班管/系统管理员可取，学生拿到直链也看不了
      if (seg1 === 'private' && !(req.user && req.user.is_admin === 1)) {
        return res.status(403).json({ code: 403, message: '禁止访问' });
      }
      next();
    });
  }
  next();
});

app.use('/resources', function(req, res, next) {
  var rel;
  try { rel = decodeURIComponent(req.path).replace(/^\/+/, ''); } catch (e) { return next(); }
  if (rel.indexOf('..') !== -1) return next();
  var full = path.join(config.resourcesDir, rel);

  var exists = true;
  try { exists = fs.existsSync(full); } catch (e) { exists = false; }
  if (!exists) return next();

  // 视频：换成可 seek 的 faststart 缓存版本
  if (videoFaststart.isVideo(req.path)) {
    return videoFaststart.resolvePlayable(full).then(function(playPath) {
      if (playPath && playPath !== full) {
        // 缓存就在 resourcesDir 内，改写成相对路径让下面的 static 直接服务它
        var relCache = path.relative(config.resourcesDir, playPath).split(path.sep).join('/');
        var qs = req.url.indexOf('?');
        req.url = '/' + relCache + (qs > -1 ? req.url.slice(qs) : '');
      }
      next();
    }).catch(function() { next(); });
  }

  // 图片：带 ?w= 才缩（预览层用不带参数的原始 URL，仍是原图）
  var wantW = parseInt(req.query.w, 10);
  if (wantW > 0 && imageThumb.isBitmap(rel) && !/^public[\\/]/.test(rel)) {
    return imageThumb.serve(req, res, full, wantW).then(function(handled) {
      if (!handled) next();
    }).catch(function() { next(); });
  }

  next();
});

app.use('/resources', express.static(config.resourcesDir, {
  maxAge: '0',
  immutable: false,
  setHeaders: function(res, filePath) {
    // 2026-11-02：Resources/public 下是构建期静态资产（图标/品牌/关卡 SVG/FA 字体），
    // 之前一律 no-store → 每次刷新整包重下（首屏图标 ≈184KB、logo 48KB）。
    // 改为「可校验缓存」：浏览器留副本、每次带 ETag 校验，内容没变只回 304（几百字节）。
    // 仍不用长 max-age：图标替换后必须立刻生效（校园运维经常换图）。
    if (/[\\/]public[\\/]/.test(filePath)) {
      // 2026-11-21：从 must-revalidate 改为 stale-while-revalidate。
      // 现场：从应用返回桌面时 Desktop 组件重建，15~24 个图标 img 全部重新请求；
      // 慢网/视频壁纸抢占带宽时图标要排队几秒，桌面只剩空壁纸（用户说「必须刷新」）。
      // SWR 语义：先立刻用本地副本渲染，再后台校验 —— 返回桌面零等待；
      // 换图后后台校验拿到新内容，下一次请求即生效（不再阻塞等 304）。
      // 不用长 max-age：图标替换仍要尽快生效（校园运维经常换图）。
      res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
    } else if (/[\\/]quickpages[\\/]/.test(filePath) || /[\\/]close-screen\.html$/i.test(filePath)) {
      // 2026-11-24：「运营可更新内容」缓存区——quickpages（快页/游戏改版）与平板息屏页。
      // HTML/配置每次协商：no-cache + ETag，内容没变 304 只要几百字节，变了立刻下发 ——
      // 活动更新当天必生效；不能落进下面用户媒体的 1 天 SWR 缓存（那会让更新最长一天才到平板）。
      // 页面资源（css/js/图/字体）给 5 分钟短缓存兜性能：一次页面加载就几个文件，LAN 下协商也快。
      var qext = path.extname(filePath).substring(1).toLowerCase();
      if (qext === 'html' || qext === 'htm' || qext === 'json') {
        res.setHeader('Cache-Control', 'no-cache');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
      }
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
    } else {
      // 2026-11-19：用户媒体（聊天图片/视频、bot 生图、旧照片）原来一律 no-store，
      // 结果每次进聊天室、每次往上翻历史，同一张图/同一段视频都要重新下载 ——
      // 4MB 的照片和 40MB 的视频在校园网里就是「加载很慢」的主因。
      // 改为可缓存 1 天：重复访问直接命中本地副本，过期后靠 ETag 协商（命中只回 304）。
      // 不用更长是因为 photos/ 下的文件名可能是可替换的（不像 cloud 是按 hash 命名）。
      // 过期后同样用 SWR：聊天记录往回翻时先出图、后台校验，不再阻塞等 304。
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=86400, stale-if-error=86400');
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
    }
    res.removeHeader('Cross-Origin-Embedder-Policy');
    res.removeHeader('Cross-Origin-Resource-Policy');
    res.removeHeader('Cross-Origin-Opener-Policy');
    res.setHeader('Access-Control-Allow-Origin', '*');
    // 支持WASM等跨域嵌入资源加载
    var ext = path.extname(filePath).substring(1).toLowerCase();
    if (ext === 'wasm' || ext === 'js' || ext === 'mjs' || ext === 'json') {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    if (ext === 'wasm') {
      res.setHeader('Content-Type', 'application/wasm');
      res.setHeader('Accept-Ranges', 'bytes');
    }
  }
}));

// ===== botmedia 跨机回源（AstrBot 生图/生视频等站内媒体）=====
// 实现已抽到 services/bot-media-fallback.js：9001 与 9443 两个入口共用，
// 否则平板走局域网 https 入口时缺文件永远 404（2026-11-22 聊天视频修复）。
require('./services/bot-media-fallback').register(app);

// FontAwesome字体文件兼容路由 - 确保旧缓存CSS的字体请求也能正常返回
var faFontDir = path.join(config.resourcesDir, 'public', 'fontawesome', 'webfonts');var faFontFiles = {
  'fa-solid-900.woff2': null, 'fa-solid-900.ttf': null,
  'fa-regular-400.woff2': null, 'fa-regular-400.ttf': null,
  'fa-brands-400.woff2': null, 'fa-brands-400.ttf': null,
  'fa-v4compatibility.woff2': null, 'fa-v4compatibility.ttf': null
};
try { fs.readdirSync(faFontDir).forEach(function(f) { if (faFontFiles.hasOwnProperty(f)) faFontFiles[f] = path.join(faFontDir, f); }); } catch(e) {}

app.use(function(req, res, next) {
  var fname = path.basename(req.path);
  if (faFontFiles[fname]) {
    // 字体是纯静态、文件名带版本号（fa-solid-900 等），内容只在升级 FA 时变。
    // 原 no-store 让每次刷新重下 156KB woff2 / 420KB ttf —— 首屏最重的一笔。
    res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.sendFile(faFontFiles[fname]);
    return;
  }
  next();
});

app.use(express.static(path.join(__dirname, '../../client/dist'), {
  index: false,
  maxAge: '0',
  immutable: false,
  setHeaders: function(res, filePath) {
    // Vite 产物按内容哈希命名（assets/index-<hash>.js）：index.html 仍要每次最新，
    // 但哈希资产内容一年不变 → 长缓存 + immutable。弱网平板二次进入零 bundle 请求，
    // 这是「整个系统打开慢」里最重的一刀。非 assets/ 的文件（index.html、
    // public/ 拷贝进来的音视频等）保持 no-store，保证发版立即生效。
    if (/[/\\]assets[/\\]/.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      // 全局 no-cache 中间件已把 Pragma/Expires 写到 res 上，不摘除的话
      // 浏览器会拿 HTTP/1.0 头压制 max-age，immutable 完全失效（实测 C3 失败根因）
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
      return;
    }
    // index.html 是发版入口：必须每次拿最新的 assets hash，绝不能缓存。
    if (path.basename(filePath) === 'index.html') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      return;
    }
    // 其余非哈希静态（xgplayer/index.min.js 280KB、public/ 拷贝进来的音效/图标等）：
    // 原 no-store → 每次刷新重下；改 SWR 后可校验缓存 + 先出内容再后台校验。
    res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
  }
}));

// 应用目录静态资源（支持 manifest.icon 指向应用目录内图标）
// 访问路径：/apps-static/{appName}/icon.png → apps/{appName}/icon.png
try {
  if (fs.existsSync(path.join(__dirname, '../../apps'))) {
    app.use('/apps-static', express.static(path.join(__dirname, '../../apps'), {
      maxAge: '0',
      immutable: false,
      setHeaders: function(res) {
        // 应用目录图标（manifest.icon 写成 './icon.png' 时走这里）：原 no-store
        // 导致每次进桌面都重新下载。SWR 与 /resources/public 口径一致：
        // 立即用本地副本，后台校验，换图标后下一次请求生效。
        res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
    }));
  }
} catch (e) {
  console.warn('[app] apps-static 静态路由初始化失败（apps/ 目录可能不存在）:', e.message);
}

// 第三方市场应用静态资源（entry.js / style.css / icon）
// 访问路径：/market-static/{appName}/frontend/entry.js → market-apps/{appName}/frontend/entry.js
var marketService = require('./core/market-service');
try {
  fs.mkdirSync(marketService.marketAppsDir, { recursive: true });
  app.use('/market-static', express.static(marketService.marketAppsDir, {
      maxAge: '0',
      immutable: false,
      setHeaders: function(res) {
        // 2026-11-02：第三方应用素材（桌宠 webm 每段 ~500KB、style.css 431KB）此前是 no-store
        // → 每次进桌面都整包重下，弱网下桌宠要等好几秒。改为可校验缓存（ETag 304），
        // 更新应用后文件 mtime 变、ETag 变，仍立即生效（entry/style 还带 ?v=version）。
        // 2026-11-21：再加 SWR —— 304 虽然只有几百字节，但桌宠/样式是「进桌面就请求」，
        // 多个文件的往返延迟叠加起来仍是白屏。SWR 让它们直接用本地副本、后台校验。
        res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
    }));
} catch (e) {
  console.warn('[app] market-static 静态路由初始化失败:', e.message);
}

// 开发预览静态资源（devkit preview 登记；CLASSINTRA_DEV_PREVIEW=1 才可用）
// 访问路径：/market-static-dev/{appName}/frontend/entry.js → <作者本地预览目录>/frontend/entry.js
// 与 /market-static 的差别：目录在内存登记（服务重启即清），文件实时从作者目录读取，
// no-store 保证「改完刷新即生效」。处理器内部校验预览登记、扩展名白名单与路径穿越。
app.use('/market-static-dev', function(req, res, next) {
  if (marketService.servePreviewStatic(req, res)) return;
  next();
});

// 市场主题静态资源（manifest.json / tokens.json / pack.json / icon）
// 访问路径：/market-theme-static/<themeId>/pack.json → market-themes/<themeId>/pack.json
// pack.json 由安装时合成（manifest + tokens 内联），客户端 ThemeEngine.loadExternalTheme 一次取全
try {
  fs.mkdirSync(marketService.marketThemesDir, { recursive: true });
  app.use('/market-theme-static', express.static(marketService.marketThemesDir, {
      maxAge: '0',
      immutable: false,
      setHeaders: function(res) {
        // 主题包（pack.json/tokens.json/icon）：切主题、启动都要读，原 no-store
        // 等于每次都全量重拉。SWR：先用本地副本渲染主题，后台校验更新。
        res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
        res.removeHeader('Pragma');
        res.removeHeader('Expires');
        res.setHeader('Access-Control-Allow-Origin', '*');
      }
    }));
} catch (e) {
  console.warn('[app] market-theme-static 静态路由初始化失败:', e.message);
}

app.use('/api/auth', require('./routes/auth'));
app.use('/api/user', require('./routes/user'));
app.use('/api/admin', require('./routes/admin'));
// 大字广播（全屏强提示）：挂在 /api/admin 之下，与既有 broadcasts（超能岛快讯）无关
app.use('/api/admin/big-text', require('./routes/big-text'));
app.use('/api/assets', require('./routes/assets'));
app.use('/api/setup', require('./routes/setup'));
app.use('/api/level', require('./routes/level'));
app.use('/api/cdn', require('./routes/cdn-proxy'));
app.use('/api/system', require('./routes/system'));
app.use('/api/realtime', require('./routes/realtime'));
app.use('/api/integrations/v1', require('./routes/integrations-api'));
app.use('/api/integrations', require('./routes/integrations'));
app.use('/api/market', require('./routes/market'));
// 应用级存储（KV + 对象存储）：第三方应用跟账号走的数据，按 app + 用户隔离
app.use('/api/app-data', rateLimit({ max: 600, windowMs: 60000 }), require('./routes/app-data'));
// 运行时权限：普通用户自己查/授/撤；/admin/* 段需要班管
app.use('/api/app-permissions', rateLimit({ max: 300, windowMs: 60000 }), require('./routes/app-permissions'));
// 设备指令信箱：控制类指令（封禁/解封、大字广播）的补拉 + 确认闭环
app.use('/api/device-commands', require('./routes/device-commands'));
// 学元（平台统一虚拟货币）：账本读写在 services/xueyuan.js，这里只做 HTTP 门面。
// 它不依赖任何第三方应用，卸载应用不影响余额与流水。
//
// ⚠️ 组网命令通道必须单独给配额（2026-12-07 定位）：
//   /api/xueyuan/mesh/command 是**机器对机器**通道 —— 只认 HMAC(RELAY_SECRET)，
//   没有 JWT，因此 identityKey() 退回出口 IP，整班 8i 的买卖动作全挤进同一个
//   300/min 桶。实测高峰 590/min（10:14 一小时内 289 笔被 429 打回），
//   学生侧表现就是「点买入没反应 / 提示请求过于频繁」，而钱其实没动。
//   一条这类请求承载的是「某个学生的一笔交易」，不是一次页面轮询，配额应按人次算。
app.use('/api/xueyuan/mesh/command', rateLimit({ max: 3000, windowMs: 60000 }));
app.use('/api/xueyuan', rateLimit({
  max: 300,
  windowMs: 60000,
  skip: function(req) { return req.path === '/mesh/command'; }
}), require('./routes/xueyuan'));
// 学元钱包（系统应用 apps/wallet 的门面）：账户/津贴/流水/转账/红包/榜单。
// 与 /api/xueyuan 读同一套账本，不另记账；红包实现已上移到 services/yuanbao.js，
// 证券应用里的红包面板也调它 —— 两个入口看到的是同一份数据。
app.use('/api/wallet', rateLimit({ max: 300, windowMs: 60000 }), require('./routes/wallet'));
// 学元账本（账本 + 订单 + 托管结算 + 双轨红包）。与旧 /api/xueyuan 并行，切换前互不影响。
app.use('/api/xy', rateLimit({ max: 300, windowMs: 60000 }), require('./routes/ledger'));
// Cluss 联动桥（只读）：供 Cluss 校验 ClassIntra 账号，实现跨系统账号互通
// 未配置 RELAY_SECRET 时该路由自身返回 503，不影响任何现有功能
app.use('/api/cluss-bridge', require('./routes/cluss-bridge'));
// 班际通道（ClassIntra ↔ ClassIntra）：跨班公告摄取等，HMAC 签名鉴权
// 信任域是「班联邦」（对端登记见 services/peers.js），与 Cluss 项目无关
app.use('/api/interclass', require('./routes/interclass'));

// ZW 设备启动器：把 server/public/zxw/ 下的启动页/负载页下发给设备端宿主并取证
// （详见 docs/zxw-launcher.md；页面文件与适配配置不入库）。旧路径 /zx 永久重定向
app.use('/zxw', require('./routes/zxw'));
app.use('/zx', function(req, res) { res.redirect(308, '/zxw' + req.url); });

// 应用路由（从 apps/*/manifest.json 聚合挂载，rateLimit 由 manifest 声明）
var routeAggregator = require('./core/route-aggregator');
routeAggregator.mountAppRoutes(app);

// 第三方市场应用路由热挂载调度器（安装/卸载/更新不重启服务器）
// 市场应用属于第三方代码：初始化失败只让市场不可用，不能阻止核心服务启动
try {
  marketService.init();
} catch (e) {
  console.error('[market] 初始化失败（市场应用不可用，核心继续启动）:', e && e.message);
}
app.use(marketService.dispatcher());

// 阶段 3：ServiceRegistry 注册后端核心服务（阶段 4 集成系统会扩展）
var serviceRegistry = require('./core/service-registry').getServiceRegistry();
serviceRegistry.register('db', function() { return require('./utils/db'); });
serviceRegistry.register('errors', function() { return errorsLib; });
// 阶段 4 将注册 'integration' 服务（webhook 接收 + token 管理）

// Setup 页面路由
app.get('/setup', function(req, res) {
  res.sendFile(path.join(__dirname, '../public/setup.html'));
});

// 首页 / 版本号按 mtime 缓存：100 台设备同时开机时，同一份 index.html 不必同步读盘 100 次
// （Vite 发版会更新 mtime，缓存自然失效，无需重启）
var _staticTextCache = {};
function readTextCached(filePath) {
  try {
    var st = fs.statSync(filePath);
    var hit = _staticTextCache[filePath];
    if (hit && hit.mtimeMs === st.mtimeMs) return hit.text;
    var text = fs.readFileSync(filePath, 'utf8');
    _staticTextCache[filePath] = { mtimeMs: st.mtimeMs, text: text };
    return text;
  } catch (e) {
    return null;
  }
}

app.get('*', function(req, res) {
  // 带扩展名的路径一定是资源请求（媒体/脚本/样式）：静态层没命中就是真不存在。
  // 绝不能回退成 index.html —— 对端 CI 的 fetchPeerMedia 会把回退页当媒体存进
  // botmedia，再经 Syncthing 整项目目录同步回来覆盖真身（31 个视频/音频因此变网页）。
  if (path.extname(req.path)) {
    return res.status(404).json({ code: 404, message: 'Not Found' });
  }
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  var versionInfo = {};
  try {
    var versionText = readTextCached(path.join(__dirname, '../version.json'));
    if (versionText) versionInfo = JSON.parse(versionText);
  } catch (e) {}
  var currentHash = versionInfo.buildHash || '';
  var clientHash = req.cookies && req.cookies._cv ? req.cookies._cv : '';

  // 版本检查：仅更新 cookie，不修改 URL 以保护浏览器历史记录
  // 缓存清理由 HTML 中的 cacheBuster 脚本处理（仅清缓存，不 replace URL）
  if (currentHash && clientHash !== currentHash) {
    res.setHeader('Set-Cookie', '_cv=' + currentHash + '; Path=/; Max-Age=31536000; SameSite=Lax');
  }

  var indexPath = path.join(__dirname, '../../client/dist/index.html');
  var html = readTextCached(indexPath);
  if (html) {
    try {
      var wsPort = process.env.WS_PORT || '10001';
      // 实验性功能开关随 HTML 注入：登录页等未登录场景也能拿到管理员配置，
      // 且内联脚本早于前端 ES module 求值，三个消费点读到的即是最新值。
      var expFeatures = {};
      try {
        expFeatures = require('./core/experimental-features').readRaw(require('./utils/db'));
      } catch (e) { /* 数据库异常：前端按默认全关闭处理 */ }
      var expJson = JSON.stringify(expFeatures).replace(/</g, '\\u003c');
      var injectScript = '<script>window.__WS_PORT__="' + wsPort + '";window.__CI_EXPERIMENTAL__=' + expJson + ';</script>';
      html = html.replace('<head>', '<head>' + injectScript);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html);
      return;
    } catch (e) {
      // 注入失败走 sendFile 兜底
    }
  }
  res.sendFile(indexPath);
});

app.use(function(err, req, res, next) {
  var status = err.status || err.statusCode || 500;
  var message = '服务器内部错误';
  if (status === 400) message = '请求参数错误';
  else if (status === 401) message = '未授权访问';
  else if (status === 403) message = '访问被拒绝';
  else if (status === 404) message = '资源不存在';
  else if (status === 429) message = '请求过于频繁';
  else if (status === 413) message = '请求数据过大';
  if (status < 500) {
    console.warn('[API] ' + req.method + ' ' + req.path + ' -> ' + status + ': ' + (err.message || message));
  } else {
    console.error('[API] ' + req.method + ' ' + req.path + ' -> ' + status + ':', err.message || 'Unknown error');
    // 5xx 错误交给 globalErrorHandler（写入 crash.log + 通知订阅者）
    globalErrorHandler.handle(err);
  }
  res.status(status).json({ code: status, message: message });
});

var portRetries = 0;
var MAX_PORT_RETRIES = 10;

var server = app.listen(PORT, function() {
  portRetries = 0;
  console.log('ClassIntra Server running on port ' + PORT);
  // 跨班支付：网络抖动导致 pending 的记录要自动重试，否则钱会一直冻着。
  // 循环内部有 unref，不会阻止进程退出。
  try { require('./services/peers').ensure(); } catch (e) {
    console.error('[peers] 班级登记初始化失败:', e.message);
  }
  try { require('./services/packet-cross').startRetryLoop(); } catch (e) {
    console.error('[packet-cross] 重试循环启动失败:', e.message);
  }
  try { require('./services/cross-pay').startRetryLoop(); } catch (e) {
    console.error('[CrossPay] 重试循环启动失败:', e.message);
  }
  // 组网统一交易所：网络抖动导致 pending 的入金/出金流水自动重试。
  // 出金 pending = 主班已扣、本地未到账，学生不打开证券页就没人触发重试 → 钱悬空。
  try { require('./services/mesh-exchange').startRetrySweeper(); } catch (e) {
    console.error('[mesh-exchange] 桥流水重试循环启动失败:', e.message);
  }
  // 双链路主动健康探测：专线 + 云隧道每 30s ping 一次，
  // 为 proxy 路由决策与前端管理卡提供延迟/连通性参考。
  try { require('./services/mesh-exchange').startHealthProbe(); } catch (e) {
    console.error('[mesh-exchange] 双链路健康探测启动失败:', e.message);
  }
  // Relay RPC：HTTP 直连（wwnet 隧道）不可用时的证券代理备用通道。
  // relay 是双向 WebSocket，18i 主动连 8i 后两端都能互发消息，
  // 绕开对称 NAT 与欠费的隧道。只注册 stock_proxy 一个白名单 handler。
  try {
    require('./utils/relay-rpc').register('stock_proxy', function (args) {
      return require('./services/mesh-exchange').masterStockProxy(args);
    });
  } catch (e) {
    console.error('[relay-rpc] handler 注册失败:', e.message);
  }
  // 跨班暖连接：让对跨班班级的 TCP socket 始终是热的。
  // 没有它，学生点「拆」那一刻要付一整次 TCP 握手（Tailscale 冷/热实测差 ~700ms），
  // 抢红包拼的就是这几百毫秒。45s 一轮，低于对端 keepAliveTimeout(65s)。
  try { require('./services/cross-pay').startWarmupLoop(); } catch (e) {
    console.error('[CrossPay] 暖连接循环启动失败:', e.message);
  }
  try {
    var jwtUtil = require('./utils/qweather-jwt');
    jwtUtil.warmUp().then(function(ok) {
      if (ok) console.log('[QWeather] JWT token pre-warmed');
      else console.warn('[QWeather] JWT warm-up failed');
    });
  } catch (e) {}
});

// ===== 连接层调优（100 台设备同一校园网）=====
// Node 默认 keepAliveTimeout=5s：设备心跳 6s 一次会每次重开 TCP，Wi-Fi 上握手 +
// 慢启动成本全部重复支付。抬到 65s 让同一台设备的轮询/静态资源复用一条连接。
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;   // 必须大于 keepAliveTimeout，否则请求头会被提前掐断
server.requestTimeout = 30000;   // 悬挂请求 30s 释放（Node 默认 300s，会长期占住 socket）
server.on('connection', function(socket) {
  socket.setNoDelay(true);
  // TCP keepalive：校园 Wi-Fi / NAT 会静默丢弃空闲连接，由内核探测并回收死连接
  socket.setKeepAlive(true, 30000);
});

server.on('error', function(err) {
  if (err.code === 'EADDRINUSE') {
    portRetries++;
    if (portRetries > MAX_PORT_RETRIES) {
      console.error('[Server] Port ' + PORT + ' still in use after ' + MAX_PORT_RETRIES + ' retries. Exiting.');
      process.exit(1);
    }
    var delay = 3000 + portRetries * 2000;
    console.error('[Server] Port ' + PORT + ' is in use. Retry ' + portRetries + '/' + MAX_PORT_RETRIES + ' in ' + delay + 'ms...');
    setTimeout(function() {
      try { server.close(); } catch (e) {}
      server.listen(PORT);
    }, delay);
  } else {
    console.error('[Server] Server error:', err.message);
  }
});

var isShuttingDown = false;
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log('[Server] Received ' + signal + ', shutting down gracefully...');

  try {
    var chatServer = require('./ws/chat-server');
    if (chatServer.broadcast) {
      chatServer.broadcast({ type: 'server_shutting_down', message: '服务器正在重启，请稍后...' });
    }
  } catch (e) {}

  // 数据库收尾：WAL 检查点落盘（防重启后 -wal 文件膨胀/恢复变慢）
  // 放在关 HTTP 之前执行一次，使关停期间不再产生新写入后无需二次检查点
  try {
    var db = require('./utils/db');
    db.pragma('wal_checkpoint(TRUNCATE)');
    console.log('[Server] SQLite WAL checkpoint 完成');
  } catch (e) {
    console.warn('[Server] WAL checkpoint 失败（忽略，继续关停）:', e.message);
  }

  // 关闭 WebSocket 服务端（若模块提供 shutdown/close；不存在则跳过）
  try {
    var chatServer2 = require('./ws/chat-server');
    if (typeof chatServer2.shutdown === 'function') chatServer2.shutdown();
    else if (typeof chatServer2.close === 'function') chatServer2.close();
  } catch (e) {}

  setTimeout(function() {
    server.close(function() {
      console.log('[Server] HTTP server closed');
      try {
        var db2 = require('./utils/db');
        db2.close();
      } catch (e) {}
      process.exit(0);
    });
  }, 1000);

  setTimeout(function() {
    console.error('[Server] Forced shutdown after timeout');
    try {
      require('./utils/db').close();
    } catch (e) {}
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', function() { gracefulShutdown('SIGTERM'); });
process.on('SIGINT', function() { gracefulShutdown('SIGINT'); });

require('./ws/chat-server');

// ======== 设备指令信箱 ========
// 启动过期/已投递指令的定期清理，保证 device_commands 表不会无限增长。
// 指令本身无需常驻内存：落库即持久化，服务端重启后照样能补投。
try {
  require('./services/device-commands').start();
} catch (e) {
  console.error('[DeviceCmd] 启动失败:', e.message);
}

// ======== 应用定时任务 ========
// 第三方应用在 manifest.backend.jobs 里声明任务，宿主负责按时触发并记账。
// 失败不阻断启动：没有任务声明的部署不受影响。
try {
  require('./core/app-scheduler').start();
} catch (e) {
  console.error('[Scheduler] 启动失败:', e.message);
}

// ======== 交易体系自愈巡检（红包过期退还 / 市集滞留订单收尾） ========
try {
  require('./services/yuanbao').startSweeper();
} catch (e) {
  console.error('[TradingSweeper] 启动失败:', e.message);
}

// ======== 学元账本 · 日终对账（按天去重，差异落库） ========
// 与红包巡检共用 60s 节奏但不新增业务定时器：runKey 按天唯一，重复调用
// 直接返回已有结果，不会一天写 1440 次。老库未跑 046 时安静跳过。
try {
  var reconciliation = require('./ledger/reconcile');
  var lastReconDay = '';
  function runDailyReconcile() {
    var day = new Date().toISOString().slice(0, 10);
    if (day === lastReconDay || !reconciliation.ready()) return;
    try {
      var r = reconciliation.run(null, { runKey: 'daily:' + day });
      lastReconDay = day;
      if (!r.ok) {
        console.error('[LedgerReconcile] 日终对账发现 ' + r.issue_count +
          ' 项差异，请查 /api/xy/admin/reconcile/latest');
      } else {
        console.log('[LedgerReconcile] 日终对账通过（' + day + '）');
      }
    } catch (e) {
      console.error('[LedgerReconcile] 对账执行失败:', e.message);
    }
  }
  runDailyReconcile();
  var reconTimer = setInterval(runDailyReconcile, 60 * 1000);
  if (reconTimer.unref) reconTimer.unref();
} catch (e) {
  console.error('[LedgerReconcile] 启动失败:', e.message);
}

// ======== 系统银行水位守护 ========
// 银行是永续/期权/做市的对手方与放款人：水位见底时学生会「赢了兑不出来」。
// 低于 3% 从发行方补到 5%（不动学生余额、不改供给口径），每 60 秒看一次。
try {
  require('./ledger/bank-liquidity').start();
  console.log('[BankWater] 水位守护已启动（floor 3% / target 5%）');
} catch (e) {
  console.error('[BankWater] 启动失败:', e.message);
}

// ======== 天气提醒定时检查 ========
// 模块化边界：weather 是可选项业务模块（apps/weather），核心不得静态 require 其路径。
// 通过 optional-module 探测存在性；模块未安装时停用调度器，不影响核心启动。
var weatherAlertLastChecked = {};
var optionalModule = require('./core/optional-module');

function startWeatherAlertScheduler() {
  if (!optionalModule.isAvailable('weather')) {
    console.warn('[WeatherAlert] weather 模块未安装（apps/weather 缺失），天气提醒调度停用');
    return;
  }
  setInterval(function() {
    var db = require('./utils/db');
    var now = new Date();
    var currentTime = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2);
    var todayKey = now.getFullYear() + '-' + ('0' + (now.getMonth() + 1)).slice(-2) + '-' + ('0' + now.getDate()).slice(-2);

    try {
      var schedules = db.prepare('SELECT * FROM weather_alert_settings WHERE enabled = 1').all();
      for (var i = 0; i < schedules.length; i++) {
        var scheduleKey = schedules[i].id + '_' + todayKey;
        if (schedules[i].schedule_time === currentTime && !weatherAlertLastChecked[scheduleKey]) {
          weatherAlertLastChecked[scheduleKey] = true;
          console.log('[WeatherAlert] Scheduled check triggered at ' + currentTime);
          var weatherRoute = optionalModule.load('weather');
          if (!weatherRoute || typeof weatherRoute.checkWeatherAlert !== 'function') {
            console.warn('[WeatherAlert] weather 模块不可用，跳过本轮检查');
            continue;
          }
          weatherRoute.checkWeatherAlert().then(function(result) {
            if (result.has_rain || result.has_warning) {
              var alertType = 'both';
              if (result.has_rain && !result.has_warning) alertType = 'rain';
              else if (!result.has_rain && result.has_warning) alertType = 'warning';

              try {
                var relayBus = require('./utils/relay-bus');
                // 天气预警仅广播本地，不中继
                relayBus.emitLocal('weather_alert', {
                  alert_type: alertType,
                  rain_text: result.rain_text,
                  warnings: result.warnings,
                  timestamp: new Date().toISOString()
                });
                console.log('[WeatherAlert] Broadcast sent: type=' + alertType + ', rain=' + result.has_rain + ', warning=' + result.has_warning);
              } catch (e) {
                console.error('[WeatherAlert] Broadcast failed:', e.message);
              }
            } else {
              console.log('[WeatherAlert] No rain or warning detected at ' + currentTime);
            }
          }).catch(function(err) {
            console.error('[WeatherAlert] Check failed:', err.message);
          });
        }
      }
    } catch (e) {
      console.error('[WeatherAlert] Scheduler error:', e.message);
    }

    // 清理过期的 lastChecked 记录（保留当天之前的）
    var keys = Object.keys(weatherAlertLastChecked);
    for (var k = 0; k < keys.length; k++) {
      if (keys[k].indexOf(todayKey) === -1) {
        delete weatherAlertLastChecked[keys[k]];
      }
    }
  }, 60000); // 每分钟检查一次
}

startWeatherAlertScheduler();
