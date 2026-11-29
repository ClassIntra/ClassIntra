// 组网银行 · 进程内缓存（单一读取点）
// ============================================================
// 组网统一管理时，全网只有一套银行口径：
//   · 主班：把各从班上报的 bank_state 聚合成「合并银行」，供本班放贷/展示使用；
//   · 从班：缓存主班下发的政策与配额，供 loan.js 读取。
//
// 为什么单独一层：loan.js / bank-policy.js 都是同步热路径，不能在里面发 HTTP。
// 由 services/xy-mesh.js 在后台定时刷新，把结果写进这里；业务只读内存。
// 本模块不 require 任何业务模块，避免循环依赖。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var snapshot = null;
var at = 0;

function set(snap) {
  snapshot = snap || null;
  at = Date.now();
}

function get() {
  return { snapshot: snapshot, at: at };
}

// 从班可用的新增放款配额（账本单位）。null = 不受组网约束（主班/未组网）。
function quotaCent() {
  if (!snapshot) return null;
  if (snapshot.role !== 'member') return null;
  var q = Number(snapshot.quota_cent);
  return isFinite(q) && q >= 0 ? Math.floor(q) : null;
}

// 合并口径：主班把从班余额加进来后，loan.poolInfo() 用它当作「银行实有资金」。
// null = 不做合并（未组网 / 从班）。
function extraBankCent() {
  if (!snapshot || snapshot.role !== 'master') return null;
  var v = Number(snapshot.mesh_extra_bank_cent);
  return isFinite(v) && v >= 0 ? Math.floor(v) : null;
}

function clear() {
  snapshot = null;
  at = 0;
}

module.exports = {
  set: set,
  get: get,
  quotaCent: quotaCent,
  extraBankCent: extraBankCent,
  clear: clear
};
