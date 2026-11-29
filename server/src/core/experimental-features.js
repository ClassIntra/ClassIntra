// 实验性功能开关（服务端权威数据源）
// ============================================================
// 由管理员在「管控中心 → 应用管控」配置，存 system_settings 表，
// 经 GET /api/system/app-control 下发给所有客户端（与 lock_screen 同一通道）。
// 默认全部关闭；前端不应提供用户自选入口。

var KEYS = ['appOpen', 'appClose', 'appSwitch', 'packetSkin', 'profileSkin'];
var SETTINGS_KEY = 'experimental_features';

function readRaw(db) {
  var out = {};
  var parsed = null;
  try {
    var row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(SETTINGS_KEY);
    if (row && row.value) parsed = JSON.parse(row.value);
  } catch (e) { /* 表缺失 / 非法 JSON：按全部关闭处理 */ }
  for (var i = 0; i < KEYS.length; i++) {
    out[KEYS[i]] = !!(parsed && typeof parsed === 'object' && parsed[KEYS[i]] === true);
  }
  return out;
}

function save(db, features) {
  var value = {};
  for (var i = 0; i < KEYS.length; i++) {
    value[KEYS[i]] = !!(features && features[KEYS[i]] === true);
  }
  db.prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))')
    .run(SETTINGS_KEY, JSON.stringify(value));
  return value;
}

module.exports = {
  KEYS: KEYS,
  SETTINGS_KEY: SETTINGS_KEY,
  readRaw: readRaw,
  save: save
};
