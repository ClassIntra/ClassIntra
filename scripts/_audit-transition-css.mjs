// 审计：所有 <transition name="X"> 是否有对应的 .X-enter-active/.X-leave-active CSS
const fs = require('fs');
const path = require('path');
function walk(d, out) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const s = fs.statSync(p);
    if (s.isDirectory()) { if (!/node_modules|dist|\.git/.test(f)) walk(p, out); }
    else if (/\.(vue|scss|css)$/.test(f)) out.push(p);
  }
  return out;
}
const files = walk('client/src', []).concat(walk('apps', []).filter(f => /frontend/.test(f)));
const all = files.map(f => ({ f: f.replace(/\\/g, '/'), src: fs.readFileSync(f, 'utf8') }));
const missing = [];
for (const { f, src } of all) {
  const names = new Set();
  let m;
  let re = /<transition[^>]*\bname=["']([a-z0-9-]+)["']/gi;
  while ((m = re.exec(src))) names.add(m[1]);
  for (const n of names) {
    const hasLocal = src.indexOf('.' + n + '-enter-active') >= 0 || src.indexOf('.' + n + '-leave-active') >= 0;
    const hasGlobal = all.some(o => o.src.indexOf('.' + n + '-enter-active') >= 0 || o.src.indexOf('.' + n + '-leave-active') >= 0);
    if (!hasLocal && !hasGlobal) missing.push(f + ' → ' + n);
  }
}
console.log(missing.length ? missing.join('\n') : '全部都有对应 CSS');
