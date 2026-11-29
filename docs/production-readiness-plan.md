# 生产就绪排期（2.0.0 · 内网场景）

> 前提：本系统部署在**校园内网 / 物理隔离**环境。安全纵深（cookie Secure、CSP、市场验签、
> HS256 后门等）按风险接受，不进入本排期；优先级按「内网真正会痛的事」排序：
> **运维连续性 > 数据可恢复 > 合规凭证 > 代码整洁**。
>
> 状态标记：✅ 已完成（含提交号） / 🟡 进行中 / ⬜ 待排期。

---

## W1 — 发布前（必须闭环）

| # | 事项 | 状态 | 验收标准 | 备注 |
|---|---|---|---|---|
| 1 | `version.json` 入库、新部署不报 1.0.0 | ✅ `f0f6ed1` | 全新 clone 构建后 `/api/system/version` 返回 2.0.0 | prebuild 缺文件时回退 package.json |
| 2 | `docs/ops.md` 运维手册 | ✅ `f0f6ed1` | 5 处引用不再指向空文件 | PM2 两种重启、端口表、恢复步骤齐全 |
| 3 | WAL 安全备份脚本 | ✅ `58c14b8` | `node scripts/backup-db.mjs --with-config` 退出 0、`integrity_check=ok` | 实测产出 50MB 快照 |
| 4 | 健康探针 | ✅ `58c14b8` | `node scripts/health-probe.mjs` 退出 0，异常时退出 1 | 日志 `logs/health-probe.log` |
| 5 | env 模板全量补齐 | ✅ `426c0c3` / `f4ab7a3` | 生产代码 132 个变量，差集仅 OS 变量与注释项 | 布尔写法规则写在文件头 |
| 6 | 诊断日志脱敏 | ✅ `f0f6ed1` | `?token=` 不落 `diagnostics.ndjson` | 复用 safe-url 正则 |
| 7 | 安装白名单放行 `AUTHORS` | ✅ `9b75294` | 象棋从本地源安装成功 | 合规文本 + 纯文本校验 |
| 8 | 围棋自带 KataGo 模型 | ✅ `9b75294` / `d5edb67` | 安装后 `/api/weiqi/ai/status` 报 `model.bin.gz` | 129MB，上限放宽 110/160MB |
| 9 | iframe 双向体验 | ✅ `a839ca0` / `7aee552` | 父页收到 ready + handshake 响应；Esc 可转发 | HTTPS frameguard 放行 |
| 10 | 实验性功能由管控中心管理 | ✅ `ed3ee4b` | 5 项默认关闭；管理员改后 WS 同步 | 皮肤/动画 |
| 11 | 备份/探针加入计划任务 | 🟡 文档已写，待本机落地 | Windows 计划任务每天 03:00 备份、每小时探针 | 见 `docs/ops.md` |

---

## W2 — 已完成（除需人工同步项）

| # | 事项 | 状态 | 交付物 / 说明 |
|---|---|---|---|
| 12 | `RELAY_SECRET` 换强随机串 | ✅ 已执行 | `scripts/rotate-relay-secret-8i.mjs` 通过 SSH 同步本机与 8i，两端 .env 均为 43 位、进程 `--update-env` 重载；健康检查与跨班中继已验证。Cluss 当前未在 8i 运行，其 `CI_BRIDGE_SECRET` 待启用时再同步 |
| 13 | `detect-server` 纳入 PM2 | ✅ | `ecosystem.config.js` 增加可选进程，仅 `DETECT_ENABLED=1` 时纳入（避免证书缺失时重启循环）；`.env.example` 补开关 |
| 14 | pm2-logrotate 保留策略 | ✅ 已本机执行 | `pm2 set pm2-logrotate:retain 7` / `max_size 10M` / `compress true` 已生效并验证 |
| 15 | mesh 内容并入发布说明 | ✅ | `docs/releases/2.0.0.md` 补统一市场/资金桥/银行政策/杠杆期权；`version.json` changelog 已含相关提交 |
| 16 | 端口登记表落仓 | ✅ | 新增 `docs/ports.registry.json`，隧道 10121、frpc 两条 local_port 说明、detect 7998 标注可选 |
| 17 | 一键更新/回滚脚本 | ✅ | `scripts/deploy.mjs`：备份 → 构建 → `startOrReload --update-env` → 健康探针；失败打印回滚命令（不擅自改 git） |
| 18 | `start-prod.bat` 与 PM2 冲突 | ✅ | 改为 PM2 启动 + 健康检查，不再前台直启/`taskkill` 强杀端口 |

::: warning 第 12 项需你操作
密钥轮换涉及两台服务器与 Cluss 的同步，脚本只改本机 `.env`。请在维护窗口执行，
按 `scripts/rotate-relay-secret.mjs` 输出的清单逐项同步后再重启验证。
:::

---

## W3 — 月度维护窗口

| # | 事项 | 现状 | 要做的事 | 验收标准 |
|---|---|---|---|---|
| 19 | `ecosystem.config.js` 去机器专属路径 | frpc/Node/pcagent 写死绝对路径 | 改为 env 或相对路径，提供 `.env.example` 对应项 | 换一台机器可部署 |
| 20 | HTTPS 证书方案 | 仅 mkcert 自签，无续期 | 内网：补根 CA 分发到平板的步骤；公网：certbot 自动续期 | 平板访问 9443 无证书告警 |
| 21 | KataGo 许可原文 | 只有出处表，目录无许可原文 | 放入 MIT / NN License / OpenSSL / MSVC / zlib / bzip2 / Eigen 原文 | 合规审查通过 |
| 22 | 10 张壁纸授权凭证 | NOTICE 已如实写「无法核验」 | 向提供者索取原始下载页 URL / 作者 / 许可并补入 NOTICE | 每件五要素齐全 |
| 23 | gomoku / stock 包内 README | 缺失 | 补「出处与致谢」（iFlyCompass、东方财富接口） | 符合 CLAUDE.md 约定 |
| 24 | WS 封禁旁路 | 旧 token 仍可收发消息 | `chat-server.js:1564` 增加 `status==='disabled'` 拒绝 | 封禁后 WS 立即失效 |
| 25 | `/api/system/set-version` 越权 | 仅信 token 里的 user_id | 改走 `requireAuth + requireAdmin`（查 DB）+ 限流 | 班管 token 不可改版本 |
| 26 | officer 越权面 | 约 20 个端点无 `requirePermission` | 补权限校验或 `requireClassAdmin` | 越权测试全部拒绝 |

---

## Backlog — 条件触发 / 低优先

| # | 事项 | 触发条件 |
|---|---|---|
| 27 | 全局兜底限流 + 跨进程共享 | 出现接口滥用或新公网入口时 |
| 28 | 迁移 down 脚本 | 第一次需要回滚某个迁移时（当前靠 VACUUM 快照） |
| 29 | 迁移幂等性静态门禁 | CI 增加迁移检查时 |
| 30 | `material-you` / 主仓无 README 应用补出处 | 外部审计要求时 |
| 31 | `CHESS_ENGINE_*` / `CI_JWT_SECRET` 强默认 | 桌宠/象棋出现签名问题时 |
| 32 | `start.sh` 端口 5001→20001、`cn.bat` 引用修复 | 新人按文档起步报错时 |
| 33 | `build.bat` 改走 prebuild.js 版本规则 | 有人用 build.bat 发版时 |

---

## 明确接受的风险（不排期）

| 项 | 接受理由 |
|---|---|
| cookie 无 Secure | 纯 HTTP 内网；设置反而会导致 cookie 发不出去 |
| JWT_SECRET HS256 过渡密钥 | 内网可信，且受物理隔离保护 |
| 市场验签未启用 | 本地/受信内网源，逐文件 sha256 已足够 |
| 首装匿名窗口 `users>2` | 内网首次初始化需要；名单本身仅在局域网可见 |
| 999999 硬编码管理员 | 受 `DEV_PASSWORD` 门控，本机未启用 |
| 全站关闭 CSP / frameguard | 阅读器需全屏 iframe 直嵌本站 |
| 无企业微信/邮件告警 | 内网无网关；探针写本地日志，巡检读取 |

---

## 排期调整规则

- 任何「数据丢失」或「服务不可达」事故后，W2 的第 17 项（一键回滚）自动升级到 W1。
- 新增公网入口时，全部「接受的风险」重新评估。
- 每个窗口结束后在本文件更新状态与提交号，不留口头结论。
