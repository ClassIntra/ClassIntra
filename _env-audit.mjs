import fs from 'node:fs';
import path from 'node:path';

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', '.workbuddy', 'logs', 'database', 'certs', 'keys', 'backups', 'node_modules'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(js|mjs|cjs|ts|vue)$/.test(e.name)) out.push(p);
  }
}
const files = [];
for (const d of ['server/src', 'client/src', 'scripts', 'devkit', 'apps', 'plugins', 'shared/src']) {
  if (fs.existsSync(d)) walk(d, files);
}
const used = new Map();
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const keys = new Set();
  for (const m of s.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)) keys.add(m[1]);
  for (const m of s.matchAll(/process\.env\[(['"])([A-Z][A-Z0-9_]*)\1\]/g)) keys.add(m[2]);
  for (const k of keys) {
    if (!used.has(k)) used.set(k, []);
    used.get(k).push(f.replace(/\\/g, '/'));
  }
}
const ex = fs.readFileSync('server/.env.example', 'utf8');
const declared = new Set([...ex.matchAll(/^([A-Z][A-Z0-9_]*)\s*=/gm)].map(x => x[1]));
const missing = [...used.keys()].filter(k => !declared.has(k)).sort();
console.log(`used=${used.size} declared=${declared.size} missing=${missing.length}`);
for (const k of missing) console.log(`${k} <- ${used.get(k)[0]}`);
