#!/bin/bash
# 在云端安装「备份恢复演练」并挂周计划（自安装：内容内嵌，避免依赖上传通道）
set -u

cat > /usr/local/bin/ci-verify-backup <<'EOSCRIPT'
#!/bin/bash
# 云端备份完整性演练：把最新备份真的解出来、跑 SQLite 完整性检查、核对核心表行数。
# 异地备份最常见的失败不是「没传上去」，而是「传上去了但文件损坏/库结构坏」——
# 只有真的恢复一次才知道备份值不值得信任。
set -u
BK_DIR=/var/backups/classintra
LIB=/var/lib/ci-hub
WORK=/var/tmp/ci-verify
LOG=$LIB/backup-verify.log
ALERT=$LIB/ALERT

mkdir -p "$LIB" "$WORK"

if ! command -v sqlite3 >/dev/null 2>&1; then
  dnf install -y sqlite >/dev/null 2>&1 || { echo "[$(date '+%F %T')] 无法安装 sqlite3，演练中止" >> "$LOG"; exit 1; }
fi

LATEST=$(ls -1t "$BK_DIR"/classintra-*.db.gz 2>/dev/null | head -1)
if [ -z "$LATEST" ]; then
  echo "[$(date '+%F %T')] X 没有任何备份文件" >> "$LOG"
  echo "no backup" > "$ALERT"
  exit 1
fi

rm -f "$WORK/verify.db"
if ! gzip -dc "$LATEST" > "$WORK/verify.db"; then
  echo "[$(date '+%F %T')] X 解压失败: $LATEST" >> "$LOG"
  echo "gunzip failed: $LATEST" > "$ALERT"
  exit 1
fi

SIZE=$(du -h "$WORK/verify.db" | cut -f1)
INTEG=$(sqlite3 "$WORK/verify.db" 'PRAGMA integrity_check;' 2>&1 | head -1)
USERS=$(sqlite3 "$WORK/verify.db" "SELECT COUNT(*) FROM users;" 2>/dev/null)
ORDERS=$(sqlite3 "$WORK/verify.db" "SELECT COUNT(*) FROM stock_orders;" 2>/dev/null)
TXS=$(sqlite3 "$WORK/verify.db" "SELECT COUNT(*) FROM xy_ledger_transactions;" 2>/dev/null)
STAMP=$(date '+%F %T')
OK=0

if [ "$INTEG" = "ok" ]; then
  echo "[$STAMP] OK 恢复演练通过 | $(basename "$LATEST") | $SIZE | users=$USERS orders=$ORDERS ledger_tx=$TXS | integrity=ok" >> "$LOG"
  rm -f "$ALERT"
  OK=1
else
  echo "[$STAMP] FAIL 完整性失败 | $(basename "$LATEST") | $INTEG" >> "$LOG"
  echo "integrity failed: $LATEST $INTEG" > "$ALERT"
fi

rm -f "$WORK/verify.db"
tail -30 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
[ "$OK" = "1" ] && echo "RESULT: PASS" || echo "RESULT: FAIL"
EOSCRIPT

chmod +x /usr/local/bin/ci-verify-backup

# 每周日 04:00 演练（备份是每日 03:20，演练排在它之后）
( crontab -l 2>/dev/null | grep -v 'ci-verify-backup' ; \
  echo '0 4 * * 0 /usr/local/bin/ci-verify-backup >> /var/lib/ci-hub/cron.log 2>&1' ) | crontab -

echo "=== 已安装 ==="
ls -l /usr/local/bin/ci-verify-backup
echo "=== 当前计划任务 ==="
crontab -l
echo "=== 立即跑一次 ==="
/usr/local/bin/ci-verify-backup
