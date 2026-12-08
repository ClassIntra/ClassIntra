#!/usr/bin/env python3
# 查看服务日志
import paramiko
import sys

HOST = '8.133.254.113'
USER = 'root'
PASSWORD = 'Kjtpcyb07'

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
        safe_print('\n=== Service Logs (journalctl) ===')
        stdin, stdout, stderr = client.exec_command('journalctl -u ci-hub-market-cache -n 30 --no-pager', timeout=30)
        for line in stdout:
            safe_print(f'  {line.rstrip()}')
        
        safe_print('\n=== Test Node Script Directly ===')
        stdin, stdout, stderr = client.exec_command('cd /opt/ci-hub && node ci-hub-market-cache.js', timeout=30)
        for line in stdout:
            safe_print(f'  {line.rstrip()}')
        for line in stderr:
            safe_print(f'  ERR: {line.rstrip()}')
        
    finally:
        client.close()

if __name__ == '__main__':
    main()