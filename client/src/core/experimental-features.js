// 实验性功能开关（默认全部关闭）
// ============================================================
// 这些功能曾经默认可用，但会带来性能/一致性/兼容性风险：
//   · 应用动画：整页 transform 在 Chrome 80 WebView 上每帧重绘整屏，掉帧明显
//   · 红包 / 主页皮肤：与蓝白玻璃主视觉冲突，且第三方素材授权链较长
// 现在统一收敛到这里，由使用者显式开启；部署方还可以用 window.__CI_EXPERIMENTAL__
// 强制覆盖（例如校园机房统一关闭所有实验功能）。
//
// 编码约定：var / function / 单引号（Chrome 80 基线）。

var STORAGE_KEY = 'ci:experimental-features';

var FEATURES = [
  { id: 'appOpen', name: '应用打开动画', description: '从桌面图标展开进入应用的容器变换动画（低端设备可能掉帧）' },
  { id: 'appClose', name: '应用关闭动画', description: '返回桌面时收缩回图标位置的动画' },
  { id: 'appSwitch', name: '应用切换动画', description: '应用之间前进/后退的侧滑过渡' },
  { id: 'packetSkin', name: '红包皮肤', description: '自定义红包封面（聊天与钱包装扮页）' },
  { id: 'profileSkin', name: '个人资料皮肤', description: '自定义个人主页配色与形状' }
];

var _state = {};
var _subs = [];

function _readPersisted() {
  try {
    if (typeof localStorage === 'undefined') return {};
    var raw = localStorage.getItem(STORAGE_KEY);
    var obj = raw ? JSON.parse(raw) : null;
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) { return {}; }
}

// 部署方覆盖：在 index.html 或服务端注入的脚本里设置 window.__CI_EXPERIMENTAL__。
// 优先级高于用户本地选择，便于机房/班级统一策略。
function _readDeployer() {
  try {
    if (typeof window !== 'undefined' && window.__CI_EXPERIMENTAL__ &&
        typeof window.__CI_EXPERIMENTAL__ === 'object') return window.__CI_EXPERIMENTAL__;
  } catch (e) {}
  return {};
}

function _reload() {
  var persisted = _readPersisted();
  var deployer = _readDeployer();
  var next = {};
  for (var i = 0; i < FEATURES.length; i++) {
    var id = FEATURES[i].id;
    if (Object.prototype.hasOwnProperty.call(deployer, id)) next[id] = !!deployer[id];
    else if (Object.prototype.hasOwnProperty.call(persisted, id)) next[id] = !!persisted[id];
    else next[id] = false; // 默认关闭
  }
  _state = next;
}

function _notify() {
  var snapshot = _subs.slice();
  for (var i = 0; i < snapshot.length; i++) {
    try { snapshot[i](list()); } catch (e) { /* 订阅者异常不影响其它订阅者 */ }
  }
}

function isEnabled(id) {
  return !!_state[id];
}

function isKnown(id) {
  for (var i = 0; i < FEATURES.length; i++) {
    if (FEATURES[i].id === id) return true;
  }
  return false;
}

function setEnabled(id, on) {
  if (!isKnown(id)) return false;
  var persisted = _readPersisted();
  persisted[id] = !!on;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch (e) { /* 隐私模式 / 配额满：本次会话仍生效 */ }
  if (Object.prototype.hasOwnProperty.call(_readDeployer(), id)) {
    // 部署方强制覆盖时，本地选择写入但不生效——界面会显示「由部署方管理」
    _reload();
    _notify();
    return false;
  }
  _state[id] = !!on;
  _notify();
  return true;
}

function list() {
  var deployer = _readDeployer();
  return FEATURES.map(function(f) {
    return {
      id: f.id,
      name: f.name,
      description: f.description,
      enabled: !!_state[f.id],
      managedByDeployer: Object.prototype.hasOwnProperty.call(deployer, f.id)
    };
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

_reload();

export var EXPERIMENTAL_STORAGE_KEY = STORAGE_KEY;
export {
  isEnabled,
  isKnown,
  setEnabled,
  list,
  subscribe,
  _reload as reload
};

export default {
  STORAGE_KEY: STORAGE_KEY,
  isEnabled: isEnabled,
  isKnown: isKnown,
  setEnabled: setEnabled,
  list: list,
  subscribe: subscribe,
  reload: _reload
};
