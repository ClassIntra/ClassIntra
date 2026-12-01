#   8i cross-class link recovery (Tailscale)
#   ============================================================
#   Run LOCALLY on 8i as the iflytek user. The script self-elevates (UAC).
#
#   HISTORY / WHY THIS FILE WAS REWRITTEN (2026-12-01):
#   The previous version pointed every cross-class channel at the
#   wwnet0 tunnel (172.21.180.0/24), which is WideWired's metered
#   worldwide relay billed per GB. Running it after a Tailscale restart
#   would silently re-arm the leak that burned 33 GB in 30 days.
#   Cross-class traffic is now Tailscale-only. wwnet is DENIED at the
#   routing layer in server/src/services/peers.js (WWNET_DENY_PREFIX),
#   and this script must never write a 172.21.180.* address back.
#
#   Topology: 18i (master) 100.99.237.111  <->  8i (member) 100.115.93.90
#   8i sits behind a symmetric NAT, so Tailscale uses a DERP relay and
#   link latency is ~290ms. That is accepted: correctness over speed,
#   because the metered tunnel is no longer affordable.
#
#   What it does:
#     1. Verify the Tailscale service is running (optionally restart it).
#     2. Test TCP 9001 to 18i over Tailscale.
#     3. Repair cross-class config (ALL channels -> Tailscale):
#          - app_config.xueyuan-mesh.peers -> http://100.99.237.111:9001
#          - .env RELAY_SERVERS            -> (empty; 18i dials us)
#          - .env RELAY_AUTH_SERVERS       -> ws://100.99.237.111:9001/relay
#            (cross-class login verify is an HTTP POST to
#             /api/auth/relay-verify; it is NOT a socket, so it must stay set)
#          - .env PEER_MEDIA_BASES         -> http://100.99.237.111:9001
#          - .env WALLET_PEERS             -> 18i=http://100.99.237.111:9001
#         RELAY_SERVERS MUST stay empty on 8i: both sides dialing each
#         other causes WS 1006 storms from duplicate-ID kicks.
#     4. Purge metered peer addresses from xy_peer_base / xy_peer.
#     5. Restart the server through iflytek's PM2 daemon (--update-env,
#        otherwise the stale env snapshot wins and .env edits are ignored).
#     6. Verify the member-class bank snapshot refreshes.
#
#   Usage:
#     powershell -ExecutionPolicy Bypass -File D:\NetWork\ClassIntra\scripts\ci-8i-tailscale-recover.ps1
#     ... -NoTunnelRestart   # skip step 1, only verify and repair
#
#   NOTE: the filename keeps the historical "tailscale" name because the
#         scheduled task references it; the content is Tailscale-only now.

param([switch]$NoTunnelRestart)

$ErrorActionPreference = 'Continue'

$Root      = 'D:\NetWork\ClassIntra'
$ServerDir = Join-Path $Root 'server'
$LogDir    = Join-Path $ServerDir 'logs'
$LogFile   = Join-Path $LogDir 'link-recover.log'
$Peer18    = '100.99.237.111'
$Peer18Base = 'http://100.99.237.111:9001'
$MeteredPrefix = '172.21.180.'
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
  $elevArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"'))
  if ($NoTunnelRestart) { $elevArgs += '-NoTunnelRestart' }
  Start-Process -FilePath 'powershell.exe' -ArgumentList $elevArgs -Verb RunAs
  exit
}
Log '=== 8i cross-class link recovery (Tailscale) START ==='

# ---- 1. Restart Tailscale ------------------------------------------------
if ($NoTunnelRestart) {
  Log 'Skip Tailscale restart (-NoTunnelRestart).'
} else {
  $svc = Get-Service -Name Tailscale -ErrorAction SilentlyContinue
  if (-not $svc) {
    Log 'WARN: Tailscale service not found. Install/login required.'
  } elseif ($svc.Status -ne 'Running') {
    try {
      Log ('Tailscale status ' + $svc.Status + ' -> starting...')
      Start-Service -Name Tailscale -ErrorAction Stop
      Start-Sleep -Seconds 5
      Log ('Tailscale service status: ' + (Get-Service -Name Tailscale).Status)
    } catch { Log ('Tailscale start failed: ' + $_.Exception.Message) }
  } else {
    Log 'Tailscale service already Running.'
  }
}

# ---- 2. Test the link ----------------------------------------------------
$ok = $false
for ($i = 1; $i -le 6; $i++) {
  Start-Sleep -Seconds 5
  $icmp = $false
  $p9001 = $false
  try {
    $ping = New-Object System.Net.NetworkInformation.Ping
    $r = $ping.Send($Peer18, 3000)
    $icmp = ($r.Status -eq [System.Net.NetworkInformation.IPStatus]::Success)
  } catch { }
  try { $p9001 = Test-NetConnection -ComputerName $Peer18 -Port 9001 -InformationLevel Quiet -WarningAction SilentlyContinue } catch { }
  Log ('link check {0}/6: icmp={1} 18i:9001={2}' -f $i, $icmp, $p9001)
  if ($p9001) { $ok = $true; break }
}

if (-not $ok) {
  Log 'FAILED: Tailscale link to 18i:9001 is down.'
  Log 'Checks: (a) both nodes logged into the same tailnet; (b) 18i server is running;'
  Log '        (c) 18i firewall allows 9001 from the tailnet.'
  Log 'NOTE: do NOT fall back to wwnet (172.21.180.x) - it is metered per GB.'
  Log '=== ABORTED ==='
  exit 1
}
Log 'Tailscale link to 18i is UP.'

# ---- 3. Verify / repair cross-class config -------------------------------
$fixScript = @'
const fs = require('fs');
const D = require('better-sqlite3');
const PEER18 = 'http://100.99.237.111:9001';
const METERED = '172.21.180.';
const db = new D('./database/classintra.db');

// 3a. mesh peers -> Tailscale only
const wantPeers = JSON.stringify([{ class: '18', base: PEER18 }]);
const row = db.prepare("select config_value from app_config where app_name='xueyuan-mesh' and config_key='peers'").get();
if (!row || row.config_value !== wantPeers) {
  db.prepare("update app_config set config_value=?, updated_at=? where app_name='xueyuan-mesh' and config_key='peers'").run(wantPeers, Date.now());
  console.log('PEERS_FIXED');
} else console.log('PEERS_OK');

// 3b. purge metered addresses from the auto-learned peer cache
let n1 = 0, n2 = 0;
try { n1 = db.prepare("DELETE FROM xy_peer_base WHERE base_url LIKE '%172.21.180.%'").run().changes; } catch (e) {}
try { n2 = db.prepare("DELETE FROM xy_peer WHERE base_url LIKE '%172.21.180.%'").run().changes; } catch (e) {}
console.log('PEER_CACHE_PURGED xy_peer_base=' + n1 + ' xy_peer=' + n2);

// 3c. .env -> Tailscale. Relay direction rules on the member side:
//     RELAY_SERVERS      MUST be empty (18i dials us; both dialing = 1006 storm)
//     RELAY_AUTH_SERVERS MUST point at 18i (cross-class login verify is an
//                        HTTP call to /api/auth/relay-verify, not a socket)
const p = './.env';
let s = fs.readFileSync(p, 'utf8');
const hadBom = s.charCodeAt(0) === 0xFEFF;
if (hadBom) s = s.slice(1);
const rules = [
  [/^PEER_MEDIA_BASES=.*$/m, 'PEER_MEDIA_BASES=' + PEER18],
  [/^WALLET_PEERS=.*$/m, 'WALLET_PEERS=18i=' + PEER18],
  [/^RELAY_SERVERS=.*$/m, 'RELAY_SERVERS='],
  [/^RELAY_AUTH_SERVERS=.*$/m, 'RELAY_AUTH_SERVERS=ws://100.99.237.111:9001/relay']
];
rules.forEach(function (r) {
  if (!r[0].test(s)) { console.log('SKIP (key absent): ' + r[1].split('=')[0]); return; }
  const next = s.replace(r[0], r[1]);
  if (next !== s) { s = next; console.log('FIXED ' + r[1]); }
});

// 3d. safety net: any residual metered address left in .env?
const lines = s.split(/\r?\n/);
let leaked = 0;
for (let i = 0; i < lines.length; i++) {
  const ln = lines[i];
  if (ln.trim().startsWith('#')) continue;
  if (ln.indexOf(METERED) !== -1) { leaked++; console.log('LEAK_REMAINS line ' + (i + 1) + ': ' + ln); }
}
if (leaked === 0) console.log('ENV_CLEAN no metered address outside comments');
fs.writeFileSync(p, s, { encoding: 'utf8' });
console.log('ENV_WRITTEN');
'@
try {
  Push-Location $ServerDir
  $nodeOut = node -e $fixScript 2>&1
  Pop-Location
  foreach ($l in $nodeOut) { Log ('config: ' + $l) }
} catch { Log ('config check failed: ' + $_.Exception.Message) }

# ---- 4. Restart the server (MUST refresh env snapshot) -------------------
if (Test-Path $Pm2Cmd) {
  try {
    $env:PM2_HOME = $Pm2Home
    Log 'Restarting 8i server via iflytek PM2 (--update-env)...'
    Push-Location $Root
    # plain restart keeps the stale env snapshot; ecosystem reload re-reads .env
    & $Pm2Cmd start ecosystem.config.js --only classintra-server --update-env 2>&1 | ForEach-Object { Log ('pm2: ' + $_) }
    Pop-Location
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
  if ($rc -eq 0) { Log 'OK: member bank snapshot is fresh. Cross-class link healthy (Tailscale).' }
  else { Log 'WARN: snapshot stale. Check 18i xy_mesh_log / RELAY_SECRET.' }
} catch { Log ('verify failed: ' + $_.Exception.Message) }

Log '=== DONE. Log: ' + $LogFile + ' ==='
