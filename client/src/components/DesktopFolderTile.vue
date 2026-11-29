<template>
  <!-- 文件夹槽位形态：1×1 为 3×3 预览（点击打开）；
       大文件夹（size≠'1x1'）保留用户既有跨格尺寸，mini 图标直接点击启动 -->
  <div
    class="desktop-folder-tile desktop-folder"
    :class="{ 'desktop-folder-tile--editing': editing, 'folder-tile--large': isLarge, 'folder-tile--wide': isWide }"
  >
    <div class="folder-tile-icon" :data-src-type="null">
      <button type="button" class="folder-tile-open" :aria-label="'打开文件夹' + (folder.name || '文件夹')" @click="onTileClick"></button>
      <div v-if="displayApps.length" class="folder-tile-grid">
        <component
          :is="isLarge ? 'button' : 'span'"
          v-for="name in displayApps"
          :key="name"
          class="folder-tile-app"
          :class="{ 'folder-tile-app--launch': isLarge }"
          :type="isLarge ? 'button' : null"
          :tabindex="isLarge && editing ? -1 : null"
          :aria-label="isLarge ? '打开' + appMeta(name).label : null"
          :title="isLarge ? appMeta(name).label : null"
          @click.stop="onMiniClick(name)"
        >
          <span v-if="!iconState(name).loaded || !iconUrl(name)" class="folder-tile-fallback" aria-hidden="true">{{ fallbackLabel(name) }}</span>
          <img v-if="iconUrl(name)" :key="iconUrl(name)" :src="iconUrl(name)" alt="" :class="{ 'folder-tile-image--ready': iconState(name).loaded }" decoding="async" draggable="false" @load="onIconLoad(name)" @error="onIconError(name)" />
        </component>
      </div>
    </div>
    <span v-if="showLabel" class="folder-tile-label">{{ folder.name || '文件夹' }}</span>
    <!-- 编辑态控制：尺寸循环 + 解散 -->
    <button
      v-if="editing"
      type="button"
      class="folder-tile-size"
      @click.stop="$emit('resize', folder)"
      aria-label="调整大小"
      :title="'尺寸：' + sizeLabel"
    >
      <i class="fa-solid fa-up-right-and-down-left-from-center"></i>
    </button>
    <button
      v-if="editing"
      type="button"
      class="folder-tile-remove"
      @click.stop="onRemove"
      aria-label="解散文件夹"
    >
      <i class="fa-solid fa-xmark"></i>
    </button>
  </div>
</template>

<script>
// 单根组件。attrs 透传契约：Desktop.vue 传入的 data-src-type/page/idx/app 与 data-flip-key
// 经 fallthrough 落到根节点——desktop-drag.js 的源选择器（_findSourceElement 的 page 分支按
// flip-key="page-folder-<id>" 定位）、让位动画（查 .desktop-folder-tile）与 FLIP 均依赖这些
// 类名/属性名，勿改动。
import { resolveAppIcon } from '@/utils/icon-resolver.js';

export default {
  name: 'DesktopFolderTile',
  props: {
    // 文件夹对象：{ id, name, apps: [name...] }
    folder: { type: Object, required: true },
    // 是否编辑态
    editing: { type: Boolean, default: false },
    showLabel: { type: Boolean, default: true }
  },
  data: function() {
    return { iconStates: {} };
  },
  computed: {
    // 大文件夹形态：'2x2'（4 格）| '2x4'（8 格横排）
    isLarge: function() {
      return this.folder && (this.folder.size === '2x2' || this.folder.size === '2x4');
    },
    isWide: function() {
      return this.folder && this.folder.size === '2x4';
    },
    sizeLabel: function() {
      return this.folder && this.folder.size === '2x2' ? '2×2' : (this.folder && this.folder.size === '2x4' ? '2×4' : '1×1');
    },
    // 预览应用：1×1 显示前 9 个（3×3）；2×2 显示 4 个；2×4 显示 8 个。
    // 注意：预览不过滤禁用应用（与展开层的 visibleApps 不对称是现状语义）
    displayApps: function() {
      var apps = this.folder.apps || [];
      if (this.folder.size === '2x2') return apps.slice(0, 4);
      if (this.folder.size === '2x4') return apps.slice(0, 8);
      return apps.slice(0, 9);
    }
  },
  methods: {
    // 从 store 获取应用元数据
    appMeta: function(name) {
      return this.$store.getters['desktop/appByName'](name) || {
        name: name, label: name, icon: '', color: '#8E8E93', route: ''
      };
    },
    // 图标 URL：走解析器（DPR≤2 取 120px 变体）
    iconUrl: function(name) {
      var state = this.iconState(name);
      if (state.failed) return '';
      return state.fallback ? this.appMeta(name).icon : resolveAppIcon(this.appMeta(name));
    },
    // 按原始路径记状态，应用换图后自动使用新路径，不污染用户配置。
    iconState: function(name) {
      return this.iconStates[this.appMeta(name).icon] || {};
    },
    fallbackLabel: function(name) {
      var app = this.appMeta(name);
      return Array.from(String(app.label || app.name || '应用'))[0];
    },
    onIconLoad: function(name) {
      var key = this.appMeta(name).icon;
      this.$set(this.iconStates, key, Object.assign({}, this.iconState(name), { loaded: true }));
    },
    onIconError: function(name) {
      var app = this.appMeta(name);
      var retry = !this.iconState(name).fallback && app.icon && this.iconUrl(name) !== app.icon;
      this.$set(this.iconStates, app.icon, { loaded: false, fallback: !!retry, failed: !retry });
    },
    // 大文件夹：mini 图标直接启动（不打开文件夹）
    onMiniClick: function(name) {
      if (!this.isLarge || this.editing) return;
      this.$emit('launch-app', name);
    },
    onTileClick: function() {
      if (this.editing) return;  // 编辑态下不打开
      this.$emit('open', this.folder);
    },
    onRemove: function() {
      this.$emit('remove', this.folder);
    }
  }
};
</script>

<style scoped>
.desktop-folder-tile {
  --folder-preview-fill: rgba(255, 255, 255, calc(0.34 - 0.14 * var(--ios27-glass-transparency, 0.5)));
  --folder-preview-line: rgba(255, 255, 255, 0.34);

  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-width: 112px;
  min-width: 0;
  padding: 0 4px;
  box-sizing: border-box;
  border: none;
  background: transparent;
  cursor: pointer;
  position: relative;
  -webkit-tap-highlight-color: transparent;
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  transition: transform var(--duration-fast) var(--ease-standard);
}
[data-theme="dark"] .desktop-folder-tile {
  --folder-preview-fill: rgba(28, 32, 40, calc(0.44 - 0.12 * var(--ios27-glass-transparency, 0.5)));
  --folder-preview-line: rgba(255, 255, 255, 0.22);

}

.desktop-folder-tile:active {
  transform: scale(0.94);
}

.desktop-folder-tile--editing {
  animation: folderWiggle 0.25s var(--ease-standard) infinite alternate;
  cursor: grab;
}

@keyframes folderWiggle {
  0% { transform: rotate(-2deg); }
  100% { transform: rotate(2deg); }
}

/* 文件夹只在容器采样一次壁纸，mini 图标保留原素材，不再套玻璃。 */
.folder-tile-icon {
  position: relative;
  width: var(--app-icon-size, 60px);
  height: var(--app-icon-size, 60px);
  flex-shrink: 0;
  border-radius: calc(var(--app-icon-size, 60px) * 0.24);
  background: var(--folder-preview-fill);
  -webkit-backdrop-filter: blur(calc(7px * var(--ios27-glass-blur-scale, 1)));
  backdrop-filter: blur(calc(7px * var(--ios27-glass-blur-scale, 1)));
  box-shadow: inset 0 0 0 1px var(--folder-preview-line), 0 2px 8px rgba(12, 20, 36, 0.12);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  transition: transform var(--duration-fast) var(--ease-standard);
}
.folder-tile-open {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: 0;
  border-radius: inherit;
  background: transparent;
  cursor: pointer;
}
.folder-tile-label {
  display: block;
  width: 100%;
  max-width: 104px;
  margin-top: 6px;
  font-size: 13px;
  font-weight: 500;
  line-height: 18px;
  text-align: center;
  color: var(--text-on-wallpaper, #fff);
  text-shadow: var(--text-shadow-wallpaper, 0 1px 3px rgba(0, 0, 0, 0.6));
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  pointer-events: none;
}

.desktop-folder-tile--editing .folder-tile-icon {
  transform: scale(1.05);
}

/* 预览与用户图标尺寸一起缩放，留出一致的内边距。 */
.folder-tile-grid {
  position: relative;
  width: 100%;
  height: 100%;
  padding: 5px;
  box-sizing: border-box;
  pointer-events: none;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  grid-template-rows: repeat(3, 1fr);
  grid-gap: 2px;
}

.folder-tile-app {
  position: relative;
  min-width: 0;
  min-height: 0;
  padding: 0;
  border: 0;
  background: transparent;
  border-radius: var(--radius-xs, 3px);
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.folder-tile-app img {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  pointer-events: none;
  -webkit-user-drag: none;
  opacity: 0;
}
.folder-tile-app img.folder-tile-image--ready { opacity: 1; }
.folder-tile-fallback {
  color: var(--text-primary);
  background: var(--ci-sidebar-bg, var(--bg-secondary));
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 600;
}


/* ===== 大文件夹形态（2×2 / 2×4）：撑满跨格 slot，mini 图标直接点击启动 ===== */
.folder-tile--large {
  padding: 0;
  width: 100%;
  height: 100%;
  max-width: none;
}

.folder-tile--large .folder-tile-icon {
  width: 100%;
  height: auto;
  flex: 1;
  min-height: 0;
  border-radius: var(--radius-2xl);
}

.folder-tile--large .folder-tile-grid {
  width: 100%;
  height: 100%;
  grid-template-columns: repeat(2, 1fr);
  grid-template-rows: repeat(2, 1fr);
  grid-gap: 8px;
  padding: 12px;
}

.folder-tile--wide .folder-tile-grid {
  grid-template-columns: repeat(4, 1fr);
  grid-template-rows: repeat(2, 1fr);
}

.folder-tile--large .folder-tile-app {
  border-radius: var(--radius-lg);
  min-width: 44px;
  min-height: 44px;
  background: transparent;
  pointer-events: auto;
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard);
}
.folder-tile--large .folder-tile-app img {
  top: 50%;
  left: 50%;
  width: var(--app-icon-size, 60px);
  height: var(--app-icon-size, 60px);
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: calc(var(--app-icon-size, 60px) * 0.24);
  transform: translate(-50%, -50%);
}
.folder-tile--large .folder-tile-fallback {
  width: var(--app-icon-size, 60px);
  height: var(--app-icon-size, 60px);
  max-width: 100%;
  max-height: 100%;
  border-radius: calc(var(--app-icon-size, 60px) * 0.24);
}
.folder-tile--large .folder-tile-fallback { font-size: 22px; }
.desktop-folder-tile--editing .folder-tile-app { pointer-events: none; }

.folder-tile--large .folder-tile-app:active {
  transform: scale(0.92);
  background: rgba(255, 255, 255, 0.18);
}

/* 编辑态尺寸循环按钮（与解散按钮对称，右上角） */
.folder-tile-size, .folder-tile-remove {
  position: absolute;
  top: -4px;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-primary);
  border: none;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  font-size: 11px;
  cursor: pointer;
  padding: 0;
  z-index: 3;
  -webkit-tap-highlight-color: transparent;
}
.folder-tile-size { right: calc(50% - var(--app-icon-size, 60px) / 2 - 18px); }
.folder-tile-remove { left: calc(50% - var(--app-icon-size, 60px) / 2 - 18px); }
.folder-tile--large .folder-tile-size { right: -12px; }
.folder-tile--large .folder-tile-remove { left: -12px; }
.folder-tile-size i, .folder-tile-remove i {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: var(--card-bg);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
}

.folder-tile-size:active {
  transform: scale(0.85);
}

.folder-tile-remove:active {
  transform: scale(0.85);
}
.desktop-folder-tile button:focus {
  outline: 2px solid var(--ios27-focus-ring-color, var(--text-primary));
  outline-offset: -3px;
}
@supports selector(:focus-visible) { .desktop-folder-tile button:focus:not(:focus-visible) { outline: none; } }
/* 六列布局不重排用户槽位；窄格里的两个编辑按钮纵排，避免点调整却解散隔壁文件夹。 */
@media (max-width: 640px) {
  .desktop-folder-tile--editing .folder-tile-size { left: calc(50% - 22px); right: auto; top: 40px; }
  .desktop-folder-tile--editing .folder-tile-remove { left: calc(50% - 22px); right: auto; top: -4px; }
}
/* 性能降级只移除模糊，避免低端设备的预览又退化成实色白块。 */
[data-perf="low"] .folder-tile-icon { background: var(--folder-preview-fill); -webkit-backdrop-filter: none; backdrop-filter: none; }
[data-glass="flat"] .folder-tile-icon,
[data-glass-transparency="fully-tinted"] .folder-tile-icon {
  background: var(--bg-secondary, var(--card-bg));
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
@media (prefers-reduced-transparency: reduce) {
  .folder-tile-icon { background: var(--bg-secondary, var(--card-bg)); -webkit-backdrop-filter: none; backdrop-filter: none; }
}
[data-perf="low"] .desktop-folder-tile--editing, [data-no-motion="true"] .desktop-folder-tile--editing { animation: none; }
[data-perf="low"] .desktop-folder-tile,
[data-no-motion="true"] .desktop-folder-tile { --duration-fast: 0s; }
@media (prefers-reduced-motion: reduce) {
  .desktop-folder-tile--editing { animation: none; }
  .desktop-folder-tile, .folder-tile-icon, .folder-tile-app, .folder-tile-size, .folder-tile-remove { transition: none; }
}
</style>
