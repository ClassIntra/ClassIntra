<template>
  <button
    class="app-icon"
    :class="{ 'app-icon--editing': editing, 'app-icon--pinned': pinned, 'app-icon--launching': launching }"
    @click="onClick"
  >
    <div class="app-icon-img-wrap">
      <img :src="iconSrc" :alt="app.label" loading="eager" decoding="async" draggable="false" @error="onIconError" />
      <span v-if="badge" class="app-icon-badge" :class="{ 'app-icon-badge--dot': badge === '●' }">
        {{ badge === '●' ? '' : badge }}
      </span>
      <!-- 固定图标：右下角小锁 -->
      <span v-if="pinned" class="app-icon-pin-lock" aria-label="已固定">
        <i class="fa-solid fa-lock"></i>
      </span>
      <!-- 编辑态删除徽章：iPadOS 左上角减号（固定图标不可移除） -->
      <span
        v-if="editing && !pinned"
        class="app-icon-remove"
        role="button"
        :aria-label="'移除' + app.label"
        @click.stop="onRemove"
      >
        <i class="fa-solid fa-minus"></i>
      </span>
    </div>
    <span v-if="showLabel" class="app-icon-label">{{ app.label }}</span>
  </button>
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
      iconFallback: false
    };
  },
  computed: {
    iconSrc: function() {
      if (this.iconFallback) return this.app.icon || '';
      return this.resolveIcon(this.app);
    }
  },
  watch: {
    'app.icon': function() {
      this.iconFallback = false;
    }
  },
  methods: {
    // 通过 icon-resolver 解析图标路径（为未来主题图标切换预留接入点）
    resolveIcon: function(app) {
      return resolveAppIcon(app);
    },
    onIconError: function() {
      if (!this.iconFallback) this.iconFallback = true;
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
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px;
  border: none;
  background: transparent;
  cursor: pointer;
  position: relative;
  -webkit-tap-highlight-color: transparent;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  /* 跟手曲线：按下要「立刻跟手」，松手才用弹性回收（iPadOS 手感的关键） */
  transition: transform var(--duration-fast) var(--ease-spring-interactive);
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
  border-radius: var(--radius-lg);
  overflow: visible;  /* 允许角标溢出 */
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform var(--duration-fast) var(--ease-standard);
}

.app-icon-img-wrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: var(--radius-lg);
  pointer-events: none;
  -webkit-user-drag: none;
}

/* PC 悬停轻抬（触屏 sticky hover 防残留，仅精确指针生效） */
@media (hover: hover) and (pointer: fine) {
  .app-icon:hover .app-icon-img-wrap {
    transform: scale(1.06);
  }
}

/* 标签 */
.app-icon-label {
  font-size: var(--font-size-caption1, 12px);
  color: var(--text-on-wallpaper, #fff);
  text-shadow: var(--text-shadow-wallpaper, 0 1px 3px rgba(0, 0, 0, 0.6));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 64px;
  line-height: 1.2;
  pointer-events: none;
}

/* 编辑态删除徽章：与 widget 编辑钮同一深玻璃语言 */
.app-icon-remove {
  position: absolute;
  top: -6px;
  left: -6px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: rgba(28, 28, 30, 0.68);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  z-index: 2;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  -webkit-tap-highlight-color: transparent;
  /* 编辑态进入时随 wiggle 一起弹入（keyframe 定义在 global.scss，scoped keyframe 不隔离） */
  animation: ctrlPopIn var(--duration-normal) var(--ease-spring);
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

/* 小屏适配 */
@media (max-width: 520px), (max-height: 400px) {
  .app-icon-img-wrap {
    width: 52px;
    height: 52px;
  }
  .app-icon-label {
    font-size: 11px;
    max-width: 56px;
  }
}
</style>
