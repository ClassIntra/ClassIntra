<#
  8i cross-class link recovery (wwnet / WideWired)
  ============================================================
  Run LOCALLY on 8i as the iflytek user. The script self-elevates (UAC).

  IMPORTANT (2026-11-30): the working cross-class link is the wwnet0 tunnel
  (18i 172.21.180.10 <-> 8i 172.21.180.11), NOT Tailscale. 8i sits behind a
  symmetric NAT, so Tailscale can only use a DERP relay in Los Angeles.
  Do NOT "fix" the addresses by switching them to Tailscale IPs - that was
  tried on 2026-11-30 and made things worse.

  Known root cause of a dead tunnel: WideWired account expired / unpaid.
  Interface wwnet0 can still show "Up" and the wwnet service "Running"
  while ALL traffic is dropped. Check billing first:
      https://www.widewired.com.cn/app/#/billing?nw=5xhm2p5himnh

  What it does:
    1. Restart the wwnet (WideWired) service.
    2. Test the tunnel to 18i (172.21.180.10:9001).
    3. If the tunnel is still down, print the billing URL and abort.
    4. Verify / repair cross-class config (all wwnet addresses):
         - app_config.xueyuan-mesh.peers -> http://172.21.180.10:9001
         - .env RELAY_SERVERS            -> ws://172.21.180.10:10011/relay
         - .env RELAY_AUTH_SERVERS       -> ws://172.21.180.10:9001/relay
           (cross-class auth uses 9001; 10011 only accepts WS upgrade -> 426)
    5. Restart the server through iflytek's PM2 daemon.
    6. Verify the member-class bank snapshot refreshes.

  Usage:
    powershell -ExecutionPolicy Bypass -File D:\NetWork\ClassIntra\scripts\ci-8i-tailscale-recover.ps1
    ... -NoTunnelRestart   # skip step 1, only verify and repair

  NOTE: the script filename still says "tailscale" for historical reasons;
        it is a wwnet recovery script now.
#>

param([switch]$NoTunnelRestart)

$ErrorActionPreference = 'Continue'

$Root      = 'D:\NetWork\ClassIntra'
$ServerDir = Join-Path $Root 'server'
$LogDir    = Join-Path $ServerDir 'logs'
$LogFile   = Join-Path $LogDir 'wwnet-recover.log'
$Peer18    = '172.21.180.10'
$Billing   = 'https://www.widewired.com.cn/app/#/billing?nw=5xhm2p5himnh'
$Pm2Cmd    = 'C:\Users\iflytek\AppData\Roaming\npm\pm2.cmd'
$Pm2Home   = 'C:\Users\iflytek\.pm2'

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
  if ($NoTunnelRestart) { $args += '-NoTunnelRestart' }
  Start-Process -FilePath 'powershell.exe' -ArgumentList $args -Verb RunAs
  exit
}
Log '=== 8i wwnet recovery START ==='

# ---- 1. Restart the wwnet tunnel ----------------------------------------
if ($NoTunnelRestart) {
  Log 'Skip tunnel restart (-NoTunnelRestart).'
} else {
  try {
    Log 'Restarting WideWired (wwnet) service...'
    Stop-Service -Name wwnet -Force -ErrorAction Stop
    Start-Sleep -Seconds 5
    Start-Service -Name wwnet -ErrorAction Stop
    $svc = Get-Service -Name wwnet
    Log ('wwnet service status: ' + $svc.Status)
  } catch {
    Log ('wwnet restart failed: ' + $_.Exception.Message)
  }
}

# ---- 2. Test the tunnel --------------------------------------------------
$ok = $false
for ($i = 1; $i -le 6; $i++) {
  Start-Sleep -Seconds 5
  $icmp = $false
  $p9001 = $false
  try {
    $ping = New-Object System.Net.NetworkInformation.Ping
    $r = $ping.Send($Peer18, 2000)
    $icmp = ($r.Status -eq [System.Net.NetworkInformation.IPStatus]::Success)
  } catch { }
  try { $p9001 = Test-NetConnection -ComputerName $Peer18 -Port 9001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { }
  Log ('tunnel check {0}/6: icmp={1} 18i:9001={2}' -f $i, $icmp, $p9001)
  if ($p9001) { $ok = $true; break }
}

if (-not $ok) {
  Log 'FAILED: wwnet tunnel is still down.'
  Log 'If wwnet0 shows Up but all traffic is dropped, the WideWired account is most likely UNPAID.'
  Log ('Check / top up here: ' + $Billing)
  Log 'After payment, re-run this script with -NoTunnelRestart.'
  Log '=== ABORTED ==='
  exit 1
}
Log 'wwnet tunnel to 18i is UP.'

# ---- 3. Verify / repair cross-class config -------------------------------
$fixScript = @'
const fs = require('fs');
const D = require('better-sqlite3');
const db = new D('./database/classintra.db');
const wantPeers = JSON.stringify([{ class: '18', base: 'http://172.21.180.10:9001' }]);
const row = db.prepare("select config_value from app_config where app_name='xueyuan-mesh' and config_key='peers'").get();
if (!row || row.config_value !== wantPeers) {
  db.prepare("update app_config set config_value=? where app_name='xueyuan-mesh' and config_key='peers'").run(wantPeers);
  console.log('PEERS_FIXED');
} else console.log('PEERS_OK');
const p = './.env';
let s = fs.readFileSync(p, 'utf8');
const rules = [
  [/RELAY_SERVERS=.*/, 'RELAY_SERVERS=ws://172.21.180.10:10011/relay'],
  [/RELAY_AUTH_SERVERS=.*/, 'RELAY_AUTH_SERVERS=ws://172.21.180.10:9001/relay']
];
rules.forEach(function (r) {
  const next = s.replace(r[0], r[1]);
  if (next !== s) { s = next; console.log('FIXED ' + r[1]); }
});
fs.writeFileSync(p, s);
'@
try {
  Push-Location $ServerDir
  $nodeOut = node -e $fixScript 2>&1
  Pop-Location
  foreach ($l in $nodeOut) { Log ('config: ' + $l) }
} catch { Log ('config check failed: ' + $_.Exception.Message) }

# ---- 4. Restart the server -----------------------------------------------
if (Test-Path $Pm2Cmd) {
  try {
    $env:PM2_HOME = $Pm2Home
    Log 'Restarting 8i server via iflytek PM2...'
    & $Pm2Cmd restart classintra-server 2>&1 | ForEach-Object { Log ('pm2: ' + $_) }
    & $Pm2Cmd save 2>&1 | Out-Null
    Remove-Item Env:PM2_HOME -ErrorAction SilentlyContinue
  } catch { Log ('server restart failed: ' + $_.Exception.Message) }
} else { Log ('PM2 not found at ' + $Pm2Cmd) }

# ---- 5. Wait for local API -----------------------------------------------
for ($i = 1; $i -le 12; $i++) {
  $code = 0
  try { $code = (Invoke-WebRequest -Uri 'http://127.0.0.1:9001/health' -TimeoutSec 6 -UseBasicParsing).StatusCode } catch { }
  Log ('local API check {0}/12: {1}' -f $i, $code)
  if ($code -eq 200) { break }
  Start-Sleep -Seconds 5
}

# ---- 6. Verify member bank snapshot --------------------------------------
$verifyScript = @'
const D = require('better-sqlite3');
const db = new D('./database/classintra.db', { readonly: true });
const row = db.prepare("select config_value from app_config where app_name='xueyuan-mesh' and config_key='master_bank'").get();
if (!row || !row.config_value) { console.log('NO_SNAPSHOT'); process.exit(2); }
const d = JSON.parse(row.config_value);
const age = Math.round((Date.now() - Number(d.fetched_at || 0)) / 1000);
console.log('SNAPSHOT_AGE_SEC=' + age);
process.exit(age < 300 ? 0 : 1);
'@
Start-Sleep -Seconds 70
try {
  Push-Location $ServerDir
  $verifyOut = node -e $verifyScript 2>&1
  $rc = $LASTEXITCODE
  Pop-Location
  foreach ($l in $verifyOut) { Log ('verify: ' + $l) }
  if ($rc -eq 0) { Log 'OK: member bank snapshot is fresh. Cross-class link healthy.' }
  else { Log 'WARN: snapshot stale. Check 18i xy_mesh_log / RELAY_SECRET.' }
} catch { Log ('verify failed: ' + $_.Exception.Message) }

Log '=== DONE. Log: ' + $LogFile + ' ==='
