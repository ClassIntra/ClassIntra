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

# 1. 先验专线可达。不通就别动配置 —— 改了只会更糟。
$ok = $false
try { $ok = Test-NetConnection -ComputerName '172.21.180.10' -Port 9001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { $ok = $false }
if (-not $ok) {
  Write-Log 'FATAL 172.21.180.10:9001 不通。先查 wwnet 隧道状态与账单余额（余额不足会断），不要改配置。'
  exit 1
}
Write-Log 'OK 专线 172.21.180.10:9001 可达'

# 2. 组网命令通道（证券/银行）-> 专线
& $Node (Join-Path $Root 'scripts\_8i-use-wwnet.cjs') --apply
if ($LASTEXITCODE -ne 0) { Write-Log 'FATAL 改写 xueyuan-mesh.peers 失败'; exit 1 }
Write-Log 'OK xueyuan-mesh.peers -> http://172.21.180.10:9001'

# 3. 对端登记（跨班支付/红包）-> 专线主地址 + Tailscale 兜底；媒体键不动
& $Node (Join-Path $Root 'scripts\_8i-fix-channels.cjs') --apply
Write-Log 'OK WALLET_PEERS 已指向专线（PEER_MEDIA_BASES 保持 Tailscale）'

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
