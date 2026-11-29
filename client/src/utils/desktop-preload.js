// 桌面资源预热：图标与壁纸在启动屏 / 其它页面空闲时提前写入浏览器缓存。
//
// 目标：进桌面时图标和壁纸已经命中缓存，不再先露出文字占位或渐变底。
// 约束（不能影响用户体验）：
//   - 只在 requestIdleCallback 里跑（不支持时退化为延时 setTimeout），永不阻塞启动/交互；
//   - 图标限 3 并发、同一 URL 只拉一次、失败静默；
//   - 尊重省流量模式与 2G 网络，这类环境下直接跳过预热，让页面自身按需加载。

import { APP_REGISTRY } from '@/core/app-registry';
import { preloadIconUrls, resolveAppIcon } from './icon-resolver';
import {
  isVideoWallpaper,
  preloadWallpaper,
  resolveVideoWallpaperUrl,
  videoPosterKey
} from './wallpaper-bg';

var _lastWallpaper = '';
var _videoWarmSrc = '';
var _videoWarmEl = null;
var _videoWarmTimer = null;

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

// 桌面路由是否正在显示（此时桌面自己会加载视频，预热层不重复拉一份）
function desktopOwnsWallpaper() {
  if (typeof document === 'undefined') return false;
  try {
    if (window.location.pathname === '/' && localStorage.getItem('token')) return true;
    return !!document.querySelector('.desktop-video-wallpaper');
  } catch (e) { return false; }
}

function clearVideoWarm() {
  if (_videoWarmTimer) { clearTimeout(_videoWarmTimer); _videoWarmTimer = null; }
  var video = _videoWarmEl;
  _videoWarmEl = null;
  if (!video) return;
  // 只做过 preload/seek，没 play 过；仍按媒体元素规范释放解码与连接
  try { video.pause(); } catch (e) {}
  try { video.removeAttribute('src'); video.load(); } catch (e) {}
  if (video.parentNode) video.parentNode.removeChild(video);
}

// 从预热视频抽首帧写成 poster：只 seek，不播放 —— 一旦 play 会触发全局媒体互斥，
// 把用户正在听的音乐/语音暂停掉（必须避免）。抓帧失败不清理预热元素，缓冲继续。
function captureVideoPoster(video, wallpaper) {
  var key;
  try {
    key = videoPosterKey(wallpaper);
    if (localStorage.getItem(key)) return;  // 已有首帧：直接继续预缓冲
  } catch (e) { return; }
  var finished = false;
  function finish(seeked) {
    if (finished) return;
    finished = true;
    if (!seeked) return;
    try {
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        var width = 1280;
        var height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth));
        var canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        var ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, width, height);
          var data = canvas.toDataURL('image/jpeg', 0.82);
          if (data && data.length > 1024) localStorage.setItem(key, data);
        }
      }
    } catch (e) { /* 跨域帧/配额不足：保留桌面首次播放后再抓帧 */ }
  }
  video.addEventListener('seeked', function() { finish(true); }, { once: true });
  // seek 迟迟不完成就不写 poster（宁可用渐变兜底，也不存黑帧）
  setTimeout(function() { finish(false); }, 1800);
  try {
    if (isFinite(video.duration) && video.duration > 0) {
      video.currentTime = Math.min(0.25, video.duration * 0.1);
    } else {
      finish(false);
    }
  } catch (e) { finish(false); }
}

// 预热动态壁纸：隐藏 video 只做 preload，把媒体数据先拉进缓存；
// 就绪后顺手抓一张真实首帧，下次进桌面第一眼就是壁纸本身。
function preloadVideoWallpaper(wp) {
  if (typeof document === 'undefined' || !document.body) return;
  var src = resolveVideoWallpaperUrl(wp);
  if (!src || _videoWarmSrc === wp) return;
  _videoWarmSrc = wp;
  clearVideoWarm();
  var video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('aria-hidden', 'true');
  video.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
  video.src = src;
  _videoWarmEl = video;
  document.body.appendChild(video);
  video.addEventListener('loadeddata', function() {
    captureVideoPoster(video, wp);
  }, { once: true });
  // 缓冲到「可持续播放」后再多留 3s：给首帧 seek/绘制留时间，也让媒体缓存写稳
  video.addEventListener('canplaythrough', function() {
    setTimeout(clearVideoWarm, 3000);
  }, { once: true });
  video.addEventListener('error', clearVideoWarm, { once: true });
  _videoWarmTimer = setTimeout(clearVideoWarm, 15000);
  try { video.load(); } catch (e) { clearVideoWarm(); }
}

// 预热壁纸：静态图直接进图片缓存；动态壁纸用隐藏 video 预缓冲（桌面正在用时不重复拉）
export function warmWallpaper(wallpaper) {
  if (typeof window === 'undefined' || !allowPrefetch()) return Promise.resolve();
  var wp = wallpaper;
  if (!wp) {
    try { wp = localStorage.getItem('wallpaper'); } catch (e) {}
  }
  wp = wp || 'default';
  if (wp === _lastWallpaper) return Promise.resolve();
  if (isVideoWallpaper(wp)) {
    // 桌面自己会加载视频：不记账，等离开桌面后由 App.vue 再补预热
    if (desktopOwnsWallpaper()) return Promise.resolve();
    _lastWallpaper = wp;
    preloadVideoWallpaper(wp);
    return Promise.resolve();
  }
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

// 从本地布局缓存里收集首屏真正会用到的应用名（Dock、固定区、各页图标、文件夹内）
function collectCachedLayoutNames() {
  var names = [];
  var seen = {};
  function push(name) {
    if (name && !seen[name]) { seen[name] = true; names.push(name); }
  }
  try {
    var layout = JSON.parse(localStorage.getItem('classintra_desktop_layout') || 'null');
    if (!layout) return [];
    if (Array.isArray(layout.dock)) layout.dock.forEach(push);
    if (Array.isArray(layout.pinnedApps)) layout.pinnedApps.forEach(push);
    var folders = layout.folders || {};
    if (Array.isArray(layout.pages)) {
      layout.pages.forEach(function(page) {
        if (!page || !Array.isArray(page.slots)) return;
        page.slots.forEach(function(slot) {
          if (!slot) return;
          if (slot.type === 'app') push(slot.name);
          else if (slot.type === 'folder' && folders[slot.id] && Array.isArray(folders[slot.id].apps)) {
            folders[slot.id].apps.forEach(push);
          }
        });
      });
    }
  } catch (e) {}
  return names;
}

// 启动屏阶段立即预热首屏图标：只拉本地布局实际用到的那些；
// 新设备/没有本地布局时退回全部官方图标（WebP 缩略图总量很小）。
// 与 warmAppIcons 共用 URL 去重，重复调用不会多拉。
export function warmDesktopFirstScreenIcons() {
  if (typeof window === 'undefined' || !allowPrefetch()) return Promise.resolve();
  var names = collectCachedLayoutNames();
  if (!names.length) return warmAppIcons();
  var byName = {};
  for (var i = 0; i < APP_REGISTRY.length; i++) byName[APP_REGISTRY[i].name] = APP_REGISTRY[i];
  var apps = [];
  for (var j = 0; j < names.length; j++) {
    if (byName[names[j]]) apps.push(byName[names[j]]);
  }
  return warmAppIcons(apps.length ? apps : null);
}

// 空闲时预热一套桌面资源；返回 Promise 仅供调试，调用方可忽略
export function scheduleDesktopWarmup(apps, timeout) {
  if (typeof window === 'undefined') return;
  idle(function() {
    warmWallpaper();
    warmAppIcons(apps);
  }, timeout);
}
