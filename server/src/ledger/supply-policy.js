// 学元 · 供给上限（货币总量闸门）
// ============================================================
// 目标：全班 + 全组网的练习金流通量保持在一个确定的数量级，不再「越印越多」。
//
// 为什么会多：练习金由发行方（clearing）凭空发 —— 每月「补足到 3 万」、
// 成就奖励、班级对决奖金、银行水位补足，每一条都是从 clearing 出钱。
// 2026-12-02 那次永续操纵更是直接铸出 510 万，把流通量从 400 万级推到 932 万。
//
// 这里只做一件事：给「发行」这一个动作装预算。
//   流通量 = 学生账户 + 挂单托管（都是学生能花的钱）
//   预算   = 上限 - 流通量，小于等于 0 就停止新发行
// 交易赔付（银行 → 学生）不算发行，它只是把国库里的钱挪给学生，不改总量。
//
// 组网（两个班同一个盘口）时的口径：
//   · 主班：流通量 = 本班 + 各班通过 bank_state 上报的量（20 秒缓存）；
//   · 从班：主班随 bank_state 下发「上限」和「除你之外的流通量」，
//           从班自己算剩余额度 = 上限 − 其他班 − 本班。
//           快照超过 30 分钟没刷新就当作不可用（宁可不发，不可超发）。
//
// 上限用环境变量 XY_SUPPLY_CAP_YUAN 配置（单位：学元，默认 500 万）。
// 不配或配 0 = 不限制，保持旧行为。
//
// 编码约定：var / function（服务端 CommonJS 风格）

var db = require('../utils/db');

function capCent() {
  var v = Number(process.env.XY_SUPPLY_CAP_YUAN);
  if (!isFinite(v) || v <= 0) return 0;
  return Math.floor(v * 100);
}

// 本班流通量：学生账户 + 托管（挂单冻结的钱还是学生的）。
// 银行与彩票专户是国库/平台账，不算流通。
function localCirculationCent() {
  var row = db.prepare([
    'SELECT COALESCE(SUM(b.balance), 0) AS s',
    'FROM xy_ledger_balances b',
    'JOIN xy_ledger_accounts a ON a.id = b.account_id',
    "WHERE b.asset = 'PRACTICE' AND a.kind IN ('user', 'escrow')"
  ].join('\n')).get();
  return Math.max(0, Number(row && row.s) || 0);
}

// 组网快照（惰性 require，避免 xy-mesh → loan → ledger 的加载环）
function meshInfo() {
  try { return require('../services/xy-mesh').supplyMeshInfo(); } catch (e) { return null; }
}

// 其他班报上来的流通量（主班：各组从班之和；从班：主班下发的 other）
function peerCirculationCent() {
  var m = meshInfo();
  if (!m) return 0;
  if (m.role === 'master') return Math.max(0, Number(m.members_cent) || 0);
  if (m.role === 'member') return Math.max(0, Number(m.member_other_cent) || 0);
  return 0;
}

function circulationCent() {
  return localCirculationCent() + peerCirculationCent();
}

// 上限以主班下发的为准（从班环境变量可能没配，或被主班统一调整过）
function effectiveCapCent() {
  var m = meshInfo();
  if (m && m.role === 'member' && m.member_cap_cent != null) {
    return Math.max(0, Number(m.member_cap_cent) || 0);
  }
  return capCent();
}

function budgetCent() {
  var cap = effectiveCapCent();
  if (!cap) return Infinity;
  var m = meshInfo();
  if (m && m.role === 'member') {
    // 从班：没有主班口径（或快照过期）就不发，避免脱离全局总量私印
    if (m.member_cap_cent == null || m.stale) return 0;
    return Math.max(0, cap - (Number(m.member_other_cent) || 0) - localCirculationCent());
  }
  return Math.max(0, cap - circulationCent());
}

// 把「想发行 amount」压到预算之内。返回实际可发金额（0 = 一分都不能发）。
function clampIssue(amountCent) {
  var amt = Math.max(0, Math.floor(Number(amountCent) || 0));
  var cap = effectiveCapCent();
  if (!cap) return amt;
  return Math.min(amt, budgetCent());
}

function status() {
  var local = localCirculationCent();
  var peer = peerCirculationCent();
  var total = local + peer;
  var cap = effectiveCapCent();
  var m = meshInfo() || {};
  return {
    role: m.role || 'standalone',
    local_cent: local,
    local: local / 100,
    peer_cent: peer,
    peer: peer / 100,
    circulation_cent: total,
    circulation: total / 100,
    cap_cent: cap,
    cap: cap ? cap / 100 : null,
    budget_cent: cap ? Math.max(0, cap - total) : null,
    budget: cap ? Math.max(0, cap - total) / 100 : null,
    ratio: cap ? total / cap : null,
    capped: !!cap,
    mesh_stale: !!m.stale,
    mesh_incomplete: !!m.incomplete,
    classes: m.classes || null
  };
}

module.exports = {
  capCent: capCent,
  effectiveCapCent: effectiveCapCent,
  localCirculationCent: localCirculationCent,
  peerCirculationCent: peerCirculationCent,
  circulationCent: circulationCent,
  budgetCent: budgetCent,
  clampIssue: clampIssue,
  status: status
};
