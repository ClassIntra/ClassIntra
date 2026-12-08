#!/usr/bin/env python3
# 重启 18i 的 frpc（需在 18i 本机运行，或通过 SSH）
import paramiko
import sys

# 18i 地址 - 尝试多个可能的地址
HOSTS = [
    '100.99.237.111',  # Tailscale IP
    '172.21.180.10',   # wwnet IP
]
USER = 'iflytek'  # 18i 的用户名（根据实际情况调整）
PASSWORD = 'Kjtpcyb07'  # 尝试同密码

LOCAL_FRP_CONFIG = r'D:\NetWork\Integration\ClassIntra\ci-tunnel\frpc-18i.toml'
REMOTE_FRP_CONFIG = '/home/iflytek/ci-tunnel/frpc-18i.toml'  # 调整为实际路径

def try_connect(host):
    try:
        client = paramiko.SSHClient()
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        client.connect(host, username=USER, password=PASSWORD, timeout=10)
        return client
    except Exception as e:
        return None

def safe_print(text):
    try:
        print(text)
    except UnicodeEncodeError:
        print(text.encode('ascii', 'replace').decode('ascii'))

def main():
    safe_print('=== Restart frpc on 18i ===')
    
    # 上传配置到 18i
    client = None
    for host in HOSTS:
        safe_print(f'Trying {host}...')
        client = try_connect(host)
        if client:
            safe_print(f'[OK] Connected to 18i at {host}')
            break
    
    if not client:
        safe_print('[FAIL] Cannot connect to 18i via SSH')
        safe_print('Please run on 18i manually:')
        safe_print('  1. Copy frpc-18i.toml to 18i ci-tunnel dir')
        safe_print('  2. pm2 restart ci-relay-18i (or your frpc pm2 name)')
        return
    
    try:
        # 上传 frpc 配置
        sftp = client.open_sftp()
        try:
            sftp.stat('/home/iflytek/ci-tunnel')
        except IOError:
            sftp.mkdir('/home/iflytek/ci-tunnel')
        safe_print(f'Upload frpc config...')
        sftp.put(LOCAL_FRP_CONFIG, REMOTE_FRP_CONFIG)
        sftp.close()
        safe_print('[OK] Config uploaded')
        
        # 重启 frpc（假设用 pm2 管理，名为 ci-relay-18i）
        safe_print('\n=== Restart frpc ===')
        stdin, stdout, stderr = client.exec_command('pm2 restart ci-relay-18i 2>/dev/null || pm2 restart frpc-18i 2>/dev/null || echo "pm2 restart failed, trying manual"', timeout=30)
        for line in stdout:
            safe_print(f'  {line.rstrip()}')
        
        # 等待
        import time
        time.sleep(3)
        
        # 检查 frpc 状态
        stdin, stdout, stderr = client.exec_command('pm2 list | grep -E "ci-relay|frpc"', timeout=30)
        for line in stdout:
            safe_print(f'  {line.rstrip()}')
        
    finally:
        client.close()

if __name__ == '__main__':
    main()