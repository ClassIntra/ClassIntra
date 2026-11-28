<template>
  <div
    class="app-icon"
    :class="{ 'app-icon--editing': editing, 'app-icon--pinned': pinned, 'app-icon--launching': launching }"
  >
    <button type="button" class="app-icon-launch" :aria-label="'打开' + (app.label || app.name)" :title="app.label || app.name" @click="onClick">
    <div class="app-icon-img-wrap">
      <!-- 加载中：中性玻璃占位（不再露文字）；只有真正失败才回退到应用字标 -->
      <span
        v-if="iconSrc && !iconFailed"
        class="app-icon-placeholder"
        :class="{ 'app-icon-placeholder--hidden': iconLoaded }"
        aria-hidden="true"
      ></span>
      <span v-if="!iconSrc || iconFailed" class="app-icon-fallback" aria-hidden="true">{{ fallbackLabel }}</span>
      <img v-if="iconSrc && !iconFailed" :key="iconSrc" :src="iconSrc" alt="" :class="{ 'app-icon-image--ready': iconLoaded }" loading="eager" decoding="async" draggable="false" @load="onIconLoad" @error="onIconError" />
      <span v-if="badge" class="app-icon-badge" :class="{ 'app-icon-badge--dot': badge === '●' }">
        {{ badge === '●' ? '' : badge }}
      </span>
      <!-- 固定图标：右下角小锁 -->
      <span v-if="pinned" class="app-icon-pin-lock" aria-label="已固定">
        <i class="fa-solid fa-lock"></i>
      </span>
    </div>
    <span v-if="showLabel" class="app-icon-label">{{ app.label }}</span>
    </button>
    <!-- 移除与启动为兄弟按钮，保留根节点上的拖拽属性。 -->
    <button v-if="editing && !pinned" type="button" class="app-icon-remove" :aria-label="'移除' + (app.label || app.name)" @click.stop="onRemove">
      <i class="fa-solid fa-minus" aria-hidden="true"></i>
    </button>
  </div>
</template>

<script>
import { resolveAppIcon } from '@/utils/icon-resolver.js';

export default {
  name: 'AppIcon',
  props: {
    // 应用对象：{ name, label, icon, color, route }
    app: { type: Object, required: true },
    // 角标：数字字符串、'●' 表示红点
    badge: { type: [String, Number], default: '' },
    // 是否正在启动（触发 launching 动画）
    launching: { type: Boolean, default: false },
    // 是否处于编辑态（wiggle 抖动 + 显示删除按钮）
    editing: { type: Boolean, default: false },
    // 是否固定（显示锁图标，编辑态下不可删除/拖拽）
    pinned: { type: Boolean, default: false },
    // 是否显示文字标签（桌面图标默认 false，Dock 不显示，文件夹内显示）
    showLabel: { type: Boolean, default: true }
  },
  data: function() {
    return {
      // 120px 缩略图缺失时回落到 manifest 原图：宁可多下几十 KB，也不能留一个空格子。
      // （缩略图由 scripts/build-icon-thumbs.mjs 生成，新增图标忘跑脚本时靠这条兜底）
      iconFallback: false,
      iconLoaded: false,
      iconFailed: false
    };
  },
  computed: {
    iconSrc: function() {
      if (this.iconFallback) return this.app.icon || '';
      return this.resolveIcon(this.app);
    },
    fallbackLabel: function() {
      return Array.from(String(this.app.label || this.app.name || '应用'))[0];
    }
  },
  watch: {
    'app.icon': 'resetIcon',
    'app.name': 'resetIcon'
  },
  methods: {
    // 通过 icon-resolver 解析图标路径（为未来主题图标切换预留接入点）
    resolveIcon: function(app) {
      return resolveAppIcon(app);
    },
    onIconError: function() {
      this.iconLoaded = false;
      if (!this.iconFallback && this.app.icon && this.iconSrc !== this.app.icon) this.iconFallback = true;
      else this.iconFailed = true;
    },
    onIconLoad: function() {
      this.iconLoaded = true;
    },
    resetIcon: function() {
      this.iconFallback = false;
      this.iconLoaded = false;
      this.iconFailed = false;
    },
    onClick: function() {
      // 编辑态下点击图标不启动应用（仅 wiggle），符合 iPad 行为
      if (this.editing) return;
      // 第二参传根元素：供应用打开过渡（容器变换）捕获图标位置
      this.$emit('launch', this.app, this.$el);
    },
    onRemove: function() {
      this.$emit('remove', this.app);
    }
  }
};
</script>

<style scoped>
.app-icon {
  position: relative;
  width: 100%;
  max-width: 112px;
  min-width: 0;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  transition: transform var(--duration-fast) var(--ease-spring-interactive);
}

.app-icon-launch {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-width: 44px;
  min-height: 44px;
  padding: 0 4px;
  border: none;
  border-radius: var(--radius-lg);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

/* 按压：只做形变，不叠 opacity——旧实现松手瞬间 0.7 透明度会「闪一下」 */
.app-icon:active {
  transform: scale(0.92);
  transition-duration: var(--duration-instant);
}

/* 图标容器：尺寸由宿主 --app-icon-size 驱动（桌面设置三档），60px 为缺省标准档 */
.app-icon-img-wrap {
  position: relative;
  width: var(--app-icon-size, 60px);
  height: var(--app-icon-size, 60px);
  flex-shrink: 0;
  border-radius: calc(var(--app-icon-size, 60px) * 0.24);
  overflow: visible;  /* 允许角标溢出 */
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform var(--duration-fast) var(--ease-standard);
}

.app-icon-img-wrap img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
  pointer-events: none;
  -webkit-user-drag: none;
  opacity: 0;
  transition: opacity var(--duration-fast) var(--ease-standard);
}
.app-icon-img-wrap img.app-icon-image--ready { opacity: 1; }
/* 加载中的中性占位：不再用文字顶位；图标落位后淡出，与图片淡入交叉 */
.app-icon-placeholder {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.18), rgba(255, 255, 255, 0.06)),
    rgba(120, 120, 128, 0.10);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14);
  opacity: 1;
  pointer-events: none;
  transition: opacity var(--duration-fast) var(--ease-standard);
}
.app-icon-placeholder--hidden { opacity: 0; }
.app-icon-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: var(--card-bg);
  color: var(--text-primary);
  font-size: calc(var(--app-icon-size, 60px) * 0.4);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--ci-divider, rgba(60, 60, 67, 0.12));
}

/* PC 悬停轻抬（触屏 sticky hover 防残留，仅精确指针生效） */
@media (hover: hover) and (pointer: fine) {
  .app-icon:hover .app-icon-img-wrap {
    transform: scale(1.06);
  }
}

/* 标签 */
.app-icon-label {
  display: block;
  width: 100%;
  margin-top: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-on-wallpaper, #fff);
  text-shadow: var(--text-shadow-wallpaper, 0 1px 3px rgba(0, 0, 0, 0.6));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 104px;
  line-height: 18px;
  text-align: center;
  pointer-events: none;
}

/* 44px 命中区包住 22px 单色徽章，不再把交互藏在启动按钮内。 */
.app-icon-remove {
  position: absolute;
  top: -4px;
  left: calc(50% - var(--app-icon-size, 60px) / 2 - 18px);
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  font-size: 11px;
  z-index: 2;
  -webkit-tap-highlight-color: transparent;
  /* 编辑态进入时随 wiggle 一起弹入（keyframe 定义在 global.scss，scoped keyframe 不隔离） */
  animation: ctrlPopIn var(--duration-normal) var(--ease-spring);
}
.app-icon-remove i {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--card-bg);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
}
.app-icon-launch:focus, .app-icon-remove:focus {
  outline: 2px solid var(--ios27-focus-ring-color, var(--text-primary));
  outline-offset: 3px;
}
@supports selector(:focus-visible) {
  .app-icon-launch:focus:not(:focus-visible), .app-icon-remove:focus:not(:focus-visible) { outline: none; }
}

.app-icon-remove:active {
  transform: scale(0.9);
}

/* 角标 */
.app-icon-badge {
  position: absolute;
  top: -2px;
  right: -2px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: var(--radius-pill);
  background: var(--danger-color);
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
  z-index: 2;
}

.app-icon-badge--dot {
  min-width: 10px;
  height: 10px;
  padding: 0;
  top: 0;
  right: 0;
}

/* 编辑态 wiggle 抖动动画 */
.app-icon--editing {
  animation: appIconWiggle var(--duration-normal) var(--ease-standard) infinite alternate;
  cursor: grab;
  will-change: transform;
}

/* 编辑态按压反馈：wiggle animation 占用根元素 transform，:active 的缩放写在根上永远不生效
   （死代码），故下移到 img-wrap 子元素——animation 与子元素 transform 互不冲突 */
.app-icon--editing:active {
  cursor: grabbing;
}

.app-icon--editing .app-icon-img-wrap {
  transform: scale(1.05);
}

.app-icon--editing:active .app-icon-img-wrap {
  transform: scale(0.94);
}

@keyframes appIconWiggle {
  0% { transform: rotate(-2deg); }
  100% { transform: rotate(2deg); }
}

/* 固定图标锁标记 */
.app-icon-pin-lock {
  position: absolute;
  bottom: -2px;
  right: -2px;
  width: 18px;
  height: 18px;
  border-radius: var(--radius-pill);
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 9px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid #fff;
  z-index: 2;
}

/* launching 启动动画 */
.app-icon--launching .app-icon-img-wrap {
  animation: appIconLaunch var(--duration-normal) var(--ease-standard) forwards;
}

@keyframes appIconLaunch {
  0% { transform: scale(1); opacity: 1; }
  40% { transform: scale(1.25); opacity: 0.9; }
  100% { transform: scale(0.7); opacity: 0.4; }
}

/* 尺寸始终由用户设置驱动，低性能与减少动态效果时停用摇晃。 */
[data-perf="low"] .app-icon--editing, [data-no-motion="true"] .app-icon--editing { animation: none; }
@media (prefers-reduced-motion: reduce) {
  .app-icon--editing, .app-icon--launching .app-icon-img-wrap, .app-icon-remove { animation: none; }
  .app-icon, .app-icon-img-wrap, .app-icon-img-wrap img, .app-icon-placeholder { transition: none; }
}
</style>
