<#
  8i Tailscale recovery
  ============================================================
  Run LOCALLY on 8i as the iflytek user. The script self-elevates (UAC).

  What it does:
    1. Restart the Tailscale service (or skip with -NoTailscaleRestart if you
       already restarted it yourself).
    2. Wait until the 8i -> 18i link is reachable (Tailscale IP 100.99.237.111,
       ports 9001 and 10011).
    3. Verify / repair cross-class config:
         - app_config.xueyuan-mesh.peers -> http://100.99.237.111:9001
         - server/.env RELAY_SERVERS     -> ws://100.99.237.111:10011/relay
    4. Restart the 8i server through cideploy's PM2 daemon (PM2_HOME override).
    5. Verify that the member-class bank snapshot refreshes (fetched_at).

  Background: on 2026-11-30 the 8i -> 18i link went one-way. 18i could reach 8i
  but 8i could not reach 18i on any port. The cideploy SSH account cannot
  restart Tailscale ("already in use by IFLYTEK\\iflytek"), so this must be
  run from the 8i desktop session.

  Usage:
    powershell -ExecutionPolicy Bypass -File D:\NetWork\ClassIntra\scripts\ci-8i-tailscale-recover.ps1
    powershell -ExecutionPolicy Bypass -File ...\ci-8i-tailscale-recover.ps1 -NoTailscaleRestart
#>

param([switch]$NoTailscaleRestart)

$ErrorActionPreference = 'Continue'

$Root        = 'D:\NetWork\ClassIntra'
$ServerDir   = Join-Path $Root 'server'
$LogDir      = Join-Path $ServerDir 'logs'
$LogFile     = Join-Path $LogDir 'tailscale-recover.log'
$TsExe       = 'C:\Program Files\Tailscale\tailscale.exe'
$Peer18      = '100.99.237.111'
$LocalTsIp   = '100.115.93.90'
# 8i 的 server 跑在 iflytek 的 PM2 daemon 下（run-restart.cmd 注释明确写了
# "via iflytek pm2 daemon (fixed pipe)"）；cideploy 用户目录下没有 pm2.cmd。
$Pm2Cmd      = 'C:\Users\iflytek\AppData\Roaming\npm\pm2.cmd'
$Pm2Home     = 'C:\Users\iflytek\.pm2'

function Log([string]$msg) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Write-Host $line
  try {
    if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
    Add-Content -Path $LogFile -Value $line -Encoding UTF8
  } catch { }
}

# ---- UAC elevation -------------------------------------------------------
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Log 'Not elevated. Requesting admin rights...'
  $args = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'))
  if ($NoTailscaleRestart) { $args += '-NoTailscaleRestart' }
  Start-Process -FilePath 'powershell.exe' -ArgumentList $args -Verb RunAs
  exit
}
Log '=== 8i Tailscale recovery START ==='

# ---- 1. Restart Tailscale ------------------------------------------------
if ($NoTailscaleRestart) {
  Log 'Skip Tailscale restart (-NoTailscaleRestart).'
} else {
  try {
    Log 'Stopping Tailscale service...'
    Stop-Service -Name Tailscale -Force -ErrorAction Stop
    Start-Sleep -Seconds 3
    Log 'Starting Tailscale service...'
    Start-Service -Name Tailscale -ErrorAction Stop
    Log 'Tailscale service restarted.'
  } catch {
    Log ('Tailscale restart failed: ' + $_.Exception.Message)
    Log 'Trying tailscale down / up as fallback...'
    try {
      if (Test-Path $TsExe) {
        & $TsExe down 2>&1 | ForEach-Object { Log $_ }
        Start-Sleep -Seconds 2
        & $TsExe up 2>&1 | ForEach-Object { Log $_ }
      } else {
        Log ('tailscale.exe not found at ' + $TsExe)
      }
    } catch { Log ('tailscale down/up failed: ' + $_.Exception.Message) }
  }
}

# ---- 2. Wait for the link ------------------------------------------------
$ok = $false
for ($i = 1; $i -le 18; $i++) {
  $ipOk = $false
  try {
    $ipOk = [bool](Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                   Where-Object { $_.IPAddress -eq $LocalTsIp })
  } catch { }
  $p9001 = $false
  $p10011 = $false
  try { $p9001 = Test-NetConnection -ComputerName $Peer18 -Port 9001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { }
  try { $p10011 = Test-NetConnection -ComputerName $Peer18 -Port 10011 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { }
  Log ('link check {0}/18: localIP={1} 18i:9001={2} 18i:10011={3}' -f $i, $ipOk, $p9001, $p10011)
  if ($p9001) { $ok = $true; break }
  Start-Sleep -Seconds 10
}

if (-not $ok) {
  Log 'FAILED: 8i still cannot reach 18i:9001.'
  Log 'Next steps (manual, on 8i desktop):'
  Log '  1) Open Tailscale GUI as iflytek -> Log out and log back in.'
  Log '  2) Check the tailnet ACL allows 8i -> 18i on ports 9001/10011.'
  Log '  3) Re-run this script with -NoTailscaleRestart.'
  Log '=== ABORTED ==='
  exit 1
}
Log 'Link to 18i is UP.'

# ---- 3. Verify / repair cross-class config -------------------------------
$fixScript = @'
const fs = require('fs');
const path = require('path');
const D = require('better-sqlite3');
const db = new D('./database/classintra.db');
const wantPeers = JSON.stringify([{ class: '18', base: 'http://100.99.237.111:9001' }]);
const row = db.prepare("select config_value from app_config where app_name='xueyuan-mesh' and config_key='peers'").get();
if (!row || row.config_value !== wantPeers) {
  db.prepare("update app_config set config_value=? where app_name='xueyuan-mesh' and config_key='peers'").run(wantPeers);
  console.log('PEERS_FIXED');
} else console.log('PEERS_OK');
const envPath = './.env';
const env = fs.readFileSync(envPath, 'utf8');
const wantRelay = 'RELAY_SERVERS=ws://100.99.237.111:10011/relay';
if (env.indexOf(wantRelay) < 0) {
  const next = env.replace(/RELAY_SERVERS=.*/, wantRelay);
  fs.writeFileSync(envPath, next);
  console.log('RELAY_FIXED');
} else console.log('RELAY_OK');
'@
try {
  Push-Location $ServerDir
  $nodeOut = node -e $fixScript 2>&1
  Pop-Location
  foreach ($l in $nodeOut) { Log ('config: ' + $l) }
} catch {
  Log ('config check failed: ' + $_.Exception.Message)
}

# ---- 4. Restart the 8i server -------------------------------------------
if (Test-Path $Pm2Cmd) {
  try {
    $env:PM2_HOME = $Pm2Home
    Log 'Restarting classintra-server via cideploy PM2...'
    & $Pm2Cmd restart classintra-server 2>&1 | ForEach-Object { Log ('pm2: ' + $_) }
    & $Pm2Cmd save 2>&1 | Out-Null
    Remove-Item Env:PM2_HOME -ErrorAction SilentlyContinue
  } catch {
    Log ('server restart failed: ' + $_.Exception.Message)
  }
} else {
  Log ('PM2 not found at ' + $Pm2Cmd + ' - restart the server manually.')
}

# ---- 5. Wait for local API -----------------------------------------------
for ($i = 1; $i -le 12; $i++) {
  $code = 0
  try { $code = (Invoke-WebRequest -Uri 'http://127.0.0.1:9001/health' -TimeoutSec 6 -UseBasicParsing).StatusCode } catch { }
  Log ('local API check {0}/12: {1}' -f $i, $code)
  if ($code -eq 200) { break }
  Start-Sleep -Seconds 5
}

# ---- 6. Verify member bank snapshot refreshes ----------------------------
$verifyScript = @'
const D = require('better-sqlite3');
const db = new D('./database/classintra.db', { readonly: true });
const row = db.prepare("select config_value from app_config where app_name='xueyuan-mesh' and config_key='master_bank'").get();
if (!row || !row.config_value) { console.log('NO_SNAPSHOT'); process.exit(2); }
const d = JSON.parse(row.config_value);
const age = Math.round((Date.now() - Number(d.fetched_at || 0)) / 1000);
console.log('SNAPSHOT_AGE_SEC=' + age + ' ROLE=' + (d.role || '?'));
process.exit(age < 300 ? 0 : 1);
'@
Start-Sleep -Seconds 70
try {
  Push-Location $ServerDir
  $verifyOut = node -e $verifyScript 2>&1
  $rc = $LASTEXITCODE
  Pop-Location
  foreach ($l in $verifyOut) { Log ('verify: ' + $l) }
  if ($rc -eq 0) { Log 'OK: member bank snapshot is fresh. Cross-class link is healthy.' }
  else { Log 'WARN: snapshot is stale. Check 18i xy_mesh_log / RELAY_SECRET.' }
} catch {
  Log ('verify failed: ' + $_.Exception.Message)
}

Log '=== DONE. Log: ' + $LogFile + ' ==='
