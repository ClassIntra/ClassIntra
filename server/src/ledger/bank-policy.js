// 系统银行政策 · 运行时内核
// ============================================================
// 班管（.requireTreasury）可以按班里经济情况调整系统银行的政策，改完立刻生效，
// 不需要改 .env、不需要重启服务。设计上守住四条：
//
//   1. 白名单：只有下面 FIELDS 里的政策能改，汇率 yuanRate 等「重估存量负债」
//      的参数绝不暴露；发钱/扣钱等资金端点也与此完全无关。
//   2. 硬边界：每个字段有硬上下限，越界直接拒；交叉约束（最小额不能大于最大额）
//      也在同一次事务里校验，不会出现半套政策。
//   3. 有痕：每次修改/重置都写 xy_bank_policy_audit，记操作人、原因、前后值。
//   4. 快：进程内 2 秒缓存；写操作立即失效；表不存在时优雅退回 env 默认值
//      （所以迁移还没跑的旧实例不会因为读不到表而白屏）。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var db = require('../utils/db');
var config = require('../config');
var errors = require('./errors');
var appConfig = require('../utils/app-config');

var CFG = (config && config.xueyuan) || {};
var CACHE_MS = 2000;
var MESH_APP = 'xueyuan-mesh';

var cache = null;
var cacheAt = 0;

function cfgNum(key, fallback) {
  var v = Number(CFG[key]);
  return isFinite(v) ? v : fallback;
}

function cfgBool(key, fallback) {
  var v = CFG[key];
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'boolean') return v;
  return String(v).toLowerCase() !== 'false' && String(v) !== '0';
}

// 单位一律与 config.xueyuan 一致：金额=人民币元，利率=百分数，比例=0~1。
// loan.js 负责把它们换算成账本单位，前端只展示这里给的值。
var FIELDS = [
  { key: 'loanEnabled', label: '贷款开关', unit: '', type: 'bool', min: null, max: null,
    def: cfgBool('loanEnabled', true), desc: '关闭后停止新借款，已有贷款仍可正常还款' },
  { key: 'loanMinYuan', label: '单笔最低', unit: '元', type: 'number', min: 0.01, max: 100,
    def: cfgNum('loanMinYuan', 0.1), desc: '每笔贷款的最小金额' },
  { key: 'loanMaxYuan', label: '单笔上限', unit: '元', type: 'number', min: 0.1, max: 200,
    def: cfgNum('loanMaxYuan', 50), desc: '每笔贷款的最大金额（1 元 = 1000 学元）' },
  { key: 'loanBaseLimitYuan', label: '基础额度', unit: '元', type: 'number', min: 0.1, max: 200,
    def: cfgNum('loanBaseLimitYuan', 5), desc: '新同学首次可借额度（5 元 = 5000 学元）' },
  { key: 'loanStepYuan', label: '每日提额', unit: '元', type: 'number', min: 0.01, max: 50,
    def: cfgNum('loanStepYuan', 1), desc: '每个按时还清的自然日增加的额度' },
  { key: 'loanPoolYuan', label: '额度池上限', unit: '元', type: 'number', min: 1, max: 5000,
    def: cfgNum('loanPoolYuan', 1000), desc: '全班同时未还本金的上限（1000 元 = 100 万学元）；实际还会受银行实有资金约束' },
  { key: 'loanBankReserveRatio', label: '银行准备金率', unit: '%', type: 'number', min: 0, max: 0.9,
    def: cfgNum('loanBankReserveRatio', 0.1), desc: '银行必须留存不许放贷的比例，保证兑付能力' },
  { key: 'loanInterestPercent', label: '周转贷利率', unit: '%', type: 'number', min: 0, max: 30,
    def: cfgNum('loanInterestPercent', 5), desc: '周转贷的基准费率' },
  { key: 'loanInstallmentRatePercent', label: '分期贷利率', unit: '%', type: 'number', min: 0, max: 30,
    def: cfgNum('loanInstallmentRatePercent', 6), desc: '分期贷的基准费率' },
  { key: 'loanInvestRatePercent', label: '投资贷利率', unit: '%', type: 'number', min: 0, max: 30,
    def: cfgNum('loanInvestRatePercent', 4), desc: '投资贷的基准费率' },
  { key: 'loanAdvanceRatePercent', label: '津贴预支利率', unit: '%', type: 'number', min: 0, max: 30,
    def: cfgNum('loanAdvanceRatePercent', 0), desc: '津贴预支的基准费率，默认 0' },
  { key: 'loanTermDays', label: '基础期限', unit: '天', type: 'int', min: 1, max: 90,
    def: cfgNum('loanTermDays', 7), desc: '周转贷/投资贷的到期天数参考值' },
  { key: 'loanGraceHours', label: '还款宽限', unit: '小时', type: 'number', min: 0, max: 168,
    def: cfgNum('loanGraceHours', 24), desc: '到期后仍算按时还款的宽限时长' },
  { key: 'loanScoreCooldownHours', label: '计分冷却', unit: '小时', type: 'number', min: 0, max: 720,
    def: cfgNum('loanScoreCooldownHours', 24), desc: '两次按时还清加分之间的最短间隔' },
  { key: 'loanWriteOffCooldownDays', label: '核销冷静期', unit: '天', type: 'number', min: 0, max: 90,
    def: cfgNum('loanWriteOffCooldownDays', 7), desc: '核销后多少天内不能再借' }
];

var FIELD_BY_KEY = {};
FIELDS.forEach(function (f) { FIELD_BY_KEY[f.key] = f; });

function tableExists(name) {
  return !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name);
}

function tablesReady() {
  return tableExists('xy_bank_policy') && tableExists('xy_bank_policy_audit');
}

function defaultValues() {
  var vals = {};
  FIELDS.forEach(function (f) { vals[f.key] = f.def; });
  return vals;
}

// 读库里的覆盖值。返回 { key: { value, updated_at, updated_by } }。
function readOverrides() {
  var out = {};
  if (!tableExists('xy_bank_policy')) return out;
  var rows = db.prepare('SELECT config_key, config_value, updated_at, updated_by FROM xy_bank_policy').all();
  rows.forEach(function (r) {
    var f = FIELD_BY_KEY[r.config_key];
    if (!f) return;   // 数据库里有历史脏字段时忽略，不让未知 policy 影响业务
    var parsed;
    try { parsed = JSON.parse(r.config_value); } catch (e) { return; }
    if (f.type === 'bool') {
      if (typeof parsed !== 'boolean') return;
    } else if (typeof parsed !== 'number' || !isFinite(parsed)) {
      return;
    }
    out[r.config_key] = {
      value: parsed,
      updated_at: r.updated_at || '',
      updated_by: r.updated_by || ''
    };
  });
  return out;
}

function refresh() {
  var vals = defaultValues();
  var mesh = meshState();
  var overrides = {};

  // 组网统一管理：从班不维护自己的政策，直接镜像主班下发的值。
  // 主班才是唯一权威；从班即使库里残留旧覆盖值也不采用（否则两台会漂移）。
  if (mesh.role === 'member' && mesh.master_bank && mesh.master_bank.policy) {
    var mb = mesh.master_bank;
    var p = mb.policy;
    FIELDS.forEach(function (f) {
      var v = p[f.key];
      if (f.type === 'bool') {
        if (typeof v === 'boolean') vals[f.key] = v;
      } else if (typeof v === 'number' && isFinite(v)) {
        vals[f.key] = Math.min(f.max, Math.max(f.min, v));
      }
    });
    crossCheck(vals);
  } else {
    overrides = readOverrides();
    Object.keys(overrides).forEach(function (k) { vals[k] = overrides[k].value; });
    crossCheck(vals);
  }

  cache = { values: Object.freeze(vals), overrides: overrides, mesh: mesh, at: Date.now() };
  cacheAt = cache.at;
  return cache;
}

function meshState() {
  try {
    var vals = appConfig.readValues(MESH_APP);
    var role = String(vals.role || '').trim();
    if (role !== 'master' && role !== 'member') role = '';
    var mb = null;
    if (vals.master_bank) {
      try { mb = JSON.parse(vals.master_bank); } catch (e) { mb = null; }
    }
    return { role: role, master_bank: mb };
  } catch (e) {
    // 配置读取失败按未组网处理：宁可回到本班默认，也不让银行整体不可用。
    return { role: '', master_bank: null };
  }
}

function state() {
  if (!cache || !cache.values || Date.now() - cacheAt > CACHE_MS) refresh();
  return cache;
}

// 交叉约束：任何一条不满足都会让整套政策不可用，宁可拒绝修改也不放半套出去。
function crossCheck(vals) {
  if (Number(vals.loanMinYuan) > Number(vals.loanMaxYuan)) {
    throw errors.of('BUSINESS_RULE', '单笔最低不能大于单笔上限');
  }
  if (Number(vals.loanBaseLimitYuan) > Number(vals.loanMaxYuan)) {
    throw errors.of('BUSINESS_RULE', '基础额度不能大于单笔上限');
  }
  if (Number(vals.loanStepYuan) > Number(vals.loanMaxYuan)) {
    throw errors.of('BUSINESS_RULE', '每日提额不能大于单笔上限');
  }
}

function get() {
  return state().values;
}

function value(key) {
  return get()[key];
}

function invalidate() {
  cache = null;
  cacheAt = 0;
}

function normalize(key, raw) {
  var f = FIELD_BY_KEY[key];
  if (!f) throw errors.of('BUSINESS_RULE', '未知的政策字段');
  if (f.type === 'bool') {
    if (typeof raw === 'boolean') return raw;
    if (raw === 1 || raw === '1' || raw === '开' || raw === 'true') return true;
    if (raw === 0 || raw === '0' || raw === '关' || raw === 'false') return false;
    throw errors.of('BUSINESS_RULE', f.label + '只能是开或关');
  }
  var n = Number(raw);
  if (!isFinite(n)) throw errors.of('BUSINESS_RULE', f.label + '必须是数字');
  if (f.type === 'int' && Math.floor(n) !== n) {
    throw errors.of('BUSINESS_RULE', f.label + '必须是整数');
  }
  if (n < f.min || n > f.max) {
    throw errors.of('BUSINESS_RULE', f.label + '必须在 ' + f.min + ' 到 ' + f.max + ' ' + f.unit + '之间');
  }
  // 比例/百分数保留 4 位，金额保留 2 位，避免浮点尾巴写进账本换算。
  var digits = f.unit === '元' ? 2 : 4;
  return Math.round(n * Math.pow(10, digits)) / Math.pow(10, digits);
}

function audit(action, operator, reason, beforeObj, afterObj, at, originClass) {
  db.prepare([
    'INSERT INTO xy_bank_policy_audit',
    '(action, operator, reason, before_json, after_json, created_at, origin_class)',
    'VALUES (?, ?, ?, ?, ?, ?, ?)'
  ].join(' ')).run(
    String(action), String(operator || ''), String(reason || '').slice(0, 160),
    beforeObj ? JSON.stringify(beforeObj) : null,
    afterObj ? JSON.stringify(afterObj) : null,
    at, String(originClass || '')
  );
  // 审计只保留最近 500 条：政策调整是低频操作，500 条足够追溯一个学期，
  // 又不会让这张表随年份无限增长（删的是最早的行，不影响任何资金数据）。
  try {
    db.prepare([
      'DELETE FROM xy_bank_policy_audit WHERE id <= (',
      '  SELECT id FROM xy_bank_policy_audit ORDER BY id DESC LIMIT 1 OFFSET 500',
      ')'
    ].join('\n')).run();
  } catch (e) {
    console.warn('[bank-policy] 审计修剪失败（不影响本次修改）:', e.message);
  }
}

// 批量更新。只写真正变化的字段；无变化时不写审计（避免刷日志）。
function update(patch, opts) {
  var o = opts || {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw errors.of('BUSINESS_RULE', '政策参数必须是对象');
  }
  if (!tablesReady()) {
    throw errors.of('BUSINESS_RULE', '银行政策表尚未初始化，请重启服务执行迁移 057');
  }
  if (meshState().role === 'member') {
    throw errors.of('BUSINESS_RULE', '组网统一管理下，银行政策由主班统一调整');
  }
  var operator = String(o.operator == null ? '' : o.operator).trim();
  if (!operator) throw errors.of('BUSINESS_RULE', '修改银行政策必须记录操作人');
  var reason = String(o.reason == null ? '' : o.reason).trim();
  if (!reason) throw errors.of('BUSINESS_RULE', '修改银行政策必须填写原因');
  if (reason.length > 160) reason = reason.slice(0, 160);
  var origin = String(o.origin_class == null ? '' : o.origin_class).trim().slice(0, 8);

  var changes = {};
  Object.keys(patch).forEach(function (k) {
    if (!FIELD_BY_KEY[k]) throw errors.of('BUSINESS_RULE', '不允许修改的政策字段: ' + k);
    var v = normalize(k, patch[k]);
    if (get()[k] !== v) changes[k] = v;
  });
  if (!Object.keys(changes).length) return describe();

  var before = {};
  var after = {};
  var at = new Date().toISOString();
  var run = db.transaction(function () {
    var overrides = readOverrides();
    var effective = defaultValues();
    Object.keys(overrides).forEach(function (k) { effective[k] = overrides[k].value; });
    Object.keys(changes).forEach(function (k) {
      before[k] = effective[k];
      after[k] = changes[k];
      effective[k] = changes[k];
    });
    crossCheck(effective);

    var stmt = db.prepare([
      'INSERT INTO xy_bank_policy (config_key, config_value, updated_at, updated_by)',
      'VALUES (?, ?, ?, ?)',
      'ON CONFLICT(config_key) DO UPDATE SET',
      '  config_value = excluded.config_value,',
      '  updated_at = excluded.updated_at,',
      '  updated_by = excluded.updated_by'
    ].join('\n'));
    Object.keys(changes).forEach(function (k) {
      stmt.run(k, JSON.stringify(changes[k]), at, operator);
    });
    audit('update', operator, reason, before, after, at, origin);
  });
  run();
  invalidate();
  return describe();
}

// 恢复 env 默认值。keys 为空表示全部恢复。
function reset(keys, opts) {
  var o = opts || {};
  if (!tablesReady()) throw errors.of('BUSINESS_RULE', '银行政策表尚未初始化，请重启服务执行迁移 057');
  if (meshState().role === 'member') {
    throw errors.of('BUSINESS_RULE', '组网统一管理下，银行政策由主班统一调整');
  }
  var operator = String(o.operator == null ? '' : o.operator).trim();
  if (!operator) throw errors.of('BUSINESS_RULE', '恢复默认必须记录操作人');
  var reason = String(o.reason == null ? '' : o.reason).trim() || '恢复银行政策默认值';
  if (reason.length > 160) reason = reason.slice(0, 160);
  var origin = String(o.origin_class == null ? '' : o.origin_class).trim().slice(0, 8);

  var current = readOverrides();
  var targets = [];
  if (!keys || (Array.isArray(keys) && !keys.length)) {
    targets = Object.keys(current);
  } else {
    var list = Array.isArray(keys) ? keys : [keys];
    list.forEach(function (k) {
      if (!FIELD_BY_KEY[k]) throw errors.of('BUSINESS_RULE', '不允许修改的政策字段: ' + k);
      if (targets.indexOf(k) < 0) targets.push(k);
    });
  }
  if (!targets.length) return describe();

  var before = {};
  var after = {};
  var at = new Date().toISOString();
  var run = db.transaction(function () {
    var overrides = readOverrides();
    var del = db.prepare('DELETE FROM xy_bank_policy WHERE config_key = ?');
    targets.forEach(function (k) {
      before[k] = overrides[k] ? overrides[k].value : defaultValues()[k];
      after[k] = defaultValues()[k];
      del.run(k);
    });
    crossCheck(defaultValues());
    audit('reset', operator, reason, before, after, at, origin);
  });
  run();
  invalidate();
  return describe();
}

function describe() {
  var st = state();
  var mesh = st.mesh || meshState();
  var mb = mesh.master_bank || null;
  var isMember = mesh.role === 'member';
  var syncedAt = isMember && mb && mb.fetched_at ? Number(mb.fetched_at) : 0;
  var stale = isMember ? (!syncedAt || Date.now() - syncedAt > 5 * 60 * 1000) : false;
  var fields = FIELDS.map(function (f) {
    var ov = st.overrides[f.key];
    return {
      key: f.key,
      label: f.label,
      unit: f.unit,
      type: f.type,
      min: f.min,
      max: f.max,
      description: f.desc,
      value: st.values[f.key],
      default_value: f.def,
      source: isMember ? 'mesh' : (ov ? 'custom' : 'default'),
      updated_at: isMember ? (syncedAt ? new Date(syncedAt).toISOString() : null) : (ov ? ov.updated_at : null),
      updated_by: isMember ? ('主班 ' + ((mb && mb.master_class) || '') + ' 班下发') : (ov ? ov.updated_by : '')
    };
  });
  return {
    values: Object.assign({}, st.values),
    fields: fields,
    table_ready: tablesReady(),
    updated_at: st.at ? new Date(st.at).toISOString() : null,
    mesh: {
      role: mesh.role || '',
      master_class: (mb && mb.master_class) || '',
      synced_at: syncedAt ? new Date(syncedAt).toISOString() : null,
      stale: stale,
      quota_cent: (isMember && mb && isFinite(Number(mb.quota_cent))) ? Math.floor(Number(mb.quota_cent)) : null,
      consolidated: (mb && mb.consolidated) || null,
      members: (mb && mb.members) || [],
      // 组网统一管理 = 主从平等共管：两个班的班管都能改，改动对全网生效。
      co_managed: isMember,
      can_edit: true,
      peer_classes: (mb && mb.peer_classes) || []
    }
  };
}

function auditList(limit) {
  if (!tableExists('xy_bank_policy_audit')) return [];
  var n = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  return db.prepare([
    'SELECT id, action, operator, reason, before_json, after_json, created_at, origin_class',
    'FROM xy_bank_policy_audit ORDER BY id DESC LIMIT ?'
  ].join(' ')).all(n).map(function (r) {
    function parse(s) {
      try { return s ? JSON.parse(s) : null; } catch (e) { return null; }
    }
    return {
      id: r.id,
      action: r.action,
      operator: r.operator,
      reason: r.reason,
      before: parse(r.before_json),
      after: parse(r.after_json),
      created_at: r.created_at,
      origin_class: r.origin_class || ''
    };
  });
}

module.exports = {
  FIELDS: FIELDS,
  get: get,
  value: value,
  describe: describe,
  update: update,
  reset: reset,
  auditList: auditList,
  invalidate: invalidate,
  tablesReady: tablesReady
};
