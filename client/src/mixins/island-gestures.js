// 超能岛触控与可中断形变。所有延迟回调都受生命周期和当前模式约束。
// 形变只处理合成层，不逐帧更改宽高；无动作的长按保留 click 抑制语义。

var LONG_PRESS_MS = 500;
var SWIPE_THRESHOLD = 50;

// 安全取岛根元素：组件根被 v-if 摘除时 $el 是注释节点（truthy 但无 querySelector），
// 直接调用会在每次模式切换时抛 "is not a function" 打断 watcher 队列（听歌时高频复现）
function findIslandEl(vm) {
  var el = vm && vm.$el;
  return el && el.nodeType === 1 ? el.querySelector('.island') : null;
}

function motionAllowed() {
  var root = document.documentElement;
  if (root.getAttribute('data-perf') === 'low' || root.getAttribute('data-no-motion') === 'true') return false;
  return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function clearGestureStyle(el) {
  if (!el) return;
  el.style.transition = '';
  el.style.transform = '';
  el.style.opacity = '';
}

export default {
  data: function() {
    return {
      touchStartX: 0,
      touchStartY: 0,
      touchStartTime: 0,
      longPressTimer: null,
      isSwiping: false,
      swipeDy: 0,
      mouseDownTime: 0,
      // 长按已触发标记：用于抑制随后的 click（避免长按后又走一遍 handleClick）
      longPressFired: false,
      // FLIP 首帧尺寸缓存：bounce/dismiss 等待期间的重试沿用最初测量值，
      // 详见 animateIslandHeight（2026-10-24 修「通知无形变」P0）
      _flipFirstRect: null,
      _flipFirstMode: null
    };
  },

  methods: {
    installGestureMotionPolicy: function() {
      var self = this;
      this._gesturePolicyChanged = function() {
        if (motionAllowed() || self._gesturesDisposed) return;
        self.cancelSwipeTransition();
        self.animateIslandHeight();
      };
      this._gesturePolicyObserver = new window.MutationObserver(this._gesturePolicyChanged);
      this._gesturePolicyObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-perf', 'data-no-motion'] });
      this._gestureMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (this._gestureMotionMedia.addListener) this._gestureMotionMedia.addListener(this._gesturePolicyChanged);
    },
    onTouchStart: function(e) {
      this.cancelSwipeTransition();
      this.touchStartX = e.touches[0].clientX;
      this.touchStartY = e.touches[0].clientY;
      this.touchStartTime = Date.now();
      this.isSwiping = false;
      this.swipeDy = 0;
      this.longPressFired = false;
      var self = this;
      this.longPressTimer = setTimeout(function() {
        self.longPressFired = true;
        self.onLongPress();
      }, LONG_PRESS_MS);
    },

    onTouchMove: function(e) {
      if (this.longPressTimer) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      var dx = e.touches[0].clientX - this.touchStartX;
      var dy = e.touches[0].clientY - this.touchStartY;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        this.isSwiping = true;
      }
      if ((this.islandMode === 'music-compact' || this.islandMode === 'music-expanded') && dy < -10) {
        this.swipeDy = dy;
        if (!motionAllowed()) return;
        var islandEl = findIslandEl(this);
        if (islandEl) {
          islandEl.style.transform = 'translateY(' + Math.min(0, dy) + 'px)';
          islandEl.style.transition = 'none';
          islandEl.style.opacity = Math.max(0.3, 1 + dy / 200);
        }
      }
    },

    onTouchEnd: function(e) {
      if (this.longPressTimer) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      var islandEl = findIslandEl(this);
      // 只结束发起手势的模式；期间若到达通知，不得把新内容收掉。
      if ((this.islandMode === 'music-compact' || this.islandMode === 'music-expanded') && this.swipeDy < -50) {
        var self = this;
        var mode = this.islandMode;
        var epoch = this._swipeEpoch || 0;
        var finish = function() {
          self._swipeTimer = null;
          clearGestureStyle(islandEl);
          if (self._isDestroyed || self._isBeingDestroyed || self._gesturesDisposed || self._swipeEpoch !== epoch || self.islandMode !== mode) return;
          self.islandMode = 'compact';
          self.musicIslandDismissed = true;
          self.swipeDy = 0;
        };
        if (motionAllowed() && islandEl) {
          islandEl.style.transition = 'transform var(--duration-normal) var(--ease-standard), opacity var(--duration-normal) var(--ease-standard)';
          islandEl.style.transform = 'translateY(-80px)';
          islandEl.style.opacity = '0';
          this._swipeTimer = setTimeout(finish, 260);
        } else finish();
        this.isSwiping = false;
        return;
      }
      if (islandEl && (this.islandMode === 'music-compact' || this.islandMode === 'music-expanded')) {
        clearGestureStyle(islandEl);
      }
      // 通知模式水平滑动关闭
      if (this.isSwiping && this.islandMode === 'notification') {
        var dx = e.changedTouches[0].clientX - this.touchStartX;
        if (Math.abs(dx) > SWIPE_THRESHOLD) {
          this.dismissNotification();
          return;
        }
      }
      this.isSwiping = false;
      this.swipeDy = 0;
      // 长按已触发时，300ms 内抑制 click（浏览器仍会补发 click）
      if (this.longPressFired) {
        var guard = this;
        if (guard._pressGuardTimer) clearTimeout(guard._pressGuardTimer);
        guard._pressGuardTimer = setTimeout(function() { guard._pressGuardTimer = null; if (!guard._gesturesDisposed) guard.longPressFired = false; }, 320);
      }
    },

    onMouseDown: function() {
      this.cancelSwipeTransition();
      this.mouseDownTime = Date.now();
      // 桌面端没有 touchstart，用 mousedown 计时补上长按能力
      var self = this;
      this.longPressFired = false;
      if (this.longPressTimer) clearTimeout(this.longPressTimer);
      this.longPressTimer = setTimeout(function() {
        self.longPressFired = true;
        self.onLongPress();
      }, LONG_PRESS_MS);
    },

    onMouseUp: function() {
      if (this.longPressTimer) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      if (this.longPressFired) {
        var guard = this;
        if (guard._pressGuardTimer) clearTimeout(guard._pressGuardTimer);
        guard._pressGuardTimer = setTimeout(function() { guard._pressGuardTimer = null; if (!guard._gesturesDisposed) guard.longPressFired = false; }, 320);
      }
    },

    // 右键：仅屏蔽浏览器右键菜单。
    // 原实现是「右键/长按 → 通知历史」，通知历史功能已删除，这里不再有跳转动作。
    onContextMenu: function(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
    },

    // 长按：通知历史已删除，长按不再有专属动作。
    // 保留此钩子是因为 touchstart/mousedown 的长按计时器仍会调用它，
    // 且 longPressFired 要照常抑制随后补发的 click。
    onLongPress: function() {
      // 无动作（历史面板入口已移除）
    },

    cancelSwipeTransition: function() {
      this._swipeEpoch = (this._swipeEpoch || 0) + 1;
      if (this._swipeTimer) clearTimeout(this._swipeTimer);
      this._swipeTimer = null;
      clearGestureStyle(findIslandEl(this));
    },

    // watcher 在视图更新前采集当前视觉框，新模式渲染后再从该框形变。
    // 新请求先测量再取消旧动画，避免快按时从旧目标尺寸突然跳回。
    animateIslandHeight: function() {
      var self = this;
      var islandEl = findIslandEl(self);
      if (!islandEl || self._gesturesDisposed || self._isDestroyed || self._isBeingDestroyed) return;
      var firstRect = islandEl.getBoundingClientRect();
      var epoch = self._islandMotionEpoch = (self._islandMotionEpoch || 0) + 1;
      if (self._pendingAnimate) cancelAnimationFrame(self._pendingAnimate);
      self._pendingAnimate = null;
      if (self._flipFallbackTimer) clearTimeout(self._flipFallbackTimer);
      self._flipFallbackTimer = null;
      var previous = self._flipAnimation;
      if (previous) {
        previous.cancel();
        if (previous._cleanup) previous._cleanup();
      }
      self._flipAnimation = null;
      self._flipFirstRect = null;
      self._flipFirstMode = null;
      if (!motionAllowed() || typeof islandEl.animate !== 'function' || !firstRect.width || !firstRect.height) return;
      function play() {
        if (self._gesturesDisposed || self._isDestroyed || self._isBeingDestroyed || self._islandMotionEpoch !== epoch || !motionAllowed()) return;
        if (self.isDismissing) {
          self._pendingAnimate = requestAnimationFrame(function() { self._pendingAnimate = null; play(); });
          return;
        }
        var lastRect = islandEl.getBoundingClientRect();
        if (!lastRect.width || !lastRect.height) return;
        var sx = firstRect.width / lastRect.width;
        var sy = firstRect.height / lastRect.height;
        if (Math.abs(sx - 1) < 0.02 && Math.abs(sy - 1) < 0.02) return;
        islandEl.style.transformOrigin = 'top center';
        islandEl.style.willChange = 'transform';
        var expanding = lastRect.width * lastRect.height >= firstRect.width * firstRect.height;
        var animation;
        try {
          animation = islandEl.animate([
            { transform: 'scaleX(' + sx + ') scaleY(' + sy + ')' },
            { transform: 'scaleX(1) scaleY(1)' }
          ], { duration: expanding ? 300 : 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
        } catch (e) {
          islandEl.style.transformOrigin = '';
          islandEl.style.willChange = '';
          return;
        }
        if (!animation) return;
        self._flipAnimation = animation;
        var cleanup = function() {
          if (self._flipAnimation !== animation) return;
          self._flipAnimation = null;
          if (self._flipFallbackTimer) clearTimeout(self._flipFallbackTimer);
          self._flipFallbackTimer = null;
          islandEl.style.transformOrigin = '';
          islandEl.style.willChange = '';
        };
        animation._cleanup = cleanup;
        animation.onfinish = animation.oncancel = cleanup;
        self._flipFallbackTimer = setTimeout(function() {
          if (self._flipAnimation === animation) { animation.cancel(); cleanup(); }
        }, 420);
      }
      self.$nextTick(play);
    },

    cleanupGestureTimers: function() {
      this._gesturesDisposed = true;
      this._islandMotionEpoch = (this._islandMotionEpoch || 0) + 1;
      if (this._gesturePolicyObserver) this._gesturePolicyObserver.disconnect();
      if (this._gestureMotionMedia && this._gestureMotionMedia.removeListener) this._gestureMotionMedia.removeListener(this._gesturePolicyChanged);
      this.cancelSwipeTransition();
      if (this.longPressTimer) clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
      if (this._pressGuardTimer) clearTimeout(this._pressGuardTimer);
      this._pressGuardTimer = null;
      if (this._pendingAnimate) cancelAnimationFrame(this._pendingAnimate);
      this._pendingAnimate = null;
      // 保存句柄：cancel/_cleanup 任一回调都可能将实例字段置空。
      var animation = this._flipAnimation;
      if (animation) {
        animation.cancel();
        if (animation._cleanup) animation._cleanup();
      }
      this._flipAnimation = null;
      if (this._flipFallbackTimer) clearTimeout(this._flipFallbackTimer);
      this._flipFallbackTimer = null;
      this._flipFirstRect = null;
      this._flipFirstMode = null;
    }
  }
};
