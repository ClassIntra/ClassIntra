<template>
  <!-- 桌面右键菜单：按光标定位，视口边缘自动收拢；点击任意处/Esc 关闭（由宿主管理） -->
  <transition name="ctx-menu">
    <div
      v-if="visible"
      ref="menu"
      v-optical-glass="{ variant: 'regular' }"
      class="desktop-ctx-menu" role="group" aria-label="桌面操作"
      :style="menuStyle"
      @click.stop
      @mousedown.stop
      @contextmenu.prevent.stop
      @keydown.esc.stop.prevent="$emit('close')"
      @keydown.down.prevent="focusItem($event, 1)"
      @keydown.up.prevent="focusItem($event, -1)"
    >
      <button
        v-for="(item, i) in items"
        type="button"
        :key="i"
        class="ctx-item"
        :class="{ 'ctx-item--danger': item.danger }"
        @click="$emit('select', i)"
      >
        <i aria-hidden="true" class="ctx-icon" :class="item.icon"></i>
        <span class="ctx-label">{{ item.label }}</span>
      </button>
    </div>
  </transition>
</template>

<script>
export default {
  name: 'DesktopContextMenu',
  props: {
    visible: { type: Boolean, default: false },
    // 光标坐标（视口系）
    x: { type: Number, default: 0 },
    y: { type: Number, default: 0 },
    // 菜单项：{ icon, label, danger? }
    items: { type: Array, default: function() { return []; } }
  },
  data: function() {
    return { menuHeight: 0 };
  },
  watch: {
    visible: function(value) {
      if (!value) { this.restoreFocus(); return; }
      this._returnFocus = document.activeElement;
      this.menuHeight = 0;
      this.$nextTick(function() {
        if (!this.visible || this._isDestroyed) return;
        this.measureMenu();
        var first = this.$refs.menu && this.$refs.menu.querySelector('button');
        if (first) first.focus({ preventScroll: true });
      });
    },
    items: function() { this.$nextTick(this.measureMenu); }
  },
  beforeDestroy: function() {
    this.restoreFocus();
  },
  methods: {
    restoreFocus: function() {
      var menu = this.$refs.menu;
      var previous = this._returnFocus;
      this._returnFocus = null;
      // 点击其他控件关闭时保留该次点击的焦点，只恢复菜单内的焦点。
      if (previous && menu && menu.contains(document.activeElement) && document.documentElement.contains(previous)) previous.focus({ preventScroll: true });
    },
    // 多行标签按实际高度避开屏幕边缘，超高菜单仍由内部滚动访问。
    measureMenu: function() {
      if (this.visible && this.$refs.menu) this.menuHeight = this.$refs.menu.offsetHeight;
    },
    focusItem: function(event, direction) {
      var controls = this.$refs.menu && this.$refs.menu.querySelectorAll('button');
      if (!controls || !controls.length) return;
      var index = Array.prototype.indexOf.call(controls, event.target);
      controls[(index + direction + controls.length) % controls.length].focus({ preventScroll: true });
    }
  },
  computed: {
    // 菜单尺寸与 44px 触控行保持一致，矮屏通过内部滚动访问所有操作。
    menuStyle: function() {
      var W = Math.min(240, Math.max(0, window.innerWidth - 16));
      var H = Math.min(this.menuHeight || this.items.length * 44 + 18, window.innerHeight - 16);
      var vw = window.innerWidth || 0;
      var vh = window.innerHeight || 0;
      var left = Math.min(this.x, vw - W - 8);
      if (left < 8) left = 8;
      var top = Math.min(this.y, vh - H - 8);
      if (top < 8) top = 8;
      return { left: left + 'px', top: top + 'px', width: W + 'px' };
    }
  }
};
</script>

<style scoped>
.desktop-ctx-menu {
  position: fixed;
  z-index: 1200;
  min-width: 0;
  padding: 8px;
  background: var(--card-bg);
  border: 1px solid var(--ci-glass-border);
  border-radius: var(--ci-radius-panel);
  box-shadow: var(--ci-glass-shadow);
  -webkit-tap-highlight-color: transparent;
  width: 240px;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 16px);
  box-sizing: border-box;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  transform-origin: top left;
}

.ctx-item {
  width: 100%;
  display: flex;
  align-items: center;
  padding: 10px 12px;
  box-sizing: border-box;
  border: none;
  border-radius: var(--radius-xl);
  background: transparent;
  color: var(--text-primary);
  font-size: 15px;
  cursor: pointer;
  text-align: left;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  min-height: 44px;
  line-height: 24px;
}

.ctx-item:active {
  background: var(--separator-color);
  transform: scale(0.98);
}

@media (hover: hover) and (pointer: fine) {
  .ctx-item:hover {
    background: var(--separator-color);
  }
}

.ctx-icon {
  flex: 0 0 18px;
  width: 18px;
  margin-right: 9px;
  font-size: 15px;
  color: currentColor;
  text-align: center;
}

.ctx-item--danger,
.ctx-item--danger .ctx-icon {
  color: var(--ci-danger-text, #b4232d);
}

/* 进出：轻缩放 + 淡入，transform-origin 从光标角展开 */
.ctx-menu-enter-active {
  transition: opacity var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-spring);
}
.ctx-menu-leave-active {
  transition: opacity var(--duration-instant) var(--ease-accelerate);
}
.ctx-menu-enter,
.ctx-menu-leave-to {
  opacity: 0;
}
.ctx-menu-enter {
  transform: scale(0.92);
}
.ctx-label { min-width: 0; overflow-wrap: break-word; }
[data-perf="low"] .desktop-ctx-menu, [data-no-motion="true"] .desktop-ctx-menu, [data-glass="flat"] .desktop-ctx-menu { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; }
@media (prefers-reduced-transparency: reduce) { .desktop-ctx-menu { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; } }
.desktop-ctx-menu button:focus, .desktop-ctx-menu [role="button"]:focus, .desktop-ctx-menu input:focus, .desktop-ctx-menu textarea:focus, .desktop-ctx-menu a:focus { outline: 2px solid var(--ci-link-text, #0057b8); outline-offset: 2px; }
[data-perf="low"] .desktop-ctx-menu, [data-no-motion="true"] .desktop-ctx-menu { --duration-fast: 0s; --duration-normal: 0s; }
@media (prefers-reduced-motion: reduce) { .desktop-ctx-menu { --duration-fast: 0s; --duration-normal: 0s; } .ctx-menu-enter { transform: none; } }
</style>
