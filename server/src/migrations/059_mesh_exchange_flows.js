// 迁移 059 · 组网统一交易所的资金桥流水
// ============================================================
// 背景（2026-11-29）：
//   组网统一管理时交易只有一个盘口（主班承载）。练习金 PRACTICE 是
//   「封闭不可出域」资产，跨实例不能直接划转，所以用「入金/出金桥」：
//     入金：本班注销 PRACTICE → 主班镜像账户发行等额 PRACTICE；
//     出金：主班镜像账户注销 → 本班给学员发行等额 PRACTICE。
//   每一笔都要可重试、可追溯，因此需要本表记录 pending/done。
//
// 幂等：ref 唯一；入金先本地注销、再调主班（失败留 pending 重试），
//       出金先主班注销、再本地发行（失败留 pending 重试）。
// 全局守恒：任一时刻 PRACTICE 总量不变（一端注销、另一端发行等额）。

function up(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS xy_mesh_exchange_flows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,              -- dep / wd
  amount_cent INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending / done
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mesh_exchange_status ON xy_mesh_exchange_flows(status, id);
CREATE INDEX IF NOT EXISTS idx_mesh_exchange_user ON xy_mesh_exchange_flows(user_id, id);
`);
  console.log('[migration v59] 组网统一交易所：入金/出金桥流水表');
}

module.exports = {
  version: 59,
  name: 'mesh_exchange_flows',
  up: up
};
