// 左边缘右滑返回（iPadOS 手势）
// ============================================================
// 触发条件（全部满足才动作 —— 宁可不响应，也不能误触）：
//   1. touchstart 落在左边缘 26px 内，单指
//   2. 当前不在桌面路由，且不在锁屏
//   3. 横向位移主导（|dy| > |dx| + 14 视为纵向滚动，立刻放弃）
//   4. 释放时 dx ≥ 84px，或 dx > 40px 且速度 ≥ 0.45px/ms
//
// 反馈：左边缘一条随位移生长的白色圆角指示条（直写 DOM，不走响应式，
// 避免每帧重渲染；只有 transform/opacity 两个合成属性）。
//
// 返回目标：
//   - 应用首页（ROUTE_APP_MAP 命中）→ push('/')
//   - 应用内子页 → router.back()，320ms 未离开则 replace('/') 兜底
//
// 编码约定：var / function / 单引号（Chrome 80 基线）

import router from '@/router';
import { ROUTE_APP_MAP } from '@/core/router-aggregator';

var EDGE = 26;
var DIST = 84;
var VELOCITY = 0.45;
var MAX_TRACE = 20; // 允许从屏幕最左 26px 起手

var _inited = false;
var _tracking = false;
var _sx = 0;
var _sy = 0;
var _dx = 0;
var _st = 0;
var _bar = null;

function ensureBar() {
  if (_bar) return _bar;
  _bar = document.createElement('div');
  _bar.setAttribute('aria-hidden', 'true');
  _bar.style.cssText =
    'position:fixed;left:0;top:50%;width:4px;height:96px;margin-top:-48px;' +
    'border-radius:0 4px 4px 0;background:rgba(255,255,255,0.92);' +
    'box-shadow:0 0 10px rgba(0,0,0,0.28);transform-origin:left center;' +
    'transform:scaleY(0.2);opacity:0;pointer-events:none;z-index:99998;';
  document.body.appendChild(_bar);
  return _bar;
}

function showBar(progress) {
  var bar = ensureBar();
  var p = progress < 0 ? 0 : (progress > 1 ? 1 : progress);
  bar.style.transform = 'scaleY(' + (0.2 + 0.8 * p).toFixed(3) + ')';
  bar.style.opacity = (0.15 + 0.75 * p).toFixed(3);
}

function hideBar() {
  if (!_bar) return;
  _bar.style.opacity = '0';
  _bar.style.transform = 'scaleY(0.2)';
}

function reset() {
  _tracking = false;
  _dx = 0;
  hideBar();
}

function isDesktopRoute() {
  var path = (router.currentRoute && router.currentRoute.path) || '/';
  return path === '/';
}

function looksLocked() {
  return !!document.querySelector('.lock-screen');
}

function goBack() {
  var path = (router.currentRoute && router.currentRoute.path) || '';
  if (!path || path === '/') return;
  if (ROUTE_APP_MAP[path]) {
    // 应用首页 → 回桌面
    router.push('/').catch(function() {});
    return;
  }
  // 应用内二级页 → 回上一级；无历史可退时兜底回桌面
  var before = router.currentRoute.fullPath;
  try { router.back(); } catch (e) {}
  setTimeout(function() {
    if (router.currentRoute && router.currentRoute.fullPath === before) {
      router.replace('/').catch(function() {});
    }
  }, 320);
}

function onTouchStart(e) {
  if (_tracking) return;
  if (!e.touches || e.touches.length !== 1) return;
  if (isDesktopRoute() || looksLocked()) return;
  var t = e.touches[0];
  if (t.clientX > MAX_TRACE) return;
  _tracking = true;
  _sx = t.clientX;
  _sy = t.clientY;
  _dx = 0;
  _st = Date.now();
}

function onTouchMove(e) {
  if (!_tracking) return;
  if (!e.touches || !e.touches.length) { reset(); return; }
  var t = e.touches[0];
  var dx = t.clientX - _sx;
  var dy = t.clientY - _sy;
  // 纵向主导：用户想滚页面，立刻让路
  if (Math.abs(dy) > Math.abs(dx) + 14) { reset(); return; }
  if (dx <= 0) { _dx = 0; hideBar(); return; }
  _dx = dx;
  showBar(dx / DIST);
}

function onTouchEnd() {
  if (!_tracking) return;
  var dt = Math.max(1, Date.now() - _st);
  var speed = _dx / dt;
  var go = _dx >= DIST || (_dx > 40 && speed >= VELOCITY);
  _tracking = false;
  hideBar();
  if (go) goBack();
}

export function initEdgeSwipeBack() {
  if (_inited) return;
  _inited = true;
  // passive: true —— 不阻止默认行为，纵向滚动/页面惯性完全不受影响
  document.addEventListener('touchstart', onTouchStart, { passive: true });
  document.addEventListener('touchmove', onTouchMove, { passive: true });
  document.addEventListener('touchend', onTouchEnd, { passive: true });
  document.addEventListener('touchcancel', reset, { passive: true });
}

export default { init: initEdgeSwipeBack };
