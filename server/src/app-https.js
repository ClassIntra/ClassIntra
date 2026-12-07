// ============================================================================
// 本进程的角色：9001 主实例的 **TLS 镜像**。
//
// 它复用同一份 express 应用、同一个 SQLite 库，只为 https://<局域网IP> 提供服务。
// 因此凡「全局只能有一个」的东西都不该在这里启动，具体见下面三处：
//   1. WS(10001) / Relay(10011) / mesh 席位 —— 归主实例（ws/chat-server.js 顶部早退）
//   2. 天气提醒定时调度 —— 归主实例，否则同一个提醒会发两遍
//   3. AstrBot relay 长连接 —— 由 routes 侧按需加载，见 relay-bus 的单实例判定
//
// ⚠️ 这个赋值必须在**任何 require 之前**：ws/chat-server.js 是被
// routes/admin.js 间接拉起的，晚一步设置就来不及了。
// ============================================================================
process.env.WS_MIRROR_MODE = 'true';

var crashLogger = require('./utils/crash-logger');
crashLogger.installCrashHandlers();

var errorsLib = require('./core/errors');
var globalErrorHandler = errorsLib.globalErrorHandler;

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
var express = require('express');
var https = require('https');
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

// 事件循环阻塞探针：9443 是平板的实际入口，它自己冻住同样会让全班黑屏
require('./utils/event-loop-probe');

var app = express();
// 兜底 9443：与主服务 PORT=9001 错开。直接 `node src/app-https.js` 且不加载 .env 时，
// 早先的 9001 会与主服务撞端口并无声退出；PM2 下由 ecosystem.config.js 注入 9443。
var HTTPS_PORT = process.env.HTTPS_PORT || 9443;

// 证书文件路径
var certsDir = path.join(__dirname, '../certs');
var certFiles = fs.readdirSync(certsDir).filter(function(f) { return f.endsWith('.pem'); });
var keyFile = certFiles.find(function(f) { return f.includes('-key.pem'); });
var certFile = certFiles.find(function(f) { return !f.includes('-key.pem'); });

var certPath = path.join(certsDir, certFile);
var keyPath = path.join(certsDir, keyFile);

// 检查证书文件
if (!fs.existsSync(certPath) || !fs.existsSync(keyPath)) {
  console.error('[HTTPS] 证书文件未找到:', certPath, keyPath);
  console.error('[HTTPS] 请运行 scripts/generate-certs.ps1 生成证书');
  process.exit(1);
}

var sslOptions = {
  key: fs.readFileSync(keyPath),
  cert: fs.readFileSync(certPath)
};

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginResourcePolicy: false,
  originAgentCluster: false,
  // 与 HTTP 入口(app.js)保持一致：阅读器/外部页面用全屏 iframe 直嵌本站时，
  // helmet 默认的 X-Frame-Options: SAMEORIGIN 会让 HTTPS 版被浏览器拒之门外。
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
  corsOptions = { origin: false, credentials: false };
}
app.use(cors(corsOptions));

// 请求观测：关联 ID + 慢请求告警。
// ⚠️ 这段一直只存在于 app.js，https 镜像实例从未有过 —— 结果是在 9443 上出的问题
//    既没有 X-Request-Id 也没有慢请求告警，日志里连时间戳之外的线索都拼不出来。
//    两份入口的观测能力必须一致，改这里时请同步 app.js。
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

// 日志格式与 app.js 保持一致（字段顺序不变，末尾追加 rid）
morgan.token('rid', function(req) { return (req && req.requestId) || '-'; });
// 与 app.js 同步：对 token/secret 类 query 脱敏（凭证不能进明文日志）
morgan.token('safe-url', function(req) {
  var u = (req && (req.originalUrl || req.url)) || '';
  return String(u).replace(/([?&](?:token|access_token|refresh_token|secret|key|password|pwd)=)[^&]*/gi, '$1[REDACTED]');
});
// 与 app.js 同步：高频轮询 2xx 不逐条写盘（CI_LOG_POLL=1 可恢复）
var QUIET_LOG_RE = /^\/api\/(?:auth\/check-status|device-commands\/pending|chat\/poll|realtime\/poll|pet\/state|shiguang\/v5\/sync)(?:\/|$)/;
var LOG_QUIET_POLL = process.env.CI_LOG_POLL !== '1';
app.use(morgan(':method :safe-url :status :response-time ms - :res[content-length] rid=:rid', {
  skip: function(req, res) {
    return LOG_QUIET_POLL && res.statusCode < 400 && QUIET_LOG_RE.test(req.path);
  }
}));
app.use(compression({
  level: 6,
  threshold: 1024,
  filter: function(req, res) {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  }
}));
app.use('/api/auth', rateLimit({ max: 60, windowMs: 60000, message: '登录请求过于频繁,请稍后再试' }));
app.use('/api/admin', rateLimit({ max: 200, windowMs: 60000 }));

app.use(function(req, res, next) {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());

// Bot 媒体库单独挂载（在 /resources 之前，与 9001 同口径）：
// bot 生图/生视频动辄数 MB，no-store 等于每次翻聊天记录都重新下载。
app.use('/resources/botmedia', express.static(path.join(config.resourcesDir, 'cloud', 'botmedia'), {
  maxAge: '0',
  immutable: false,
  setHeaders: function(res) {
    res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
  }
}));

// 旧消息媒体（聊天图片/视频）与 9001 同口径：
//   1) 视频 magic-faststart：moov 在尾部的 MP4 拖动进度条不必整段重下；
//   2) 图片 ?w= 缩略转 webp：4MB 原图当 240px 缩略图用，弱网要转好几秒。
var videoFaststart = require('./services/video-faststart');
var imageThumb = require('./services/image-thumb');

// ── /resources 敏感段护栏（2026-11-22，与 app.js 同口径）──
// 内部/杂物段一律 403；cloud 段要求登录（auth cookie 兜底，同源媒体标签不受影响）；
// botmedia 上面已单独挂载；public/ 品牌资产登录页也要用，保持未登录可取。
var RESOURCE_INTERNAL_SEGMENTS = ['app-data', 'engines', 'pikafish', 'else', 's', 'temporary', '.cache', '.cdn-cache'];
app.use('/resources', function(req, res, next) {
  var seg1 = (req.path.split('/')[1] || '').toLowerCase();
  if (RESOURCE_INTERNAL_SEGMENTS.indexOf(seg1) !== -1) {
    return res.status(403).json({ code: 403, message: '禁止访问' });
  }
  // 组网媒体回源：与 9001 入口同口径（botmedia 子路径 + 共享中继密钥）。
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

  if (videoFaststart.isVideo(req.path)) {
    return videoFaststart.resolvePlayable(full).then(function(playPath) {
      if (playPath && playPath !== full) {
        var relCache = path.relative(config.resourcesDir, playPath).split(path.sep).join('/');
        var qs = req.url.indexOf('?');
        req.url = '/' + relCache + (qs > -1 ? req.url.slice(qs) : '');
      }
      next();
    }).catch(function() { next(); });
  }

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
    // 构建期静态资产（public/ 下图标/品牌 SVG/FA 字体）用 SWR：先用本地副本立即渲染，
    // 后台校验；换图后下一次请求生效（不用长 max-age，校园运维经常换图）。
    // 用户媒体（聊天图片/视频）可缓存 1 天：重复翻聊天记录不再重下。
    // quickpages 与 app.js 同口径：活动内容可更新，HTML/JSON 每次协商，资源 5 分钟短缓存。
    if (/[\\/]public[\\/]/.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
    } else if (/[\\/]quickpages[\\/]/.test(filePath) || /[\\/]close-screen\.html$/i.test(filePath)) {
      // 与 app.js 同口径：运营可更新内容（快页/息屏页）HTML/JSON 每次协商，资源 5 分钟短缓存
      var qext = path.extname(filePath).substring(1).toLowerCase();
      if (qext === 'html' || qext === 'htm' || qext === 'json') {
        res.setHeader('Cache-Control', 'no-cache');
      } else {
        res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
      }
    } else {
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=86400, stale-if-error=86400');
    }
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    res.removeHeader('Cross-Origin-Embedder-Policy');
    res.removeHeader('Cross-Origin-Resource-Policy');
    res.removeHeader('Cross-Origin-Opener-Policy');
    res.setHeader('Access-Control-Allow-Origin', '*');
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

// ── botmedia 跨机回源（与 9001 同口径，2026-11-22 补齐）──
// 此前回源只挂在 9001：局域网平板走本 https 入口时，对端节点有而本机没有的
// bot 视频永远 404 —— 表现为聊天里视频加载不出来。实现抽在
// services/bot-media-fallback.js，两个入口共用。
require('./services/bot-media-fallback').register(app);

var faFontDir = path.join(config.resourcesDir, 'public', 'fontawesome', 'webfonts');
var faFontFiles = {
  'fa-solid-900.woff2': null, 'fa-solid-900.ttf': null,
  'fa-regular-400.woff2': null, 'fa-regular-400.ttf': null,
  'fa-brands-400.woff2': null, 'fa-brands-400.ttf': null,
  'fa-v4compatibility.woff2': null, 'fa-v4compatibility.ttf': null
};
try { fs.readdirSync(faFontDir).forEach(function(f) { if (faFontFiles.hasOwnProperty(f)) faFontFiles[f] = path.join(faFontDir, f); }); } catch(e) {}

app.use(function(req, res, next) {
  var fname = path.basename(req.path);
  if (faFontFiles[fname]) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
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
  // 与 9001 主实例同口径（app.js 同段）：Vite 哈希资产长缓存 + immutable，
  // 弱网平板二次进入零 bundle 请求；index.html 永远 no-store。
  setHeaders: function(res, filePath) {
    if (/[/\\]assets[/\\]/.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
      return;
    }
    if (path.basename(filePath) === 'index.html') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
  }
}));

try {
  if (fs.existsSync(path.join(__dirname, '../../apps'))) {
    app.use('/apps-static', express.static(path.join(__dirname, '../../apps'), {
      maxAge: '0',
      immutable: false,
      setHeaders: function(res) {
        // SWR 与 9001 同口径：先用本地副本，后台校验，避免每次进桌面重下图标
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

// 第三方市场应用 / 主题静态资源：必须与 9001 主实例对齐。
// ⚠️ 历史坑：这里曾漏挂 /market-static，https 入口请求 /market-static/pet/frontend/entry.js
//    会落进下面的 SPA 回退，返回 index.html（text/html + X-Content-Type-Options: nosniff），
//    浏览器直接拒绝执行脚本 —— 表现就是「从 https 进桌宠显示加载失败」，而 9001 一切正常。
//    改动时请与 app.js L297–333 同步。
var marketService = require('./core/market-service');
try {
  fs.mkdirSync(marketService.marketAppsDir, { recursive: true });
  app.use('/market-static', express.static(marketService.marketAppsDir, {
    maxAge: '0',
    immutable: false,
    setHeaders: function(res) {
      // 桌宠 webm / style.css 动辄数百 KB：SWR 让进桌面零等待，后台校验更新
      res.setHeader('Cache-Control', 'public, max-age=0, stale-while-revalidate=86400, stale-if-error=86400');
      res.removeHeader('Pragma');
      res.removeHeader('Expires');
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
  }));
} catch (e) {
  console.warn('[app] market-static 静态路由初始化失败:', e.message);
}

try {
  fs.mkdirSync(marketService.marketThemesDir, { recursive: true });
  app.use('/market-theme-static', express.static(marketService.marketThemesDir, {
    maxAge: '0',
    immutable: false,
    setHeaders: function(res) {
      // 桌宠 webm / style.css 动辄数百 KB：SWR 让进桌面零等待，后台校验更新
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
app.use('/api/assets', require('./routes/assets'));
app.use('/api/setup', require('./routes/setup'));
app.use('/api/level', require('./routes/level'));
app.use('/api/cdn', require('./routes/cdn-proxy'));
app.use('/api/system', require('./routes/system'));
app.use('/api/integrations', require('./routes/integrations'));
// 市场应用目录 / 安装态 / 详情：9443 也必须挂，否则客户端拿不到 app.route，
// /pet 这类路由会落进 '*' 回退被重定向回桌面，表现为「打开桌宠失败」。
app.use('/api/market', require('./routes/market'));

// ZW 设备启动器：必须与 9001 主实例保持一致。
// ⚠️ 历史坑：这里曾漏挂 /zxw，导致 https 入口访问 /zxw 直接落进下面的 SPA 回退、
//    吐出 index.html —— 表现就是「从 https 进启动器和正常打开完全一样」，
//    且拿不到任何 ZXW 事件（/zxw/log 永远空）。改动时请与 app.js 同步。
app.use('/zxw', require('./routes/zxw'));
app.use('/zx', function(req, res) { res.redirect(308, '/zxw' + req.url); });

var routeAggregator = require('./core/route-aggregator');
routeAggregator.mountAppRoutes(app);

// 第三方市场应用路由热挂载调度器：与 9001 主实例保持一致。
// 漏掉这一步时，市场应用的 /api/{app}/* 后端接口在 https 入口全部落进 SPA 回退，
// 前端只看到一段 HTML，表现同样是「加载失败」。
//
// ⚠️ 单写者模式（2026-11-28）：主实例（9001）在跑时，https 入口不再本进程加载
// 市场应用后端，命中 mounts 的请求全部反代过去。此前两个进程各挂一份后端：
// 同一玩家在 http/https 两个入口间切换就会产生两份内存缓存 / 两份游戏 sim /
// 两份农场日历，各按 5 秒节奏把各自（可能陈旧的）状态写回同一个 SQLite ——
// 表现为物品回档（「系统吞物品」）、作物永远不生长（农场日历被重置的实例
// gap<=0 永久冻结）、两个入口看到的世界不一样（潮汐/怪物各刷各的）。
// 纯 https 部署（不跑 9001 主实例）时设 MARKET_PROXY_ALL=0 关闭本模式。
if (process.env.MARKET_PROXY_ALL !== '0') {
  var _proxyTarget = Number(process.env.MARKET_PROXY_PORT || process.env.PORT || 9001);
  if (marketService.setProxyAll(_proxyTarget)) {
    console.log('[app] 市场应用后端为单写者模式：全部反代到 127.0.0.1:' + _proxyTarget);
  }
}
marketService.init();
app.use(marketService.dispatcher());

var serviceRegistry = require('./core/service-registry').getServiceRegistry();
serviceRegistry.register('db', function() { return require('./utils/db'); });
serviceRegistry.register('errors', function() { return errorsLib; });

app.get('/setup', function(req, res) {
  res.sendFile(path.join(__dirname, '../public/setup.html'));
});

// 首页 / 版本号按 mtime 缓存（同 app.js：避免多设备同时开机时重复读盘）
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
  // 带扩展名的路径一定是资源请求：静态层没命中就是真不存在，404 而不是回退页。
  // 理由同 app.js —— 防止对端把回退页当媒体存盘再被 Syncthing 同步污染真身。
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

  if (currentHash && clientHash !== currentHash) {
    res.setHeader('Set-Cookie', '_cv=' + currentHash + '; Path=/; Max-Age=31536000; SameSite=Lax');
  }

  var indexPath = path.join(__dirname, '../../client/dist/index.html');
  var html = readTextCached(indexPath);
  if (html) {
    try {
      var wsPort = process.env.WS_PORT || '10001';
      var expFeatures = {};
      try {
        expFeatures = require('./core/experimental-features').readRaw(require('./utils/db'));
      } catch (e) {}
      var expJson = JSON.stringify(expFeatures).replace(/</g, '\\u003c');
      var injectScript = '<script>window.__WS_PORT__="' + wsPort + '";window.__CI_EXPERIMENTAL__=' + expJson + ';</script>';
      html = html.replace('<head>', '<head>' + injectScript);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html);
      return;
    } catch (e) {}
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
    globalErrorHandler.handle(err);
  }
  res.status(status).json({ code: status, message: message });
});

// server 这里**不直接把 app 当 listener**，而是先过一层 /cluss 反代：
//   · Cluss（9003）是 HTTP 服务，HTTPS 页面 iframe 它会被按混合内容拦掉；
//   · Cluss 的对话/批改/写作全是 SSE 长连接，必须绕过 express 的 compression
//     才不会攒帧，所以也不能用 app.use 挂在中间件链里。
// 命中 /cluss 的请求走反代，其余一律交给 express（行为与改动前完全一致）。
var server = https.createServer(sslOptions);
require('./routes/cluss-proxy').mount(server, app);

// ── WSS → WS 升级代理（2026-12-07）──────────────────────────────
// 根因：HTTPS 页面注入 __WS_PORT__=10001，客户端算出 wss://host:10001/ws，
// 但 10001 只跑**明文 ws**（主实例），且本 https 实例明确「跳过 WS 监听」。
// TLS 握手打到明文端口必然失败 → 全班平板永久退回 HTTP 长轮询
// （实测 19 分钟 754 次 poll、单次挂 5~26 秒，而 10001 上只有 2 条本机自连）。
//
// 修法：本实例在 443 上接住 /ws 升级，转成明文 ws 连到 127.0.0.1:10001，
// 双向裸转发帧。客户端改为同源 wss://host/ws（不带端口），走这条代理。
// 只做转发不解析业务，鉴权仍由 10001 的 chat-server 负责（token 原样透传）。
(function mountWsProxy() {
  var WS;
  try { WS = require('ws'); } catch (e) { console.warn('[WSS] ws 模块缺失，跳过 WS 代理:', e.message); return; }
  var WebSocketServer = WS.WebSocketServer || WS.Server;
  var upstreamPort = Number(process.env.WS_PORT || 10001);
  var wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', function(req, socket, head) {
    // 只接管 /ws；其余升级请求（如 cluss SSE 不走 upgrade）保持原状不动
    var pathname = String(req.url || '').split('?')[0];
    if (pathname !== '/ws') return;   // 不 destroy：留给其它可能的 upgrade 处理者
    wss.handleUpgrade(req, socket, head, function(client) {
      var query = req.url.indexOf('?') >= 0 ? req.url.slice(req.url.indexOf('?')) : '';
      var up;
      try {
        up = new WS('ws://127.0.0.1:' + upstreamPort + '/ws' + query, {
          perMessageDeflate: false,
          maxPayload: 8 * 1024 * 1024
        });
      } catch (e) { try { client.close(1011, 'upstream init failed'); } catch (_) {} return; }

      var closed = false;
      function shutdown(code, reason) {
        if (closed) return;
        closed = true;
        try { client.close(code, reason); } catch (_) {}
        try { up.close(); } catch (_) {}
      }
      // 上游未就绪时先缓存客户端消息，避免丢掉首帧 connect（含 token）
      var pending = [];
      client.on('message', function(data, isBinary) {
        if (up.readyState === WS.OPEN) { try { up.send(data, { binary: isBinary }); } catch (_) {} }
        else pending.push([data, isBinary]);
      });
      up.on('open', function() {
        for (var i = 0; i < pending.length; i++) {
          try { up.send(pending[i][0], { binary: pending[i][1] }); } catch (_) {}
        }
        pending = null;
      });
      up.on('message', function(data, isBinary) {
        if (client.readyState === WS.OPEN) { try { client.send(data, { binary: isBinary }); } catch (_) {} }
      });
      client.on('close', function(c, r) { shutdown(c || 1000, r); });
      up.on('close', function(c, r) { shutdown(c || 1000, r); });
      client.on('error', function() { shutdown(1011, 'client error'); });
      up.on('error', function(e) {
        console.warn('[WSS] 上游 10001 连接失败:', e && e.code || e.message);
        shutdown(1011, 'upstream error');
      });
    });
  });
  console.log('[WSS] /ws 升级代理已挂载 → ws://127.0.0.1:' + upstreamPort + '/ws');
})();

// 连接层调优（与 app.js 同口径，TLS 握手成本更高，长连接收益也更大）
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 30000;
server.on('connection', function(socket) {
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 30000);
});

var portRetries = 0;
var MAX_PORT_RETRIES = 10;

server.listen(HTTPS_PORT, function() {
  portRetries = 0;
  console.log('[HTTPS] ClassIntra Server running on https://localhost:' + HTTPS_PORT);
  console.log('[HTTPS] SSL certificate loaded from:', certsDir);
  console.log('[HTTPS] Certificate file:', certFile);
  console.log('[HTTPS] Key file:', keyFile);

  try {
    var jwtUtil = require('./utils/qweather-jwt');
    jwtUtil.warmUp().then(function(ok) {
      if (ok) console.log('[QWeather] JWT token pre-warmed');
      else console.warn('[QWeather] JWT warm-up failed');
    });
  } catch (e) {}
});

server.on('error', function(err) {
  if (err.code === 'EADDRINUSE') {
    portRetries++;
    if (portRetries > MAX_PORT_RETRIES) {
      console.error('[HTTPS] Port ' + HTTPS_PORT + ' still in use after ' + MAX_PORT_RETRIES + ' retries. Exiting.');
      process.exit(1);
    }
    var delay = 3000 + portRetries * 2000;
    console.error('[HTTPS] Port ' + HTTPS_PORT + ' is in use. Retry ' + portRetries + '/' + MAX_PORT_RETRIES + ' in ' + delay + 'ms...');
    setTimeout(function() {
      try { server.close(); } catch (e) {}
      server.listen(HTTPS_PORT);
    }, delay);
  } else {
    console.error('[HTTPS] Server error:', err.message);
  }
});

var isShuttingDown = false;
function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log('[HTTPS] Received ' + signal + ', shutting down gracefully...');

  try {
    var chatServer = require('./ws/chat-server');
    if (chatServer.broadcast) {
      chatServer.broadcast({ type: 'server_shutting_down', message: '服务器正在重启，请稍后...' });
    }
  } catch (e) {}

  setTimeout(function() {
    server.close(function() {
      console.log('[HTTPS] HTTPS server closed');
      process.exit(0);
    });
  }, 1000);

  setTimeout(function() {
    console.error('[HTTPS] Forced shutdown after timeout');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', function() { gracefulShutdown('SIGTERM'); });
process.on('SIGINT', function() { gracefulShutdown('SIGINT'); });

// WebSocket 服务器（HTTPS 端口）
// chat-server.js 会自动启动，这里不需要额外处理

// 天气提醒定时检查
// 模块化边界：weather 是可选项业务模块（apps/weather），核心不得静态 require 其路径。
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

    var keys = Object.keys(weatherAlertLastChecked);
    for (var k = 0; k < keys.length; k++) {
      if (keys[k].indexOf(todayKey) === -1) {
        delete weatherAlertLastChecked[keys[k]];
      }
    }
  }, 60000);
}

// 天气调度同样只由主实例跑：镜像实例也开会让同一个提醒发两遍
// （两个进程各自查一遍 weather_alert_settings、各自发一遍通知）。
if (process.env.WS_MIRROR_MODE !== 'true') {
  startWeatherAlertScheduler();
} else {
  console.log('[WeatherAlert] 镜像实例（app-https）：天气调度由 9001 主实例负责，本实例跳过');
}