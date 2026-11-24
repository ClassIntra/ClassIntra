<template>
  <div class="anb-root" :class="{
    'anb-floating': floating && (!largeTitle || collapsed),
    'anb-has-actions': !!$slots.actions,
    'anb-has-back': showBack,
    'anb-has-title': showTitle || (largeTitle && collapsed),
    'anb-has-status': !!$slots['center-extra']
  }">
    <!-- 普通导航悬浮于内容层；只有按钮和工具组接收指针，不拦截整排内容。 -->
    <button
      v-if="showBack"
      v-optical-glass
      type="button"
      class="ios27-btn ios27-liquid-glass-sm anb-back"
      :class="{ 'anb-back-labeled': !!backText }"
      :aria-label="backText || '返回上一页'"
      :title="backText || '返回上一页'"
      @click="goBack"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="M10 3 5 8l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span v-if="backText" class="anb-back-text">{{ backText }}</span>
    </button>
    <!-- 保留类名供 Admin/Settings 侧栏定制；容器不再附带玻璃材质。 -->
    <div class="anb-title-pill">
      <h1 v-if="!largeTitle || collapsed" class="anb-title" :class="{ 'anb-title-hidden': !showTitle && !largeTitle }">{{ title }}</h1>
      <!-- 状态独立于应用名的可见性，保留应用注入的语义和交互。 -->
      <slot name="center-extra"></slot>
    </div>
    <div v-if="$slots.actions" v-floating-controls class="anb-actions-float" role="group" aria-label="应用工具">
      <slot name="actions"></slot>
    </div>
    <!-- Large Title:属于内容层(非 chrome),保留流内、无玻璃底 -->
    <div v-if="largeTitle && !collapsed" class="anb-large-title-area">
      <h1 class="anb-large-title">{{ title }}</h1>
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
    // 仅需要辨识上下文时显示紧凑标题；默认仍向辅助技术提供应用名。
    showTitle: {
      type: Boolean,
      default: false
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
    // 仅有实质侧栏标题或受保护场景可以显式保留flow；普通页面不能预留整条空栏。
    floating: {
      type: Boolean,
      default: true
    },
    backText: {
      type: String,
      default: ''
    },
    // 宿主是否已接管返回导航(AppShell.goBack 会 push 桌面)。
    // true 时本组件只发 back 事件,不再自己 go(-1),避免双重导航互相打架。
    managedBack: {
      type: Boolean,
      default: false
    }
  },
  methods: {
    goBack: function() {
      // 先通知宿主(AppShell 负责「返回桌面」、页面可借此做退出前清理)
      this.$emit('back');
      // 宿主已接管返回语义时不要重复导航:push(Desktop) 与 go(-1) 会在同一帧里
      // 互相打架,最终落在谁身上不确定 —— 现象是「点了返回却又弹回原应用」。
      if (this.managedBack) return;
      if (window.history.length > 1) {
        this.$router.go(-1);
      } else {
        this.$router.push({ name: 'Desktop' });
      }
    }
  }
};
</script>

<style scoped>
.anb-root {
  position: relative;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  flex-shrink: 0;
  min-width: 0;
  /* 返回键贴边留出真实安全区（刘海/圆角）；顶距 12 与浮层返回键统一，不额外放大 */
  padding: calc(12px + env(safe-area-inset-top, 0px)) calc(16px + env(safe-area-inset-right, 0px)) 4px calc(16px + env(safe-area-inset-left, 0px));
  z-index: 20;
}
.anb-root.anb-floating {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  pointer-events: none;
}
.anb-root.anb-floating > .anb-back { pointer-events: auto; }
.anb-root.anb-floating > .anb-actions-float { pointer-events: none; }
.anb-root.anb-floating > .anb-title-pill { pointer-events: none; }
.anb-root.anb-floating > .anb-title-pill >>> button,
.anb-root.anb-floating > .anb-title-pill >>> a,
.anb-root.anb-floating > .anb-title-pill >>> input,
.anb-root.anb-floating > .anb-title-pill >>> [role='button'] { pointer-events: auto; }

/* 导航只保留 4px 上下边距，返回操作区仍为 44px。 */
.anb-back {
  position: relative;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 44px;
  height: 44px;
  min-width: 44px;
  margin: 0 8px 0 0;
  padding: 0;
}

.anb-back-labeled {
  width: auto;
  padding: 0 14px;
}

.anb-back-text {
  margin-left: 6px;
  font-size: var(--font-size-body);
}

/* 只是文字/状态排布容器，不居中、不为应用名绘制独立表面。 */
.anb-title-pill {
  display: flex;
  align-items: center;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
}

.anb-has-title > .anb-title-pill,
.anb-has-status > .anb-title-pill {
  flex: 1 1 0%;
  min-height: 44px;
}

.anb-title {
  min-width: 0;
  font-family: var(--font-family);
  font-size: var(--font-size-body);
  font-weight: var(--ios27-weight-semibold, 600);
  color: var(--ios27-label-primary, #000);
  margin: 0;
  line-height: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 视觉隐藏而非 aria-hidden，应用名仍可被辅助技术读取。 */
.anb-title-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

/* 侧栏通过 showTitle 显示名称，继续沿用页面自己的标题及返回定位。 */
.anb-root.settings-nav-bar > .anb-title-pill,
.anb-root.admin-nav > .anb-title-pill {
  margin: 0;
}

.anb-root.settings-nav-bar > .anb-back,
.anb-root.admin-nav > .anb-back {
  position: absolute;
}

/* 注入状态保持可见；只有实际显示标题时才添加标题与状态之间的间距。 */
.anb-title-pill >>> .runtime-nav-status {
  min-width: 0;
  font-size: var(--font-size-sm);
  font-weight: var(--ios27-weight-regular, 400);
  color: var(--ios27-label-secondary, rgba(60, 60, 67, 0.6));
}

.anb-title-pill >>> .anb-title:not(.anb-title-hidden) + .runtime-nav-status {
  margin-left: 10px;
}

/* 覆盖旧平板样式的 44% 宽度上限，工具不足一行时自然换行。 */
.anb-root > .anb-actions-float {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex: 0 0 auto;
  flex-wrap: wrap;
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  margin-left: auto;
  padding: 0;
  border: 0;
  border-radius: 0;
  background-color: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: none;
}

.anb-root > .anb-actions-float > * {
  max-width: 100%;
}

.anb-root > .anb-actions-float > * + * {
  margin-left: 6px;
}

.anb-actions-float >>> .nav-actions,
.anb-actions-float >>> .runtime-nav-host-slot {
  flex-wrap: wrap;
  max-width: 100%;
}

.anb-root > .anb-actions-float >>> button {
  /* 每个操作按钮独立绘制，组容器永远没有长条底板。 */
  pointer-events: auto;
  box-sizing: border-box;
  flex: 0 0 auto;
  height: 44px;
  min-width: 44px;
  margin: 0;
  padding: 8px 16px;
  border: 0;
  border-radius: var(--ios27-radius-pill, 9999px);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-family);
  font-weight: var(--weight-semibold);
  font-size: 15px;
  white-space: nowrap;
  color: var(--label-primary);
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: none;
  transition:
    opacity var(--duration-fast) var(--easing-apple-default),
    transform var(--duration-fast) var(--easing-apple-default);
  cursor: pointer;
}

.anb-actions-float >>> button:active {
  opacity: 0.7;
  transform: scale(0.97);
  transition-duration: 0.12s;
}

/* actions 插槽常有一层 nav-actions，不能只给外层插槽项添加间距。 */
.anb-root > .anb-actions-float >>> .ci-floating-control + .ci-floating-control {
  margin-left: 8px;
}

.anb-actions-float >>> button:focus {
  outline: var(--ios27-focus-ring-width, 2px) solid var(--ios27-focus-ring-color, #0088ff);
  outline-offset: var(--ios27-focus-ring-offset, 2px);
}

/* Large Title 区:内容层,无玻璃底 */
.anb-large-title-area {
  display: flex;
  flex: 0 0 100%;
  box-sizing: border-box;
  min-width: 0;
  align-items: flex-end;
  justify-content: space-between;
  padding: 4px 4px var(--ios27-space-2, 8px);
  min-height: calc(var(--ios27-large-title-height, 131px) - var(--ios27-navbar-height, 54px));
}

.anb-large-title {
  font-family: var(--font-family);
  font-size: var(--font-size-largeTitle, 34px);
  font-weight: var(--ios27-weight-bold, 700);
  color: var(--ios27-label-primary, #000);
  margin: 0;
  line-height: 1.1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 600px) {
  .anb-root > .anb-actions-float >>> button { padding-right: 10px; padding-left: 10px; }
}

@media (prefers-reduced-motion: reduce) {
  .anb-actions-float >>> button,
  .anb-actions-float >>> button:active {
    transform: none;
  }
}
</style>
