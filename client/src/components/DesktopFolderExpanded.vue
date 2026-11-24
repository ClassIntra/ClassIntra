<template>
  <!-- 文件夹展开形态：全屏遮罩 + 卡片（槽位形态见 DesktopFolderTile.vue）。
       单根组件，直接作为 Desktop.vue 中 folder-expand transition 的根。 -->
  <div class="folder-expanded-overlay desktop-folder" @click.self="onClose">
    <div ref="dialog" v-optical-glass="{ variant: 'regular' }" class="folder-expanded-card" role="dialog" aria-modal="true" tabindex="-1" :aria-label="folder.name || '文件夹'">
      <div class="folder-expanded-header">
        <input
          ref="nameInput"
          aria-label="文件夹名称"
          class="folder-name-input"
          :value="folder.name"
          :readonly="!renaming"
          :tabindex="renaming ? 0 : -1"
          :placeholder="'文件夹'"
          @dblclick="startRename"
          @blur="commitRename"
          @keyup.enter="commitRename"
        />
        <button v-if="editing && !renaming" type="button" class="folder-rename-btn" @click.stop="startRename" aria-label="重命名">
          <i class="fa-solid fa-pen"></i>
        </button>
        <button type="button" class="folder-close-btn" @click="onClose" aria-label="关闭文件夹">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
      <div class="folder-expanded-body">
        <!-- .folder-item 上的 4 个 data 属性是拖拽引擎从文件夹内拖出图标的源标识
             （desktop-drag.js _findSourceElement 的 folder 分支选择器）与 FLIP 键，勿移除/改名 -->
        <div
          v-for="name in visibleApps"
          :key="name"
          class="folder-item"
          :data-src-type="'folder'"
          :data-src-folder="folder.id"
          :data-src-app="name"
          :data-flip-key="'folder-item-' + name"
        >
          <AppIcon
            :app="appMeta(name)"
            :editing="editing"
            :show-label="$store.state.settings.showIconLabels"
            @launch="onLaunchApp"
          />
        </div>
        <div v-if="visibleApps.length === 0" class="folder-empty-hint" role="status">
          <p>文件夹为空</p>
        </div>
      </div>
      <div v-if="editing" class="folder-expanded-footer">
        <button type="button" class="folder-action-btn" @click="onRemove">
          <i class="fa-solid fa-trash"></i> 解散文件夹
        </button>
      </div>
    </div>
  </div>
</template>

<script>
import AppIcon from '@/components/AppIcon.vue';
import { focusDialog } from '@/utils/dialog-focus';

export default {
  name: 'DesktopFolderExpanded',
  components: { AppIcon: AppIcon },
  props: {
    // 文件夹对象：{ id, name, apps: [name...] }
    folder: { type: Object, required: true },
    // 是否编辑态
    editing: { type: Boolean, default: false }
  },
  data: function() {
    return {
      renaming: false
    };
  },
  mounted: function() {
    var self = this;
    this.$nextTick(function() {
      if (self._isDestroyed) return;
      self._releaseFocus = focusDialog(self.$refs.dialog, function() {
        if (self.renaming) self.cancelRename();
        else self.onClose();
      });
    });
  },
  beforeDestroy: function() {
    if (this._releaseFocus) this._releaseFocus();
  },
  computed: {
    // 过滤禁用应用后的可见列表（对接应用管控）。
    // 注意：与槽位 tile 预览（不过滤）的不对称是现状语义，勿顺手统一
    visibleApps: function() {
      var self = this;
      var isAppEnabled = this.$store.getters['desktop/isAppEnabled'];
      return (this.folder.apps || []).filter(function(name) {
        return isAppEnabled(name);
      });
    }
  },
  methods: {
    // 从 store 获取应用元数据
    appMeta: function(name) {
      return this.$store.getters['desktop/appByName'](name) || {
        name: name, label: name, icon: '', color: '#8E8E93', route: ''
      };
    },
    onClose: function() {
      this.$emit('close', this.folder);
    },
    onRemove: function() {
      this.$emit('remove', this.folder);
    },
    onLaunchApp: function(app, el) {
      // 透传图标元素：供容器变换过渡捕获展开起点
      this.$emit('launch-app', app && app.name, el);
    },
    startRename: function() {
      this.renaming = true;
      var self = this;
      this.$nextTick(function() {
        if (self.$refs.nameInput) {
          self.$refs.nameInput.focus({ preventScroll: true });
          self.$refs.nameInput.select();
        }
      });
    },
    commitRename: function() {
      if (!this.renaming) return;
      this.renaming = false;
      var newName = this.$refs.nameInput ? this.$refs.nameInput.value.trim() : '';
      if (newName && newName !== this.folder.name) {
        this.$emit('rename', { folder: this.folder, name: newName });
      }
    },
    cancelRename: function() {
      this.renaming = false;
      if (this.$refs.nameInput) {
        this.$refs.nameInput.value = this.folder.name || '';
        this.$refs.nameInput.blur();
      }
    }
  }
};
</script>

<style scoped>
.folder-expanded-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  /* 底层（壁纸/图标/Dock）的模糊全部由宿主 .desktop--folder-open 直接 filter 完成
     （不依赖 backdrop-filter：视频合成层采样不可靠，老内核/X5 也不稳），这里只叠轻遮罩 */
  background: rgba(0, 0, 0, 0.3);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  -webkit-tap-highlight-color: transparent;
}


/* 独立内容面保证图标与文件夹标题清晰，保留类名供宿主展开动画定位。 */
.folder-expanded-card {
  position: relative;
  width: calc(100% - 32px);
  max-width: 560px;
  background: var(--card-bg);
  animation: folderExpand 0.3s var(--ease-spring) forwards;
  max-height: calc(100% - 24px);
  border: 1px solid var(--ci-glass-border);
  border-radius: var(--ci-radius-panel);
  box-shadow: var(--ci-content-shadow);
  padding: 16px 20px 20px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  --text-on-wallpaper: var(--text-primary);
  --text-shadow-wallpaper: none;
}

@keyframes folderExpand {
  0% { transform: scale(0.92) translateY(8px); }
  100% { transform: scale(1) translateY(0); }
}

.folder-expanded-header {
  display: flex;
  align-items: center;
  padding: 0 0 12px;
  flex-shrink: 0;
}

.folder-expanded-header > * + * {
  margin-left: 8px;
}

.folder-name-input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: 22px;
  font-weight: 600;
  color: var(--text-primary);
  text-shadow: none;
  text-align: left;
  outline: none;
  padding: 4px 8px;
  border-radius: var(--ci-radius-row);
  transition: background var(--duration-fast) var(--ease-standard);
  min-width: 0;
  min-height: 44px;
  line-height: 32px;
}

.folder-name-input:focus {
  background: var(--ci-sidebar-bg);
}

.folder-name-input[readonly] {
  cursor: pointer;
}

/* 重命名按钮（编辑态显示，移动端可发现） */
.folder-rename-btn {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-pill);
  background: var(--ci-sidebar-bg);
  color: var(--text-primary);
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  margin-left: 4px;
  -webkit-tap-highlight-color: transparent;
  transition: transform var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard);
  min-width: 44px;
  flex-shrink: 0;
}
.folder-rename-btn:active {
  transform: scale(0.94);
}

.folder-close-btn {
  width: 44px;
  height: 44px;
  border-radius: var(--radius-pill);
  border: none;
  background: var(--ci-sidebar-bg);
  color: var(--ci-secondary-text);
  font-size: 16px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  -webkit-tap-highlight-color: transparent;
  transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard);
  min-width: 44px;
  flex-shrink: 0;
}

.folder-close-btn:active {
  background: rgba(255, 255, 255, 0.28);
  transform: scale(0.94);
}

.folder-expanded-body {
  padding: 12px 4px;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-auto-rows: minmax(calc(var(--app-icon-size, 60px) + 24px), auto);
  grid-gap: 20px 8px;
  align-content: start;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
  min-height: 0;
  margin: 0 -4px;
  flex: 0 1 auto;
}

.folder-item {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  min-width: 0;
}

.folder-empty-hint {
  grid-column: 1 / -1;
  width: 100%;
  text-align: center;
  color: var(--ci-secondary-text);
  font-size: 15px;
  padding: 24px 0;
  line-height: 24px;
}
.folder-empty-hint p { margin: 0; }

.folder-expanded-footer {
  padding: 22px 0 0;
  text-align: center;
  padding-top: 16px;
  flex-shrink: 0;
}

.folder-action-btn {
  border: none;
  background: var(--ci-sidebar-bg);
  color: var(--ci-danger-text, #b4232d);
  font-size: 15px;
  font-weight: var(--font-weight-medium);
  padding: 8px 18px;
  border-radius: var(--radius-pill);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  min-height: 44px;
  line-height: 24px;
  transition: transform var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard);
}

.folder-action-btn:active {
  transform: scale(0.97);
}
@media (max-width: 520px) {
  .folder-expanded-card { padding: 12px 16px 16px; }
  .folder-expanded-body { grid-template-columns: repeat(3, minmax(0, 1fr)); grid-gap: 16px 4px; }
}

/* 宿主离场动画也命中卡片，低动态必须明确覆盖，不能在关闭时重新缩放。 */
[data-perf="low"] .folder-expanded-overlay, [data-perf="low"] .folder-expanded-card, [data-no-motion="true"] .folder-expanded-overlay, [data-no-motion="true"] .folder-expanded-card { animation: none !important; }

@media (prefers-reduced-motion: reduce) { .folder-expanded-overlay, .folder-expanded-card { animation: none !important; } }

.folder-expanded-card button:focus, .folder-expanded-card [role="button"]:focus, .folder-expanded-card input:focus, .folder-expanded-card textarea:focus, .folder-expanded-card a:focus { outline: 2px solid var(--ci-link-text, #0057b8); outline-offset: 2px; }

[data-perf="low"] .folder-expanded-card, [data-no-motion="true"] .folder-expanded-card { --duration-fast: 0s; --duration-normal: 0s; }

@media (prefers-reduced-motion: reduce) { .folder-expanded-card { --duration-fast: 0s; --duration-normal: 0s; }  }
</style>
