/**
 * 认证页（登录/注册）壁纸
 *
 * 不再镜像用户自选的桌面壁纸（settings.wallpaper 可能指向部署方自添加的任意内容，
 * 包括第三方版权素材），认证页固定使用这张项目内置的纯 CSS 渐变：
 * 深空蓝夜色 + 极光光晕，与品牌蓝同源，适配白色标识与毛玻璃面板。
 * 零资源加载、开箱一致，视觉上仍延续「启动动画 → 登录 → 桌面」的
 * iOS 式多层渐变合成语言（与下方 WALLPAPER_MAP 同构）。
 */
export var AUTH_WALLPAPER =
  'radial-gradient(90% 70% at 82% 8%, rgba(120,190,255,0.30) 0%, rgba(120,190,255,0) 55%),' +
  'radial-gradient(110% 85% at 10% 96%, rgba(64,140,255,0.32) 0%, rgba(64,140,255,0) 60%),' +
  'linear-gradient(135deg, #001233 0%, #06255C 52%, #0A3D8F 100%)';

/**
 * 渐变壁纸预设（单一数据源）
 *
 * 原先 Desktop.vue 内联一份、并注释「与 utils/wallpaper-bg.js 的 GRADIENT_MAP 保持一致」，
 * 但那份 GRADIENT_MAP 从未存在 —— 两处同步是空约定。应用打开/返回转场需要在
 * 页面容器背后露出「桌面」，这里统一出口，Desktop 与应用背景共用同一套渐变。
 *
 * 多层合成：主渐变 + radial 光晕（iOS 壁纸的景深感来自光晕，不是单色渐变）。
 */
export var WALLPAPER_MAP = {
  'default': 'radial-gradient(90% 70% at 82% 8%, rgba(191,238,255,0.85) 0%, rgba(191,238,255,0) 55%), radial-gradient(110% 85% at 8% 96%, rgba(0,61,122,0.55) 0%, rgba(0,61,122,0) 60%), linear-gradient(135deg, #0A84FF 0%, #2E7CF6 48%, #4FB3F9 100%)',
  'ocean': 'radial-gradient(100% 75% at 80% 12%, rgba(90,200,250,0.5) 0%, rgba(90,200,250,0) 55%), linear-gradient(140deg, #001D45 0%, #003D7A 40%, #0055B8 75%, #007AFF 100%)',
  'sky': 'radial-gradient(90% 70% at 85% 6%, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0) 55%), linear-gradient(135deg, #0A84FF 0%, #3FA1F8 45%, #5AC8FA 75%, #BFEEFF 100%)',
  'night': 'linear-gradient(135deg, #000000 0%, #1C1C1E 50%, #2C2C2E 100%)',
  'dawn': 'radial-gradient(90% 70% at 80% 10%, rgba(255,204,0,0.55) 0%, rgba(255,204,0,0) 55%), linear-gradient(135deg, #FF2D55 0%, #FF9500 55%, #FFCC00 100%)',
  'arctic': 'radial-gradient(90% 70% at 82% 10%, rgba(255,255,255,0.8) 0%, rgba(255,255,255,0) 55%), linear-gradient(135deg, #90CAF9 0%, #BBDEFB 50%, #E3F2FD 100%)',
  // 内置壁纸：使用者提供的 10 张自然场景照片（素材授权由提供者确认，见 NOTICE.md）。
  // 蓝/青灰主调与蓝白玻璃 UI 同源，边缘留白保证桌面图标清晰。
  'default': '/resources/public/wallpaper/bessi-tree-736882_1920.jpg',
  'sunset': '/resources/public/wallpaper/jplenio-sunset-7449868_1920.jpg',
  'ice': '/resources/public/wallpaper/htoh-ice-2381291_1920.jpg',
  'water': '/resources/public/wallpaper/couleur-water-3710420_1920.jpg',
  'blossom': '/resources/public/wallpaper/smiling_vivian-spring-2322682_1920.jpg',
  'clouds': '/resources/public/wallpaper/photo-graphe-sky-3294543_1920.jpg',
  'stars': '/resources/public/wallpaper/ptnorbert-star-trails-2234343_1920.jpg',
  'flame': '/resources/public/wallpaper/roshan_bhatia-flowers-7382926_1920.jpg',
  'nighttree': '/resources/public/wallpaper/bessi-tree-736882_1920.jpg',
  'mountain': '/resources/public/wallpaper/florianhoellmueller-mountains-4950252_1920.jpg',
  'fog': '/resources/public/wallpaper/elg21-fog-4436636.jpg',
  // 旧版本保存的 aurora/seashore/forest/dunes 指向默认值，避免升级后回到渐变
  'aurora': '/resources/public/wallpaper/jplenio-sunset-7449868_1920.jpg',
  'seashore': '/resources/public/wallpaper/couleur-water-3710420_1920.jpg',
  'forest': '/resources/public/wallpaper/jplenio-sunset-7449868_1920.jpg',
  'dunes': '/resources/public/wallpaper/florianhoellmueller-mountains-4950252_1920.jpg'
};

/**
 * 设置页预览用的缩略图地址：从完整壁纸路径推导 /thumbs/<同名>.webp。
 * 桌面仍加载全尺寸原图，预览只加载约 160KB 的小图（原图合计约 8MB）。
 * 不是内置图片（渐变 / 绝对 URL / 部署方自定义图）时返回空串，由调用方回退。
 */
export function wallpaperThumb(wp) {
  var value = typeof wp === 'string' ? wp : '';
  var m = value.match(/^(.*\/)([^/]+)\.(?:png|jpe?g|webp|gif|bmp)(?:[?#].*)?$/i);
  return m ? m[1] + 'thumbs/' + m[2] + '.webp' : '';
}

/** 设置页「内置」壁纸列表（与 WALLPAPER_MAP 同源，避免两处漂移） */
export var WALLPAPER_PRESETS = [
  { id: 'default', name: '夜树', gradient: WALLPAPER_MAP['default'] },
  { id: 'ice', name: '蓝冰', gradient: WALLPAPER_MAP['ice'] },
  { id: 'water', name: '水波', gradient: WALLPAPER_MAP['water'] },
  { id: 'blossom', name: '春樱', gradient: WALLPAPER_MAP['blossom'] },
  { id: 'clouds', name: '云海', gradient: WALLPAPER_MAP['clouds'] },
  { id: 'stars', name: '星轨', gradient: WALLPAPER_MAP['stars'] },
  { id: 'flame', name: '火焰花', gradient: WALLPAPER_MAP['flame'] },
  { id: 'sunset', name: '晨雾湖', gradient: WALLPAPER_MAP['sunset'] },
  { id: 'mountain', name: '秋山', gradient: WALLPAPER_MAP['mountain'] },
  { id: 'fog', name: '雾山', gradient: WALLPAPER_MAP['fog'] }
];

// 允许 URL 携带 ?v=mtime / #hash（壁纸列表给静态图加了版本参数）
var VIDEO_RE = /\.(mp4|webm|mov)(?:[?#].*)?$/i;
var IMAGE_RE = /\.(png|jpe?g|webp|gif|bmp)(?:[?#].*)?$/i;

export function isVideoWallpaper(wp) {
  return !!wp && VIDEO_RE.test(wp);
}

// 视频壁纸的最终播放地址（含用户选择的绝对 URL / ?v= 版本参数）
export function resolveVideoWallpaperUrl(wp) {
  var value = wp || '';
  if (!isVideoWallpaper(value)) return '';
  if (value.indexOf('/') === 0 || value.indexOf('http') === 0) return value;
  return '/resources/public/wallpaper/' + value;
}

export function isImageWallpaper(wp) {
  return !!wp && IMAGE_RE.test(wp);
}

// 保留既有哈希与缓存键；桌面和路由转场读取同一张本地视频首帧。
export function videoPosterKey(wallpaper) {
  var name = String(wallpaper || '');
  var hash = 5381;
  for (var i = 0; i < name.length; i++) hash = ((hash << 5) + hash + name.charCodeAt(i)) | 0;
  return 'ci_wp_poster_v2_' + (hash >>> 0).toString(36);
}

export function readVideoWallpaperPoster(wallpaper) {
  try {
    var value = localStorage.getItem(videoPosterKey(wallpaper));
    return value && /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(value) ? value : '';
  } catch (e) { return ''; }
}

export function posterWallpaperStyle(poster) {
  return { backgroundImage: 'url(' + poster + ')', backgroundSize: 'cover', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' };
}

/**
 * 静态壁纸样式（渐变 / 图片 / 绝对 URL）
 * 视频壁纸不在静态层处理 —— 调用方保留视频元素，静态层只做兜底。
 */
export function resolveStaticWallpaper(wp) {
  var value = wp || 'default';
  // 仅接受项目缓存的栅格首帧，不接受可执行 SVG/HTML data URL。
  if (/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)) return posterWallpaperStyle(value);
  if (value.indexOf('/') === 0 || value.indexOf('http') === 0) {
    return {
      backgroundImage: 'url(' + value + ')',
      backgroundSize: 'cover',
      backgroundPosition: 'center'
    };
  }
  if (isImageWallpaper(value)) {
    return {
      backgroundImage: 'url(/resources/public/wallpaper/' + value + ')',
      backgroundSize: 'cover',
      backgroundPosition: 'center'
    };
  }
  if (WALLPAPER_MAP[value]) {
    var mapped = WALLPAPER_MAP[value];
    // 内置预设可以是渐变简写，也可以是本地图片路径
    if (mapped.indexOf('/') === 0 || mapped.indexOf('http') === 0) {
      return {
        backgroundImage: 'url(' + mapped + ')',
        backgroundSize: 'cover',
        backgroundPosition: 'center'
      };
    }
    return { background: mapped };
  }
  return { background: WALLPAPER_MAP['default'] };
}

/**
 * 预热静态壁纸图片（启动屏 / 其它页面空闲时调用）。
 * 进桌面时 CSS background 直接命中缓存，不再先露渐变再跳成图片。
 * 渐变壁纸零资源；data URL 已在内存；视频壁纸由 index.html 的 <link preload> 负责。
 */
export function preloadWallpaper(wp) {
  var value = wp || 'default';
  if (typeof window === 'undefined' || typeof Image === 'undefined') return Promise.resolve();
  if (isVideoWallpaper(value) || /^data:image\//i.test(value)) return Promise.resolve();
  var url = '';
  if (value.indexOf('/') === 0 || value.indexOf('http') === 0) url = value;
  else if (isImageWallpaper(value)) url = '/resources/public/wallpaper/' + value;
  else if (WALLPAPER_MAP[value] && WALLPAPER_MAP[value].indexOf('/') === 0) url = WALLPAPER_MAP[value];
  if (!url) return Promise.resolve();
  return new Promise(function(resolve) {
    var img = new Image();
    img.onload = function() {
      if (img.decode) img.decode().then(resolve, resolve);
      else resolve();
    };
    img.onerror = function() { resolve(); };
    img.src = url;
  });
}

export default {
  AUTH_WALLPAPER: AUTH_WALLPAPER,
  WALLPAPER_MAP: WALLPAPER_MAP,
  wallpaperThumb: wallpaperThumb,
  isVideoWallpaper: isVideoWallpaper,
  isImageWallpaper: isImageWallpaper,
  resolveVideoWallpaperUrl: resolveVideoWallpaperUrl,
  resolveStaticWallpaper: resolveStaticWallpaper,
  preloadWallpaper: preloadWallpaper
};
