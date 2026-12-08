#!/usr/bin/env python3
# Restart cloud cache service and verify
import paramiko
import time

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
        # Restart cloud service
        safe_print('\n=== Restart cloud cache service ===')
        stdin, stdout, stderr = client.exec_command('systemctl restart ci-hub-market-cache', timeout=30)
        exit_code = stdout.channel.recv_exit_status()
        safe_print(f'Restart exit code: {exit_code}')
        
        time.sleep(3)
        
        # Verify
        safe_print('\n=== Verify ===')
        stdin, stdout, stderr = client.exec_command('systemctl is-active ci-hub-market-cache', timeout=30)
        status = stdout.read().decode().strip()
        safe_print(f'Service status: {status}')
        
        stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/health', timeout=30)
        health = stdout.read().decode().strip()
        safe_print(f'Health: {health}')
        
        stdin, stdout, stderr = client.exec_command('curl -s --max-time 10 http://127.0.0.1:8080/api/stock/market | head -c 300', timeout=30)
        market = stdout.read().decode().strip()
        safe_print(f'Market sample: {market[:300]}...')
        
    finally:
        client.close()

if __name__ == '__main__':
    main()