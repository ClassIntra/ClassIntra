# 一次性提权清理（需管理员/UAC）：结束先前会话以 SYSTEM 身份残留的
# ClassIntra 守护进程与 pm2 daemon，把全局命名管道 \\.\pipe\rpc.sock 让出来。
#
# 背景（2026-12-09）：
#   Windows 上 pm2 的 IPC 管道名是固定的 \\.\pipe\rpc.sock，全机器只有一个。
#   先前会话用 WMI 以 SYSTEM 身份拉起过 ci-server-guard.cjs，它调用 pm2 时又
#   派生出一个 SYSTEM 属主的 pm2 daemon，占住了这根管道。结果：
#     - iflytek 账户的 pm2 CLI 全部 EPERM，无法接管；
#     - SYSTEM daemon 的应用列表是空的，`pm2 start <name>` 报 not found，
#       守护脚本每 20 秒刷 PM2_START_FAIL，9001/9443/10121 全停。
#   这些 SYSTEM 进程不随重启复活（WMI 起的，无计划任务），所以重启也能自愈；
#   本脚本是「不重启、当场清理」的替代方案。
#
# 用法：
#   1) 右键 PowerShell「以管理员身份运行」，执行：
#        powershell -NoProfile -ExecutionPolicy Bypass -File "<本文件>"
#   2) 脚本只结束 SYSTEM 身份的 guard / pm2 daemon，不碰 iflytek 的业务进程；
#      业务进程由随后的 `pm2 resurrect`（iflytek 身份）重新拉起。
#   3) 结束完把 logs\kill-system-pm2-elevated.log 的内容贴回来。
#
# 只动 ci-server-guard / pm2 Daemon，不碰 Cluss(9003) 等其它项目。
$ErrorActionPreference = 'Continue'

$root = 'D:\NetWork\Integration\ClassIntra'
$log  = Join-Path $root 'logs\kill-system-pm2-elevated.log'
function L($m) {
  $line = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $m
  Add-Content -Path $log -Value $line -Encoding UTF8
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
L '=== elevated cleanup start ==='
L ('isAdmin=' + $isAdmin)
if (-not $isAdmin) {
  L 'ERROR 非管理员，退出。请以管理员身份运行。'
  Write-Host '需要管理员权限，请右键「以管理员身份运行」。' -ForegroundColor Red
  exit 1
}

function Kill-Pid($procId, $tag, $cmd) {
  L ("kill $tag pid=$procId cmd=$cmd")
  $out = & taskkill.exe /F /PID $procId 2>&1
  L ("  taskkill rc=$LASTEXITCODE out=" + ($out -join ' '))
}

# 只处理 session 0（SYSTEM/服务会话）里的 node.exe，避免误杀 iflytek 登录会话的进程
$all = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -EA SilentlyContinue
L ('node.exe 总数 = ' + @($all).Count)

# 1) SYSTEM 身份的守护进程
$guards = @($all | Where-Object { $_.SessionId -eq 0 -and $_.CommandLine -match 'ci-server-guard\.cjs' })
L ('SYSTEM guard 命中 = ' + $guards.Count)
foreach ($p in $guards) { Kill-Pid $p.ProcessId 'guard' $p.CommandLine }

# 2) SYSTEM 身份的 pm2 daemon（占着全局管道的那个）
$daemons = @($all | Where-Object { $_.SessionId -eq 0 -and $_.CommandLine -match 'pm2[\\/]lib[\\/]Daemon\.js' })
L ('SYSTEM pm2 daemon 命中 = ' + $daemons.Count)
foreach ($p in $daemons) { Kill-Pid $p.ProcessId 'pm2-daemon' $p.CommandLine }

Start-Sleep -Seconds 2

# 3) 复查：session 0 是否还有 node（只报告，不强杀未知进程）
$left = @($all | Where-Object { $_.SessionId -eq 0 -and $_.CommandLine -match 'ci-server-guard|pm2[\\/]lib[\\/]Daemon' })
if ($left.Count) {
  L ('WARN 仍有残留: ' + (($left | ForEach-Object { $_.ProcessId }) -join ','))
} else {
  L 'OK session0 guard/pm2-daemon 已清空，管道应已释放'
}

# 4) 报告管道是否还在（存在不一定代表被占，但可作为参考）
try {
  $pipes = [System.IO.Directory]::GetFiles('\\.\pipe\')
  if ($pipes -match 'rpc\.sock') { L 'rpc.sock 仍存在（下一步 iflytek 侧 pm2 会尝试接管）' }
  else { L 'rpc.sock 不存在' }
} catch { L ('枚举管道失败: ' + $_.Exception.Message) }

L '=== elevated cleanup done ==='
Write-Host '清理完成。现在回到普通 PowerShell 执行：pm2 resurrect' -ForegroundColor Green
