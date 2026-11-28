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

// 日历图标显示「今天」：系统日历类图标在 iOS / iPadOS 上都是动态日期，
// 静态 PNG 会一直停在某个旧日期（截图里是 JUL 17），这是桌面最显眼的细节瑕疵。
// 用 SVG data URI 复用同一套红白日历视觉，不新增网络请求，也不改 manifest。
var CALENDAR_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
var _calendarKey = '';
var _calendarIcon = '';

function calendarIconDataUri() {
  var now = new Date();
  var key = now.getFullYear() + '-' + now.getMonth() + '-' + now.getDate();
  if (key === _calendarKey) return _calendarIcon;
  var month = CALENDAR_MONTHS[now.getMonth()];
  var day = String(now.getDate());
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">' +
    '<defs>' +
    '<linearGradient id="paper" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#eceef2"/></linearGradient>' +
    '<linearGradient id="red" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ff5a52"/><stop offset="1" stop-color="#e42620"/></linearGradient>' +
    '<filter id="shadow" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="5" stdDeviation="7" flood-color="#000" flood-opacity="0.28"/></filter>' +
    '</defs>' +
    '<g filter="url(#shadow)">' +
    '<rect x="10" y="8" width="160" height="164" rx="36" fill="url(#paper)"/>' +
    '<rect x="10" y="8" width="160" height="66" rx="36" fill="url(#red)"/>' +
    '<rect x="10" y="52" width="160" height="22" fill="url(#red)"/>' +
    '<rect x="10.5" y="8.5" width="159" height="163" rx="35.5" fill="none" stroke="#000" stroke-opacity="0.08"/>' +
    '</g>' +
    '<text x="90" y="58" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="25" font-weight="700" letter-spacing="1" fill="#fff">' + month + '</text>' +
    '<text x="90" y="140" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="82" font-weight="300" fill="#1c1c1e">' + day + '</text>' +
    '</svg>';
  _calendarKey = key;
  _calendarIcon = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  return _calendarIcon;
}

// 解析应用图标路径
// app: APP_REGISTRY 中的应用对象，含 icon 字段
// 返回：图标 URL 字符串
export function resolveAppIcon(app) {
  if (!app) return '';
  if (app.name === 'calendar') return calendarIconDataUri();
  if (!app.icon) return '';
  return resolveIconPath(app.icon);
}

// 批量预热图标到浏览器 HTTP 缓存：桌面/其它页面空闲时调用，进桌面时 <img> 直接命中。
// 约束：默认 3 并发、同一 URL 只请求一次、单张失败静默；图片请求优先级低于脚本，
// 不会与启动 bundle 抢带宽（调用方再用 requestIdleCallback 错峰）。
var _preloadedIcons = {};

export function preloadIconUrls(urls, options) {
  var opts = options || {};
  var limit = Math.max(1, Math.min(6, opts.concurrency || 3));
  var queue = [];
  for (var i = 0; i < (urls || []).length; i++) {
    var url = urls[i];
    if (!url || _preloadedIcons[url]) continue;
    _preloadedIcons[url] = true;
    queue.push(url);
  }
  return new Promise(function(resolve) {
    var index = 0;
    var active = 0;
    function next() {
      if (index >= queue.length && active === 0) { resolve(); return; }
      while (active < limit && index < queue.length) {
        (function(target) {
          active++;
          var img = new Image();
          var settled = false;
          var timer = setTimeout(finish, 8000);  // 单个图标卡网时不长期占用并发槽
          function finish() {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            active--;
            next();
          }
          img.onload = function() {
            // 顺带预热解码缓存，避免进桌面时第一帧解码卡顿
            if (img.decode) img.decode().then(finish, finish);
            else finish();
          };
          img.onerror = finish;
          img.src = target;
        })(queue[index++]);
      }
    }
    next();
  });
}

// 预留：批量预加载主题图标（未来实现）
export function preloadThemeIcons(themeId) {
  // 阶段2：根据主题预加载图标到缓存
  return Promise.resolve();
}
