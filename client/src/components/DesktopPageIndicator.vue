<template>
  <!-- 右键页点：页面管理菜单（对齐 iPadOS 长按页点），坐标透传给宿主的 ctxMenu -->
  <nav
    class="page-indicator"
    :aria-label="'桌面分页，第 ' + (current + 1) + ' 页，共 ' + total + ' 页'"
    @click.stop
    @contextmenu.prevent.stop="$emit('page-menu', $event)"
  >
    <button
      v-for="i in total"
      :key="i"
      type="button"
      class="page-dot"
      :class="{ 'page-dot--active': (i - 1) === current }"
      @click="onJump(i - 1)"
      :aria-label="'第 ' + i + ' 页'"
      :aria-current="(i - 1) === current ? 'page' : null"
    ><span class="page-dot-mark" :style="(i - 1) === current ? activeDotStyle : null" aria-hidden="true"></span></button>
    <button
      v-if="total < maxPages"
      type="button"
      class="page-add-btn"
      @click="$emit('add-page')"
      aria-label="添加桌面页"
    >
      <i class="fa-solid fa-plus"></i>
    </button>
  </nav>
</template>

<script>
export default {
  name: 'DesktopPageIndicator',
  props: {
    // 总页数
    total: { type: Number, default: 1 },
    // 当前页索引
    current: { type: Number, default: 0 },
    // 最大页数
    maxPages: { type: Number, default: 9 },
    // 跟手翻页进度（兼容旧的 prop 驱动方式）：-1 上一页方向 ~ 1 下一页方向，0 未拖动。
    // 2026-11-02 起桌面改为拖拽中调用 setDragProgress() 直写 DOM（不产生逐帧重渲染），
    // 该 prop 仅保留给其它宿主/测试用，缺省 0 时行为与以前一致。
    dragProgress: { type: Number, default: 0 }
  },
  computed: {
    // active 长条的实时联动样式（仅拖动中非零）
    activeDotStyle: function() {
      var p = this.dragProgress || 0;
      // 边界页的越界方向没有目标点，不联动（首页右拖 / 末页左拖为橡皮筋阻尼）
      if ((this.current === 0 && p < 0) || (this.current === this.total - 1 && p > 0)) p = 0;
      if (!p) return null;
      return this.progressStyle(p);
    }
  },
  methods: {
    // 只移动视觉点，44px 原生命中区域始终留在原位。
    // 静止态当前页已是 18px 胶囊（见 CSS），拖动中在此基础上最多再拉长 50%，
    // 避免沿用旧 6px 圆点的 3 倍拉伸导致胶囊过长、端部变尖。
    progressStyle: function(p) {
      var shift = p * 44;
      var stretch = 1 + Math.abs(p) * 0.5;
      return { transform: 'translate(-50%, -50%) translateX(' + shift.toFixed(1) + 'px) scaleX(' + stretch.toFixed(3) + ')' };
    },
    onJump: function(pageIndex) {
      this.$emit('jump', pageIndex);
    },
    // 跟手进度直写 DOM（2026-11-02）：宿主不再为每一帧拖拽维护响应式 offset，
    // 避免整个桌面组件逐帧重渲染。语义与 activeDotStyle 完全一致，只是绕过 Vue。
    setDragProgress: function(p) {
      var dot = this.$el && this.$el.querySelector('.page-dot--active .page-dot-mark');
      if (!dot) return;
      if ((this.current === 0 && p < 0) || (this.current === this.total - 1 && p > 0)) p = 0;
      if (!p) { dot.style.transform = ''; return; }
      dot.style.transform = this.progressStyle(p).transform;
    },
    clearDragProgress: function() {
      var dot = this.$el && this.$el.querySelector('.page-dot--active .page-dot-mark');
      if (dot) dot.style.transform = '';
    }
  }
};
</script>

<style scoped>
/* 分页指示器不再带胶囊底：圆点直接浮在壁纸上，只保留一条可滚动的内容轨。 */
.page-indicator {
  position: absolute;
  bottom: calc(var(--desktop-pager-bottom, 128px) + env(safe-area-inset-bottom, 0px));
  left: 16px;
  right: 16px;
  width: max-content;
  max-width: calc(100% - 32px);
  margin: 0 auto;
  display: flex;
  justify-content: flex-start;
  align-items: center;
  box-sizing: border-box;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  z-index: 1000;
  -webkit-tap-highlight-color: transparent;
}
.page-indicator::-webkit-scrollbar { display: none; }

.page-dot {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border: none;
  padding: 0;
  cursor: pointer;
  background: transparent;
  position: relative;
  -webkit-tap-highlight-color: transparent;
  transition: transform var(--duration-fast) var(--ease-standard);
}

.page-dot:active {
  transform: scale(0.85);
}

/* 视觉圆点与命中区分离，翻页全过程只更新 transform。 */
.page-dot-mark {
  position: absolute;
  top: 50%;
  left: 50%;
  -webkit-transform: translate(-50%, -50%);
  transform: translate(-50%, -50%);
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--indicator-dot, rgba(255, 255, 255, 0.4));
  pointer-events: none;
  transition: transform var(--duration-normal) var(--ease-standard),
              background-color var(--duration-normal) var(--ease-standard);
}

/* 当前页：直接画成 18×6 的胶囊（两端口径为 3px 圆角），
   不再用 scaleX 拉伸 6px 圆点——横向缩放会把圆变成椭圆，端部看起来发尖/像菱形。 */
.page-dot--active .page-dot-mark {
  width: 18px;
  height: 6px;
  border-radius: calc(var(--radius-xs) - 1px);
  background: var(--indicator-dot-active, #fff);
}

@media (hover: hover) and (pointer: fine) {
  .page-dot:not(.page-dot--active):hover .page-dot-mark {
    background: rgba(255, 255, 255, 0.7);
  }
}

.page-add-btn {
  flex: 0 0 44px;
  position: relative;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-pill);
  border: none;
  background: transparent;
  color: #fff;
  font-size: 13px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
  transition: transform var(--duration-fast) var(--ease-standard);
}

.page-add-btn::before {
  content: '';
  position: absolute;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid rgba(255,255,255,.65);
  pointer-events: none;
}

.page-add-btn:active {
  transform: scale(0.85);
}
.page-dot:focus, .page-add-btn:focus { outline: 2px solid #fff; outline-offset: -4px; border-radius: 50%; }
@supports selector(:focus-visible) { .page-dot:focus:not(:focus-visible), .page-add-btn:focus:not(:focus-visible) { outline: none; } }
[data-paging="1"] .page-dot-mark { transition: none; }
@media (prefers-reduced-motion: reduce) { .page-dot, .page-dot-mark, .page-add-btn { transition: none; } }
</style>
