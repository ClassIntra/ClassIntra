#!/usr/bin/env python3
# 部署脚本：上传文件到阿里云并执行部署
import paramiko
import os
import sys
import time

HOST = '8.133.254.113'
USER = 'root'
PASSWORD = 'Kjtpcyb07'
REMOTE_DIR = '/opt/ci-hub'

LOCAL_FILES = [
    (r'D:\NetWork\Integration\ClassIntra\ci-tunnel\ci-hub-market-cache.js', 'ci-hub-market-cache.js'),
    (r'D:\NetWork\Integration\ClassIntra\scripts\aliyun-deploy-market-cache.sh', 'aliyun-deploy-market-cache.sh'),
]

def ssh_connect():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(HOST, username=USER, password=PASSWORD, timeout=30)
    return client

def upload_files(client):
    sftp = client.open_sftp()
    try:
        # 确保远程目录存在
        try:
            sftp.stat(REMOTE_DIR)
        except IOError:
            sftp.mkdir(REMOTE_DIR)
        
        for local_path, remote_name in LOCAL_FILES:
            remote_path = f'{REMOTE_DIR}/{remote_name}'
            print(f'Upload {local_path} -> {remote_path}')
            sftp.put(local_path, remote_path)
            print(f'  [OK] Done ({os.path.getsize(local_path)} bytes)')
    finally:
        sftp.close()

def run_deploy(client):
    print('\n=== Run Deploy Script ===')
    stdin, stdout, stderr = client.exec_command(f'cd {REMOTE_DIR} && bash aliyun-deploy-market-cache.sh', timeout=300)
    
    # 实时输出
    for line in stdout:
        try:
            print(line.rstrip())
        except UnicodeEncodeError:
            print(line.rstrip().encode('ascii', 'replace').decode('ascii'))
    for line in stderr:
        try:
            print(f'STDERR: {line.rstrip()}')
        except UnicodeEncodeError:
            print(f'STDERR: {line.rstrip().encode("ascii", "replace").decode("ascii")}')
    
    exit_code = stdout.channel.recv_exit_status()
    return exit_code

def verify_service(client):
    print('\n=== Verify Service ===')
    stdin, stdout, stderr = client.exec_command('systemctl is-active ci-hub-market-cache', timeout=30)
    status = stdout.read().decode().strip()
    print(f'Service status: {status}')
    
    stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/health', timeout=30)
    health = stdout.read().decode().strip()
    print(f'Health check: {health}')
    
    stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/api/stock/market | head -c 200', timeout=30)
    market = stdout.read().decode().strip()
    print(f'Market data sample: {market[:200]}...')

def main():
    print(f'Connecting {USER}@{HOST}...')
    client = ssh_connect()
    print('[OK] Connected')
    
    try:
        upload_files(client)
        exit_code = run_deploy(client)
        if exit_code == 0:
            print('\n[OK] Deploy successful!')
            verify_service(client)
        else:
            print(f'\n[FAIL] Deploy failed (exit code: {exit_code})')
            sys.exit(1)
    finally:
        client.close()

if __name__ == '__main__':
    main()