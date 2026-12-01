// 在 8i 上执行：把「小包强实时」的跨班地址切到计费专线，媒体通道保持 Tailscale。
//
// 分流原则（按流量特征，不按网段）：
//   WALLET_PEERS      跨班支付 / 红包 / 对端登记  小包实时  -> 专线（Tailscale 留作兜底）
//   PEER_MEDIA_BASES  聊天附件 / 云盘回源        大流量    -> Tailscale，绝不动
//   RELAY_AUTH_SERVERS 跨班登录校验（WS 长连）              -> 保持现状
const fs = require('fs');

const ENV = 'D:/NetWork/ClassIntra/server/.env';
const APPLY = process.argv.indexOf('--apply') !== -1;

const NEXT = {
  WALLET_PEERS: '18i=http://172.21.180.10:9001;http://[fd7a:115c:a1e0::9901:edbe]:9001,8i=http://172.21.180.11:9001;http://100.115.93.90:9001'
};
// 明确列出「不修改」的键，便于复核时一眼看到媒体仍走 Tailscale
const UNTOUCHED = ['PEER_MEDIA_BASES', 'RELAY_AUTH_SERVERS', 'RELAY_SERVERS'];

let s = fs.readFileSync(ENV, 'utf8');
const bom = s.charCodeAt(0) === 0xFEFF;
if (bom) s = s.slice(1);
const original = s;
const eol = /\r\n/.test(s) ? '\r\n' : '\n';

Object.keys(NEXT).forEach(function (k) {
  const re = new RegExp('^' + k + '=.*$', 'm');
  if (!re.test(s)) { console.log('SKIP  ' + k + ' (不存在)'); return; }
  const before = s.match(re)[0];
  if (before === k + '=' + NEXT[k]) { console.log('SAME  ' + k); return; }
  if (APPLY) s = s.replace(re, k + '=' + NEXT[k]);
  console.log((APPLY ? 'SET   ' : 'PLAN  ') + k + ' = ' + NEXT[k]);
});

UNTOUCHED.forEach(function (k) {
  const m = s.match(new RegExp('^' + k + '=(.*)$', 'm'));
  console.log('KEEP  ' + k + ' = ' + (m ? m[1].trim() : '(absent)'));
});

if (APPLY) {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  fs.writeFileSync(ENV + '.bak-ch-' + stamp, (bom ? '\uFEFF' : '') + original, 'utf8');
  fs.writeFileSync(ENV, (bom ? '\uFEFF' : '') + s, 'utf8');
  console.log('已写入，备份 ' + ENV + '.bak-ch-' + stamp);
}
