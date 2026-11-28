# 学元系统 · 一页速查（现行制度）

> **这一页是日常唯一入口。** `economy-design.md`（2000+ 行）是决策史料与完整论证，只有改内核时才需要翻。
> 更新 2026-11-27 · 若本页与代码冲突，**以代码为准，并回来修本页**。
> 内核加固细节见 `ledger-hardening-v2.md`；应用接入见 `ecosystem-design.md`。

---

## 1. 单位链 · 只有这一条

| 量 | 值 | 说明 |
|---|---|---|
| 1 学元 | **100 账本单位**（`*_cent`） | 前端显示保留两位小数 |
| 1 人民币元 | **1000 学元** | 汇率冻结，产生过充值后永不可改 |
| ⇒ 1 人民币元 | **100000 账本单位** | `units.js` 是唯一真相源 |

- 代码里所有 `amount_cent` / `balance` / `face_cent` / `cash_on_book_cent` 都是**账本单位**，不是人民币分。
- 前端展示：账本单位 ÷ 100 = 学元；÷ 100000 = 元。**前端不允许再写魔法换算**，统一走 `units.js` 导出的函数或由后端下发。
- ⚠️ **第四次同类事故的教训**（2026-11-12 修）：管理端把「1 元 = 1000」当单位换算，`ledgerYuan` 用 /1000（金额显示放大 100 倍）、`yuanToLedger` 用 ×1000（上架标价缩小 100 倍）。两者现在都从 `unitsPerYuan()` 推导且互逆。
- 绊线：`node server/scripts/ledger-unit-audit.cjs`，退出码非 0 即拦发版。

## 2. 三种资产 · 能做什么 / 不能做什么

以 `GET /api/xueyuan/config` 的 `pools` 为**唯一文案源**，任何界面不得另写一套说法。

| 资产 | 显示名 | 能 | 不能 |
|---|---|---|---|
| `CASH` | 充值学元 | 买东西、转账、红包、跨班、投资、申请提现 | — |
| `GRANT` | 赠送学元 | 转账、红包、跨班、投资 | **买不了东西**、**不可提现** |
| `PRACTICE` | 练习金 | 证券沙盘里买卖 | 出域、转账、提现、买东西 |

一句话：**赠金是乐趣，不是购买力**。商品订单只收 CASH（`settlement.maxGrantOffsetCent()` 恒 0，I9 绊线）。
「池 / pool」是旧说法，V 章已用「账户 × 资产 × 分录」取代；接口参数仍保留 `pool` 只为兼容，**新代码不要再引入这个概念**。

### 2.1 系统银行（2026-11-28 起）· 钱去哪了

**背景**：手续费、强平没收、合约亏损、贷款利息此前全部沉进 `clearing`（发行方镜像）永久消失，经济体只漏水不进水——这就是「钱越用越少」的根因。

- 新账户：`platform/bank`（`ledger.bankAccount()`）。**余额不可透支**，收手续费/强平没收/合约亏损/贷款利息，也可再投放。
- 贷款资金改走银行：放款 `bank → user`，还款 `user → bank`（本息都回银行）。初始资本金由 clearing 一次性拨入（幂等 `bank:seed:v1`），此后靠利息自己长大。
- 交易所（币市）与证券撮合的**手续费、没收、亏损**一律 `sink/feeSink: 'bank'`；卖出/盈利兑付用 `source:'auto'`——银行够就银行付，不够 clearing 兜底。
- 贷款额度池 = `min(配置上限, 银行实有资金 + 在外本金)`：利息回流 → 可贷额度真实变大；坏账核销 → 额度真实缩水。`payoutSource`/`counterpartyId` 见 `ledger/trading.js`。
- 贷款提额后的现行口径：单笔上限 20,000 学元；基础额度 1,000，每按时还款日 +1,000；等级封顶 C 2,000 / B 4,000 / A 8,000 / S 12,000 学元；津贴预支上限 2,000 学元。
- **银行准备金（`loanBankReserveRatio`，默认 0.1）**：参考现实存款准备金制度，bank 的 GRANT 至少留 10% 不许放贷，保证盈利兑付与奖池开奖永远取得出钱。额度池因此收紧为 `min(配置上限, 银行×(1−准备金率) + 在外本金)`；`poolInfo()` 对外暴露 `reserved_cent` / `reserve_ratio`。专项门禁 `scripts-test-ledger-reserve.cjs`（17 项）。
- 各产品基准利率全部配置化：`loanInterestPercent`(5) / `loanInstallmentRatePercent`(6) / `loanInvestRatePercent`(4) / `loanAdvanceRatePercent`(0)；等级调整 `rateAdj` 在 `TIERS` 里定义（A −1、S −2 个百分点）。
- **班管运行时调政策（2026-11-28）**：上面这些参数不再只能改 `.env` + 重启。班管在「学元证券 → 银行」页即可调整白名单字段（贷款开关、单笔最低/上限、基础额度、每日提额、额度池上限、准备金率、四种产品利率、期限、宽限、计分冷却、核销冷静期），保存即生效。
  - 端点：`GET/POST /api/xy/admin/bank-policy`、`POST /api/xy/admin/bank-policy/reset`、`GET .../audit`。单机走 `requireBankPolicyAdmin`（班管/系统管理员）。
  - 存储：`xy_bank_policy`（覆盖值，无行 = 用 env 默认）+ `xy_bank_policy_audit`（前后值/操作人/原因/来源班级）；迁移 `057_bank_policy.js`、`058_bank_policy_origin.js`。
  - 红线：`yuanRate`、存量余额、发行/扣减一律不在白名单；每项有硬上下限与交叉校验（最低 ≤ 上限、基础额度/提额 ≤ 单笔上限）；修改必须填原因。
  - 门禁：`scripts-test-bank-policy.cjs`（37 项，含白名单/边界/即时生效/审计/重置/财政权守卫/守恒）。
- **组网统一管理 = 一家银行（2026-11-29）**：主班与从班**等级平等**，只是主班承担落库与撮合的技术承载。
  - 政策：两个班班管都能改同一套政策，从班写入经 HMAC 转发主班落库，改动对全网同时生效；审计记 `origin_class`（哪个班改的）。
  - 资金：主班把各从班 `bank` 余额合并计算可贷额（分支行模型），从班按主班下发的配额放款，避免两个班同时借空合并池；交易产生的手续费/亏损/利息在两个实例都回流各自 `bank`，合并后属于同一家银行。
  - 权限：银行政策走 `requireBankPolicyAdmin`（member 角色下不封锁本班班管）；发行/充值/核销等印钱端点仍只走 `requireTreasury`。
  - 命令：只读 `bank_state`、`bank_policy_audit`；反向写 `bank_policy_apply` / `bank_policy_reset`（只允许落在主班）。
  - 门禁：`scripts-test-mesh-bank.cjs`（25 项：聚合/镜像/共管写入/鉴权/配额/解绑恢复）。

### 2.2 学元交易所 · 衍生品（2026-11-29）

- **杠杆现货（逐仓做多）**：2/3/5 倍，保证金 10–10,000 学元；银行借出练习金，0.02%/小时计息；权益 ≤ 债务×8% 自动强平。单人未偿上限 30,000、全所 100,000 学元；坏账由银行承担（不新增发行）。
- **期权（欧式现金结算）**：1 张 = 100 份；4 个到期 × 5 档行权价 × call/put；Black-Scholes + 固定教学波动率；权利金进银行，到期赔付从银行出（`source:auto` 兜底）；买方最大亏损为权利金。
- **账本**：新增 `app.payBank`（仅 PRACTICE、仅流向银行）；杠杆借款 `issue(source:auto)`；两条链路均不破坏 I1–I13。
- **组网**：主班唯一盘口执行，从班代理；镜像账户的杠杆仓位与期权同样统一管理。
- **网络层**：跨班证券代理 5 秒超时；A 股 POST 与交易所改状态方法 6 秒防重窗口；A 股下单带 `client_ref` 可安全重试；交易所卡显示主班 RTT。
- **历史持仓迁移**：8i 等从班在统一前的本地 `stock_positions` 用 `scripts-migrate-stock-mesh.cjs` 搬到主班镜像；挂单统一取消并提示重新下单；迁移只搬持仓、不重复扣钱，可重复执行。
- **A 股也是同一市场**：从班的 A 股总览/持仓/委托/成交/排行/账本/跨班对决/成就全部代理主班；每月练习金在本班补足后自动入金到统一账户，镜像账户不再领主班月度补贴（否则等于凭空印钱）。投资进出自动过桥；投资贷放款自动入金、用练习金还贷自动出金；钱包直接显示统一市场余额。

## 3. 学生 · 在哪操作

| 想做 | 去哪 |
|---|---|
| 看余额 / 转账 / 红包 / AA / 投资 / 提现申请 | 钱包 `/wallet` |
| 买卖同学或官铺的商品 | 社区 → 集市 `/community?tab=market` |
| 炒股 | 学元证券（沙盘，只用练习金） |

学生端只有一条红线：**拉不到数据必须显示错误态，不能渲染成「没有」**（`Wallet.vue` / `MarketStreet.vue` / 证券均已修；管理端市集列表 2026-11-12 补齐）。

### 3.1 转账 = 待收款（2026-11-27 起）

- **本班转账不再即时到账**：发起时 `xueyuan.hold` 冻结在 `escrow:hold:<付款人>`，写 `xy_transfer_order(pending)`；收款人在聊天转账卡片或钱包「转账 → 待我收款」点**确认收款**后才真正入账。24 小时未收自动退回；付款人可随时撤回。
- 付款人视角：余额总额不变、可用额下降、`frozen` 上升；发送方流水是一条 `hold`（「转账给 X（待收款）」）。收款后收款人流水是 `transfer`（「收到 X 的转账 · 备注」）。
- **跨班转账仍是实时到账**（`packet-cross` 两阶段：本班冻结→对班入账），因为对班不在线时无法等待确认；AA 付款、收款码付款仍是直接支付（付款即完成，不是「转给某个人等他收」）。
- 默认支付池统一为**赠送学元**（转账 / 红包 / AA / 聊天支付）；支付页可切充值学元，并显示两池可用额。
- 代码：`server/src/services/transfer-order.js`（唯一实现）+ `xy_transfer_order`（迁移 053）。改这条链路必须同时跑 `server/scripts-test-wallet.cjs`。

## 4. 班管 · 只看一个入口

**`管理端 → 学元` 顶部的「状态总览」卡片**（`GET /api/xy/admin/overview`）：一个状态徽标、一句人话、四个统一单位的数字、一条建议。它背后聚合了账本不变量、哈希链、日终对账、发行计数、被拒写入五套自检——班管不需要知道这些名字。

要点：**总览里的金额一律是「学元」**，不要拿它和「元」混着读。
「重新对账」按钮触发 `POST /api/xy/admin/reconcile`，差异按行落库，`/api/xy/admin/reconcile/latest` 可追历史。

排障才用的详情端点：`/api/xy/admin/proof`（链）、`/admin/reconcile/latest`（差异）、`/admin/attempts`（被拒写入）、`/admin/supply`（发行计数）、`/admin/health`（原始指标）。

## 5. 开发者 · 改钱的规矩

1. **唯一写入口**：`server/src/ledger/ledger.js` 的 `post()`。任何绕过它写 `xy_ledger_balances` 的代码都会被 I1c / I13 抓到。
2. **写操作必带幂等键**：`Idempotency-Key` 头或 `body.ref`。同 `ref` 换载荷会被拒（`IDEMPOTENCY_CONFLICT`）；无键请求会带 `X-Ledger-Idempotency: generated` 响应头，严格模式 `LEDGER_REQUIRE_IDEMPOTENCY_KEY=1` 会拒绝。
3. **失败有码**：抛 `LedgerError` 时带 `error_code`，**中文 message 不要改**（回归脚本按文案断言）。
4. **新增资产 = 加一行数据**，不是加列、不是加 `if`。
5. **迁移**：先 `grep version` 查撞号（已到 **053**），迁移只做 `ADD COLUMN` / `CREATE TABLE IF NOT EXISTS`；上线前必须跑 `node scripts/preflight-go-live.mjs`（内含副本迁移预演，会输出 GO / NO-GO）。
6. **财政权**：凡涉及发行 / 充值 / 扣减 / 退款 / 返现 / 核销的 HTTP 端点，一律挂 `require('../middleware/treasury').requireTreasury`；学生与卖家本人也能用的混合端点挂 `treasuryForAdmins`。**不许再用裸 `auth.requireAdmin`** —— 组网 `member` 角色下从班班管会借此绕过封锁直接印赠金（2026-11-12 修的旁路）。`system-audit.mjs` 的「财政权限」维度会拦回潮。

### 发版门禁（每次改学元）

```
pnpm --filter classintra-server run test:ledger      # 23 脚本 / 1625 项断言（必须用系统 Node 运行）
node server/scripts-test-wallet-contract.cjs         # 契约
node server/scripts/ledger-unit-audit.cjs            # 单位口径
node server/scripts/ledger-retire-check.cjs          # 旧账本无回潮
node server/scripts/ledger-daily-reconcile.cjs       # 对账退出码 0
node scripts/build-app.js wallet && node scripts/sync-dist-8i.mjs   # 前端改动必做
```

### 常见错误码

| code | 含义 |
|---|---|
| `IDEMPOTENCY_CONFLICT` | 同一个 ref 用了不同载荷，换一个 ref |
| `UNBALANCED` | 分录按资产分组不守恒 |
| `INSUFFICIENT_BALANCE` | 余额不足 |
| `SUPPLY_CAP_EXCEEDED` | 累计发行超过 `supply_cap_cent` |
| `EXTERNAL_COST_FORBIDDEN` | 商品订单用了非 CASH 资产 / 实物商品用了不可兑付资产 |
| `VERSION_CONFLICT` | 余额版本冲突，重试即可 |

## 6. 不存在的东西（别再找了）

- **`xy_domain` 注册表 / R1–R4 双写灰度 / P5 统一积分**：v0.6 史料，V 章已用「归一化」取代，**全部撤销**。
- **`STOCK_LEDGER` 开关**：文档曾大篇幅讨论，实际无运行时消费方，**已撤销**；证券走 `src/ledger/app-api.js` 分层接口。
- **`compat.js` / `templates/redpacket.js` / `src/xueyuan2/`**：v1.7.0 收敛时已删除，不要复活。
- **旧账本三表 `xy_account` / `xy_tx` / `xy_entry`**：2026-11-11 已物理删除；`xy_recharge` 等业务凭证表保留，它们是档案不是账本。
- **包月 / 余额过期 / 沉淀确收**：设备不是天天发，V.25 明确不做。

## 7. 术语对照（防漂移）

| 用一个 | 别再用 |
|---|---|
| 资产 `CASH`/`GRANT`/`PRACTICE` | 池 `pool`、资金池（旧兼容参数除外） |
| 账本单位（`*_cent`） | 「分」「人民币分」混着叫 |
| 学元（展示） | 「元」当学元说 |
| `ledger.post()` | 直接 `UPDATE xy_ledger_balances` |
| `/api/xy/admin/overview` | 班管逐个翻五个自检端点 |

---

**改完这一页记得同步**：`CHANGELOG.md` 的 `[Unreleased]`、`.workbuddy/memory/YYYY-MM-DD.md`。
