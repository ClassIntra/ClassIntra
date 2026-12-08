#!/usr/bin/env python3
# 重新上传修复后的文件并重启服务
import paramiko
import sys

HOST = '8.133.254.113'
USER = 'root'
PASSWORD = 'Kjtpcyb07'
REMOTE_DIR = '/opt/ci-hub'

def ssh_connect():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, username=USER, password=PASSWORD, timeout=30)
    return client

def safe_print(text):
    try:
        print(text)
    except UnicodeEncodeError:
        print(text.encode('ascii', 'replace').decode('ascii'))

def main():
    print(f'Connecting {USER}@{HOST}...')
    client = ssh_connect()
    print('[OK] Connected')
    
    try:
        # 上传修复后的文件
        sftp = client.open_sftp()
        local_path = r'D:\NetWork\Integration\ClassIntra\ci-tunnel\ci-hub-market-cache.js'
        remote_path = f'{REMOTE_DIR}/ci-hub-market-cache.js'
        safe_print(f'Upload {local_path} -> {remote_path}')
        sftp.put(local_path, remote_path)
        sftp.close()
        safe_print('[OK] File uploaded')
        
        # 重启服务
        safe_print('\n=== Restart Service ===')
        stdin, stdout, stderr = client.exec_command('systemctl restart ci-hub-market-cache', timeout=30)
        exit_code = stdout.channel.recv_exit_status()
        safe_print(f'Restart exit code: {exit_code}')
        
        # 等待启动
        import time
        time.sleep(3)
        
        # 验证
        safe_print('\n=== Verify ===')
        stdin, stdout, stderr = client.exec_command('systemctl is-active ci-hub-market-cache', timeout=30)
        status = stdout.read().decode().strip()
        safe_print(f'Service status: {status}')
        
        stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/health', timeout=30)
        health = stdout.read().decode().strip()
        safe_print(f'Health: {health}')
        
        stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/api/stock/market | head -c 200', timeout=30)
        market = stdout.read().decode().strip()
        safe_print(f'Market sample: {market[:200]}...')
        
    finally:
        client.close()

if __name__ == '__main__':
    main()