// 市场包合规审计：逐个文件套用宿主 market-service.js 的放行规则，
// 列出会被「不支持的文件类型」拒掉的路径。
// 用法：node scripts/au-audit.mjs <appDir>
import fs from 'node:fs';
import path from 'node:path';

const APP = path.resolve(process.argv[2] || '.');
const ALLOWED_EXTS = [
  '.json', '.js', '.mjs', '.css', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.txt', '.md', '.html',
  '.jsonc', '.mov', '.mp4', '.webm',
  '.ogg', '.wav', '.mp3', '.m4a',
  '.exe', '.nnue',
  '.gz', '.bin', '.dll',
  '.py', '.rb', '.go', '.java', '.rs', '.php', '.sh', '.bat', '.ps1',
  '.toml', '.yaml', '.yml', '.xml', '.csv', '.ini', '.cfg', '.lock',
  '.c', '.h', '.cpp', '.cs', '.kt', '.sql', '.wasm', '.map',
  // 本次新增（Spine 骨骼动画：静态美术资源，与 png 同级）
  '.skel', '.atlas',
  '.cjs', '.ts', '.mts', '.cts', '.cmd'
];
const NOEXT = ['AUTHORS', 'LICENSE', 'COPYING', 'NOTICE', 'README', 'CHANGELOG', 'Makefile', 'Dockerfile', 'MANIFEST', 'INSTALL', 'release-without-llm', '.studio-key'];
const NOEXT_PREFIX = ['LICENSE', 'COPYING', 'NOTICE', 'AUTHORS', 'README', 'CHANGELOG'];

function allowedNoext(base) {
  if (NOEXT.includes(base)) return true;
  const up = base.toUpperCase();
  return NOEXT_PREFIX.some((p) => up.startsWith(p));
}

const bad = [];
const noextBad = [];
let total = 0;
let bytes = 0;

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    const rel = path.relative(APP, p).replace(/\\/g, '/');
    const st = fs.statSync(p);
    total++;
    bytes += st.size;
    const ext = path.extname(rel).toLowerCase();
    if (ext === '') {
      if (!allowedNoext(path.basename(rel))) noextBad.push({ rel, kb: Math.round(st.size / 1024) });
      continue;
    }
    if (!ALLOWED_EXTS.includes(ext)) bad.push({ rel, kb: Math.round(st.size / 1024) });
  }
}

walk(APP);

console.log('应用:', APP);
console.log('文件总数:', total, ' 总体积:', (bytes / 1048576).toFixed(1), 'MB');
console.log('\n--- 扩展名不在白名单（会被拒装）---');
if (!bad.length) console.log('(无)');
for (const b of bad) console.log('  ' + b.rel + '  (' + b.kb + 'KB)');
console.log('\n--- 无扩展名且不在放行名单（会被拒装）---');
if (!noextBad.length) console.log('(无)');
for (const b of noextBad) console.log('  ' + b.rel + '  (' + b.kb + 'KB)');