#!/usr/bin/env python
# 阿里云 ECS 远程执行助手（密码认证，供自动化脚本复用）
# 用法：
#   ALIYUN_PASS=xxx python scripts/aliyun-ssh.py "uname -a"
#   ALIYUN_PASS=xxx python scripts/aliyun-ssh.py --put 本地路径 远端路径
#   ALIYUN_PASS=xxx python scripts/aliyun-ssh.py --script 本地sh脚本
import os
import sys
import paramiko

HOST = os.environ.get('ALIYUN_HOST', '8.133.254.113')
USER = os.environ.get('ALIYUN_USER', 'root')
PASS = os.environ.get('ALIYUN_PASS', '')
PORT = int(os.environ.get('ALIYUN_PORT', '22'))


def connect():
    if not PASS:
        sys.exit('缺少 ALIYUN_PASS 环境变量')
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, port=PORT, username=USER, password=PASS,
              timeout=20, banner_timeout=20, auth_timeout=20)
    return c


def run(c, cmd, timeout=1800):
    # 用 paramiko 标准 exec_command + read()：手写 recv 循环在 exit_status 先就绪时
    # 会漏读缓冲区，表现为「命令明明有输出却拿到空字符串」。
    stdin, stdout, stderr = c.exec_command(cmd, timeout=timeout)
    out = stdout.read().decode('utf-8', 'replace')
    err = stderr.read().decode('utf-8', 'replace')
    code = stdout.channel.recv_exit_status()
    return code, out, err


def main():
    args = sys.argv[1:]
    if not args:
        sys.exit('用法: aliyun-ssh.py <命令> | --put <本地> <远端> | --script <本地>')
    c = connect()
    try:
        if args[0] == '--put':
            sftp = c.open_sftp()
            sftp.put(args[1], args[2])
            sftp.close()
            print('UPLOADED', args[1], '->', args[2])
        elif args[0] == '--sh':
            # 本地 shell 脚本 → base64 → 远端 base64 -d | bash。
            # 彻底绕开多层引号转义（PowerShell/bash/paramiko 三层嵌套的经典坑）。
            import base64
            with open(args[1], 'rb') as f:
                b64 = base64.b64encode(f.read()).decode('ascii')
            code, out, err = run(c, "echo %s | base64 -d | bash" % b64, timeout=1800)
            sys.stdout.write(out)
            if err:
                sys.stderr.write(err)
            sys.exit(code)
        else:
            code, out, err = run(c, args[0])
            sys.stdout.write(out)
            if err:
                sys.stderr.write(err)
            sys.exit(code)
    finally:
        c.close()


if __name__ == '__main__':
    main()
