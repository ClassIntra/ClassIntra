// 桌面资源预热：图标与壁纸在启动屏 / 其它页面空闲时提前写入浏览器缓存。
//
// 目标：进桌面时图标和壁纸已经命中缓存，不再先露出文字占位或渐变底。
// 约束（不能影响用户体验）：
//   - 只在 requestIdleCallback 里跑（不支持时退化为延时 setTimeout），永不阻塞启动/交互；
//   - 图标限 3 并发、同一 URL 只拉一次、失败静默；
//   - 尊重省流量模式与 2G 网络，这类环境下直接跳过预热，让页面自身按需加载。

import { APP_REGISTRY } from '@/core/app-registry';
import { preloadIconUrls, resolveAppIcon } from './icon-resolver';
import { preloadWallpaper } from './wallpaper-bg';

var _lastWallpaper = '';

function idle(fn, timeout) {
  if (typeof window === 'undefined') { fn(); return; }
  if (window.requestIdleCallback) {
    window.requestIdleCallback(function() { fn(); }, { timeout: timeout || 1500 });
  } else {
    // 老内核没有 requestIdleCallback：至少等启动期请求先发出去，再预热图标
    setTimeout(fn, 1200);
  }
}

function allowPrefetch() {
  try {
    var c = navigator.connection;
    if (!c) return true;
    if (c.saveData) return false;
    if (c.effectiveType === 'slow-2g' || c.effectiveType === '2g') return false;
  } catch (e) {}
  return true;
}

// 预热壁纸（渐变壁纸零请求；视频由 index.html 的 preload 负责）
export function warmWallpaper(wallpaper) {
  if (typeof window === 'undefined' || !allowPrefetch()) return Promise.resolve();
  var wp = wallpaper;
  if (!wp) {
    try { wp = localStorage.getItem('wallpaper'); } catch (e) {}
  }
  wp = wp || 'default';
  if (wp === _lastWallpaper) return Promise.resolve();
  _lastWallpaper = wp;
  return preloadWallpaper(wp);
}

// 预热应用图标：apps 缺省用官方注册表；市场应用合并后由 App.vue 再调一次补齐
export function warmAppIcons(apps) {
  if (typeof window === 'undefined' || !allowPrefetch()) return Promise.resolve();
  var list = (apps && apps.length) ? apps : APP_REGISTRY;
  var urls = [];
  for (var i = 0; i < list.length; i++) {
    var url = resolveAppIcon(list[i]);
    if (url) urls.push(url);
  }
  return preloadIconUrls(urls, { concurrency: 3 });
}

// 空闲时预热一套桌面资源；返回 Promise 仅供调试，调用方可忽略
export function scheduleDesktopWarmup(apps, timeout) {
  if (typeof window === 'undefined') return;
  idle(function() {
    warmWallpaper();
    warmAppIcons(apps);
  }, timeout);
}
