// 共享层：Manifest Schema 定义 + 验证器
// 参考 Ditto packages/core/src/types.ts:25-69，适配 ClassIntra 的 JS + Chrome 80 约束
//
// 设计要点：
// 1. type/version 字段为新增，缺省时 type='app'、version='0.0.0'，向后兼容
// 2. validateManifest 返回 { valid, errors, warnings }，不抛异常
// 3. 验证策略：errors 阻断性错误（缺 name/label），warnings 非阻断（缺 icon/color 等）
// 4. 前后端共用此契约：前端 import（ES module），后端在 server/src/core/manifest-schema.js 维护 CommonJS 版
//
// 第十轮新增（第三期「规范收敛」）：
//   - sdk           声明所需的 SDK 主版本（如 "1"）。不满足时应用进入错误态而非静默失败。
//   - capabilities  能力披露清单（非拦截，仅用于安装前告知用户）。
//   - layout        布局偏好（fullscreen / sheet / window），供 AppShell 决定挂载形态。
//
// ⚠️ 注意（重要，易踩坑）：
//   market-apps/ 下走的是 server/src/core/market-service.js 扫描 +
//   client/src/core/market-registry.js 的 _validateMarketManifest()（独立实现），
//   不经过本文件。给市场 manifest 加新字段必须同步改 _validateMarketManifest()，
//   否则字段会被静默丢弃。

// ⚠️ 注意（重要，易踩坑）：
//   market-apps/ 下的包在服务端安装/扫描链路还要过 server/src/core/market-service.js
//   的 _validateMarketManifest()（市场专属约束：路由前缀、入口文件、SDK 版本等）。
//   该函数只做约束校验、不裁剪字段；通用字段的类型与缺省归一化仍由本文件 +
//   server/src/core/manifest-schema.js 的 validateManifest() 负责（两份必须同步）。

// ========== 字段定义 ==========
var FIELD_DEFS = {
  name: { type: 'string', required: true, description: '应用唯一标识（kebab-case）' },
  label: { type: 'string', required: true, description: '显示名称' },
  icon: { type: 'string', required: false, description: '图标路径' },
  color: { type: 'string', required: false, description: '主题色（hex）' },
  category: { type: 'string', required: false, default: 'desktop', enum: ['desktop', 'system', 'hidden'], description: '应用分类' },
  order: { type: 'number', required: false, default: 99, description: '排序权重（越小越靠前）' },
  defaultEnabled: { type: 'boolean', required: false, default: true, description: '默认是否启用' },
  canDisable: { type: 'boolean', required: false, default: true, description: '是否允许用户禁用' },
  type: { type: 'string', required: false, default: 'app', enum: ['app', 'system', 'widget', 'plugin'], description: '应用类型（app=应用，plugin=插件，system=系统，widget=小组件）' },
  version: { type: 'string', required: false, default: '0.0.0', description: '语义化版本号' },
  frontend: {
    type: 'object', required: false, description: '前端配置' },
  backend: { type: 'object', required: false, description: '后端配置' },
  extraBackends: { type: 'array', required: false, description: '额外后端路由（阶段 0 引入）' },
  integration: { type: 'object', required: false, description: '插件联动配置（type=plugin 时使用）：contract/frontendBridge/clientEntry/channels' },
  sdk: { type: 'string', required: false, default: '1', description: '所需 SDK 主版本（缺省视为 "1"，向后兼容旧应用）' },
  minHostVersion: { type: 'string', required: false, description: '最低宿主版本（semver，如 "1.7.0"）：宿主低于此版本时拒绝安装/预览/挂载；格式校验在此，与宿主版本比较在安装与预览链路' },
  capabilities: { type: 'array', required: false, default: [], description: '能力披露清单（仅展示，不拦截）' },
  layout: { type: 'object', required: false, description: '布局偏好：mode(fullscreen/sheet/window) / navbar(provided/custom/none) / resizable / minWidth / minHeight' },
  visibleRoles: { type: 'array', required: false, default: [], description: '可见角色白名单（空数组=所有角色可见）：classAdmin / admin / officer / student' },
  eduVisible: { type: 'boolean', required: false, default: false, description: '是否可在 ClassIntra Atrium 合规版（EDITION=edu）的市场目录显示与安装。选入制：缺省 false=未过审，合规版不显示不可装；仅影响合规版，主版行为不变' },
  eduNote: { type: 'string', required: false, description: '合规说明（≤100 字）：一句话说明为什么适合校园，主仓审核参考 + 合规版老师端「合规」列展示' },
  config: { type: 'array', required: false, default: [], description: '配置项声明 [{key,label,type,required,default,description}]：安装时引导管理员填写，值存数据库 app_config 表（读取回退：DB → process.env → default）' }
,
  shareTarget: { type: 'object', required: false, description: '接收分享声明 { title, accept: ["text","url"] }：让本应用出现在宿主的分享面板里' }
};

// 配置项类型枚举（type 字段；secret 在管理端回显时打码）
var CONFIG_TYPES = ['string', 'number', 'boolean', 'secret'];

// 合法角色枚举（与认证系统的 role 字段对齐）
// classAdmin = 班管（user_id 末尾 00，is_class_admin），区别于 officer（班干）
// teacher = 合规版老师身份（users.role 新枚举值，迁移 v52；Desktop 令牌映射 = teacher 或班管）
var KNOWN_ROLES = ['classAdmin', 'admin', 'officer', 'student', 'teacher'];

// 当前 SDK 主版本。第三方 `sdk` 字段与此比较主版本号：
//   相等  -> 正常
//   小于  -> 正常（向后兼容旧应用）
//   大于  -> 应用需要的 SDK 比系统新，进入错误态（而非静默失败）
var CURRENT_SDK_VERSION = '1';

// ========== 能力清单（披露用，非拦截） ==========
// ClassIntra 采「开放模型，不设沙箱，信任开发者」（用户已决策），
// 因此 capabilities 不用于权限拦截，只用于：
//   1. 安装前向用户展示「这个应用会用到什么」
//   2. 市场审核的参考依据
// 命名与 SDK 命名空间对齐（context.data / context.system / ...）。
var KNOWN_CAPABILITIES = [
  // 数据
  'data.storage', 'data.realtime', 'data.http',
  // data.store：服务端 KV / 文件（跟账号走，换设备可取回）
  'data.store',
  // 系统
  'system.notification', 'system.clipboard', 'system.clipboard.read', 'system.share', 'system.shareTarget', 'system.navigate',
  // 系统级操作：桌面角标 / 打开其他应用 / 被全局搜索收录
  'system.badge', 'system.openApp', 'system.search',
  // 界面
  'ui.toast', 'ui.modal', 'ui.sheet',
  // ui.overlay：声明 frontend.overlay 后可在任意页面挂载全局悬浮层（宿主 z-index 9400）
  'ui.overlay',
  // 应用自身
  'app.config', 'app.storage',
  // economy.wallet：读写当前用户的学元账户（平台统一虚拟货币，不与现实货币兑换）
  'economy.wallet',
  // 设备
  'device.info', 'device.filePicker', 'device.camera', 'device.microphone',
  'device.vibrate', 'device.network', 'device.screen'
];

// ========== 布局模式 ==========
var LAYOUT_MODES = ['fullscreen', 'sheet', 'window'];

// ========== 应用导航栏模式 ==========
//   provided —— 宿主提供统一导航栏（缺省；可用 context.ui.hostNavbar 注入标题/状态/动作）
//   custom   —— 应用自绘导航栏，宿主隐藏自己的（hostNavbar 注入无效，应用自行提供返回）
//   none     —— 完全不显示导航栏（全屏沉浸），应用自行提供返回/退出入口
// 历史别名 'default' 与 'provided' 等价（devkit 早期类型曾这样声明）。
var NAVBAR_MODES = ['provided', 'custom', 'none'];

// 简易 semver 校验：x.y.z（允许前导 v）
var SEMVER_RE = /^v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?(?:\+[a-zA-Z0-9.]+)?$/;
// 主版本号：纯数字（用于 sdk 字段）
var MAJOR_RE = /^\d+$/;

// 比较两个 x.y.z 版本号。返回 1 / 0 / -1
function compareVersions(a, b) {
  var pa = String(a).replace(/^v/, '').split('.').map(Number);
  var pb = String(b).replace(/^v/, '').split('.').map(Number);
  var len = Math.max(pa.length, pb.length);
  for (var i = 0; i < len; i++) {
    var va = pa[i] || 0;
    var vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

// ========== 验证器 ==========
// m: manifest 对象
// 返回 { valid: boolean, errors: string[], warnings: string[], manifest: normalizedManifest }
function validateManifest(m) {
  var errors = [];
  var warnings = [];

  if (!m || typeof m !== 'object') {
    return { valid: false, errors: ['manifest 必须是对象'], warnings: warnings, manifest: null };
  }

  // 必填字段
  if (!m.name || typeof m.name !== 'string') {
    errors.push('name 字段缺失或非字符串');
  } else if (!/^[a-z][a-z0-9-]*$/.test(m.name)) {
    warnings.push('name 建议使用 kebab-case（小写字母+数字+连字符）: ' + m.name);
  }

  if (!m.label || typeof m.label !== 'string') {
    errors.push('label 字段缺失或非字符串');
  }

  // type 字段（缺省 'app'）
  var type = m.type || 'app';
  if (['app', 'system', 'widget', 'plugin'].indexOf(type) === -1) {
    warnings.push('type 字段值 "' + type + '" 不在枚举中，已降级为 "app"');
    type = 'app';
  }

  // version 字段（缺省 '0.0.0'）
  var version = m.version || '0.0.0';
  if (!SEMVER_RE.test(version)) {
    warnings.push('version "' + version + '" 不符合 semver 规范，建议格式 x.y.z');
  }

  // category 字段
  var category = m.category || 'desktop';
  if (['desktop', 'system', 'hidden'].indexOf(category) === -1) {
    warnings.push('category 字段值 "' + category + '" 不在枚举中，已降级为 "desktop"');
    category = 'desktop';
  }

  // ---- sdk 字段：版本兼容性检查（阻断性） ----
  var sdk = m.sdk || CURRENT_SDK_VERSION;
  if (typeof sdk !== 'string' || !MAJOR_RE.test(String(sdk))) {
    warnings.push('sdk 字段应为纯数字主版本字符串（如 "1"），已按缺省 "' + CURRENT_SDK_VERSION + '" 处理');
    sdk = CURRENT_SDK_VERSION;
  }
  var sdkNum = parseInt(sdk, 10);
  var curNum = parseInt(CURRENT_SDK_VERSION, 10);
  if (sdkNum > curNum) {
    errors.push(
      '此应用要求 SDK v' + sdk + '，当前系统为 v' + CURRENT_SDK_VERSION +
      '——请升级 ClassIntra 后再安装'
    );
  }

  // ---- minHostVersion：最低宿主版本（格式校验；大小比较在安装/预览链路，需要宿主版本号） ----
  if (m.minHostVersion !== undefined) {
    if (typeof m.minHostVersion !== 'string' || !SEMVER_RE.test(m.minHostVersion)) {
      errors.push('minHostVersion 应为 semver 字符串（如 "1.7.0"）');
    }
  }

  // ---- capabilities 字段：披露用，非拦截 ----
  var capabilities = [];
  if (m.capabilities !== undefined) {
    if (!Array.isArray(m.capabilities)) {
      warnings.push('capabilities 应为数组类型，已忽略');
    } else {
      for (var c = 0; c < m.capabilities.length; c++) {
        var cap = m.capabilities[c];
        if (typeof cap !== 'string') {
          warnings.push('capabilities[' + c + '] 应为字符串，已忽略');
          continue;
        }
        capabilities.push(cap);
        if (KNOWN_CAPABILITIES.indexOf(cap) === -1) {
          // 未知能力不阻断（开放模型），但提示，便于发现拼写错误或新能力待登记
          warnings.push('capabilities 中的 "' + cap + '" 不是已知能力名，请检查拼写或登记到 KNOWN_CAPABILITIES');
        }
      }
    }
  }

  // ---- layout 字段：布局偏好 ----
  var layout = null;
  var layoutWasInvalid = false;
  if (m.layout !== undefined) {
    if (!m.layout || typeof m.layout !== 'object' || Array.isArray(m.layout)) {
      warnings.push('layout 应为对象类型，已忽略');
      layoutWasInvalid = true;
    } else {
      var mode = m.layout.mode || 'fullscreen';
      if (LAYOUT_MODES.indexOf(mode) === -1) {
        warnings.push('layout.mode "' + mode + '" 不在枚举中，已降级为 "fullscreen"');
        mode = 'fullscreen';
      }
      layout = Object.assign({}, m.layout, { mode: mode });
      // navbar：三选一；'default' 是历史别名，归一化为 'provided'
      if (layout.navbar === 'default') layout.navbar = 'provided';
      if (layout.navbar !== undefined && NAVBAR_MODES.indexOf(layout.navbar) === -1) {
        warnings.push('layout.navbar "' + layout.navbar + '" 不在枚举中（' + NAVBAR_MODES.join(' / ') + '），已回退为 "provided"');
        delete layout.navbar;
      }
      if (layout.resizable !== undefined && typeof layout.resizable !== 'boolean') {
        warnings.push('layout.resizable 应为布尔类型，已忽略');
        delete layout.resizable;
      }
      ['minWidth', 'minHeight'].forEach(function (k) {
        if (layout[k] !== undefined && typeof layout[k] !== 'number') {
          warnings.push('layout.' + k + ' 应为数字类型，已忽略');
          delete layout[k];
        }
      });
    }
  }

  // ---- visibleRoles 字段：可见角色白名单 ----
  // 此前 3 个官方 manifest（admin / bot-admin / market）已在用，但未登记进 schema，
  // 导致该字段无法被校验、也不会出现在第三方文档中。此处补齐。
  var visibleRoles = [];
  if (m.visibleRoles !== undefined) {
    if (!Array.isArray(m.visibleRoles)) {
      warnings.push('visibleRoles 应为数组类型，已忽略');
    } else {
      for (var vr = 0; vr < m.visibleRoles.length; vr++) {
        var role = m.visibleRoles[vr];
        if (typeof role !== 'string') {
          warnings.push('visibleRoles[' + vr + '] 应为字符串，已忽略');
          continue;
        }
        visibleRoles.push(role);
        if (KNOWN_ROLES.indexOf(role) === -1) {
          warnings.push('visibleRoles 中的 "' + role + '" 不是已知角色（' + KNOWN_ROLES.join(' / ') + '）');
        }
      }
    }
  }

  // ---- eduVisible/eduNote：合规版（Atrium）市场准入（选入制，缺省 false）----
  if (m.eduVisible !== undefined && typeof m.eduVisible !== 'boolean') {
    warnings.push('eduVisible 应为布尔类型，已按 false 处理');
  }
  if (m.eduNote !== undefined && typeof m.eduNote !== 'string') {
    warnings.push('eduNote 应为字符串类型，已忽略');
  }

  // 可选字段类型检查
  if (m.order !== undefined && typeof m.order !== 'number') {
    warnings.push('order 应为数字类型，已忽略');
  }
  if (m.defaultEnabled !== undefined && typeof m.defaultEnabled !== 'boolean') {
    warnings.push('defaultEnabled 应为布尔类型，已忽略');
  }
  if (m.canDisable !== undefined && typeof m.canDisable !== 'boolean') {
    warnings.push('canDisable 应为布尔类型，已忽略');
  }

  // frontend 结构检查
  if (m.frontend && typeof m.frontend === 'object') {
    if (!m.frontend.route || typeof m.frontend.route !== 'string') {
      warnings.push('frontend.route 缺失或非字符串');
    }
    if (m.frontend.entry) {
      if (typeof m.frontend.entry !== 'string') {
        warnings.push('frontend.entry 应为字符串');
      }
    } else if (!m.frontend.component || typeof m.frontend.component !== 'string') {
      warnings.push('frontend.component 缺失或非字符串');
    }
    if (m.frontend.style && typeof m.frontend.style !== 'string') {
      warnings.push('frontend.style 应为字符串');
    }
  }

  // backend 结构检查
  if (m.backend && typeof m.backend === 'object') {
    if (!m.backend.mountPath || typeof m.backend.mountPath !== 'string') {
      warnings.push('backend.mountPath 缺失或非字符串');
    }
    if (!m.backend.entry || typeof m.backend.entry !== 'string') {
      warnings.push('backend.entry 缺失或非字符串');
    }
  }

  // extraBackends 结构检查
  if (m.extraBackends !== undefined) {
    if (!Array.isArray(m.extraBackends)) {
      warnings.push('extraBackends 应为数组类型，已忽略');
    } else {
      for (var i = 0; i < m.extraBackends.length; i++) {
        var eb = m.extraBackends[i];
        if (!eb || !eb.mountPath || !eb.entry) {
          warnings.push('extraBackends[' + i + '] 缺少 mountPath 或 entry');
        }
      }
    }
  }

  // ---- config 字段：配置项声明 ----
  // 声明了 config 但格式非法时阻断（errors）——静默丢弃会让管理员错过必要配置。
  var config = [];
  if (m.config !== undefined) {
    if (!Array.isArray(m.config)) {
      errors.push('config 应为数组类型');
    } else {
      for (var cf = 0; cf < m.config.length; cf++) {
        var cItem = m.config[cf];
        if (!cItem || typeof cItem !== 'object' || Array.isArray(cItem)) {
          errors.push('config[' + cf + '] 应为对象');
          continue;
        }
        if (!cItem.key || typeof cItem.key !== 'string') {
          errors.push('config[' + cf + '].key 缺失或非字符串');
          continue;
        }
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(cItem.key)) {
          errors.push('config[' + cf + '].key "' + cItem.key + '" 应为环境变量风格（字母/数字/下划线，不以数字开头）');
          continue;
        }
        if (!cItem.label || typeof cItem.label !== 'string') {
          errors.push('config[' + cf + '].label 缺失（用于管理端配置表单的显示名）');
          continue;
        }
        var cType = cItem.type || 'string';
        if (CONFIG_TYPES.indexOf(cType) === -1) {
          errors.push('config[' + cf + '].type "' + cType + '" 不在枚举中（string / number / boolean / secret）');
          continue;
        }
        var cNorm = { key: cItem.key, label: cItem.label, type: cType, required: cItem.required === true };
        if (cItem.default !== undefined) cNorm.default = cItem.default;
        if (cItem.description) cNorm.description = String(cItem.description);
        config.push(cNorm);
      }
      // key 重复检测（重复项会让配置覆盖关系变得不可预期）
      var seenKeys = {};
      for (var ck = 0; ck < config.length; ck++) {
        if (seenKeys[config[ck].key]) errors.push('config 中存在重复 key: ' + config[ck].key);
        seenKeys[config[ck].key] = true;
      }
    }
  }

  // 归一化后的 manifest（补充缺省值，不修改原对象）
  var normalized = Object.assign({}, m, {
    type: type,
    version: version,
    category: category,
    order: typeof m.order === 'number' ? m.order : 99,
    defaultEnabled: typeof m.defaultEnabled === 'boolean' ? m.defaultEnabled : true,
    canDisable: typeof m.canDisable === 'boolean' ? m.canDisable : true,
    sdk: sdk,
    capabilities: capabilities,
    visibleRoles: visibleRoles,
    config: config,
    // 合规版（Atrium）市场准入标记：显式归一化，缺省 false（选入制，manifest 未声明 = 未过审）
    eduVisible: m.eduVisible === true
  });
  if (typeof m.eduNote === 'string' && m.eduNote) {
    normalized.eduNote = m.eduNote;
  }
  if (layout) {
    normalized.layout = layout;
  } else if (layoutWasInvalid) {
    // layout 声明了但格式非法：显式删除，避免把原始非法值透传出去
    delete normalized.layout;
  }

  return {
    valid: errors.length === 0,
    errors: errors,
    warnings: warnings,
    manifest: normalized
  };
}

export {
  FIELD_DEFS, SEMVER_RE, MAJOR_RE, CURRENT_SDK_VERSION,
  KNOWN_CAPABILITIES, KNOWN_ROLES, LAYOUT_MODES, NAVBAR_MODES, CONFIG_TYPES, compareVersions, validateManifest
};
