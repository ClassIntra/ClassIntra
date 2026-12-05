#!/bin/bash
# 云端备份完整性演练：把最新的备份真的解出来、跑 SQLite 完整性检查、核对核心表行数。
#
# 为什么必须做：异地备份最常见的失败不是「没传上去」，而是「传上去的是坏文件」或
# 「能解压但库结构/页损坏」。这类问题在真出事之前完全看不出来 —— 只有真的恢复一次
# 才知道备份值不值得信任。
#
# 由 cron 每周执行；结果写 /var/lib/ci-hub/backup-verify.log，
# 失败时额外写 ALERT 文件（下次巡检时会被发现）。
set -u
BK_DIR=/var/backups/classintra
LIB=/var/lib/ci-hub
WORK=/var/tmp/ci-verify
LOG=$LIB/backup-verify.log
ALERT=$LIB/ALERT

mkdir -p "$LIB" "$WORK"

if ! command -v sqlite3 >/dev/null 2>&1; then
  echo "[$(date '+%F %T')] 安装 sqlite3…" >> "$LOG"
  dnf install -y sqlite >/dev/null 2>&1 || { echo "[$(date '+%F %T')] 无法安装 sqlite3，演练中止" >> "$LOG"; exit 1; }
fi

LATEST=$(ls -1t "$BK_DIR"/classintra-*.db.gz 2>/dev/null | head -1)
if [ -z "$LATEST" ]; then
  echo "[$(date '+%F %T')] ✗ 没有任何备份文件" >> "$LOG"
  echo "no backup" > "$ALERT"
  exit 1
fi

rm -f "$WORK/verify.db"
if ! gzip -dc "$LATEST" > "$WORK/verify.db"; then
  echo "[$(date '+%F %T')] ✗ 解压失败: $LATEST" >> "$LOG"
  echo "gunzip failed: $LATEST" > "$ALERT"
  exit 1
fi

SIZE=$(du -h "$WORK/verify.db" | cut -f1)
INTEG=$(sqlite3 "$WORK/verify.db" 'PRAGMA integrity_check;' 2>&1 | head -3)
USERS=$(sqlite3 "$WORK/verify.db" "SELECT COUNT(*) FROM users;" 2>/dev/null)
ORDERS=$(sqlite3 "$WORK/verify.db" "SELECT COUNT(*) FROM stock_orders;" 2>/dev/null)
TXS=$(sqlite3 "$WORK/verify.db" "SELECT COUNT(*) FROM xy_ledger_transactions;" 2>/dev/null)
STAMP=$(date '+%F %T')

if [ "$INTEG" = "ok" ]; then
  echo "[$STAMP] ✓ 恢复演练通过 | $(basename "$LATEST") | 解开 $SIZE | users=$USERS orders=$ORDERS ledger_tx=$TXS | integrity=ok" >> "$LOG"
  rm -f "$ALERT"
  OK=1
else
  echo "[$STAMP] ✗ 完整性检查失败 | $(basename "$LATEST") | $INTEG" >> "$LOG"
  echo "integrity check failed on $LATEST: $INTEG" > "$ALERT"
  OK=0
fi

rm -f "$WORK/verify.db"

# 只保留最近 30 行日志，避免无限增长
tail -30 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"

echo "--- 最近演练记录 ---"
tail -5 "$LOG"
[ "$OK" = "1" ] && echo "RESULT: PASS" || echo "RESULT: FAIL"
