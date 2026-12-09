# 一次性提权清理：结束 SYSTEM 身份运行的 ClassIntra 守护进程与它抢端口拉起的 app 进程
# 由 vacuum 维护窗口调用；执行完即可删。
# 只动 9001/9443 的属主进程，不碰 Cluss(9003) 等其它项目。
$ErrorActionPreference = 'Continue'

$root = 'D:\NetWork\Integration\ClassIntra'
$log = Join-Path $root 'logs\kill-guard-elevated.log'
function L($m) {
  $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $m
  Add-Content -Path $log -Value $line -Encoding UTF8
}

L '=== elevated kill start ==='
L ('isAdmin=' + ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))

function Kill-Pid($procId, $tag) {
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -EA SilentlyContinue
  $cmd = if ($p) { $p.CommandLine } else { '' }
  L ("kill $tag pid=$procId cmd=$cmd")
  $out = & taskkill.exe /F /PID $procId 2>&1
  L ("  taskkill rc=$LASTEXITCODE out=" + ($out -join ' '))
}

# 1) 守护进程本身
$guards = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -EA SilentlyContinue |
  Where-Object { $_.CommandLine -match 'ci-server-guard\.cjs' }
L ('guard 命中 = ' + @($guards).Count)
foreach ($p in $guards) { Kill-Pid $p.ProcessId 'guard' }

# 2) 9001/9443 的监听进程（用 netstat 解析，Get-NetTCPConnection 在提权会话里会静默失败）
$ports = @(9001, 9443)
$ownerPids = @()
foreach ($ln in (& netstat.exe -ano)) {
  if ($ln -match '^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)') {
    if ($ports -contains [int]$Matches[1]) { $ownerPids += [int]$Matches[2] }
  }
}
$ownerPids = @($ownerPids | Sort-Object -Unique)
L ('9001/9443 属主 = ' + ($ownerPids -join ','))
foreach ($procId in $ownerPids) { Kill-Pid $procId 'port-owner' }

Start-Sleep -Seconds 2

$left = @()
foreach ($ln in (& netstat.exe -ano)) {
  if ($ln -match '^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)') {
    if ($ports -contains [int]$Matches[1]) { $left += ($Matches[1] + ':' + $Matches[2]) }
  }
}
if ($left.Count) { L ('WARN 仍有监听: ' + ($left -join ', ')) }
else { L 'ports 9001/9443 freed' }

L '=== elevated kill done ==='
