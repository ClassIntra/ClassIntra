// 查 8i 网卡 IPv6 绑定与地址（用系统命令，避开 PowerShell 调用限制）
// 用法：在 8i 上 node node_modules/_ci-v6.cjs
var cp = require('child_process');

function run(cmd) {
  try { return cp.execSync(cmd, { encoding: 'utf8', timeout: 20000 }); } catch (e) { return String(e.stdout || e.message); }
}

// 1. 全局 IPv6 开关
var dis = run('reg query "HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters" /v DisabledComponents');
console.log('=== 全局 IPv6 开关 ===');
console.log(dis.trim() || '(未设置 = 默认启用)');

// 2. 各网卡的 IPv6 绑定
var binds = run('reg query "HKLM\\SYSTEM\\CurrentControlSet\\Services\\Tcpip6\\Parameters\\Interfaces" /s');
console.log('\n=== 网卡 IPv6 绑定（Interfaces） ===');
var lines = binds.split(/\r?\n/).filter(function (l) { return /HKEY|DisabledComponents/.test(l); });
lines.forEach(function (l) { console.log(l.trim()); });

// 3. IPv6 地址（netsh）
var addr = run('netsh interface ipv6 show address');
console.log('\n=== netsh IPv6 地址 ===');
console.log(addr.split(/\r?\n/).filter(function (l) { return /Addr|Address|fd7a|2001|fe80|::1/.test(l); }).slice(0, 30).join('\n'));

// 4. Tailscale 状态
var ts = run('"C:\\Program Files\\Tailscale\\tailscale.exe" status');
console.log('\n=== Tailscale status ===');
console.log(ts.split(/\r?\n/).slice(0, 8).join('\n'));