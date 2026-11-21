// 主题图标解析器（架构预留）
// 当前阶段：直接返回 app.icon，保持现状
// 未来：根据 settings.themeId，从主题包内查找替换图标
//
// 设计目的：
//   - 让 AppIcon.vue 不直接依赖 app.icon 字段
//   - 引入抽象层，未来切换主题时可在此处返回主题包内对应图标
//   - 当前为零行为变更，纯架构层
//
// 2026-11-02 性能：官方桌面图标原图 180×180（3x），DPR≤2 的设备改取
// 预生成的 120px 变体（Resources/public/icons/120/）——60 CSS px × 2 = 120，
// 逐像素等价，首屏图标体积从 515KB 降到 202KB（慢网启动快 ~1s）。
//
// 2026-11-20 再瘦一档：同一目录现在还有 WebP 版（quality 82，13 个图标 202KB → 40KB）。
// 支持 WebP 的内核优先取 .webp，PNG 只作为回退 —— 两个格式由同一个脚本生成，
// 覆盖范围永远一致（新增图标仍只需跑 scripts/build-icon-thumbs.mjs）。

import store from '@/store';

var THUMB_DIR = '/resources/public/icons/120/';
// 2026-11-22：SVG 也纳入分流 —— Calculator.svg / Control.svg 是「SVG 壳 + 内嵌 1024px 位图」
// （各 47/49KB，gzip 几乎压不动），桌面在 DPR≤2 上白拉 ~90KB。缩略图由 build-icon-thumbs 一并生成。
var OFFICIAL_ICON_RE = /^\/resources\/public\/icons\/([^/?]+\.(?:png|svg))(\?[^#]*)?$/i;

var _webpSupport = null;

// 一次性检测 WebP 编码支持（Chrome 80 / X5 均支持；老内核回退 PNG）
function supportsWebp() {
  if (_webpSupport !== null) return _webpSupport;
  try {
    var canvas = document.createElement('canvas');
    if (!canvas || !canvas.getContext) { _webpSupport = false; return _webpSupport; }
    _webpSupport = canvas.toDataURL('image/webp').indexOf('data:image/webp') === 0;
  } catch (e) {
    _webpSupport = false;
  }
  return _webpSupport;
}

function currentDpr() {
  if (typeof window === 'undefined') return 1;
  return window.devicePixelRatio || 1;
}

// 解析单个图标路径（桌面官方 PNG 按 DPR 选尺寸，其它路径原样返回）
export function resolveIconPath(path) {
  if (!path || typeof path !== 'string') return path;
  var m = OFFICIAL_ICON_RE.exec(path);
  if (!m) return path;
  if (currentDpr() > 2) return path;  // 3x 屏用原图，保持清晰度
  var suffix = m[2] || '';
  if (supportsWebp()) {
    return THUMB_DIR + m[1].replace(/\.(png|svg)$/i, '.webp') + suffix;
  }
  return THUMB_DIR + m[1].replace(/\.(png|svg)$/i, '.png') + suffix;
}

// 解析应用图标路径
// app: APP_REGISTRY 中的应用对象，含 icon 字段
// 返回：图标 URL 字符串
export function resolveAppIcon(app) {
  if (!app || !app.icon) return '';
  return resolveIconPath(app.icon);
}

// 预留：批量预加载主题图标（未来实现）
export function preloadThemeIcons(themeId) {
  // 阶段2：根据主题预加载图标到缓存
  return Promise.resolve();
}
