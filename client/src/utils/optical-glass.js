import { createGlass } from '../vendor/liquidglass/liquid-glass.js';

// liquidglass.dev 的光学引擎只采样独立背景层；永远不对文字所在元素使用内容滤镜。
var controllers = new WeakMap();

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
  if (win.getComputedStyle(element).position === 'static') element.style.position = 'relative';
  element.classList.add('ci-optical-surface');
  if (clear) element.classList.add('ci-optical-surface--clear');
  element.appendChild(layer);
  var media = win.matchMedia('(prefers-reduced-transparency: reduce)');
  var lens = null;
  var disposed = false;
  var supported = !!(win.CSS && win.CSS.supports && win.CSS.supports('backdrop-filter', 'url("#ci-optics-probe")'));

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
    // 只读一次计算样式：refresh 挂在 componentUpdated 上，重复 getComputedStyle 会反复强制同步样式计算。
    var style = win.getComputedStyle(element);
    if (style.position === 'static') element.style.position = 'relative';
    if (STATIC_GLASS) { stop(); return; }
    var flat = doc.hidden || media.matches || root.getAttribute('data-perf') === 'low' ||
      root.getAttribute('data-glass') === 'flat' || root.getAttribute('data-glass-transparency') === 'fully-tinted';
    if (flat || !supported) { stop(); return; }
    var clarity = parseFloat(style.getPropertyValue('--ios27-glass-transparency'));
    if (!isFinite(clarity)) clarity = .5;
    var radius = Math.min(parseFloat(style.borderTopLeftRadius) || 24, element.clientWidth / 2, element.clientHeight / 2);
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
  var observer = new win.MutationObserver(refresh);
  observer.observe(root, { attributes: true, attributeFilter: ['data-perf', 'data-glass', 'data-glass-transparency', 'data-theme'] });
  if (media.addListener) media.addListener(refresh);
  doc.addEventListener('visibilitychange', refresh);
  refresh();
  return {
    refresh: refresh,
    destroy: function() {
      if (disposed) return;
      disposed = true;
      stop();
      observer.disconnect();
      if (media.removeListener) media.removeListener(refresh);
      doc.removeEventListener('visibilitychange', refresh);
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
