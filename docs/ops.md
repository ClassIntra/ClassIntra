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
