// 迁移 053 · 转账改为「待收款」（对齐微信：钱先冻结，对方点收款才到账）
// ============================================================
// 背景（2026-11-27）：
//   旧版 /api/wallet/transfer 是「即时到账」—— 输完支付密码，对方余额立刻增加。
//   这带来两个问题：
//     1) 转错人只能靠对方主动退回，没有任何「先别收」的缓冲；
//     2) 收款方完全没有确认感，与聊天里的转账卡片（点了只是查看）语义不符。
//   新流程：
//     发起 → splitPool 扣款并冻结（escrow:hold:<付款人>）→ xy_transfer_order(pending)
//     对方点收款 → 托管账户直接转给收款人（一笔 kind=transfer 分录）
//     24 小时未收 / 付款人撤回 → 原路解冻退回
//
// 资金安全性：冻结沿用 xueyuan.hold（真实分录，不是「余额减 frozen」两套口径），
//   所以发起后付款人余额与可用额立即下降、frozen 上升，账本始终平衡。
//   收款动作写 ledger.post，ref = wt:claim:<id>，重复调用幂等。
//
// 幂等性：CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS，可重复执行。
// 编码约定：var / function

function up(db) {
  db.exec([
    'CREATE TABLE IF NOT EXISTS xy_transfer_order (',
    '  id INTEGER PRIMARY KEY AUTOINCREMENT,',
    '  ref TEXT NOT NULL,',
    '  from_user TEXT NOT NULL,',
    '  to_user TEXT NOT NULL,',
    '  amount_cent INTEGER NOT NULL,',
    '  cash_cent INTEGER NOT NULL DEFAULT 0,',
    '  grant_cent INTEGER NOT NULL DEFAULT 0,',
    '  memo TEXT,',
    "  status TEXT NOT NULL DEFAULT 'pending',",
    '  created_at INTEGER NOT NULL,',
    '  expire_at INTEGER NOT NULL,',
    '  claimed_at INTEGER,',
    '  returned_at INTEGER',
    ');',
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_xy_transfer_order_ref ON xy_transfer_order(ref);',
    'CREATE INDEX IF NOT EXISTS idx_xy_transfer_order_to ON xy_transfer_order(to_user, status, created_at);',
    'CREATE INDEX IF NOT EXISTS idx_xy_transfer_order_from ON xy_transfer_order(from_user, status, created_at);',
    'CREATE INDEX IF NOT EXISTS idx_xy_transfer_order_expire ON xy_transfer_order(status, expire_at);'
  ].join('\n'));
  console.log('[migration v53] xy_transfer_order 就绪（待收款转账）');
}

module.exports = {
  version: 53,
  name: 'pending_transfer',
  up: up
};
