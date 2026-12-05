#!/bin/bash
# 阿里云 ci-hub 基础准备（幂等，可反复执行）
set -u
echo "=== 1. 主机名 ==="
hostnamectl set-hostname ci-hub 2>/dev/null || echo "(跳过)"
hostname

echo
echo "=== 2. 内核/发行版 ==="
. /etc/os-release; echo "$PRETTY_NAME"
uname -r

echo
echo "=== 3. BBR 拥塞控制 ==="
cur=$(sysctl -n net.ipv4.tcp_congestion_control)
echo "当前: $cur"
if [ "$cur" != "bbr" ]; then
  cat > /etc/sysctl.d/99-ci-hub.conf <<'EOF'
# CI 中转节点：小包低延迟优先
net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr
net.ipv4.tcp_fastopen = 3
net.ipv4.tcp_slow_start_after_idle = 0
net.core.somaxconn = 1024
EOF
  sysctl --system >/dev/null 2>&1
  echo "已启用: $(sysctl -n net.ipv4.tcp_congestion_control)"
else
  echo "已是 bbr"
fi

echo
echo "=== 4. swap（1G，防止小内存 OOM） ==="
if [ ! -f /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10 >/dev/null
  echo "swap 已创建 1G"
else
  echo "swap 已存在: $(free -m | awk '/Swap/{print $2"MB"}')"
fi

echo
echo "=== 5. 下载源连通性 ==="
for u in https://github.com https://mirrors.aliyun.com https://ghproxy.net https://gitee.com; do
  code=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$u" 2>/dev/null)
  echo "  $u -> ${code:-timeout}"
done

echo
echo "=== 6. 现有服务 ==="
systemctl list-units --type=service --state=running --no-pager --no-legend 2>/dev/null | awk '{print "  "$1}' | head -12
