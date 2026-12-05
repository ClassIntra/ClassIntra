#!/bin/bash
# 阿里云 ci-hub：安装 frps（自建组网中继服务端）
# 端口规划：7001 frps 控制 | 17000-17100 远端映射
# ⚠️ GitHub releases 从阿里云上海直连只有 ~36KB/s，必须走国内加速镜像
set -u
FRP_VER=v0.72.0
FRP_TGZ=frp_${FRP_VER#v}_linux_amd64.tar.gz
GH_PATH="github.com/fatedier/frp/releases/download/${FRP_VER}/${FRP_TGZ}"
FRP_TOKEN="rV8oYjqtoKhx0Z8ZvTAYj8f0bU_4tvYL"

echo "=== 1. 下载 frp ${FRP_VER}（多镜像回退） ==="
mkdir -p /opt/frp-dl && cd /opt/frp-dl
ok=0
for base in "https://gh-proxy.com/https://" "https://ghfast.top/https://" "https://"; do
  echo "  尝试 $base"
  if curl -fL --retry 1 -m 180 -o "$FRP_TGZ.part" "${base}${GH_PATH}" 2>/dev/null; then
    sz=$(stat -c%s "$FRP_TGZ.part" 2>/dev/null || echo 0)
    if [ "$sz" -gt 5000000 ]; then
      mv "$FRP_TGZ.part" "$FRP_TGZ"; ok=1
      echo "  ✓ 下载成功 $(du -h "$FRP_TGZ" | cut -f1)"
      break
    else
      echo "  ✗ 体积异常 ${sz}B，换下一个"
      rm -f "$FRP_TGZ.part"
    fi
  else
    echo "  ✗ 失败"
    rm -f "$FRP_TGZ.part"
  fi
done
[ "$ok" = "1" ] || { echo "全部镜像失败"; exit 1; }

echo
echo "=== 2. 安装二进制 ==="
tar -xzf "$FRP_TGZ"
install -m 755 "frp_${FRP_VER#v}_linux_amd64/frps" /usr/local/bin/frps
install -m 755 "frp_${FRP_VER#v}_linux_amd64/frpc" /usr/local/bin/frpc
/usr/local/bin/frps --version

echo
echo "=== 3. 配置 ==="
mkdir -p /etc/frp /var/log/frp
cat > /etc/frp/frps.toml <<EOF
# CI 组网中继：只承担小包强实时流量（下单/支付/结算命令）。
# 大流量（行情快照、媒体、同步）仍走 Tailscale —— 3Mbps 带宽扛不住全量。
bindAddr = "0.0.0.0"
bindPort = 7001

auth.method = "token"
auth.token = "${FRP_TOKEN}"

# 只允许预先约定的远端端口段，防止被当成任意端口跳板
allowPorts = [
  { start = 17000, end = 17100 }
]

# 管理面板只监听本地，需要时走 ssh 隧道查看
webServer.addr = "127.0.0.1"
webServer.port = 7500
webServer.user = "ciadmin"
webServer.password = "CiFrp_2026_hub"

log.to = "/var/log/frp/frps.log"
log.level = "info"
log.maxDays = 7

transport.maxPoolCount = 8
transport.tcpMux = true
EOF

echo
echo "=== 4. systemd 服务 ==="
cat > /etc/systemd/system/frps.service <<'EOF'
[Unit]
Description=frp server (CI mesh relay)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/frps -c /etc/frp/frps.toml
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable frps >/dev/null 2>&1
systemctl restart frps
sleep 2
echo "服务状态: $(systemctl is-active frps)"
echo "监听端口:"
ss -lntp | grep -E ':7001|:7500' || echo "  (未监听)"

echo
echo "=== 5. 日志尾部 ==="
tail -6 /var/log/frp/frps.log 2>/dev/null || journalctl -u frps -n 8 --no-pager
