// 生成桌宠悬浮层专用样式表：market-apps/pet/frontend/overlay.css
//
// 背景：style.css 同时承载「宠物屋页面」和「桌面悬浮层」两套 UI（529KB / gzip 127KB），
// 而桌面悬浮层只用到 45 个类、34 条规则（约 6.4KB）。悬浮层是开机就加载的常驻组件，
// 让 98% 用不上的规则陪着首屏一起下载并不划算。
//
// 本脚本从 style.css 中按「overlay.js 实际用到的类名」抽取子集，保持原有顺序与
// @media 包裹关系，并补齐 :root 令牌、@font-face 与被引用的 @keyframes。
//
// 用法：node scripts/build-pet-overlay-css.mjs
// 注意：改了 style.css 中悬浮层相关的规则后必须重跑，否则桌面桌宠会掉样式。
//       overlay.css 由脚本生成，不要手改。

import { readFileSync, writeFileSync } from 'node:fs';

const ROOT = 'D:/NetWork/Integration/ClassIntra/market-apps/pet';
const SRC = ROOT + '/frontend/style.css';
const JS = ROOT + '/frontend/overlay.js';
const OUT = ROOT + '/frontend/overlay.css';

const css = readFileSync(SRC, 'utf8');
const src = readFileSync(JS, 'utf8');

// ---------- 1. 从 overlay.js 收集类名 ----------
const set = new Set();
const add = (s) => String(s || '').split(/\s+/).forEach((c) => {
  // 只收合法类名 token（模板拼接的残片如 ci-pet-prop-- 会被正则过滤掉）
  if (c && /^[A-Za-z][\w-]*$/.test(c)) set.add(c);
});
let m;
for (const re of [
  /className\s*=\s*['"]([^'"]+)['"]/g,
  /setAttribute\(\s*['"]class['"]\s*,\s*['"]([^'"]+)['"]/g,
]) while ((m = re.exec(src))) add(m[1]);

const reCl = /classList\.(?:add|remove|toggle)\(([^)]*)\)/g;
while ((m = reCl.exec(src))) (m[1].match(/['"]([^'"]+)['"]/g) || []).forEach((q) => add(q.slice(1, -1)));

const reHtml = /class=["']([^"']+)["']/g;
while ((m = reHtml.exec(src))) add(m[1].replace(/\$\{[^}]*\}/g, ' '));

const petClasses = new Set([...set].filter((c) => /^ci-pet/.test(c)));

// ---------- 2. 容错分词（原文件有一处游离的 }，按浏览器行为忽略） ----------
function tokenize(text) {
  const blocks = [];
  const stack = [];
  let segStart = 0, depth = 0, i = 0, inC = false;
  while (i < text.length) {
    const c = text[i];
    if (!inC && c === '/' && text[i + 1] === '*') { inC = true; i += 2; continue; }
    if (inC) { if (c === '*' && text[i + 1] === '/') { inC = false; i += 2; continue; } i++; continue; }
    if (c === '{') {
      const head = text.slice(segStart, i).trim();
      // 选择器头里可能带前导注释（分词不吞注释），匹配前先剥掉
      const headClean = head.replace(/\/\*[\s\S]*?\*\//g, '').trim();
      const blk = {
        head,
        headClean,
        start: segStart,
        bodyStart: i + 1,
        depth,
        parent: stack[stack.length - 1] || null,
        isAt: headClean.startsWith('@'),
      };
      stack.push(blk); blocks.push(blk); depth++; segStart = i + 1;
    } else if (c === '}') {
      if (depth === 0) { i++; continue; }           // 孤立 }：浏览器同样丢弃
      depth--;
      const blk = stack.pop();
      blk.bodyEnd = i; blk.end = i + 1;
      segStart = i + 1;
    } else if (c === ';' && depth === 0) segStart = i + 1;
    i++;
  }
  return blocks;
}

const blocks = tokenize(css).filter((b) => b.bodyEnd != null);
const topLevel = blocks.filter((b) => b.depth === 0);

const splitSelectors = (head) => {
  const out = []; let d = 0, cur = '';
  for (const ch of head) {
    if (ch === '(' || ch === '[') d++;
    if (ch === ')' || ch === ']') d--;
    if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
};

const touchesOverlay = (head) => splitSelectors(head).some((sel) => {
  const found = sel.match(/\.([A-Za-z][\w-]*)/g) || [];
  return found.some((f) => petClasses.has(f.slice(1)));
});

// ---------- 3. 挑选规则 ----------
const picked = [];            // { text } 按原顺序
let keptBytes = 0;

for (const blk of topLevel) {
  if (blk.isAt) {
    const name = blk.headClean.split(/\s+/)[0];
    if (name === '@font-face') {                       // 字体声明：整块保留
      const t = css.slice(blk.start, blk.end);
      picked.push(t); keptBytes += t.length;
      continue;
    }
    if (name === '@keyframes') continue;               // 关键帧稍后按引用补
    if (name === '@media' || name === '@supports') {
      // 只保留内部真正命中的规则，且保持原有顺序与包裹
      const children = blocks.filter((b) => b.parent === blk && !b.isAt && touchesOverlay(b.headClean));
      if (!children.length) continue;
      const inner = children.map((c) => css.slice(c.start, c.end)).join('\n');
      const t = blk.headClean + ' {\n' + inner + '\n}';
      picked.push(t); keptBytes += t.length;
      continue;
    }
    continue;
  }
  // :root 令牌必须带上（悬浮层规则里有 var(--ci-*) 依赖）
  if (/^:root\b/.test(blk.headClean) || touchesOverlay(blk.headClean)) {
    const t = css.slice(blk.start, blk.end);
    picked.push(t); keptBytes += t.length;
  }
}

// ---------- 4. 补齐被引用的 @keyframes ----------
const pickedText = picked.join('\n');
const kfAvail = new Map();
for (const blk of topLevel) {
  if (!blk.isAt) continue;
  if (!/^@keyframes\b/.test(blk.headClean)) continue;
  kfAvail.set(blk.headClean.replace(/^@keyframes\s+/, '').trim(), css.slice(blk.start, blk.end));
}
const kfUsed = new Set();
for (const decl of pickedText.matchAll(/animation(?:-name)?\s*:\s*([^;}]+)/g)) {
  // 值里可能有多段（逗号分隔），抓所有标识符再与已知关键帧对齐
  for (const w of decl[1].match(/[A-Za-z_][\w-]*/g) || []) {
    if (kfAvail.has(w)) kfUsed.add(w);
  }
}
const kfText = [...kfUsed].map((n) => kfAvail.get(n)).join('\n');

// ---------- 5. 输出 ----------
const header = `/* 桌宠桌面悬浮层专用样式（自动生成，勿手改）
 * 源：frontend/style.css    生成：node scripts/build-pet-overlay-css.mjs
 * 仅包含 overlay.js 实际用到的类 + :root 令牌 + 被引用的关键帧。
 * 宠物屋页面仍加载完整的 style.css。
 */\n`;

writeFileSync(OUT, header + picked.join('\n\n') + '\n\n' + kfText + '\n', 'utf8');

// ---------- 6. 自检 ----------
const outText = readFileSync(OUT, 'utf8');
const missingClass = [...petClasses].filter((c) => {
  const inSrc = new RegExp('\\.' + c + '(?![\\w-])').test(css);
  const inOut = new RegExp('\\.' + c + '(?![\\w-])').test(outText);
  return inSrc && !inOut;                                     // 源里有、产物里丢了 = 抽取漏了
});
const missingKf = [...kfUsed].filter((n) => !outText.includes('@keyframes ' + n));

console.log('悬浮层类名', petClasses.size, '| 命中规则块', picked.length);
console.log('产物', (outText.length / 1024).toFixed(1) + 'KB（源 ' + (css.length / 1024).toFixed(0) + 'KB）');
console.log('关键帧', kfUsed.size, [...kfUsed].join(' '));
if (missingClass.length) console.log('⚠️ 丢类:', missingClass.join(' '));
if (missingKf.length) console.log('⚠️ 丢关键帧:', missingKf.join(' '));
if (missingClass.length || missingKf.length) process.exitCode = 1;
