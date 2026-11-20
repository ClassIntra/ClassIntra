<template>
  <div class="app-nav-bar-wrapper" :class="{ 'nav-scrolled': scrolled }">
    <div class="app-nav-bar" :class="{ 'nav-bar-large-title': largeTitle && !collapsed }">
      <div class="nav-left">
        <button v-if="showBack" class="nav-btn nav-back" @click="goBack" title="返回上一页">
          <i class="fa-solid fa-chevron-left"></i>
          <span v-if="backText" class="nav-back-text">{{ backText }}</span>
        </button>
      </div>
      <div class="nav-center">
        <h1 v-if="!largeTitle || collapsed" class="nav-title">{{ title }}</h1>
        <!-- 应用经 hostNavbar.setStatus 注入的状态段（如棋类的「轮到黑方 · 红方」），
             紧跟标题右侧的灰色小字；无注入时为空 -->
        <slot name="center-extra"></slot>
      </div>
      <div class="nav-right">
        <slot name="actions"></slot>
      </div>
    </div>
    <div v-if="largeTitle && !collapsed" class="nav-large-title-area">
      <h1 class="nav-large-title">{{ title }}</h1>
      <slot name="largeTitleActions"></slot>
    </div>
  </div>
</template>

<script>
export default {
  name: 'AppNavBar',
  props: {
    title: {
      type: String,
      default: ''
    },
    largeTitle: {
      type: Boolean,
      default: false
    },
    collapsed: {
      type: Boolean,
      default: false
    },
    showBack: {
      type: Boolean,
      default: true
    },
    backText: {
      type: String,
      default: ''
    },
    // 宿主是否已接管返回导航（AppShell.goBack 会 push 桌面）。
    // true 时本组件只发 back 事件，不再自己 go(-1)，避免双重导航互相打架。
    managedBack: {
      type: Boolean,
      default: false
    }
  },
  methods: {
    goBack: function() {
      // 先通知宿主（AppShell 负责「返回桌面」、页面可借此做退出前清理）
      this.$emit('back');
      // 宿主已接管返回语义时不要重复导航：push(Desktop) 与 go(-1) 会在同一帧里
      // 互相打架，最终落在谁身上不确定 —— 现象是「点了返回却又弹回原应用」。
      if (this.managedBack) return;
      if (window.history.length > 1) {
        this.$router.go(-1);
      } else {
        this.$router.push({ name: 'Desktop' });
      }
    },
    // 滚动感知：iOS 的导航栏分隔线只在内容滚上去之后才出现。
    // 用 document 捕获阶段监听（scroll 不冒泡但走捕获路径）——一次注册、
    // 零 DOM 遍历，也不依赖任何页面把滚动容器暴露出来。
    onAnyScroll: function(e) {
      var el = e.target;
      if (!el || el.nodeType !== 1) return;
      // 横向滚动容器（分类 tabs、表格横滑）不参与判定
      if (el.scrollHeight <= el.clientHeight + 4) return;
      var next = el.scrollTop > 6;
      if (next !== this.scrolled) this.scrolled = next;
    }
  },
  data: function() {
    return {
      scrolled: false
    };
  },
  mounted: function() {
    document.addEventListener('scroll', this.onAnyScroll, true);
  },
  beforeDestroy: function() {
    document.removeEventListener('scroll', this.onAnyScroll, true);
  }
};
</script>

<style scoped>
/* 导航区外壳：整块一层毛玻璃（原先 nav-bar 与大标题区各做一次 backdrop-filter，
   大标题页面等于同一块区域算两遍模糊）。分隔线也收到这里 —— iOS 的线在
   「导航区底部」，不是「标题栏底部」。 */
.app-nav-bar-wrapper {
  flex-shrink: 0;
  position: relative;
  z-index: 20;
  background: var(--nav-bg);
  backdrop-filter: var(--glass-blur-nav);
  -webkit-backdrop-filter: var(--glass-blur-nav);
  border-bottom: 0.5px solid transparent;
  transition: border-bottom-color var(--duration-normal) var(--ease-standard);
}

/* 内容滚上去之后才浮出分隔线（iOS 行为）；静止时保持干净 */
.app-nav-bar-wrapper.nav-scrolled {
  border-bottom-color: var(--separator-color);
}

.app-nav-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 44px;
  padding: 0 var(--spacing-sm);
  background: transparent;
  border-bottom: none;
  flex-shrink: 0;
  user-select: none;
  -webkit-user-select: none;
  /* 为后代下拉菜单的 z-index 提供层叠上下文 */
  position: relative;
  z-index: 20;
}

.nav-left {
  display: flex;
  align-items: center;
  /* ⚠️ 基线 Chrome 80 不支持 flex gap（84 才有），间距用相邻兄弟 margin */
  min-width: 80px;
}

.nav-left > * + * {
  margin-left: var(--spacing-sm);
}

.nav-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border-radius: var(--radius-sm);
  color: var(--primary-color);
  font-size: var(--font-size-body);
  background: transparent;
  border: none;
  cursor: pointer;
  transition: opacity var(--transition-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-emphasized);
  padding: 0;
}

.nav-btn:hover {
  opacity: 0.7;
}

.nav-btn:active {
  opacity: 0.7;
}

.nav-back-text {
  font-size: var(--font-size-body);
  margin-left: 2px;
}

.nav-center {
  flex: 1;
  text-align: left;
  padding-left: var(--spacing-sm);
  overflow: hidden;
  /* 标题与注入的状态段同行排布（Chrome 80 无 flex gap，间距走 margin） */
  display: flex;
  align-items: center;
}

.nav-center > * {
  -ms-flex-negative: 0;
  flex-shrink: 0;
}

/* 注入的状态段容器：允许收缩截断，标题永远优先保完整；有内容时与标题拉开 10px */
.nav-center > .runtime-nav-status {
  -ms-flex: 0 1 auto;
  flex: 0 1 auto;
  min-width: 0;
}

.nav-center > .runtime-nav-status:not(:empty) {
  margin-left: 10px;
}

.nav-title {
  font-family: var(--font-family);
  font-size: var(--font-size-subheadline);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 0;
  line-height: 44px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nav-right {
  display: flex;
  align-items: center;
  /* ⚠️ 基线 Chrome 80 无 flex gap：注入的连接灯/按钮组间距用 margin */
  min-width: 80px;
  justify-content: flex-end;
}

.nav-right > * + * {
  margin-left: 8px;
}

/* iOS Large Title Mode */
.nav-large-title-area {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 0 var(--spacing-md) var(--spacing-xs);
  /* 背景与模糊由 .app-nav-bar-wrapper 统一提供（一层毛玻璃覆盖整块导航区） */
  background: transparent;
  min-height: 52px;
}

.nav-large-title {
  font-family: var(--font-family);
  font-size: var(--font-size-largeTitle);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  margin: 0;
  line-height: 1.1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* When large title is shown, nav bar has no bottom border (border moves below large title area) */
.nav-bar-large-title {
  border-bottom: none;
}
</style>
