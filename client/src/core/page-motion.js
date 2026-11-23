// 路由已经完成后才播放视觉过渡，动画永远不持有导航或组件销毁的回调。
var EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

// 临界阻尼的离散采样：快速响应、平稳收敛，不把整页放大到视口之外。
// 这是Web近似，不依赖较新CSS linear()或第三方物理引擎。
function openFrames(scale, origin) {
  var frames = [];
  var end = 1 - 13 * Math.exp(-12);
  for (var i = 0; i <= 20; i++) {
    var offset = i / 20;
    var t = 12 * offset;
    var progress = (1 - (1 + t) * Math.exp(-t)) / end;
    var value = i === 0 ? scale : scale + (1 - scale) * progress;
    frames.push({ offset: offset, transform: i === 20 ? 'none' : 'scale(' + value + ')', transformOrigin: origin });
  }
  return frames;
}

export function pageMotionSpec(kind, rect, width, height) {
  if (kind === 'open' && rect && width > 0 && height > 0) {
    var scale = Math.max(0.08, Math.min(0.25, Math.min(rect.w / width, rect.h / height)));
    var origin = (rect.x + rect.w / 2) + 'px ' + (rect.y + rect.h / 2) + 'px';
    return {
      frames: openFrames(scale, origin),
      // 采样已包含阻尼进度；WAAPI只在采样点间插值，不能再叠一层缓动。
      options: { duration: 360, easing: 'linear' }
    };
  }
  if (kind === 'home') {
    // 桌面壁纸原尺寸回场，不把整个桌面缩成图标再放大；图标网格天然稳定。
    return { frames: [{ transform: 'none' }], options: { duration: 0, easing: EASE_OUT } };
  }
  var distance = kind === 'push' ? 24 : kind === 'pop' ? -18 : 0;
  return {
    frames: [{ transform: 'translateX(' + distance + 'px)' }, { transform: 'none' }],
    options: { duration: kind === 'pop' ? 180 : 210, easing: EASE_OUT }
  };
}

export function createPageMotion(mark) {
  var active;
  var activeElement;
  function cancel() {
    var previous = active;
    active = null;
    activeElement = null;
    if (!previous) return;
    previous.onfinish = previous.oncancel = null;
    try { previous.cancel(); } finally { mark(false); }
  }
  return {
    cancel: cancel,
    play: function(element, kind, rect, width, height) {
      var current = null;
      if (active && activeElement === element) {
        try {
          var win = element.ownerDocument && element.ownerDocument.defaultView;
          var style = win && win.getComputedStyle(element);
          if (style && style.transform && style.transform !== 'none') current = { transform: style.transform, transformOrigin: style.transformOrigin };
        } catch (e) {}
      }
      cancel();
      if (!element || typeof element.animate !== 'function') return;
      var spec = pageMotionSpec(kind, rect, width, height);
      if (!spec.options.duration) return;
      if (current) {
        // 重新触发同一页面时，先接住当前视觉状态；不能跳回图标大小或侧移起点。
        spec.frames = [current, { transform: 'none', transformOrigin: current.transformOrigin }];
        spec.options = { duration: Math.min(spec.options.duration, 240), easing: EASE_OUT };
      }
      var animation;
      try { animation = element.animate(spec.frames, spec.options); } catch (e) { return; }
      if (!animation) return;
      active = animation;
      activeElement = element;
      mark(true);
      animation.onfinish = animation.oncancel = function() {
        if (active !== animation) return;
        active = null;
        activeElement = null;
        animation.onfinish = animation.oncancel = null;
        mark(false);
      };
    }
  };
}
