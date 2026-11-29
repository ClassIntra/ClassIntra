// 实验性功能开关（客户端视图）
// ============================================================
// 权威数据源在服务端 system_settings 表，由管理员在
// 「管控中心 → 应用管控 → 实验性功能」配置。下发有两条路径：
//   1. 服务端在 SPA HTML 里注入 window.__CI_EXPERIMENTAL__ —— 每次整页加载生效，
//      包括未登录的登录页；内联脚本早于 ES module 求值，消费点读到即为最新值。
//   2. 管理员改动后 WS 广播 experimental_features_changed，在线客户端即时同步。
// 两条路径统一落到 _serverState；普通用户没有自选入口。默认全部关闭。
//
// 编码约定：var / function / 单引号（Chrome 80 基线）。

var FEATURES = [
  { id: 'appOpen', name: '应用打开动画', description: '从桌面图标展开进入应用的容器变换动画（低端设备可能掉帧）' },
  { id: 'appClose', name: '应用关闭动画', description: '返回桌面时收缩回图标位置的动画' },
  { id: 'appSwitch', name: '应用切换动画', description: '应用之间前进/后退的侧滑过渡' },
  { id: 'packetSkin', name: '红包皮肤', description: '自定义红包封面（聊天与钱包装扮页）' },
  { id: 'profileSkin', name: '个人资料皮肤', description: '自定义个人主页配色与形状' }
];

var _localOverride = {}; // 仅测试/部署方脚本用，普通用户 UI 不调用
var _subs = [];

function _normalize(features) {
  var out = {};
  for (var i = 0; i < FEATURES.length; i++) {
    var id = FEATURES[i].id;
    out[id] = !!(features && typeof features === 'object' && features[id] === true);
  }
  return out;
}

// 读取服务端在 HTML 中注入的初始值（见 server/src/app.js）
function _readInjected() {
  try {
    if (typeof window !== 'undefined' && window.__CI_EXPERIMENTAL__ &&
        typeof window.__CI_EXPERIMENTAL__ === 'object') return _normalize(window.__CI_EXPERIMENTAL__);
  } catch (e) {}
  return _normalize(null);
}

var _serverState = _readInjected();

function _notify() {
  var snapshot = _subs.slice();
  for (var i = 0; i < snapshot.length; i++) {
    try { snapshot[i](list()); } catch (e) { /* 订阅者异常不影响其它订阅者 */ }
  }
}

function isEnabled(id) {
  if (Object.prototype.hasOwnProperty.call(_localOverride, id)) return !!_localOverride[id];
  return !!_serverState[id];
}

function isKnown(id) {
  for (var i = 0; i < FEATURES.length; i++) {
    if (FEATURES[i].id === id) return true;
  }
  return false;
}

// 管理员改动后的实时同步（WS），也用于已登录页面从管控接口兜底刷新
function hydrateFromServer(features) {
  _serverState = _normalize(features);
  _notify();
}

// 本地覆盖：仅供测试与部署方脚本使用
function setEnabled(id, on) {
  if (!isKnown(id)) return false;
  _localOverride[id] = !!on;
  _notify();
  return true;
}

function list() {
  return FEATURES.map(function(f) {
    return { id: f.id, name: f.name, description: f.description, enabled: isEnabled(f.id) };
  });
}

function subscribe(fn) {
  if (typeof fn !== 'function') return function() {};
  _subs.push(fn);
  return function() {
    var idx = _subs.indexOf(fn);
    if (idx !== -1) _subs.splice(idx, 1);
  };
}

function reload() {
  _notify();
}

export {
  isEnabled,
  isKnown,
  hydrateFromServer,
  setEnabled,
  list,
  subscribe,
  reload
};

export default {
  isEnabled: isEnabled,
  isKnown: isKnown,
  hydrateFromServer: hydrateFromServer,
  setEnabled: setEnabled,
  list: list,
  subscribe: subscribe,
  reload: reload
};
