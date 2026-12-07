var express = require('express');
var router = express.Router();
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var os = require('os');
var db = require('../utils/db');
var constants = require('../utils/constants');
var edition = require('../core/edition');

var APP_VERSION = '1.0.0';
var VERSION_FILE = path.join(__dirname, '../../version.json');

function getVersionInfo() {
  if (fs.existsSync(VERSION_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(VERSION_FILE, 'utf8'));
    } catch (e) {}
  }
  return {
    version: APP_VERSION,
    buildHash: '',
    buildTime: '',
    minClientVersion: '1.0.0',
    changelog: '',
    forceUpdate: false,
    updateUrl: ''
  };
}

router.get('/version', function(req, res) {
  var info = getVersionInfo();
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.json({
    code: 200,
    data: {
      version: info.version,
      buildHash: info.buildHash || '',
      buildTime: info.buildTime || '',
      minClientVersion: info.minClientVersion || APP_VERSION,
      changelog: info.changelog || '',
      forceUpdate: !!info.forceUpdate,
      updateUrl: info.updateUrl || '',
      timestamp: Date.now()
    }
  });
});

// 诊断上报里的 URL/错误文本可能带 ?token= 等凭据；与 app.js 的 safe-url 同一口径脱敏，
// 避免明文落盘到 server/logs/diagnostics.ndjson。
var SENSITIVE_PARAM_RE = /(token|access_token|refresh_token|secret|key|password|pwd)=([^&#\s]+)/gi;
function redactSensitive(value) {
  return String(value == null ? '' : value).replace(SENSITIVE_PARAM_RE, function(all, name) {
    return name + '=[REDACTED]';
  });
}

// 开发账号诊断信息：不记录 IP/MAC，仅按客户端生成的设备标识归类
router.post('/diagnostics', function(req, res) {
  var auth = require('../middleware/auth');
  auth.requireAuth(req, res, function() {
    try {
      var row = db.prepare('SELECT info_json FROM users WHERE user_id = ?').get(req.user.user_id);
      var info = row && constants.safeJsonParse(row.info_json);
      if (!info || info.dev !== true) {
        return res.status(403).json({ code: 403, message: '仅开发账号可上报诊断信息' });
      }
      var body = req.body || {};
      var record = {
        device_id: String(body.device_id || '').substring(0, 128),
        user_id: String(req.user.user_id || '').substring(0, 64),
        retry: !!body.retry,
        user_agent: String(body.user_agent || '').substring(0, 1000),
        platform: String(body.platform || '').substring(0, 200),
        language: String(body.language || '').substring(0, 100),
        languages: Array.isArray(body.languages) ? body.languages.slice(0, 10) : [],
        hardware_concurrency: body.hardware_concurrency || null,
        device_memory: body.device_memory || null,
        screen: body.screen || null,
        viewport: body.viewport || null,
        touch_points: body.touch_points || 0,
        connection: body.connection || null,
        url: redactSensitive(String(body.url || '').substring(0, 2000)),
        errors: Array.isArray(body.errors)
          ? body.errors.slice(-20).map(function(err) { return redactSensitive(JSON.stringify(err)); })
          : [],
        timestamp: new Date().toISOString()
      };
      var logDir = path.join(__dirname, '../../logs');
      fs.mkdirSync(logDir, { recursive: true });
      fs.appendFileSync(path.join(logDir, 'diagnostics.ndjson'), JSON.stringify(record) + os.EOL, 'utf8');
      return res.json({ code: 200, message: '诊断信息已记录' });
    } catch (e) {
      return res.status(500).json({ code: 500, message: '诊断信息记录失败' });
    }
  });
});

router.get('/heartbeat', function(req, res) {
  var info = getVersionInfo();
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.json({
    code: 200,
    data: {
      status: 'running',
      version: info.version,
      minClientVersion: info.minClientVersion || APP_VERSION,
      forceUpdate: !!info.forceUpdate,
      action: info.forceUpdate ? 'force_reload' : 'none',
      timestamp: Date.now()
    }
  });
});

router.get('/health', function(req, res) {
  var checks = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    checks: {}
  };

  try {
    var db = require('../utils/db');
    db.prepare('SELECT 1').get();
    checks.checks.database = { status: 'ok' };
  } catch (e) {
    checks.checks.database = { status: 'error', message: 'Database unreachable' };
    checks.status = 'unhealthy';
  }

  try {
    var chatServer = require('../ws/chat-server');
    var onlineCount = chatServer.getOnlineCount ? chatServer.getOnlineCount() : 0;
    checks.checks.websocket = { status: 'ok', online_count: onlineCount };
  } catch (e) {
    checks.checks.websocket = { status: 'error', message: 'WebSocket server not available' };
  }

  try {
    var relaySync = require('../utils/relay-sync');
    var syncStatus = relaySync.getSyncStatus ? relaySync.getSyncStatus() : null;
    checks.checks.relay = { status: syncStatus ? 'ok' : 'not_configured', details: syncStatus };
  } catch (e) {
    checks.checks.relay = { status: 'not_configured' };
  }

  var memUsage = process.memoryUsage();
  checks.checks.memory = {
    status: memUsage.heapUsed < 500 * 1024 * 1024 ? 'ok' : 'warning',
    heap_used_mb: Math.round(memUsage.heapUsed / 1024 / 1024),
    heap_total_mb: Math.round(memUsage.heapTotal / 1024 / 1024),
    rss_mb: Math.round(memUsage.rss / 1024 / 1024)
  };

  var statusCode = checks.status === 'healthy' ? 200 : 503;
  res.status(statusCode).json({ code: statusCode, data: checks });
});

router.post('/set-version', function(req, res) {
  var token = req.headers.authorization;
  if (!token) {
    return res.status(401).json({ code: 401, message: '未授权' });
  }
  var jwtUtil = require('../utils/jwt');
  var result = jwtUtil.verifyToken(token.replace('Bearer ', ''));
  var constants = require('../utils/constants');
  if (!result.valid || !result.data || !constants.isClassAdmin(String(result.data.user_id))) {
    return res.status(403).json({ code: 403, message: '无权限' });
  }

  var body = req.body || {};
  var versionData = {
    version: body.version || APP_VERSION,
    buildHash: body.buildHash || crypto.randomBytes(8).toString('hex'),
    buildTime: new Date().toISOString(),
    minClientVersion: body.minClientVersion || APP_VERSION,
    changelog: body.changelog || '',
    forceUpdate: !!body.forceUpdate,
    updateUrl: body.updateUrl || ''
  };

  try {
    fs.writeFileSync(VERSION_FILE, JSON.stringify(versionData, null, 2));
  } catch (e) {
    return res.status(500).json({ code: 500, message: '版本信息保存失败' });
  }

  var chatServer = require('../ws/chat-server');
  chatServer.broadcast({
    type: 'app_update_available',
    version: versionData.version,
    forceUpdate: versionData.forceUpdate,
    changelog: versionData.changelog,
    minClientVersion: versionData.minClientVersion
  });

  res.json({ code: 200, message: '版本信息已更新', data: versionData });
});

// GET /api/system/app-control - 获取启用的应用列表（需登录）
// 返回启用的应用名数组，桌面据此过滤禁用应用
// 同时返回系统功能开关（lock_screen），客户端据此决定是否启用锁屏
router.get('/app-control', function(req, res) {
  var auth = require('../middleware/auth');
  auth.requireAuth(req, res, function() {
    try {
      var db = require('../utils/db');
      var rows = db.prepare('SELECT app_name, enabled FROM app_control').all();
      var enabledApps = [];
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].enabled) enabledApps.push(rows[i].app_name);
      }
      try {
        var marketService = require('../core/market-service');
        var installedApps = marketService.listInstalled();
        var installedNames = {};
        for (var mi = 0; mi < installedApps.length; mi++) {
          installedNames[installedApps[mi].name] = true;
        }
        enabledApps = enabledApps.filter(function(name) {
          return !installedNames[name] || installedApps.some(function(app) {
            return app.name === name && app.enabled;
          });
        });
      } catch (marketError) {}
      var lockRow = db.prepare("SELECT value FROM system_settings WHERE key = 'lock_screen'").get();
      var lockScreenEnabled = lockRow ? lockRow.value !== '0' : true;
      // 实验性功能开关与 lock_screen 同通道下发，客户端启动时一次请求即可完成同步
      var experimentalFeatures = require('../core/experimental-features').readRaw(db);
      res.json({ code: 200, data: { enabled_apps: enabledApps, lock_screen: lockScreenEnabled, experimental_features: experimentalFeatures, edition: edition.getEdition() } });
    } catch (e) {
      // 数据库异常时按「本地实际存在的 manifest」推导全部启用（降级处理，不影响用户使用）
      // admin 仍由前端 Desktop.vue 的 visibleRoles 过滤，普通用户不可见
      var fallbackManifests = [];
      try {
        var ml = require('../core/manifest-loader');
        fallbackManifests = ml.loadManifests()
          .filter(function(m) { return m._sourceType === 'app'; })
          .map(function(m) { return m.name; });
      } catch (loaderError) {}
      var fallbackEnabled = fallbackManifests.slice();
      if (fallbackEnabled.indexOf('browser') === -1) fallbackEnabled.push('browser');
      res.json({ code: 200, data: { enabled_apps: fallbackEnabled, lock_screen: true, edition: edition.getEdition() } });
    }
  });
});

// GET /api/system/network-info - 锁屏页脚用的动态网络名（免登录）
// 浏览器读不到 SSID，故由服务端读本机当前关联的无线网络；实现见 utils/network-info.js。
// 免登录的原因：锁屏在「未登录 + 已锁屏」时同样会展示，且返回值只有 SSID，无敏感信息。
// ============================================================
router.get('/network-info', function(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  require('../utils/network-info').getNetworkInfo(function(err, data) {
    res.json({ code: 200, data: err ? { wifi: '', connected: false, state: 'unknown', source: 'error' } : data });
  });
});

// ============================================================
// POST /api/system/offline-report - 断网黑幕黑匣子（2026-12-07）
//
// 现场：全班同时「纯黑无字」。服务端心跳曲线平坦、锁屏指纹几乎为零，
// 说明黑幕不是服务端递出去的，但也无法区分是「网络抖动 / 旧前端 / 设备层」。
// 前端在拉起 offline-secure 的那一毫秒上报一次，这里只落日志（不写库，
// 避免黑屏瞬间再给 SQLite 加压）。下次「全班同时黑」可直接对齐时间线：
//   · 同一秒十几条 → 共享链路（WiFi AP / 网关）
//   · 只有个别几条 → 单设备问题
//   · 一条都没有   → 根本不是这条路径（设备层/MDM/系统息屏）
// ============================================================
router.post('/offline-report', function(req, res) {
  try {
    var b = req.body || {};
    var uid = (req.user && req.user.user_id) || 'anon';
    var line = '[offline] uid=' + uid +
      ' reason=' + String(b.reason || '-').slice(0, 40) +
      ' path=' + String(b.path || '-').slice(0, 60) +
      ' ws=' + (b.ws ? 'ready' : 'down') +
      ' online=' + (b.online ? '1' : '0') +
      ' ua=' + String(req.get('user-agent') || '-').slice(0, 40);
    console.log(line);
  } catch (e) { /* 上报失败绝不能影响黑幕本身 */ }
  res.json({ code: 200 });
});

// ============================================================
// GET /api/system/runtime-health - 运行时健康快照（仅管理员）
// 进程/内存/数据库/生态模块的一站式只读聚合，线上排障第一入口。
// ============================================================
router.get('/runtime-health', function(req, res) {
  var auth = require('../middleware/auth');
  auth.requireAdmin(req, res, function() {
    try {
      var config = require('../config');
      var mem = process.memoryUsage();
      function fileSize(p) {
        try { return require('fs').statSync(p).size; } catch (e) { return -1; }
      }
      var marketCounts = { apps: 0, themes: 0, plugins: 0 };
      try {
        var marketService = require('../core/market-service');
        marketCounts.apps = marketService.listInstalled().length;
        marketCounts.themes = marketService.listInstalledThemes().length;
        marketCounts.plugins = marketService.listInstalledPlugins().length;
      } catch (e) {}
      var appControlCount = -1;
      try {
        appControlCount = db.prepare('SELECT COUNT(*) AS c FROM app_control').get().c;
      } catch (e) {}
      res.json({ code: 200, data: {
        process: {
          pid: process.pid,
          node: process.version,
          platform: process.platform,
          uptimeSec: Math.round(process.uptime()),
          rssMb: Math.round(mem.rss / 1048576),
          heapUsedMb: Math.round(mem.heapUsed / 1048576),
          heapTotalMb: Math.round(mem.heapTotal / 1048576)
        },
        database: {
          path: config.dbPath,
          sizeMb: +(fileSize(config.dbPath) / 1048576).toFixed(2),
          walSizeMb: +(fileSize(config.dbPath + '-wal') / 1048576).toFixed(2),
          journalMode: (function() { try { return db.pragma('journal_mode', { simple: true }); } catch (e) { return 'unknown'; } })()
        },
        ecosystem: {
          market: marketCounts,
          appControlRows: appControlCount
        }
      }});
    } catch (e) {
      res.status(500).json({ code: 500, message: e.message || '运行时健康查询失败' });
    }
  });
});

// GET /api/system/modules - 模块注册表状态（需登录）
// 聚合 apps/plugins/market-apps 三类模块的存在/挂载/能力信息，
// 供管理页与客户端做存在性判断与降级（体现「无插件/无模块也可正常使用」的可观测性）
router.get('/modules', function(req, res) {
  var auth = require('../middleware/auth');
  auth.requireAuth(req, res, function() {
    try {
      var ml = require('../core/manifest-loader');
      var list = ml.loadManifests().map(function(m) {
        return {
          name: m.name,
          label: m.label || m.name,
          type: m.type || 'module',
          source: m._sourceType,
          category: m.category || '',
          order: m.order || 99,
          defaultEnabled: m.defaultEnabled !== false,
          canDisable: m.canDisable !== false,
          hasFrontend: !!(m.frontend && m.frontend.component),
          backend: m.backend ? {
            mountPath: m.backend.mountPath,
            entryAvailable: ml.hasModuleBackend(m.name)
          } : null
        };
      });
      res.json({ code: 200, data: { count: list.length, modules: list } });
    } catch (e) {
      res.status(500).json({ code: 500, message: '模块状态查询失败: ' + e.message });
    }
  });
});

// ========== 跨机（跨班）连通性诊断 ==========
// 用来回答两类高频问题：
//   1.「另一班的人为什么登不上？」——跨班账号的密码在对端，对端不可达就验证不了
//   2.「为什么看不到另一班上传的文件？」——云盘/消息的跨机同步依赖同一条链路
// 只做只读探测（GET /api/system/version），不改变任何状态。
router.get('/relay-status', function(req, res) {
  var auth = require('../middleware/auth');
  auth.requireAuth(req, res, function() {
    auth.requireAdmin(req, res, function() {
      var config = require('../config');
      // 诊断的是「跨班登录 / 云盘 / 消息同步」这条链路，用 authServers：
      // 中枢节点的 RELAY_SERVERS 可能为空（单向中继拓扑），但它照样要能连对端。
      var peers = (config.relay && (config.relay.authServers || config.relay.servers)) || [];

      var syncInfo = null;
      try {
        var relaySync = require('../utils/relay-sync');
        if (typeof relaySync.getSyncStatus === 'function') syncInfo = relaySync.getSyncStatus();
      } catch (e) { syncInfo = null; }

      if (!peers.length) {
        return res.json({ code: 200, data: { peers: [], sync: syncInfo, note: '未配置 RELAY_AUTH_SERVERS / RELAY_SERVERS，本机为单机模式' } });
      }

      var http = require('http');
      var https = require('https');
      var results = [];
      var pending = peers.length;

      function done() {
        res.json({
          code: 200,
          data: {
            peers: results,
            sync: syncInfo,
            serverId: process.env.RELAY_SERVER_ID || ''
          }
        });
      }

      peers.forEach(function(wsUrl) {
        // ws://host:port/relay → http://host:port（与登录时 tryRelayLogin 的推导保持一致）
        var base = String(wsUrl)
          .replace(/\/relay$/, '')
          .replace(/^ws:\/\//, 'http://')
          .replace(/^wss:\/\//, 'https://');
        var started = Date.now();
        var mod = base.indexOf('https://') === 0 ? https : http;

        function finish(extra) {
          results.push({
            url: String(wsUrl),
            httpBase: base,
            reachable: !!extra.reachable,
            statusCode: extra.statusCode || null,
            latencyMs: Date.now() - started,
            error: extra.error || ''
          });
          if (--pending === 0) done();
        }

        var req = mod.get(base + '/api/system/version', { timeout: 3000 }, function(resp) {
          try { resp.resume(); } catch (e) {}
          finish({ reachable: resp.statusCode === 200, statusCode: resp.statusCode });
        });
        req.on('error', function(e) {
          finish({ reachable: false, error: (e && e.code) || (e && e.message) || 'unknown' });
        });
        req.on('timeout', function() {
          try { req.destroy(); } catch (e) {}
          finish({ reachable: false, error: 'TIMEOUT' });
        });
      });
    });
  });
});

module.exports = router;
