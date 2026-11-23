<template>
  <!-- 右键页点：页面管理菜单（对齐 iPadOS 长按页点），坐标透传给宿主的 ctxMenu -->
  <nav
    class="page-indicator"
    :aria-label="'桌面分页，第 ' + (current + 1) + ' 页，共 ' + total + ' 页'"
    @click.stop
    @contextmenu.prevent.stop="$emit('page-menu', $event)"
  >
    <div class="page-dots">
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
    </div>
    <!-- 页数读数：多页时给出明确的「第几页 / 共几页」，圆点只表达位置 -->
    <span v-if="total > 1" class="page-count" aria-hidden="true">
      <span class="page-count-current">{{ current + 1 }}</span>
      <span class="page-count-sep">/</span>
      <span class="page-count-total">{{ total }}</span>
    </span>
    <span v-if="total > 1 && total < maxPages" class="page-indicator-divider" aria-hidden="true"></span>
    <button
      v-if="total < maxPages"
      type="button"
      class="page-add-btn"
      @click="$emit('add-page')"
      aria-label="添加桌面页"
    >
      <i class="fa-solid fa-plus" aria-hidden="true"></i>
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
    progressStyle: function(p) {
      var shift = p * 44;
      var stretch = 3 + Math.abs(p) * 1.5;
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
/* iPadOS 浮动分页胶囊：深色材质 + 顶部内高光，
   保证在任意壁纸上圆点与页数读数都清晰；不叠 backdrop-filter，避免多一层全屏采样。 */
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
  padding: 0 6px;
  box-sizing: border-box;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  border-radius: var(--radius-pill);
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.03) 100%),
    rgba(28, 28, 30, 0.52);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.10),
    inset 0 1px 0 rgba(255, 255, 255, 0.08),
    0 8px 22px rgba(0, 0, 0, 0.22);
  -webkit-overflow-scrolling: touch;
  z-index: 1000;
  -webkit-tap-highlight-color: transparent;
}
.page-indicator::-webkit-scrollbar { display: none; }

.page-dots {
  display: -webkit-flex;
  display: flex;
  align-items: center;
  flex: 0 0 auto;
}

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
  border-radius: var(--radius-pill);
  background: var(--indicator-dot, rgba(255, 255, 255, 0.4));
  pointer-events: none;
  transition: transform var(--duration-normal) var(--ease-standard),
              background-color var(--duration-normal) var(--ease-standard),
              box-shadow var(--duration-normal) var(--ease-standard);
}

/* 当前页：6px 圆点拉成 18px 胶囊，带一点柔光，作为整条指示器的视觉锚点 */
.page-dot--active .page-dot-mark {
  transform: translate(-50%, -50%) scaleX(3);
  background: var(--indicator-dot-active, #fff);
  box-shadow: 0 0 10px rgba(255, 255, 255, 0.35);
}

@media (hover: hover) and (pointer: fine) {
  .page-dot:not(.page-dot--active):hover .page-dot-mark {
    background: rgba(255, 255, 255, 0.7);
  }
}

/* 页数读数：当前页用高亮数字，总页数弱化，等宽数字避免翻页时左右抖动 */
.page-count {
  flex: 0 0 auto;
  display: -webkit-flex;
  display: flex;
  align-items: baseline;
  gap: 3px;
  margin: 0 2px 0 0;
  padding: 0 2px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.3px;
  font-variant-numeric: tabular-nums;
  color: rgba(255, 255, 255, 0.52);
  white-space: nowrap;
  -webkit-user-select: none;
  user-select: none;
}

.page-count-current {
  color: rgba(255, 255, 255, 0.95);
}

.page-count-sep {
  color: rgba(255, 255, 255, 0.38);
}

.page-indicator-divider {
  flex: 0 0 1px;
  width: 1px;
  height: 14px;
  margin: 0 4px;
  border-radius: 1px;
  background: rgba(255, 255, 255, 0.14);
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

/* 加页按钮：与页点同一套 44px 命中区，视觉上是更轻的实心圆 */
.page-add-btn::before {
  content: '';
  position: absolute;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.14);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.18);
  pointer-events: none;
  transition: background-color var(--duration-fast) var(--ease-standard);
}

.page-add-btn i {
  position: relative;
  z-index: 1;
  font-size: 11px;
}

@media (hover: hover) and (pointer: fine) {
  .page-add-btn:hover::before {
    background: rgba(255, 255, 255, 0.24);
  }
}

.page-add-btn:active {
  transform: scale(0.85);
}
.page-dot:focus, .page-add-btn:focus { outline: 2px solid #fff; outline-offset: -4px; border-radius: 50%; }
@supports selector(:focus-visible) { .page-dot:focus:not(:focus-visible), .page-add-btn:focus:not(:focus-visible) { outline: none; } }
[data-paging="1"] .page-dot-mark { transition: none; }
@media (prefers-reduced-motion: reduce) { .page-dot, .page-dot-mark, .page-add-btn { transition: none; } }

/* 窄短屏收紧左右留白，给页点与读数留出更多空间 */
@media (max-height: 400px), (max-width: 520px) {
  .page-indicator { padding: 0 4px; }
  .page-count { font-size: 11px; }
}
</style>
