// 受控弹层的键盘与焦点生命周期。由调用方在 nextTick 后打开，销毁时释放。
export function focusDialog(dialog, onEscape) {
  if (!dialog) return function() {};
  var previous = document.activeElement;
  var released = false;
  var backwards = false;
  function controls() {
    return Array.prototype.filter.call(dialog.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],audio[controls],video[controls],[contenteditable="true"],[tabindex="0"]'), function(el) {
      return el.getClientRects ? el.getClientRects().length > 0 : el.offsetParent !== null;
    });
  }
  function isTopmost() {
    var all = Array.prototype.filter.call(document.querySelectorAll('[aria-modal="true"]'), function(el) {
      // fixed 全屏支付页的 offsetParent 也是 null，不能把它误判成隐藏。
      return el.getClientRects ? el.getClientRects().length > 0 : el.offsetParent !== null;
    });
    return !all.length || all[all.length - 1] === dialog;
  }
  function focusin(event) {
    if (released || !isTopmost() || dialog.contains(event.target)) return;
    var buttons = controls();
    var edge = backwards ? buttons[buttons.length - 1] : buttons[0];
    (edge || dialog).focus({ preventScroll: true });
  }
  function keydown(event) {
    if (released || !isTopmost()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    backwards = !!event.shiftKey;
    var buttons = controls();
    var first = buttons[0];
    var last = buttons[buttons.length - 1];
    var focused = document.activeElement;
    // 媒体的多个原生子控件都重定向为同一个 audio/video；让浏览器完成内部导航。
    // 真正越出弹层后，focusin 会在绘制前把焦点带回边界。
    var media = focused && (focused.tagName === 'AUDIO' || focused.tagName === 'VIDEO');
    if (!first) { event.preventDefault(); dialog.focus({ preventScroll: true }); }
    else if (event.shiftKey && ((focused === first && !media) || focused === dialog || !dialog.contains(focused))) {
      event.preventDefault(); last.focus({ preventScroll: true });
    } else if (!event.shiftKey && ((focused === last && !media) || !dialog.contains(focused))) {
      event.preventDefault(); first.focus({ preventScroll: true });
    }
  }
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('focusin', focusin, true);
  // 弹层本身已经在视口正中，focus 只为接管键盘。不传 preventScroll 时，浏览器为了
  // 「把焦点滚进视口」会强制一次整页 layout —— 6x 降频下实测 400ms+，正好卡在入场动画第一帧。
  // 再让出两帧：等弹层先画出来，入场动画的第一帧就不会被这次 layout 顶掉
  //（焦点在 ~33ms 后接管，键盘出现时间肉眼无差）。
  var rafId = 0;
  var rafId2 = 0;
  if (typeof requestAnimationFrame === 'function') {
    rafId = requestAnimationFrame(function() {
      rafId2 = requestAnimationFrame(function() {
        rafId = rafId2 = 0;
        if (!released) dialog.focus({ preventScroll: true });
      });
    });
  } else {
    dialog.focus({ preventScroll: true });
  }
  return function() {
    if (released) return;
    released = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (rafId2) cancelAnimationFrame(rafId2);
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('focusin', focusin, true);
    if (previous && document.documentElement.contains(previous)) previous.focus({ preventScroll: true });
  };
}

// 将既有业务状态与焦点生命周期配对；不自行猜测关闭按钮，取消动作由调用方明确提供。
export function bindControlledDialog(vm, key, active, refName, onEscape) {
  var bindings = vm._ciDialogBindings || (vm._ciDialogBindings = {});
  var previous = bindings[key];
  if (previous) {
    previous.canceled = true;
    if (previous.release) previous.release();
    delete bindings[key];
  }
  if (!active) return;
  var binding = { canceled: false, release: null };
  bindings[key] = binding;
  vm.$nextTick(function() {
    if (binding.canceled || vm._isDestroyed || vm._isBeingDestroyed) return;
    var dialog = vm.$refs[refName];
    if (!dialog) return;
    binding.release = focusDialog(dialog, function() { onEscape.call(vm); });
  });
}

export function releaseControlledDialogs(vm) {
  var bindings = vm._ciDialogBindings || {};
  Object.keys(bindings).reverse().forEach(function(key) {
    bindings[key].canceled = true;
    if (bindings[key].release) bindings[key].release();
  });
  vm._ciDialogBindings = null;
}
