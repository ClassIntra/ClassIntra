# 数据库目录（自动生成，不要直接拷 .db）

本目录**不需要部署者放文件**：首次启动自动创建 `classintra.db` 并运行迁移（`server/src/utils/migration-runner.js`）。

## 注意

- 库启用 `journal_mode=WAL`，同目录会有 `-wal` / `-shm` 文件。
- **不要用 `cp classintra.db` 备份**——会漏掉尚未 checkpoint 的提交，得到不一致快照。
  用 `node scripts/backup-db.mjs --with-config`（内部 `VACUUM INTO` + `integrity_check`）。
- 恢复前必须停掉所有 PM2 进程，替换 `.db` 并删除残留的 `-wal` / `-shm`，再启动。
- 完整步骤见 `docs/ops.md` 与 `deploy` 文档。
