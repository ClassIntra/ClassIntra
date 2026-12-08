# 8i 跨班通道恢复（2026-12-01 重写：专线版）
# ============================================================
# 为什么重写：上一版（同名，内文却是 Tailscale 版）会把
#   app_config.xueyuan-mesh.peers 改回 http://100.99.237.111:9001，
#   并删掉所有 172.21.180.* 记录 —— 但 8i -> 18i 的 Tailscale IPv4 根本不通，
#   IPv6 走 DERP 洛杉矶实测 1.5-14s，证券 stock_proxy 20 秒超时，学生端「加载不出来」。
#
# 现在的分流政策（docs/xy-mesh.md 第七节）：
#   组网命令（证券/银行/exchange_*）+ 跨班支付 -> 计费专线 172.21.180.x:9001（74ms）
#   媒体/云盘/同步 -> PEER_MEDIA_BASES 的 Tailscale（大流量免费，绝不动）
#   全套 mesh 命令仅 1.3MB/h，30 天 < 1GB ≈ ¥0.7，预算内。
#
# 用法（在 8i 上）：
#   powershell -ExecutionPolicy Bypass -File D:\NetWork\ClassIntra\scripts\ci-8i-channel-recover.ps1
#   -SkipRestart   只改配置不重启（改完下次重启生效）
# 日志：D:\NetWork\ClassIntra\server\logs\channel-recover.log

param([switch]$SkipRestart)

$ErrorActionPreference = 'Stop'
$Root  = 'D:\NetWork\ClassIntra'
$Node  = 'C:\Program Files\nodejs\node.exe'
$Pm2   = 'C:\Users\iflytek\AppData\Roaming\npm\pm2.cmd'
$LogDir = Join-Path $Root 'server\logs'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$Log = Join-Path $LogDir 'channel-recover.log'

function Write-Log($m) {
  $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $m
  Write-Host $line
  Add-Content -Path $Log -Value $line -Encoding UTF8
}

Write-Log '=== 8i 跨班通道恢复开始（专线版）==='

# 1. 先验专线可达。2026-12-08 起专线可能长时间断（ping 100% 丢包），
#    此时绝不能把 peers 写回专线 —— 那会让 8 班证券全部 20s 超时。
#    改为：专线不通 -> 自动验证 Tailscale IPv6 -> 切 IPv6 兜底。
$ok = $false
try { $ok = Test-NetConnection -ComputerName '172.21.180.10' -Port 9001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { $ok = $false }
$Fallback = 'none'
if (-not $ok) {
  # 2026-12-08：专线欠费断线成为常态。兜底优先级：
  #   ① 云端 STCP（127.0.0.1:17001，经阿里云上海中转，≈55ms，免费）—— 最快
  #   ② Tailscale IPv6（≈4.2s，慢但能通）
  Write-Log 'WARN 172.21.180.10:9001 不通，寻找免费兜底通道'

  # 云隧道口不存在时先拉起 8i 的 frpc（8i 重启后 PM2 复原会丢 ci-relay-8i）
  $cloud = $false
  try { $cloud = Test-NetConnection -ComputerName '127.0.0.1' -Port 17001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { $cloud = $false }
  if (-not $cloud) {
    Write-Log 'WARN 云隧道口 17001 不存在，尝试启动 ci-relay-8i'
    & (Join-Path $Root 'ci-tunnel\8i-start-frpc.cmd') | Out-Null
    Start-Sleep -Seconds 8
    try { $cloud = Test-NetConnection -ComputerName '127.0.0.1' -Port 17001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { $cloud = $false }
  }

  if ($cloud) {
    Write-Log 'OK 云隧道 127.0.0.1:17001 可达（免费，≈55ms），优先使用'
    $Fallback = 'cloud'
  } else {
    Write-Log 'WARN 云隧道不可用，退而求其次试 Tailscale IPv6'
    $v6ok = $false
    try { $v6ok = Test-NetConnection -ComputerName 'fd7a:115c:a1e0::9901:edbe' -Port 9001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { $v6ok = $false }
    if ($v6ok) { Write-Log 'OK Tailscale IPv6 可达，切换为兜底通道'; $Fallback = 'ipv6' }
    else { Write-Log 'FATAL 专线、云隧道、Tailscale IPv6 全不通。先查 wwnet 欠费与 tailscaled 状态。'; exit 1 }
  }
} else {
  Write-Log 'OK 专线 172.21.180.10:9001 可达'
}

# 2. 组网命令通道（证券/银行）-> 专线（断线时按云 > IPv6 顺序兜底）
if ($Fallback -eq 'cloud') {
  & $Node (Join-Path $Root 'scripts\_8i-peers-to-cloud.cjs') --apply
  if ($LASTEXITCODE -ne 0) { Write-Log 'FATAL 改写 xueyuan-mesh.peers 为云通道失败'; exit 1 }
  Write-Log 'OK xueyuan-mesh.peers -> http://127.0.0.1:17001'
} elseif ($Fallback -eq 'ipv6') {
  & $Node (Join-Path $Root 'scripts\_8i-peers-to-ipv6.cjs') --apply
  if ($LASTEXITCODE -ne 0) { Write-Log 'FATAL 改写 xueyuan-mesh.peers 为 IPv6 失败'; exit 1 }
  Write-Log 'OK xueyuan-mesh.peers -> http://[fd7a:115c:a1e0::9901:edbe]:9001'
} else {
  & $Node (Join-Path $Root 'scripts\_8i-use-wwnet.cjs') --apply
  if ($LASTEXITCODE -ne 0) { Write-Log 'FATAL 改写 xueyuan-mesh.peers 失败'; exit 1 }
  Write-Log 'OK xueyuan-mesh.peers -> http://172.21.180.10:9001'
}

# 3. 对端登记（跨班支付/红包）-> 专线主地址 + Tailscale 兜底；媒体键不动
#    注意：WALLET_PEERS 由 _8i-fix-channels.cjs 写入，专线断时它仍保留 Tailscale 兜底，
#    不需要改动；只有 peers 是单点，必须切。
if (-not $Fallback) {
  & $Node (Join-Path $Root 'scripts\_8i-fix-channels.cjs') --apply
  Write-Log 'OK WALLET_PEERS 已指向专线（PEER_MEDIA_BASES 保持 Tailscale）'
} else {
  Write-Log 'SKIP WALLET_PEERS 已含 Tailscale 兜底，专线断时不改写'
}

# 4. 重启生效
if ($SkipRestart) {
  Write-Log 'SKIP 未重启，配置在下次重启后生效'
  exit 0
}
& $Pm2 restart classintra-server
Write-Log 'OK 已重启 classintra-server，等待 12 秒'
Start-Sleep -Seconds 12

# 5. 端到端验证券（/overview、/market 应在 100-900ms）
Push-Location (Join-Path $Root 'server')
try {
  & $Node (Join-Path $Root 'scripts\_8i-stock-timing.cjs')
} finally {
  Pop-Location
}

Write-Log '=== 完成：上面若全部 OK 且耗时 < 1s，说明通道正常 ==='
