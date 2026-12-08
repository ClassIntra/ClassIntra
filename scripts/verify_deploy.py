#!/usr/bin/env python3
# 验证部署脚本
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
        # 等待服务完全启动
        import time
        time.sleep(3)
        
        print('\n=== Verify Service ===')
        stdin, stdout, stderr = client.exec_command('systemctl is-active ci-hub-market-cache', timeout=30)
        status = stdout.read().decode().strip()
        safe_print(f'Service status: {status}')
        
        stdin, stdout, stderr = client.exec_command('systemctl status ci-hub-market-cache --no-pager', timeout=30)
        for line in stdout:
            safe_print(f'  {line.rstrip()}')
        
        stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/health', timeout=30)
        health = stdout.read().decode().strip()
        safe_print(f'Health check: {health}')
        
        stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/api/stock/market | head -c 300', timeout=30)
        market = stdout.read().decode().strip()
        safe_print(f'Market data sample: {market[:300]}...')
        
        stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/api/stock/market | python3 -c "import sys,json; d=json.load(sys.stdin); print(len(d.get(\"list\",[])), \"stocks\")" 2>/dev/null || echo "parse error"', timeout=30)
        count = stdout.read().decode().strip()
        safe_print(f'Stock count: {count}')
        
        # 测试透传
        stdin, stdout, stderr = client.exec_command('curl -s http://127.0.0.1:8080/api/stock/overview', timeout=30)
        overview = stdout.read().decode().strip()
        safe_print(f'Passthrough test (overview): {overview[:200]}...')
        
    finally:
        client.close()

if __name__ == '__main__':
    main()