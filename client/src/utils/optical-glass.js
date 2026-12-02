import { createGlass } from '../vendor/liquidglass/liquid-glass.js';

// liquidglass.dev 的光学引擎只采样独立背景层；永远不对文字所在元素使用内容滤镜。
var controllers = new WeakMap();

// ============================================================
// 共享唤起点
// ------------------------------------------------------------
// 旧实现是「每个玻璃控件各配一个 MutationObserver + 一个 visibilitychange 监听」。
// 市场页有上百个玻璃按钮，就是上百个观察器盯着同一个 <html>、上百个全局监听 ——
// 而它们要做的事完全一样：把自己的 refresh 跑一遍。
// 现在每个 Document 只留一份观察器，属性/可见性变化时统一通知所有活跃控件。
// 控件增删只改数组，不碰 DOM 与事件系统。
// ============================================================
var docHub = typeof WeakMap === 'function' ? new WeakMap() : null;

function hubFor(doc, win) {
  if (!docHub) return null;
  var hub = docHub.get(doc);
  if (hub) return hub;
  hub = { list: [], observer: null, onVisibility: null };
  try {
    hub.observer = new win.MutationObserver(function() {
      var list = hub.list;
      for (var i = 0; i < list.length; i++) {
        try { list[i](); } catch (e) {}
      }
    });
    hub.observer.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ['data-perf', 'data-glass', 'data-glass-transparency', 'data-theme']
    });
  } catch (e) {
    hub.observer = null;
  }
  hub.onVisibility = function() {
    var list = hub.list;
    for (var i = 0; i < list.length; i++) {
      try { list[i](); } catch (e) {}
    }
  };
  doc.addEventListener('visibilitychange', hub.onVisibility);
  docHub.set(doc, hub);
  return hub;
}

// 最后一个控件销毁后把共享观察器一并回收：没有控件了就不该继续盯着 <html>，
// 也不该留着一个永远不会有人响应的 visibilitychange 监听。
function releaseHub(doc, hub) {
  if (!hub || (hub.list && hub.list.length)) return;
  if (hub.observer) {
    try { hub.observer.disconnect(); } catch (e) {}
    hub.observer = null;
  }
  if (hub.onVisibility) {
    try { doc.removeEventListener('visibilitychange', hub.onVisibility); } catch (e) {}
    hub.onVisibility = null;
  }
  if (docHub) docHub.delete(doc);
}

// 静态材质总开关（2026-11-24）。
// true  = 不创建折射镜片：底板只有 CSS 着色 + Acrylic 噪点 + 内高光，静止/滚动/滑页
//         共用同一个渲染路径，材质不可能出现差异，也不再有任何 backdrop-filter 的每帧重采样。
// false = 恢复真折射（SVG 位移图 + 镜面高光）。真机上若要回到「玻璃会弯折背景」的效果，
//         把这里改回 false 即可——CSS 侧的高浓度着色会自动让位给折射层的行内 backdrop-filter。
var STATIC_GLASS = true;

// 供设置页的玻璃预览等消费方对齐：静态模式下调镜片没有意义，预览必须显示同一套材质，
// 否则「预览里有折射、真机上没有」会让人以为功能坏了。
export var opticalGlassStatic = STATIC_GLASS;

// 运行期开关（测试与将来做「材质偏好」时用）。改完需要下一次 refresh 才生效。
export function setOpticalGlassStatic(value) {
  STATIC_GLASS = !!value;
  opticalGlassStatic = STATIC_GLASS;
}

export function createOpticalGlassController(element, options) {
  var doc = element.ownerDocument;
  var win = doc.defaultView;
  var root = doc.documentElement;
  var factory = options && options.createGlass || createGlass;
  var clear = !!(options && options.variant === 'clear');
  var layer = doc.createElement('span');
  layer.className = 'ci-optical-backdrop';
  layer.setAttribute('aria-hidden', 'true');
  var oldPosition = element.style.position;
  element.classList.add('ci-optical-surface');
  if (clear) element.classList.add('ci-optical-surface--clear');
  element.appendChild(layer);
  var media = win.matchMedia('(prefers-reduced-transparency: reduce)');
  var lens = null;
  var disposed = false;
  var supported = !!(win.CSS && win.CSS.supports && win.CSS.supports('backdrop-filter', 'url("#ci-optics-probe")'));
  // 定位复核策略：
  //   positionApplied = 我们确实写过内联 relative；
  //   resolved        = 至少判定过一次。
  // 两种情况下才重新读计算样式：
  //   1) 还没判定过；
  //   2) 我们写过 relative，但它被 Vue 的 :style 更新清掉了（此时必须补回来，
  //      否则底板会逃到全屏 —— 见 optical-glass.test「Vue重渲染清除行内定位」）。
  // 反过来，本身就是 absolute/fixed 的浮动按钮，内联 position 永远是空串，
  // 绝不能因为「空串」就重读 —— 市场页上百个这类按钮，每次组件更新重算一次
  // 强制样式，实测单页 1.9 秒全花在这条链上。
  var positionResolved = false;
  var positionApplied = false;

  function stop() {
    if (!lens) return;
    lens.destroy();
    lens = null;
  }
  function refresh() {
    if (disposed) return;
    // 第三方常用 textContent 重绘按钮标签；复用并接回背景，不能丢失或叠加材质。
    if (layer.parentNode !== element) element.appendChild(layer);
    // Vue2 更新 :class 会替换完整 class 属性；材质标记必须随组件更新重新确认。
    element.classList.add('ci-optical-surface');
    if (clear) element.classList.add('ci-optical-surface--clear');
    // Vue2 更新 style 也可能清掉插入时的定位；底板必须始终以本控件为包含块。
    if (!positionResolved || (positionApplied && element.style.position !== 'relative')) {
      var style = win.getComputedStyle(element);
      if (style.position === 'static') {
        element.style.position = 'relative';
        positionApplied = true;
      } else {
        positionApplied = false;
      }
      positionResolved = true;
    }
    if (STATIC_GLASS) { stop(); return; }
    var style2 = win.getComputedStyle(element);
    var flat = doc.hidden || media.matches || root.getAttribute('data-perf') === 'low' ||
      root.getAttribute('data-glass') === 'flat' || root.getAttribute('data-glass-transparency') === 'fully-tinted';
    if (flat || !supported) { stop(); return; }
    var clarity = parseFloat(style2.getPropertyValue('--ios27-glass-transparency'));
    if (!isFinite(clarity)) clarity = .5;
    var radius = Math.min(parseFloat(style2.borderTopLeftRadius) || 24, element.clientWidth / 2, element.clientHeight / 2);
    var parameters = {
      mode: 'backdrop', fit: true, radius: radius,
      refraction: 6 + clarity * 5, bezel: .42, curvature: 4, ior: 1.5,
      chroma: 0, blur: clear ? 1.2 + (1 - clarity) * 2 : 4 + (1 - clarity) * 4,
      specular: .32, specularWidth: 1.5, mapScale: 1,
      fallback: 'blur(10px) saturate(1.2)'
    };
    try {
      if (lens) lens.update(parameters);
      else lens = factory(layer, parameters);
    } catch (e) { stop(); supported = false; }
  }
  var hub = hubFor(doc, win);
  if (hub) hub.list.push(refresh);
  if (media.addListener) media.addListener(refresh);
  refresh();
  return {
    refresh: refresh,
    destroy: function() {
      if (disposed) return;
      disposed = true;
      stop();
      if (hub) {
        var idx = hub.list.indexOf(refresh);
        if (idx !== -1) hub.list.splice(idx, 1);
        releaseHub(doc, hub);
      }
      if (media.removeListener) media.removeListener(refresh);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
      element.classList.remove('ci-optical-surface');
      element.classList.remove('ci-optical-surface--clear');
      element.style.position = oldPosition;
    }
  };
}

export var opticalGlassDirective = {
  inserted: function(element, binding) {
    if (!controllers.has(element)) controllers.set(element, createOpticalGlassController(element, {
      variant: binding && binding.value && binding.value.variant === 'clear' ? 'clear' : 'regular'
    }));
  },
  componentUpdated: function(element) {
    var controller = controllers.get(element);
    if (controller) controller.refresh();
  },
  unbind: function(element) {
    var controller = controllers.get(element);
    if (controller) controller.destroy();
    controllers.delete(element);
  }
};
