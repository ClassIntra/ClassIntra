// 图标瘦身：为 DPR<=2 设备生成 120px 变体（60 CSS px × 2）
// 原图 180×180（3x）保留给高 DPR 设备。视觉在 DPR2 上逐像素等价。
//
// 2026-11-20：同时输出 WebP（quality 82）。PNG 保留作为不支持 WebP 的内核回退，
// icon-resolver 优先取 .webp —— 120px PNG 平均 18KB，WebP 约 4KB（首屏省 ~120KB）。
//
// 用法：node scripts/build-icon-thumbs.mjs
import sharp from 'sharp';
import { readdir, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

const DIR = 'D:/NetWork/Integration/ClassIntra/Resources/public/icons';
const OUT = join(DIR, '120');
const TARGET = 120;

await mkdir(OUT, { recursive: true });
const files = (await readdir(DIR)).filter(f => /\.png$/i.test(f));
let pngBefore = 0, pngAfter = 0, webpAfter = 0;
for (const f of files) {
  const src = join(DIR, f);
  const base = f.replace(/\.png$/i, '');
  const before = (await stat(src)).size;
  const pipeline = () => sharp(src).resize(TARGET, TARGET, { fit: 'inside', kernel: 'lanczos3' });

  await pipeline().png({ compressionLevel: 9, palette: false }).toFile(join(OUT, f));
  await pipeline().webp({ quality: 82, effort: 5 }).toFile(join(OUT, base + '.webp'));

  const pngSize = (await stat(join(OUT, f))).size;
  const webpSize = (await stat(join(OUT, base + '.webp'))).size;
  pngBefore += before; pngAfter += pngSize; webpAfter += webpSize;
  console.log(
    `${f.padEnd(18)} 原 ${String(Math.round(before / 1024)).padStart(4)}KB → png ${String(Math.round(pngSize / 1024)).padStart(3)}KB / webp ${String(Math.round(webpSize / 1024)).padStart(3)}KB`
  );
}
console.log(
  `\n合计 原 ${Math.round(pngBefore / 1024)}KB → png ${Math.round(pngAfter / 1024)}KB / webp ${Math.round(webpAfter / 1024)}KB` +
  `（webp 相对 png 再省 ${Math.round((1 - webpAfter / pngAfter) * 100)}%）`
);
