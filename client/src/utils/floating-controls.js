import { createOpticalGlassController } from './optical-glass';

// 布局组不绘制材质。真实操作各有一个背景层，SDK异步注入的按钮遵循同一规则。
var groups = new WeakMap();
export function createFloatingControlsController(element, options) {
  var factory = options && options.createController || createOpticalGlassController;
  var controls = new Map();
  var disposed = false;
  var selector = 'button, a[href], [role="button"]';
  function update(button) {
    // 这里不能因为「标记还在」就提前返回：第三方用 textContent 重绘按钮标签时会
    // 清空子节点，材质底板必须接回去，否则按钮会永久失去玻璃质感（有专门测试守这条）。
    // 真正昂贵的那一步（getComputedStyle 强制样式重算）已经在 optical-glass 的
    // refresh 里按需跳过 —— 优化放在那里，不能放在这里。
    button.classList.add('ci-floating-control');
    if (!controls.has(button)) controls.set(button, factory(button, { variant: 'regular' }));
    else controls.get(button).refresh();
  }
  function refresh() {
    if (disposed) return;
    var buttons = Array.prototype.slice.call(element.querySelectorAll(selector));
    // 存活集合用 Set：旧实现是 buttons.indexOf(button)，控件一多就是 O(n²)
    var alive = typeof Set === 'function' ? new Set(buttons) : null;
    controls.forEach(function(controller, button) {
      var stillThere = alive ? alive.has(button) : buttons.indexOf(button) !== -1;
      if (!stillThere) {
        controller.destroy();
        button.classList.remove('ci-floating-control');
        controls.delete(button);
      }
    });
    for (var i = 0; i < buttons.length; i++) update(buttons[i]);
  }
  // 同一轮 Vue patch 会连续触发多个 componentUpdated：合并成一次微任务刷新，
  // 否则一次渲染要扫整棵子树 N 遍。
  var scheduled = false;
  function scheduleRefresh() {
    if (disposed || scheduled) return;
    scheduled = true;
    var flush = function() {
      scheduled = false;
      refresh();
    };
    if (typeof Promise === 'function') Promise.resolve().then(flush);
    else setTimeout(flush, 0);
  }
  function includesControl(node) {
    if (!node || node.nodeType !== 1) return false;
    return !!((node.matches && node.matches(selector)) || (node.querySelector && node.querySelector(selector)));
  }
  function owner(node) {
    while (node && node !== element) {
      if (controls.has(node)) return node;
      node = node.parentNode;
    }
    return null;
  }
  var observer = new element.ownerDocument.defaultView.MutationObserver(function(records) {
    if (disposed) return;
    // 原生 SDK render 会直接替换 className，不经过 Vue componentUpdated。
    // 只在标记被擦除时恢复，忽略我们自己写入的完整标记，避免微任务刷新循环。
    var structureChanged = false;
    var changed = new Set();
    records.forEach(function(record) {
      if (record.type === 'attributes') {
        if (controls.has(record.target) && (!record.target.classList.contains('ci-floating-control') ||
          !record.target.classList.contains('ci-optical-surface'))) changed.add(record.target);
        return;
      }
      if (record.type !== 'childList') return;
      var added = Array.prototype.slice.call(record.addedNodes || []);
      var removed = Array.prototype.slice.call(record.removedNodes || []);
      if (added.concat(removed).some(includesControl)) { structureChanged = true; return; }
      // 光学层由我们接回，忽略其新增记录；移除它仍须修复。
      if (!removed.length && added.length && added.every(function(node) {
        return node.nodeType === 1 && node.classList && node.classList.contains('ci-optical-backdrop');
      })) return;
      var button = owner(record.target);
      if (button) changed.add(button);
    });
    // 仅按钮树变化才重新扫描整组；旁边的计数、状态文字不应反复测量所有玻璃。
    if (structureChanged) refresh();
    else changed.forEach(update);
  });
  observer.observe(element, { childList: true, attributes: true, attributeFilter: ['class'], subtree: true });
  refresh();
  return {
    refresh: refresh,
    scheduleRefresh: scheduleRefresh,
    destroy: function() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      controls.forEach(function(controller, button) { controller.destroy(); button.classList.remove('ci-floating-control'); });
      controls.clear();
    }
  };
}
export var floatingControlsDirective = {
  inserted: function(element) { if (!groups.has(element)) groups.set(element, createFloatingControlsController(element)); },
  componentUpdated: function(element) { var controller = groups.get(element); if (controller) controller.scheduleRefresh(); },
  unbind: function(element) { var controller = groups.get(element); if (controller) controller.destroy(); groups.delete(element); }
};
