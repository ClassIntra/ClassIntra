// 壁纸视频批量转码：4K → 最长边 1920（体验优先）
// 安全原则：先硬链接备份 → 转码 → 严格校验 → 才原子替换；任何一步失败保留原片。
// 用法：
//   node scripts/transcode-wallpapers.mjs --dry-run
//   node scripts/transcode-wallpapers.mjs --only 伊蕾娜
//   node scripts/transcode-wallpapers.mjs --apply
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WP_DIR = path.join(ROOT, 'Resources/public/wallpaper');
const BACKUP_DIR = path.join(ROOT, 'backups', 'wallpaper-4k-' + new Date().toISOString().slice(0, 10));

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const APPLY = args.includes('--apply');
const FORCE = args.includes('--force');
const onlyIdx = args.indexOf('--only');
const ONLY = onlyIdx >= 0 ? args[onlyIdx + 1] : null;
const crfIdx = args.indexOf('--crf');

const MAX_EDGE = 1920;
const CRF = crfIdx >= 0 ? parseInt(args[crfIdx + 1], 10) : 26;

// --force：从 4K 备份目录重转已转过的文件（二次压制会有损失，
// 所以源始终用备份的原片，不在 1080p 基础上再压一次）
const BACKUP_CANDIDATES = fs.readdirSync(path.join(ROOT, 'backups'))
  .filter((d) => /^wallpaper-4k-/.test(d)).sort();
const SOURCE_BACKUP_DIR = BACKUP_CANDIDATES.length
  ? path.join(ROOT, 'backups', BACKUP_CANDIDATES[BACKUP_CANDIDATES.length - 1])
  : null;

function probe(file) {
  try {
    const out = execFileSync('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,codec_name',
      '-show_entries', 'format=duration,size',
      '-of', 'json', file
    ], { encoding: 'utf8' });
    const j = JSON.parse(out);
    const s = (j.streams && j.streams[0]) || {};
    const f = j.format || {};
    return {
      w: s.width || 0, h: s.height || 0, codec: s.codec_name || '',
      duration: parseFloat(f.duration || 0), size: parseInt(f.size || 0, 10)
    };
  } catch (e) {
    return null;
  }
}

const mb = (b) => (b / 1048576).toFixed(1) + 'MB';

const files = fs.readdirSync(WP_DIR).filter((f) => /\.mp4$/i.test(f));
const plan = [];

console.log('备份目录:', BACKUP_DIR);
console.log('筛选条件: 最长边 > ' + MAX_EDGE + ' 且体积 > 8MB\n');

for (const f of files) {
  const full = path.join(WP_DIR, f);
  if (ONLY && f.indexOf(ONLY) === -1) continue;
  const info = probe(full);
  if (!info) { console.log('  ⚠ 无法探测，跳过:', f); continue; }
  const longEdge = Math.max(info.w, info.h);
  // force 模式从 4K 备份重转（避免二次压制），筛选放宽到「体积 >8MB」
  const backupPath = SOURCE_BACKUP_DIR ? path.join(SOURCE_BACKUP_DIR, f) : null;
  const hasBackup = FORCE && backupPath && fs.existsSync(backupPath);
  const baseInfo = hasBackup ? (probe(backupPath) || info) : info;
  // force 时按 4K 原片体积判断（当前文件可能已经是转过的几 MB）
  const need = FORCE ? (baseInfo.size > 8 * 1048576) : (longEdge > MAX_EDGE && info.size > 8 * 1048576);
  console.log((need ? '  → ' : '  · ') + mb(info.size).padStart(7) + '  ' + info.w + 'x' + info.h +
    '  ' + info.duration.toFixed(1) + 's  ' + f + (hasBackup ? '  [源:4K备份]' : ''));
  if (need) plan.push({ file: f, full, info, srcFile: hasBackup ? backupPath : full, baseInfo });
}

console.log('\n待转码:', plan.length, '个；合计', mb(plan.reduce((s, p) => s + p.info.size, 0)));
if (DRY || !APPLY) {
  console.log('\n（dry-run：加 --apply 执行，或 --only <关键字> 单个试点）');
  process.exit(0);
}

fs.mkdirSync(BACKUP_DIR, { recursive: true });
const results = [];

for (const p of plan) {
  const tmp = p.full + '.transcode.tmp.mp4';
  const backup = path.join(BACKUP_DIR, p.file);
  const usingBackupSrc = p.srcFile !== p.full;
  console.log('\n=== ' + p.file + ' (' + mb(p.baseInfo.size) + ' → 目标 ≤' + MAX_EDGE + 'p CRF' + CRF + ') ===');

  // 1) 备份：force 时源就是 4K 备份（硬链接原片），无需再建；
  //    普通路径仍先硬链接备份（零拷贝、零空间），失败回退复制
  if (!usingBackupSrc) {
    if (!fs.existsSync(backup)) {
      try {
        fs.linkSync(p.full, backup);
        console.log('  备份(硬链接):', path.relative(ROOT, backup));
      } catch (e) {
        fs.copyFileSync(p.full, backup);
        console.log('  备份(复制):', path.relative(ROOT, backup));
      }
    } else {
      console.log('  备份已存在，复用');
    }
    if (fs.statSync(backup).size !== p.info.size) {
      console.log('  ❌ 备份大小不一致，跳过该文件（保留原片）');
      continue;
    }
  } else {
    console.log('  源: 4K 备份（' + mb(p.baseInfo.size) + '）');
  }

  // 2) 转码（横竖屏自适应，奇数尺寸自动修正为偶数）
  try {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    const vf = "scale='if(gte(iw,ih),min(" + MAX_EDGE + ",iw),-2)':'if(gte(iw,ih),-2,min(" + MAX_EDGE + ",ih))'";
    execFileSync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', p.srcFile,
      '-vf', vf,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', String(CRF),
      // 壁纸素材以动画/线条/渐变为多，-tune animation 对它更友好（同体积下观感更好）
      '-tune', 'animation',
      // 桌面壁纸是 muted 恒静音播放的（video 标签写死 muted），音轨纯属死重量 —— 直接去掉
      '-an',
      '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '4.0',
      '-movflags', '+faststart',
      tmp
    ], { stdio: 'inherit', timeout: 20 * 60 * 1000 });
  } catch (e) {
    console.log('  ❌ 转码失败，保留原片:', e.message);
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    continue;
  }

  // 3) 校验
  const after = probe(tmp);
  const okSize = fs.existsSync(tmp) && fs.statSync(tmp).size > 100 * 1024;
  const okEdge = after && Math.max(after.w, after.h) <= MAX_EDGE;
  const okDur = after && Math.abs(after.duration - p.baseInfo.duration) < 1.0;
  const okRatio = after && Math.abs((after.w / after.h) - (p.baseInfo.w / p.baseInfo.h)) < 0.02;
  if (!okSize || !okEdge || !okDur || !okRatio) {
    console.log('  ❌ 校验失败', JSON.stringify({ okSize, okEdge, okDur, okRatio, after }));
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    continue;
  }

  // 4) 原子替换（原片已硬链接备份，安全删除后改名）
  try {
    fs.unlinkSync(p.full);
    fs.renameSync(tmp, p.full);
  } catch (e) {
    console.log('  ❌ 替换失败（原片可能被占用）:', e.message);
    // 尝试从备份恢复
    try { if (!fs.existsSync(p.full)) fs.copyFileSync(backup, p.full); } catch (e2) {}
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    continue;
  }

  const saved = p.info.size - after.size;
  console.log('  ✅ ' + mb(p.info.size) + ' → ' + mb(after.size) +
    ' (' + after.w + 'x' + after.h + ', 省 ' + mb(saved) + ', -' + Math.round(saved / p.info.size * 100) + '%)');
  results.push({ file: p.file, before: p.info.size, after: after.size });
}

const tb = results.reduce((s, r) => s + r.before, 0);
const ta = results.reduce((s, r) => s + r.after, 0);
console.log('\n===== 完成 ' + results.length + '/' + plan.length + ' 个 =====');
if (results.length) console.log('总计 ' + mb(tb) + ' → ' + mb(ta) + '（省 ' + mb(tb - ta) + ', -' + Math.round((tb - ta) / tb * 100) + '%）');
console.log('备份在: ' + BACKUP_DIR);