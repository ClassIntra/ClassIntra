#!/bin/bash
# 阿里云 ci-hub：部署市场数据缓存服务
# 用法：bash aliyun-deploy-market-cache.sh
set -u

echo "=== 1. 安装 Node.js（如果未安装） ==="
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - 2>/dev/null
  apt-get install -y nodejs 2>/dev/null || yum install -y nodejs 2>/dev/null
fi
node --version

echo
echo "=== 2. 创建服务目录 ==="
mkdir -p /opt/ci-hub

echo
echo "=== 3. 部署缓存服务 ==="
# 从本地 scp 上传，或从 git 拉取
# 这里假设文件已上传到 /opt/ci-hub/
if [ ! -f /opt/ci-hub/ci-hub-market-cache.js ]; then
  echo "⚠️  ci-hub-market-cache.js 未找到，请先 scp 上传"
  echo "  scp ci-tunnel/ci-hub-market-cache.js root@8.133.254.113:/opt/ci-hub/"
  exit 1
fi

echo
echo "=== 4. 安装依赖 ==="
cd /opt/ci-hub
npm init -y >/dev/null 2>&1
npm install express 2>/dev/null || echo "(express may already be installed)"

echo
echo "=== 5. systemd 服务 ==="
cat > /etc/systemd/system/ci-hub-market-cache.service <<'EOF'
[Unit]
Description=CI Hub Market Data Cache
After=network-online.target frps.service
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/ci-hub
ExecStart=/usr/bin/node /opt/ci-hub/ci-hub-market-cache.js
Restart=always
RestartSec=3
Environment=PORT=8080
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable ci-hub-market-cache >/dev/null 2>&1
systemctl restart ci-hub-market-cache
sleep 2
echo "服务状态: $(systemctl is-active ci-hub-market-cache)"

echo
echo "=== 6. 验证 ==="
curl -s http://127.0.0.1:8080/health | python3 -m json.tool 2>/dev/null || curl -s http://127.0.0.1:8080/health
echo
echo "=== 7. 防火墙 ==="
# 只允许校园 IP 段访问（8i 和 18i）
# 8i: 172.21.180.11, 18i: 172.21.180.10
# 通过阿里云安全组配置，这里只做本地提示
echo "⚠️  请在阿里云安全组中开放 8080 端口，仅允许 172.21.180.0/24 访问"
echo "  或者通过 STCP 隧道暴露（更安全）"