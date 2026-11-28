// 兼容Chrome80；只决定焦点提示，不blur、不阻止原生点击/键盘/触摸事件。
export function installFocusModality(doc) {
  var mode = 'pointer';
  var current = null;
  var disposed = false;
  var ignored = '.lock-screen, .app-shell[data-app-name="pet"], .app-shell[data-app-name="shiguang"]';
  function release() {
    if (current) current.removeAttribute('data-ci-focus');
    current = null;
  }
  function eligible(element) {
    var app = doc.getElementById('app');
    if (!element || !element.setAttribute || !app || !app.contains(element)) return false;
    if (element.closest && element.closest(ignored)) return false;
    // 所有可聚焦控件都追踪输入方式：键盘聚焦要给可见焦点环，指针点击要静默。
    // 编辑框的光标仍然保留；data-ci-focus 只决定「是否画环」，不改焦点/输入行为。
    return true;
  }
  function sync(element) {
    if (current !== element) release();
    if (!eligible(element)) return;
    current = element;
    current.setAttribute('data-ci-focus', mode);
  }
  function pointer() { mode = 'pointer'; sync(doc.activeElement); }
  function keydown(event) {
    if (event.isComposing || event.metaKey || event.altKey || event.ctrlKey) return;
    if (['Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Enter', ' '].indexOf(event.key) === -1) return;
    mode = 'keyboard';
    sync(doc.activeElement);
  }
  function focusin(event) { sync(event.target); }
  function focusout(event) { if (event.target === current) release(); }
  var listeners = { pointerdown: pointer, mousedown: pointer, touchstart: pointer, keydown: keydown, focusin: focusin, focusout: focusout };
  Object.keys(listeners).forEach(function(type) { doc.addEventListener(type, listeners[type], true); });
  sync(doc.activeElement);
  return function() {
    if (disposed) return;
    disposed = true;
    Object.keys(listeners).forEach(function(type) { doc.removeEventListener(type, listeners[type], true); });
    release();
  };
}
