<#
  ci-wwnet-budget.ps1 —— 计费专线（wwnet0）30 天流量预算看门狗

  背景
  ----
  wwnet0 是 WideWired 的全球流量隧道，按 GB 计费（2026-11-30 因学生刷聊天视频
  烧掉 3GB、12-01 又追加 800MB，全部来自"选路择优"时它 34ms 比 Tailscale 快）。
  用户定的红线：**任意 30 天滚动窗口内，计费流量 < 10GB**。

  做法
  ----
  按小时采样 wwnet0 的累计收发字节，把两次采样之间的增量记到当天账上，
  再对最近 30 天求和。适配器计数器在重启后归零，用开机时间识别并跳过该区间
  （不会把"归零"误算成"用了负数"，也不会重复计费）。

  用法
  ----
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\ci-wwnet-budget.ps1
      正常检查；超阈值时退出码非 0（1=预警 2=告急），便于计划任务/巡检捕获
  ... -Report
      只打印报表，不写状态（人工查看用）
  ... -Apply
      超过 -CritGB 时自动把配置里的专线地址改写成 Tailscale（幂等，复用
      _patch-wwnet-to-tailscale.cjs），但不会删账、不会动网络适配器
#>
[CmdletBinding()]
param(
  [double]$LimitGB = 10,
  [double]$WarnGB  = 6,
  [double]$CritGB  = 9,
  [switch]$Apply,
  [switch]$Report,
  [double]$BalanceYuan = 0,   # 平台可用余额（只能从账单页读，0 = 用上次同步值）
  [string]$StatePath  = '',
  [string]$Root       = '',
  [string]$SelfTs     = '100.99.237.111',
  [string]$PeerTs     = '100.115.93.90'
)

$ErrorActionPreference = 'Stop'
if (-not $Root)      { $Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
if (-not $StatePath) { $StatePath = Join-Path $Root 'logs\wwnet-usage.json' }

$MB = 1MB
$GB = 1GB

function Get-WwnetTotal {
  $a = Get-NetAdapterStatistics -Name 'wwnet0' -ErrorAction SilentlyContinue
  if (-not $a) { return $null }
  return [double]$a.SentBytes + [double]$a.ReceivedBytes
}

$cur = Get-WwnetTotal
if ($null -eq $cur) {
  Write-Output "wwnet0 不存在（隧道未安装或已移除）—— 计费流量为零，预算安全。"
  exit 0
}

$boot = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToString('o')

# ---------- 读状态 ----------
$state = $null
if (Test-Path $StatePath) {
  try { $state = Get-Content $StatePath -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $state = $null }
}
if (-not $state) {
  $state = [pscustomobject]@{
    version   = 1
    bootTime  = $boot
    lastTotal = $cur
    days      = [pscustomobject]@{}
    events    = @()
    updatedAt = (Get-Date).ToString('o')
  }
  # 首次运行：把"本次开机以来"已消耗的量记到今天，保证起账就是诚实账
  $today = (Get-Date).ToString('yyyy-MM-dd')
  $state.days | Add-Member -NotePropertyName $today -NotePropertyValue $cur -Force
  $state.events += "init: baseline $([math]::Round($cur/$MB,1)) MB (since boot $boot)"
}

$todayKey = (Get-Date).ToString('yyyy-MM-dd')

# ---------- 算增量 ----------
$delta = 0
$resetNote = $null
if ($state.bootTime -ne $boot -or $cur -lt [double]$state.lastTotal) {
  $resetNote = "计数器重置（重启/网卡重置），本区间增量不可知，按 0 计"
  $state.bootTime = $boot
} else {
  $delta = $cur - [double]$state.lastTotal
}

# ---------- 累加到当天 ----------
$dayVal = 0
if ($state.days.PSObject.Properties.Name -contains $todayKey) { $dayVal = [double]$state.days.$todayKey }
$state.days | Add-Member -NotePropertyName $todayKey -NotePropertyValue ($dayVal + $delta) -Force
$state.lastTotal = $cur
$state.bootTime = $boot
$state.updatedAt = (Get-Date).ToString('o')

# 单区间异常（1 小时内涨超过 1.5GB）记一笔，方便回溯是谁在灌
if ($delta -gt 1.5 * $GB) {
  $state.events += "spike: $([math]::Round($delta/$MB,0)) MB in <1h at $((Get-Date).ToString('HH:mm'))"
}

# ---------- 清理 45 天前 ----------
$cut = (Get-Date).Date.AddDays(-45)
$keep = [ordered]@{}
foreach ($p in $state.days.PSObject.Properties) {
  $d = [datetime]::ParseExact($p.Name, 'yyyy-MM-dd', $null)
  if ($d -ge $cut) { $keep[$p.Name] = [double]$p.Value }
}
# 平台账单（¥0.7/GB 的权威计费口径）与网卡实测分开存，互不覆盖。
# 曾经把账单直接写进 days，结果 days 被抬高、initBytes 跟着抬，
# "今日净增"永远算成 0 —— 整改后真实用掉的那部分被吞掉了。
$bill = [ordered]@{}
if ($state.PSObject.Properties.Name -contains 'bill' -and $state.bill) {
  foreach ($p in $state.bill.PSObject.Properties) {
    try {
      $d = [datetime]::ParseExact($p.Name, 'yyyy-MM-dd', $null)
      if ($d -ge $cut) { $bill[$p.Name] = [double]$p.Value }
    } catch { }
  }
}

# ---------- 30 天滚动 ----------
$from = (Get-Date).Date.AddDays(-29)
$from7 = (Get-Date).Date.AddDays(-6)
$sumDays30 = 0.0; $sumDaysSince = 0.0; $nSince = 0
$sumDays7 = 0.0; $n7 = 0
$sumBill30 = 0.0; $sumBillSince = 0.0

# 预算起算日（整改日）：此前的量是历史存量（平台账单实测 30 天烧了 33GB，
# 钱已经花掉、追不回来），只用于展示；硬预算从整改日重新起算。
$sinceStr = $state.budgetSince
if (-not $sinceStr) { $sinceStr = $todayKey }
$since = [datetime]::ParseExact($sinceStr, 'yyyy-MM-dd', $null)

foreach ($k in $keep.Keys) {
  $d = [datetime]::ParseExact($k, 'yyyy-MM-dd', $null)
  if ($d -ge $from) { $sumDays30 += $keep[$k] }
  if ($d -ge $since) { $sumDaysSince += $keep[$k]; $nSince++ }
  if ($d -ge $from7) { $sumDays7 += $keep[$k]; $n7++ }
}
foreach ($k in $bill.Keys) {
  if ($bill[$k] -le 0) { continue }
  $d = [datetime]::ParseExact($k, 'yyyy-MM-dd', $null)
  if ($d -ge $from) { $sumBill30 += $bill[$k] }
  if ($d -ge $since) { $sumBillSince += $bill[$k] }
}

$state.days = [pscustomobject]$keep
$state | Add-Member -NotePropertyName bill -NotePropertyValue ([pscustomobject]$bill) -Force
if ($state.events.Count -gt 40) { $state.events = $state.events[-40..-1] }

# 基线：首次启用监控时"开机以来已消耗"的那一坨是整改前的历史存量，
# 不能算进"日常速度"。只记一次，之后绝不修改 —— 每次往上抬等于把净增抹平。
if (-not ($state.PSObject.Properties.Name -contains 'initBytes')) {
  $state | Add-Member -NotePropertyName initBytes -NotePropertyValue ([double]$keep[$todayKey]) -Force
  $state | Add-Member -NotePropertyName initDay -NotePropertyValue $todayKey -Force
}

if (-not $Report) {
  $dir = Split-Path -Parent $StatePath
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  # 不带 BOM 写，方便 node 侧直接 JSON.parse
  [System.IO.File]::WriteAllText(
    $StatePath,
    ($state | ConvertTo-Json -Depth 6),
    (New-Object System.Text.UTF8Encoding($false))
  )
}

# ---------- 报表 ----------
# 计费口径以平台账单为准（按 GB 真扣钱）；某天还没同步到账单时，
# 用当天网卡实测值兜底，避免"账单未更新"被误读成"今天没花钱"。
$budgetBytes = $sumBillSince
$billCoveredToday = $bill.Contains($todayKey) -and ([double]$bill[$todayKey] -gt 0)
foreach ($k in $keep.Keys) {
  if (-not $bill.Contains($k)) {
    $d = [datetime]::ParseExact($k, 'yyyy-MM-dd', $null)
    if ($d -ge $since -and $d -ge $from) { $budgetBytes += $keep[$k] }
  }
}
$usedGB   = $budgetBytes / $GB
# 历史 30 天：优先平台账单（权威），没有账单记录时才退回网卡实测
if ($sumBill30 -gt 0) { $histGB = $sumBill30 / $GB } else { $histGB = $sumDays30 / $GB }
$remainGB = $LimitGB - $usedGB
# 日均只算整改后的网卡净增（initBytes 是整改前存量，已经花掉，不参与速度）
if ($n7 -lt 1) { $n7 = 1 }
$initOff = 0.0
if ($state.initDay -eq $todayKey) { $initOff = [double]$state.initBytes }
$net7MB = [Math]::Max(0.0, $sumDays7 - $initOff)
$avgDay = $net7MB / $n7 / $GB
# 30 天预测：已用 + 按日均补齐整改窗口剩余天数
$daysLeft = 30 - [Math]::Min(30, $nSince)
$proj30   = $usedGB + $avgDay * [Math]::Max(0, $daysLeft)

# 金额口径（平台单价 ¥0.7/GB，余额只能人工从账单页同步）
$rate = 0.7
if ($state.PSObject.Properties.Name -contains 'rateYuanPerGB') { $rate = [double]$state.rateYuanPerGB }
if (-not ($state.PSObject.Properties.Name -contains 'balanceYuan')) {
  $state | Add-Member -NotePropertyName balanceYuan -NotePropertyValue $BalanceYuan -Force
} elseif ($BalanceYuan -gt 0) {
  $state.balanceYuan = $BalanceYuan
}
$balance  = [double]$state.balanceYuan
$cost     = $usedGB * $rate
$affordGB = if ($rate -gt 0) { $balance / $rate } else { 0 }

if ($usedGB -ge $CritGB)      { $level = 'CRIT'; $code = 2 }
elseif ($usedGB -ge $WarnGB)  { $level = 'WARN'; $code = 1 }
else                          { $level = 'OK';   $code = 0 }

Write-Output "==================== wwnet0 计费流量预算 ===================="
if ($sumBill30 -gt 0) {
  Write-Output ("口径            : 平台账单（账户级，权威）")
} else {
  Write-Output ("口径            : 本机网卡实测（账户总额请查主班 18i 的账本）")
}
Write-Output ("预算窗口        : {0} 起算（历史账另列）" -f $sinceStr)
Write-Output ("预算已用        : {0:N2} GB / 上限 {1} GB   余量 {2:N2} GB" -f $usedGB, $LimitGB, $remainGB)
if ($balance -gt 0) {
  Write-Output ("折合金额        : ¥{0:N2}   余额 ¥{1:N2}（按 ¥{2}/GB 可购 {3:N2} GB）" -f $cost, $balance, $rate, $affordGB)
  # 真正能用的额度 = 红线余量 与 余额能买的量 取小
  $avail = [Math]::Min($remainGB, $affordGB)
  Write-Output ("实际可用        : {0:N2} GB（红线余量与余额取小）" -f $avail)
} else {
  Write-Output ("折合金额        : ¥{0:N2}   余额未同步（用 -BalanceYuan 传入账单页余额）" -f $cost)
}
Write-Output ("近 7 天日均     : {0:N4} GB/天" -f $avgDay)
Write-Output ("按此速度推 30 天: {0:N2} GB" -f $proj30)
Write-Output ("本次采样增量    : {0:N1} MB" -f ($delta / $MB))
Write-Output ("今日累计        : {0:N0} MB（含整改前存量）" -f ($keep[$todayKey] / $MB))
Write-Output ("今日净增        : {0:N1} MB（整改后）" -f ((($keep[$todayKey]) - $initOff) / $MB))
Write-Output ("历史 30 天      : {0:N2} GB / ¥{1:N2}（整改前，仅参考）" -f $histGB, ($histGB * $rate))

Write-Output ("状态            : {0}" -f $level)
if ($resetNote) { Write-Output ("备注            : " + $resetNote) }
if ($state.events.Count -gt 0) {
  Write-Output "最近事件:"
  $state.events | Select-Object -Last 5 | ForEach-Object { Write-Output ("  - " + $_) }
}
Write-Output "============================================================"

if ($code -ge 1) {
  $alertPath = Join-Path $Root 'logs\wwnet-budget-alert.txt'
  ("[{0}] {1}  30天用量 {2:N2} GB / {3} GB  近7天日均 {4:N3} GB/天" -f (Get-Date).ToString('yyyy-MM-dd HH:mm'), $level, $usedGB, $LimitGB, $avgDay) |
    Set-Content -Path $alertPath -Encoding UTF8
}

# ---------- 告急时收紧配置（幂等）----------
if ($code -ge 2 -and $Apply) {
  $patch = Join-Path $Root 'scripts\ci-wwnet-to-tailscale.cjs'
  # 计划任务以 SYSTEM 身份跑时 PATH 里可能没有用户级 node，
  # 优先用系统安装目录，再退回 PATH。
  $nodeExe = ''
  foreach ($cand in @('C:\Program Files\nodejs\node.exe', 'C:\Program Files (x86)\nodejs\node.exe')) {
    if (Test-Path $cand) { $nodeExe = $cand; break }
  }
  if (-not $nodeExe) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { $nodeExe = $cmd.Source }
  }
  if (Test-Path $patch -and $nodeExe) {
    Write-Output "用量已超 $CritGB GB，执行配置收敛（专线地址 → Tailscale）..."
    & $nodeExe $patch $Root $SelfTs $PeerTs
  } elseif (-not (Test-Path $patch)) {
    Write-Output "未找到 $patch，跳过自动收敛。"
  } else {
    Write-Output "未找到 node 可执行文件，跳过自动收敛（配置需人工处理）。"
  }
}

exit $code
