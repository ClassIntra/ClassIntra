// 市场路由：第三方应用市场的 REST API
// GET  /api/market/sources            获取可用市场源（需登录）
// GET  /api/market/installed          获取已安装的第三方应用（需登录）
// GET  /api/market/catalog            获取市场目录（需登录，服务端代理拉取）
// POST /api/market/install            安装应用（仅管理员/班管）
// POST /api/market/update             更新应用（仅管理员/班管）
// POST /api/market/uninstall          卸载应用（仅管理员/班管）
// POST /api/market/plugin-toggle      启用/暂停插件（仅管理员/班管）
// *    /api/market/dev-preview        开发预览挂载/列表/注销（仅管理员 + CLASSINTRA_DEV_PREVIEW=1）

var express = require('express');
var router = express.Router();
var auth = require('../middleware/auth');
// 鉴权分层：
//   /installed  —— 登录即可：客户端要靠它注册路由、渲染桌面图标，不能限班管
//   /catalog、/sources、/plugins-installed、/themes-installed —— 仅班管：
//     应用市场本身只对班管可见（manifest.visibleRoles=["classAdmin"]），
//     商品目录与自建源地址属市场内部信息，学生没有必要也不应该拉到。
var marketService = require('../core/market-service');
var edition = require('../core/edition');

// 市场管理面鉴权：standard 保持 requireAdmin（班干放行，历史行为不变）；
// edu 收紧到 requireTeacher（老师层，班干走 requirePermission 细粒度）——spec §6.2
function requireMarketAdmin(req, res, next) {
  if (edition.isEdu()) return auth.requireTeacher(req, res, next);
  return auth.requireAdmin(req, res, next);
}
var integrationEvents = require('../integrations/emit');

function broadcastMarketChange(action, appName, result) {
  try {
    var chatServer = require('../ws/chat-server');
    chatServer.broadcast({
      type: 'market_app_changed',
      action: action,
      appName: appName,
      version: result && result.version ? result.version : ''
    });
  } catch (e) {
    console.error('[market] 广播应用变更失败:', e.message);
  }
}

// 可用市场源列表
router.get('/sources', auth.requireAuth, requireMarketAdmin, function(req, res) {
  res.json({ code: 200, data: { sources: marketService.getSources() } });
});

// 添加自定义市场源（管理员）
// 场景：第三方开发者自建一个 market 仓，班级想直接接入，而不必等官方合仓。
router.post('/sources', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var body = req.body || {};
  try {
    var source = marketService.addSource({
      id: body.id,
      label: body.label,
      base: body.base
    }, req.user && req.user.user_id);
    console.log('[market] 已添加自定义源:', source.id, source.base);
    res.json({ code: 200, message: '市场源已添加', data: { source: source } });
  } catch (e) {
    res.status(400).json({ code: 400, message: e.message || '添加市场源失败' });
  }
});

// 删除自定义市场源（管理员；内置源与环境变量源不可删）
router.delete('/sources/:id', auth.requireAuth, requireMarketAdmin, function(req, res) {
  try {
    var result = marketService.removeSource(req.params.id);
    console.log('[market] 已删除自定义源:', result.id);
    res.json({ code: 200, message: '市场源已删除', data: result });
  } catch (e) {
    res.status(400).json({ code: 400, message: e.message || '删除市场源失败' });
  }
});

// 已安装的第三方应用
router.get('/installed', auth.requireAuth, function(req, res) {
  try {
    var apps = marketService.listInstalled();
    var isAdmin = req.user && (
      req.user.is_admin === 1 ||
      req.user.is_admin === true ||
      req.user.is_class_admin ||
      req.user.role === 'officer'
    );
    if (!isAdmin) {
      apps = apps.filter(function(app) { return app.enabled; });
      // Atrium 合规版（EDITION=edu）：对学生再过滤一层未过审应用（老师可见以便管理，
      // 客户端桌面合并处另有兜底，见 docs/atrium-edition-spec.md §5 F2/F4）
      if (edition.isEdu()) {
        apps = apps.filter(function(app) { return app.eduVisible === true; });
      }
    }
    res.json({ code: 200, data: { apps: apps } });
  } catch (e) {
    res.status(500).json({ code: 500, message: '获取已安装应用失败' });
  }
});

// 市场目录（支持 ?source=gitee|github|local，默认 gitee）
router.get('/catalog', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var sourceId = req.query.source || 'gitee';
  marketService.getCatalogWithFallback(sourceId).then(function(result) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    // Atrium 合规版（EDITION=edu）：目录只下发过审应用（eduVisible 选入制）。
    // getCatalog 有缓存，必须浅拷贝过滤，不得改动缓存对象本体（spec §5 F1）。
    var catalog = result.catalog;
    var eduFiltered = false;
    if (edition.isEdu()) {
      catalog = Object.assign({}, catalog, {
        apps: (catalog.apps || []).filter(function(a) { return a && a.eduVisible === true; })
      });
      eduFiltered = true;
    }
    res.json({ code: 200, data: {
      source: result.source.id,
      eduFiltered: eduFiltered,
      // 目录验签状态：true=已验签 / 'unsigned'=未启用验签 / 'local'=本地源免验
      verified: result.catalog._verified === undefined ? 'unsigned' : result.catalog._verified,
      catalog: catalog
    } });
  }).catch(function(e) {
    res.status(502).json({ code: 502, message: e.message || '获取市场目录失败' });
  });
});

// 市场目录静态资源代理（应用图标等）。
// <img> 标签无法携带 Authorization 头，且接入设备未必能直连市场源，
// 故与 /market-static 同等公开级别：路径校验 + 扩展名白名单 + 15MB 上限（在 market-service 内）。
router.get('/asset', function(req, res) {
  marketService.fetchAsset(String(req.query.source || 'gitee'), String(req.query.path || '')).then(function(result) {
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'no-cache'); // 不做强缓存，靠 ETag 协商
    // SVG 直接在浏览器打开时其中的 <script> 会执行，CSP 禁止一切内联资源（XSS 缓解）
    if (String(result.contentType).indexOf('svg') > -1) {
      res.setHeader('Content-Security-Policy', "default-src 'none'");
    }
    res.send(result.buffer);
  }).catch(function(e) {
    res.status(404).json({ code: 404, message: e.message || '资源不存在' });
  });
});

// 安装应用
router.post('/install', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  var source = (req.body && req.body.source) || 'gitee';
  if (!name) return res.status(400).json({ code: 400, message: '缺少应用名' });
  marketService.installApp(name, source).then(function(result) {
    broadcastMarketChange('installed', name, result);
    integrationEvents.emit('market.app_installed', { name: name, version: result && result.version, source: source, operator: req.user && req.user.user_id });
    res.json({ code: 200, data: result, message: '安装成功' });
  }).catch(function(e) {
    console.error('[market] 安装失败:', name, e.message);
    // errorCode：机器可读的业务错误码（如 EDU_APP_NOT_APPROVED），客户端据此做专门提示
    res.status(400).json({ code: 400, message: e.message || '安装失败', errorCode: e.code || undefined });
  });
});

// 更新应用
router.post('/update', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  var source = (req.body && req.body.source) || 'gitee';
  if (!name) return res.status(400).json({ code: 400, message: '缺少应用名' });
  marketService.updateApp(name, source).then(function(result) {
    broadcastMarketChange('updated', name, result);
    integrationEvents.emit('market.app_updated', { name: name, version: result && result.version, source: source, operator: req.user && req.user.user_id });
    res.json({ code: 200, data: result, message: '更新成功' });
  }).catch(function(e) {
    console.error('[market] 更新失败:', name, e.message);
    res.status(400).json({ code: 400, message: e.message || '更新失败' });
  });
});

// 卸载应用
router.post('/uninstall', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  if (!name) return res.status(400).json({ code: 400, message: '缺少应用名' });
  marketService.uninstallApp(name).then(function(result) {
    broadcastMarketChange('uninstalled', name, result);
    integrationEvents.emit('market.app_uninstalled', { name: name, operator: req.user && req.user.user_id });
    res.json({ code: 200, data: result, message: '卸载成功' });
  }).catch(function(e) {
    console.error('[market] 卸载失败:', name, e.message);
    res.status(400).json({ code: 400, message: e.message || '卸载失败' });
  });
});

// ========== 插件市场 ==========

// 已安装插件列表
router.get('/plugins-installed', auth.requireAuth, requireMarketAdmin, function(req, res) {
  res.json({ code: 200, data: marketService.listInstalledPlugins() });
});

// 安装插件（管理员）
router.post('/install-plugin', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  var source = (req.body && req.body.source) || 'gitee';
  if (!name) return res.status(400).json({ code: 400, message: '缺少插件名' });
  marketService.installPlugin(name, source).then(function(result) {
    broadcastMarketChange('plugin-installed', name, result);
    integrationEvents.emit('market.plugin_installed', { name: name, version: result && result.version, source: source });
    res.json({ code: 200, data: result, message: '插件安装成功' });
  }).catch(function(e) {
    console.error('[market] 插件安装失败:', name, e.message);
    res.status(400).json({ code: 400, message: e.message || '插件安装失败' });
  });
});

// 卸载插件（管理员）
router.post('/uninstall-plugin', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  if (!name) return res.status(400).json({ code: 400, message: '缺少插件名' });
  marketService.uninstallPlugin(name).then(function(result) {
    broadcastMarketChange('plugin-uninstalled', name, result);
    integrationEvents.emit('market.plugin_uninstalled', { name: name });
    res.json({ code: 200, data: result, message: '插件卸载成功' });
  }).catch(function(e) {
    console.error('[market] 插件卸载失败:', name, e.message);
    res.status(400).json({ code: 400, message: e.message || '插件卸载失败' });
  });
});

// 启用/暂停插件（管理员）：暂停后插件后端接口即时下线（请求期闸门），无需重启
router.post('/plugin-toggle', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  if (!name) return res.status(400).json({ code: 400, message: '缺少插件名' });
  var enabled = !!(req.body && req.body.enabled);
  marketService.setPluginEnabled(name, enabled, req.user && req.user.user_id).then(function(result) {
    broadcastMarketChange(enabled ? 'plugin-enabled' : 'plugin-paused', name, result);
    try {
      var scheduler = require('../core/app-scheduler');
      if (enabled) scheduler.syncApp(name);
      else scheduler.unregister(name);
    } catch (e) {}
    res.json({ code: 200, data: result, message: enabled ? '插件已启用' : '插件已暂停' });
  }).catch(function(e) {
    res.status(400).json({ code: 400, message: e.message || '操作失败' });
  });
});

// ========== 主题市场（纯数据 JSON 主题包，详见 https://classintra.github.io/development/package-spec） ==========

function broadcastThemeChange(action, themeId, result) {
  try {
    var chatServer = require('../ws/chat-server');
    chatServer.broadcast({
      type: 'market_theme_changed',
      action: action,
      themeId: themeId,
      version: result && result.version ? result.version : ''
    });
  } catch (e) {
    console.error('[market] 广播主题变更失败:', e.message);
  }
}

// 已安装主题列表（需登录：所有用户都要能取到，用于主题选择 UI）
router.get('/themes-installed', auth.requireAuth, requireMarketAdmin, function(req, res) {
  res.json({ code: 200, data: { themes: marketService.listInstalledThemes() } });
});

// 安装主题（管理员/班管）
router.post('/install-theme', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  var source = (req.body && req.body.source) || 'gitee';
  if (!name) return res.status(400).json({ code: 400, message: '缺少主题 id' });
  marketService.installTheme(name, source).then(function(result) {
    broadcastThemeChange('installed', name, result);
    integrationEvents.emit('market.theme_installed', { id: name, version: result && result.version, source: source });
    res.json({ code: 200, data: result, message: '主题安装成功' });
  }).catch(function(e) {
    console.error('[market] 主题安装失败:', name, e.message);
    res.status(400).json({ code: 400, message: e.message || '主题安装失败' });
  });
});

// 卸载主题（管理员/班管）
router.post('/uninstall-theme', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = req.body && req.body.name;
  if (!name) return res.status(400).json({ code: 400, message: '缺少主题 id' });
  marketService.uninstallTheme(name).then(function(result) {
    broadcastThemeChange('uninstalled', name, result);
    integrationEvents.emit('market.theme_uninstalled', { id: name });
    res.json({ code: 200, data: result, message: '主题已卸载' });
  }).catch(function(e) {
    console.error('[market] 主题卸载失败:', name, e.message);
    res.status(400).json({ code: 400, message: e.message || '主题卸载失败' });
  });
});

// ========== 应用/插件配置（manifest.config 声明 → 安装时引导填写，值存数据库 app_config 表） ==========

// 读取配置状态（管理员）：schema + 已存值（secret 不回显明文，只回 configured 布尔）+ required 缺失项
router.get('/app-config', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = String(req.query.name || '');
  if (!name) return res.status(400).json({ code: 400, message: '缺少应用名' });
  var manifest = marketService.getConfigurableManifest(name);
  if (!manifest) return res.status(404).json({ code: 404, message: '应用或插件未安装: ' + name });
  try {
    var appConfig = require('../utils/app-config');
    var status = appConfig.getConfigStatus(name, Array.isArray(manifest.config) ? manifest.config : []);
    res.json({ code: 200, data: {
      name: name,
      label: manifest.label || name,
      schema: status.schema,
      values: status.values,
      configured: status.configured,
      missingRequired: status.missingRequired
    }});
  } catch (e) {
    console.error('[market] 读取配置失败:', name, e.message);
    res.status(500).json({ code: 500, message: e.message || '读取配置失败' });
  }
});

// 保存配置（管理员）：secret 传空字符串表示保持原值不变；保存后即时生效（无需重启）
router.post('/app-config', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var body = req.body || {};
  var name = String(body.name || '');
  var values = body.values;
  if (!name) return res.status(400).json({ code: 400, message: '缺少应用名' });
  if (!values || typeof values !== 'object' || Array.isArray(values)) {
    return res.status(400).json({ code: 400, message: '缺少配置值' });
  }
  var manifest = marketService.getConfigurableManifest(name);
  if (!manifest) return res.status(404).json({ code: 404, message: '应用或插件未安装: ' + name });
  var schema = Array.isArray(manifest.config) ? manifest.config : [];
  var knownKeys = {};
  schema.forEach(function (item) { if (item && item.key) knownKeys[item.key] = item; });
  try {
    var appConfig = require('../utils/app-config');
    var patch = {};
    Object.keys(values).forEach(function (key) {
      if (!knownKeys[key]) return; // 只接受 schema 内声明的 key，拒绝写入任意键
      var item = knownKeys[key];
      if (values[key] === null || values[key] === undefined) return;
      var str = String(values[key]);
      if (item.type === 'secret' && str === '') return; // secret 留空 = 保持原值
      patch[key] = str;
    });
    appConfig.saveValues(name, patch);
    var status = appConfig.getConfigStatus(name, schema);
    res.json({ code: 200, data: {
      name: name,
      configured: status.configured,
      missingRequired: status.missingRequired
    }, message: '配置已保存，即时生效' });
  } catch (e) {
    console.error('[market] 保存配置失败:', name, e.message);
    res.status(400).json({ code: 400, message: e.message || '保存配置失败' });
  }
});

// ========== 定时任务（manifest.backend.jobs） ==========

// 已注册任务与最近一次执行结果（管理员/班管）
router.get('/app-jobs', auth.requireAuth, requireMarketAdmin, function(req, res) {
  try {
    var scheduler = require('../core/app-scheduler');
    res.json({ code: 200, data: { jobs: scheduler.getStatus() } });
  } catch (e) {
    res.status(500).json({ code: 500, message: e.message || '读取任务状态失败' });
  }
});

// ========== 应用级存储用量 / 彻底清理（管理员） ==========

// 查看某个应用（或全部）占用的服务端存储
router.get('/app-data-usage', auth.requireAuth, requireMarketAdmin, function(req, res) {
  try {
    var appData = require('../core/app-data');
    var name = String(req.query.name || '');
    if (name) return res.json({ code: 200, data: appData.usage(name) });
    var list = marketService.listInstalled().map(function(a) { return appData.usage(a.name); });
    res.json({ code: 200, data: { apps: list } });
  } catch (e) {
    res.status(500).json({ code: 500, message: e.message || '读取存储用量失败' });
  }
});

// 彻底清除某应用的全部服务端数据（KV + 文件）。
// 默认卸载不清数据；只有班管主动清或部署者设置环境变量时才删。
router.post('/app-data-purge', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = String((req.body && req.body.name) || '');
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return res.status(400).json({ code: 400, message: '应用名非法' });
  try {
    var removed = require('../core/app-data').purgeApp(name);
    console.log('[market] 已清除应用数据:', name, JSON.stringify(removed));
    res.json({ code: 200, message: '数据已清除', data: removed });
  } catch (e) {
    res.status(500).json({ code: 500, message: e.message || '清除失败' });
  }
});

// ========== 第三方可观测：使用心跳 / 错误上报 / 健康面板 ==========

// 应用打开心跳（登录用户）：记录「谁在什么时候用过哪个应用」
// 用途：管理端看活跃度；开发者排查「没人用」还是「坏了」。
router.post('/app-usage', auth.requireAuth, function(req, res) {
  var name = String((req.body && req.body.name) || '');
  if (!name) return res.status(400).json({ code: 400, message: '缺少应用名' });
  try {
    marketService.recordUsage(name, req.user && req.user.user_id);
    res.json({ code: 200, data: { ok: true } });
  } catch (e) {
    res.json({ code: 200, data: { ok: false } });
  }
});

// 前端错误上报（登录用户）：错误按应用归因，供管理端健康面板展示
// 限制：单条字段长度在 service 层截断；服务端每小时最多落 500 条。
router.post('/app-error', auth.requireAuth, function(req, res) {
  var body = req.body || {};
  var name = String(body.name || '');
  if (!name || !/^[a-z][a-z0-9-]*$/.test(name)) {
    return res.status(400).json({ code: 400, message: '应用名非法' });
  }
  marketService.recordAppError(name, {
    message: body.message,
    stack: body.stack,
    url: body.url,
    userId: req.user && req.user.user_id
  });
  res.json({ code: 200, data: { ok: true } });
});

// 应用健康面板（管理员/班管）：安装指标 + 使用活跃度 + 错误数 + 进程状态
router.get('/app-health', auth.requireAuth, requireMarketAdmin, function(req, res) {
  var name = String(req.query.name || '');
  try {
    if (name) {
      var one = marketService.getAppHealth(name);
      if (!one) return res.status(404).json({ code: 404, message: '应用未安装: ' + name });
      return res.json({ code: 200, data: { app: one } });
    }
    res.json({ code: 200, data: { apps: marketService.listAppHealth() } });
  } catch (e) {
    res.status(500).json({ code: 500, message: e.message || '读取健康数据失败' });
  }
});

// ========== 开发预览（免安装挂载作者本地目录） ==========
// 目标读者：第三方作者。在真实宿主里预览/调试本地包，跳过「打包 → 交市场 → 安装」链路。
// 闸门：CLASSINTRA_DEV_PREVIEW=1 显式开启（生产实例不要开启）+ 管理员。
// 与安装共用同一套校验器与热挂载管线，但不下载、不落盘、不写数据库，重启即清空。
function _devPreviewGate(res) {
  if (!marketService.devPreviewEnabled()) {
    res.status(403).json({ code: 403, message: '开发预览未开启：需在服务端设置 CLASSINTRA_DEV_PREVIEW=1（仅限开发实例，生产不要开启）' });
    return false;
  }
  return true;
}

// 挂载/刷新一个预览：body { dir: '<包目录绝对路径>' }。重复挂载同名包 = 刷新（后端改码热重载）
router.post('/dev-preview', auth.requireAuth, auth.requireAdmin, function(req, res) {
  if (!_devPreviewGate(res)) return;
  var dir = req.body && req.body.dir;
  if (!dir || typeof dir !== 'string') return res.status(400).json({ code: 400, message: '缺少包目录 dir（绝对路径）' });
  try {
    var app = marketService.mountPreviewApp(dir);
    broadcastMarketChange('preview-mounted', app.name, app);
    integrationEvents.emit('market.preview_mounted', { name: app.name, version: app.version, operator: req.user && req.user.user_id });
    res.json({ code: 200, data: { app: app }, message: '预览已挂载，刷新宿主即可看到' });
  } catch (e) {
    console.error('[market] 预览挂载失败:', e.message);
    res.status(400).json({ code: 400, message: e.message || '预览挂载失败' });
  }
});

// 当前预览列表（客户端仅班管会话拉取，用于把预览应用并入桌面/路由）
router.get('/dev-preview', auth.requireAuth, auth.requireAdmin, function(req, res) {
  // 开发预览未开启时给空列表而不是 403：客户端每次进聊天都会拉一次预览应用，
  // 403 会在控制台刷错误、也会让管理员误以为自己没权限。
  if (!marketService.devPreviewEnabled()) {
    return res.json({ code: 200, message: 'ok', data: { apps: [] } });
  }
  if (!_devPreviewGate(res)) return;
  res.json({ code: 200, data: { apps: marketService.listPreviews() } });
});

// 注销预览
router.delete('/dev-preview/:name', auth.requireAuth, auth.requireAdmin, function(req, res) {
  if (!_devPreviewGate(res)) return;
  try {
    var result = marketService.unmountPreviewApp(req.params.name);
    broadcastMarketChange('preview-unmounted', req.params.name, result);
    res.json({ code: 200, data: result, message: '预览已注销' });
  } catch (e) {
    res.status(400).json({ code: 400, message: e.message || '注销失败' });
  }
});

module.exports = router;
