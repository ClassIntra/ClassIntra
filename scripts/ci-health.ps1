# ClassIntra 健康体检（18i 本机 + 8i 跨班链路）
# 用法：powershell -File scripts\ci-health.ps1
# 判读：全部 OK 即两端核心链路正常；DOWN 项看 ci-tunnel\server-guard.log 与 8i 的 watchdog.log
$ErrorActionPreference = 'SilentlyContinue'

function Port-Alive($hostName, $port) {
  $c = New-Object System.Net.Sockets.TcpClient
  try {
    $r = $c.BeginConnect($hostName, $port, $null, $null)
    if (-not $r.AsyncWaitHandle.WaitOne(2500)) { return $false }
    $c.EndConnect($r)
    return $true
  } catch { return $false } finally { $c.Close() }
}

Write-Host ("=== ClassIntra 健康体检 " + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + " ===") -ForegroundColor Cyan

# ---- 18i 本机 ----
$local = @(
  @{ n = '主服务 9001';        p = 9001  },
  @{ n = 'HTTPS 9443';         p = 9443  },
  @{ n = '隧道网关 10121';     p = 10121 },
  @{ n = '远程代理 6186';      p = 6186  },
  @{ n = '门户页 9110';        p = 9110  }
)
$bad = 0
foreach ($x in $local) {
  $ok = Port-Alive '127.0.0.1' $x.p
  if (-not $ok) { $bad++ }
  $tag = if ($ok) { 'OK' } else { 'DOWN' }
  Write-Host ("18i  {0,-18} {1}" -f $x.n, $tag) -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
}

$frpc = Get-CimInstance Win32_Process -Filter "Name='frpc.exe'" | Where-Object { $_.CommandLine -match 'frpc-18i\.toml' }
if ($frpc) { Write-Host "18i  隧道进程 frpc-18i   OK" -ForegroundColor Green }
else { Write-Host "18i  隧道进程 frpc-18i   DOWN" -ForegroundColor Red; $bad++ }

$guard = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'ci-server-guard\.cjs' }
if ($guard) { Write-Host "18i  守护 ci-server-guard OK" -ForegroundColor Green }
else { Write-Host "18i  守护 ci-server-guard DOWN（登录后会自动起；也可手动 WMI 拉起）" -ForegroundColor Yellow; $bad++ }

# ---- 8i 跨班 ----
$r8 = ssh -o ConnectTimeout=12 -o BatchMode=yes cideploy@100.115.93.90 "node D:\NetWork\ClassIntra\ci-tunnel\ci-port-probe.cjs" 2>$null
if ($LASTEXITCODE -eq 0 -and $r8) {
  foreach ($line in $r8) {
    if ($line -match '^(PORTS|HTTP)\s+(.*)$') {
      Write-Host ("8i   " + $Matches[2]) -ForegroundColor DarkGray
    }
  }
  if ($r8 -match '17001=OK' -and $r8 -match '18080=OK' -and $r8 -match '9001=OK') {
    Write-Host "8i   跨班链路（9001/17001/18080） OK" -ForegroundColor Green
  } else {
    Write-Host "8i   跨班链路存在 DOWN 项" -ForegroundColor Red
    $bad++
  }
} else {
  Write-Host "8i   SSH 探测失败（Tailscale 抖动或对端离线）" -ForegroundColor Yellow
  $bad++
}

Write-Host ""
if ($bad -eq 0) { Write-Host "结论：两端核心链路全部正常。" -ForegroundColor Green }
else { Write-Host ("结论：有 " + $bad + " 项异常。18i 看 ci-tunnel\server-guard.log；8i 看 ci-tunnel\watchdog.log。") -ForegroundColor Yellow }
