# 生产运维手册（ops）

> 本文件是多处文档引用的运维权威入口：`preflight-go-live.mjs`、`system-excellence.md`、
> `ledger-hardening-v2.md`、`economy-design.md`、`DEPLOY.md`。所有生产重启/升级/回滚以本文为准。
>
> 待办与阶段安排见 [生产就绪排期](./production-readiness-plan.md)。

## 1. 进程与端口

| 进程（PM2） | 端口 | 说明 |
|---|---|---|
| `classintra-server` | 9001 / 10001 / 10011 | HTTP / WS / Relay，主服务 |
| `classintra-https` | 9443 | HTTPS 入口，`WS_MIRROR_MODE=true` 的 9001 镜像实例 |
| `tunnel-gateway` | 10121 | 隧道网关；**10111 曾被 CSB_CoreService 占用，勿回退** |
| `chmlfrp-frpc` | — | 内网穿透客户端，两条隧道 `local_port` 必须指向 10121 |
| `pcagent` | 6186 | noVNC 设备远程代理 |
| `pm2-logrotate` | — | 日志轮转（max_size 10M / retain 7 / compress） |

`detect-server.js`（7998）为可选独立探测服务，当前**不纳入 PM2**；需要时单独 `node server/src/detect-server.js` 启动。

::: warning 端口改动三处同步
改 `tunnel-gateway` 端口必须同时改：`ecosystem.config.js` 的 `TUNNEL_GATEWAY_PORT`、
`server/src/tunnel-gateway.js` 的兜底值、以及 frpc 配置的两条 `local_port`。三者不一致
会表现为「公网能连但返回空响应」或 Windows 下 EACCES 无声崩溃。
:::

## 2. 启动与重启（最容易踩的坑）

```bash
# 首次部署
pm2 start ecosystem.config.js && pm2 save

# 普通重启（dotenv 读取项生效：市场上限、能力闸、验签、CI_LOG_POLL）
pm2 restart classintra-server

# ecosystem 注入项变更（PORT/WS_PORT/JWT_*/QWEATHER_*/TAILSCALE_*/SYNCTHING_*/隧道端口）
# pm2 restart 不会重读 ecosystem 的 env，必须 startOrReload --update-env
pm2 startOrReload ecosystem.config.js --only classintra-server --update-env
pm2 startOrReload ecosystem.config.js --only classintra-https --update-env

# 定点重建单个进程（先确认端口无残留）
pm2 delete classintra-server && pm2 start ecosystem.config.js --only classintra-server && pm2 save
```

前端产物改动（含实验性功能注入脚本）：先 `pnpm build`，再重启服务端，浏览器 `Ctrl+F5` 硬刷新。
实验性功能开关存 `system_settings`，由管理员在管控中心配置，WS 即时同步，无需重启。

## 3. 备份（WAL 模式）

::: danger 禁止直接 cp .db
库启用 `journal_mode=WAL`，裸拷贝 `.db` 会漏掉 WAL 中的提交，得到不一致快照。必须用 `VACUUM INTO`。
:::

推荐用脚本（含一致性校验、自动保留 7 份、每月 1 号永久保留）：

```bash
node scripts/backup-db.mjs                 # 只备 DB
node scripts/backup-db.mjs --with-config   # 连同 .env / keys / version.json
```

Windows 计划任务（每天 03:00）：

```powershell
schtasks /Create /TN "ClassIntra DB Backup" /TR "cmd /c cd /d D:\NetWork\Integration\ClassIntra && node scripts\backup-db.mjs --with-config >> logs\backup.log 2>&1" /SC DAILY /ST 03:00 /F
```

Linux crontab：`0 3 * * * cd /path/to/ClassIntra && node scripts/backup-db.mjs --with-config >> logs/backup.log 2>&1`

数据库与密钥不同步到另一台机器（见 `.stignore`），需另行异地存放。

## 4. 恢复与回滚

1. **停服**：`pm2 stop all`，确认 9001/10001/10011 无监听。
2. **备份当前现场**：按第 3 节再打一份「出问题前」快照。
3. **恢复文件**：用备份的 `classintra.db` 覆盖 `server/database/classintra.db`，
   **删除同目录残留的 `classintra.db-wal` 与 `classintra.db-shm`**（否则会被旧日志污染）。
4. **校验**：启动后访问 `GET /api/system/health`（应 200 + `database.ok`），
   再登录管理页核对账本与用户数；资金层按 `ledger-daily-reconcile.cjs` 跑一次对账。
5. **回滚代码**：`git checkout <上一个稳定 tag>` → 重新 `pnpm build` → `pm2 startOrReload ... --update-env`。
6. **记录**：在 CHANGELOG 或运维日志写明时间、版本、原因、执行人。

迁移本身幂等（`schema_version` + 每迁移一事务 + 失败即中止），
`046_ledger_hardening_v2.js` 是全仓幂等写法范例。回滚数据后不要跳过 `schema_version` 校验。

## 5. HTTPS 证书

- 内网自签方案：`server/scripts/generate-certs.ps1` + mkcert。
  多网卡/Tailscale 场景需手工把全部访问 IP 写入 SAN（脚本目前只取第一个）。
- 其他设备访问前必须信任 mkcert 根 CA：`mkcert -CAROOT` 找到 `rootCA.pem`，
  安装到平板的受信任根证书列表，**否则 HTTPS 会报证书错误**。
- 公网部署请使用 Let's Encrypt / 商业证书，并配置自动续期；证书与私钥已由 `.gitignore` 的
  `*.pem` / `*.key` 排除，绝不下发到客户端。

## 6. 可观测性

- 健康：`GET /api/system/health`（无鉴权，含 DB/WS/relay/memory），
  `GET /api/system/runtime-health`（管理员，含 DB 路径/WAL 大小/市场计数）。
- 管理页实时轮询 `server-stats`（CPU/内存/磁盘/在线数）。
- 日志：`logs/*.log`（PM2，已配 logrotate）、`server/logs/crash.log`（5MB 单代轮转）。
- **探针**：`node scripts/health-probe.mjs` 拉 `/api/system/health` + PM2 状态 + 磁盘占用，
  异常写 `logs/health-probe.log` 并以退出码 1 返回；配置 `OPS_WEBHOOK_URL` 可额外推送告警
  （内网没有 webhook 时留空即可，只写日志）。建议每天定时跑，例如：
  `schtasks /Create /TN "ClassIntra Health Probe" /TR "cmd /c cd /d D:\NetWork\Integration\ClassIntra && node scripts\health-probe.mjs" /SC HOURLY /F`
- **仍缺**：错误率阈值、连续重启告警的主动通知——内网没有外部监控时只能靠巡检日志。

## 7. 审计表与慢查询治理（2026-12-08）

### 7.1 `xy_mesh_log` 保留策略

组网每条入站命令原本都会落一行审计，含 `result_json`（最多 8000 字符）。
行情轮询类只读命令占 83% 的写入量，曾让这张表涨到 **935MB / 23 万行**，
拖慢检查点与备份。

现行策略（`server/src/services/xy-mesh.js`）：

| 命令类型 | 是否落库 | 保留 |
|---|---|---|
| 只读：`READ_COMMANDS`（`ping`/`bank_state`/`exchange_balance`/`students`/`overview`…）、`stock_proxy` 的 GET、`exchange_call` 的只读方法 | **不落库** | — |
| 资金类：`exchange_deposit`/`exchange_withdraw`/`exchange_call` 的 buy/sell/perp/彩票等、`stock_migrate`、`bank_policy_*` | 落库 | **永久** |
| 历史只读行（本次改动前写入的） | — | 24 小时后分批清理 |

清理器每 30 秒删 1 批（`LOG_PRUNE_BATCH = 1000` 行 ≈ 40ms）。**不要调大**：
删除一行要更新 `ref` 唯一索引与 `created_at` 索引，5000 行一批会阻塞主线程
约 200ms，连跑多批就是可感知的卡顿。

资金类命令永久保留是刻意的：它是「超时重试不会二次入账」的最后防线。
若将来要压缩，改成按天保留（如 90 天）前先确认没有超过保留期的重试路径。

### 7.2 学元流水分页必须走覆盖索引

`/api/stock/ledger` 与 `/api/xueyuan/history` 共用一条「`balance_after` 相关
子查询」。只有 `(account_id, asset)` 索引时，外层 `ORDER BY id DESC` 要对整账户
做临时 B 树排序，子查询逐行回表 —— 实测 3.4 万条流水的账户单次 **310 秒**，
直接冻死事件循环（组网代理一天调用约 7,600 次）。

现由 `idx_xy_ledger_entries_accid (account_id, id, asset, direction, amount_cent)`
覆盖（`ledger/schema.sql` + `migrations/060`）。同一副本实测 310,094ms → 54.9ms。

::: tip 新增类似查询时
任何「按账户取最近 N 条 + 累计余额」的 SQL 都必须能走
`(account_id, id)` 前缀；`EXPLAIN QUERY PLAN` 里出现 `USE TEMP B-TREE FOR ORDER BY`
就是信号。**不要**在同步路由里跑需要全表排序的查询。
:::

### 7.3 删了数据，文件不会自动变小

SQLite 默认 `auto_vacuum = NONE`：`DELETE` 只把页挂到 freelist，文件大小不变。
删完 130MB 只读审计后 `PRAGMA freelist_count` 会明显上升，这些页会被后续写入复用。

需要真正缩文件时（例如库已 1GB 但实际只剩 300MB）：

```bash
pm2 stop classintra-server classintra-https   # VACUUM 需要独占，否则其他请求报 SQLITE_BUSY
node -e "const D=require('better-sqlite3');const db=new D('server/database/classintra.db');db.exec('VACUUM');db.close()"
pm2 start classintra-server classintra-https
```

上述步骤已封装成脚本（含一致性备份、integrity_check、失败也会把服务拉起来）：

```bash
node scripts/vacuum-db.mjs --dry-run   # 先看体积/空闲页/磁盘余量，不动数据
node scripts/vacuum-db.mjs             # 停服 → 备份 → VACUUM → 校验 → 重启 → 探活
```

日志写到 `logs/vacuum-<时间戳>.log`，备份落在 `backup/classintra.db.pre-vacuum-<时间戳>`。

`VACUUM` 期间所有读写都会被阻塞（1GB 库约 20~60 秒），**必须在停服窗口做**，
不能挂在服务运行时。日常巡检看两个数就够：

```sql
PRAGMA page_count;      -- 文件总页数
PRAGMA freelist_count;  -- 其中空闲可复用的页
```

