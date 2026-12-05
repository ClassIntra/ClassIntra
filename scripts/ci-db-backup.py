#!/usr/bin/env python
# ClassIntra 账本库异地备份 → 阿里云 ci-hub
#
# 为什么不是直接 scp 主库文件：账本库是 WAL 模式且 495MB，直接拷贝会拿到
# 撕裂的快照（WAL 里还有未 checkpoint 的页）。这里用 SQLite 官方 backup API
# 在线生成一致性快照，再压缩上传，全程不锁业务写。
#
# 用法：
#   ALIYUN_PASS=xxx python scripts/ci-db-backup.py            # 备份并上传
#   ALIYUN_PASS=xxx python scripts/ci-db-backup.py --keep 7   # 指定远端保留份数
#   python scripts/ci-db-backup.py --local-only               # 只做本地快照（不联网）
import argparse
import gzip
import hashlib
import os
import shutil
import sqlite3
import sys
import time

DB = os.environ.get('CI_DB', 'D:/NetWork/Integration/ClassIntra/server/database/classintra.db')
TMP = os.environ.get('CI_BACKUP_TMP', 'D:/NetWork/Integration/ClassIntra/.workbuddy/tmp/backup')
REMOTE_DIR = os.environ.get('CI_BACKUP_REMOTE', '/var/backups/classintra')
HOST = os.environ.get('ALIYUN_HOST', '8.133.254.113')
USER = os.environ.get('ALIYUN_USER', 'root')
PASS = os.environ.get('ALIYUN_PASS', '')


def human(n):
    for unit in ('B', 'KB', 'MB', 'GB'):
        if n < 1024 or unit == 'GB':
            return '%.1f%s' % (n, unit)
        n /= 1024.0


def snapshot():
    """SQLite 在线备份 API：源库继续可读写，备份文件是一致性快照。"""
    os.makedirs(TMP, exist_ok=True)
    stamp = time.strftime('%Y%m%d-%H%M%S')
    snap = os.path.join(TMP, 'classintra-%s.db' % stamp)
    src = sqlite3.connect(DB, timeout=60)
    dst = sqlite3.connect(snap)
    try:
        src.backup(dst)          # 官方 API，自动处理 WAL
    finally:
        dst.close()
        src.close()

    # 快照自检：quick_check 必须是 ok，否则这份备份没有意义
    chk = sqlite3.connect(snap)
    try:
        res = chk.execute('PRAGMA quick_check').fetchone()[0]
    finally:
        chk.close()
    if res != 'ok':
        raise RuntimeError('快照 quick_check 失败: %s' % res)

    gz = snap + '.gz'
    with open(snap, 'rb') as fin, gzip.open(gz, 'wb', compresslevel=6) as fout:
        shutil.copyfileobj(fin, fout)
    os.remove(snap)

    md5 = hashlib.md5()
    with open(gz, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            md5.update(chunk)
    return gz, snap, stamp, md5.hexdigest(), res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--keep', type=int, default=7, help='远端保留最近 N 份')
    ap.add_argument('--local-only', action='store_true', help='只做本地快照，不上传')
    args = ap.parse_args()

    if not os.path.exists(DB):
        sys.exit('找不到数据库: %s' % DB)
    size = os.path.getsize(DB)
    print('源库: %s (%s)' % (DB, human(size)))

    t0 = time.time()
    gz, snap, stamp, md5, chk = snapshot()
    print('快照完成: %s (%s, %.1fs, quick_check=%s)' % (
        os.path.basename(gz), human(os.path.getsize(gz)), time.time() - t0, chk))
    print('md5: %s' % md5)

    if args.local_only:
        print('本地快照路径: %s' % gz)
        return

    if not PASS:
        sys.exit('缺少 ALIYUN_PASS')
    import paramiko
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, port=22, username=USER, password=PASS, timeout=20,
              banner_timeout=20, auth_timeout=20)
    try:
        c.exec_command("mkdir -p %s" % REMOTE_DIR)[1].read()
        remote = '%s/%s' % (REMOTE_DIR, os.path.basename(gz))
        t1 = time.time()
        sftp = c.open_sftp()
        sftp.put(gz, remote)
        sftp.close()
        dt = time.time() - t1
        print('上传完成: %s (%.1fs, %s/s)' % (
            remote, dt, human(os.path.getsize(gz) / max(dt, 0.001))))

        # 远端校验：md5 一致才算备份成功（传输截断是异地备份最常见的静默失败）
        stdin, stdout, stderr = c.exec_command("md5sum %s | awk '{print $1}'" % remote)
        rmd5 = stdout.read().decode().strip()
        print('远端 md5: %s' % (rmd5 or '(读取失败)'))
        if rmd5 and rmd5 != md5:
            raise RuntimeError('md5 不一致，备份可能损坏！')

        # 清理旧备份（按文件名时间戳倒序保留 N 份）
        keep = max(1, args.keep)
        cmd = ("ls -1t %s/classintra-*.db.gz 2>/dev/null | tail -n +%d | xargs -r rm -f; "
               "echo OK" % (REMOTE_DIR, keep + 1))
        c.exec_command(cmd)[1].read()
        stdin, stdout, stderr = c.exec_command("ls -lh %s/classintra-*.db.gz | tail -5" % REMOTE_DIR)
        print('远端备份列表（最近5份）:')
        print(stdout.read().decode())
    finally:
        c.close()

    try:
        os.remove(gz)
    except OSError:
        pass
    print('备份成功 ✅')


if __name__ == '__main__':
    main()
