<template>
  <transition name="settings-panel">
    <div v-if="visible" class="desktop-settings-overlay">
      <div ref="settingsDialog" class="desktop-settings-panel" role="dialog" aria-modal="true" aria-label="桌面设置" tabindex="-1">
        <AppNavBar title="桌面设置" :show-back="false">
          <template slot="actions"><button type="button" class="settings-done-link" @click="onDone">完成</button></template>
        </AppNavBar>
        <div class="settings-panel-body">
          <div class="settings-content">
            <header class="desktop-settings-heading"><h1>桌面设置</h1><p>第 {{ currentPage + 1 }} 页 · 共 {{ totalPages }} 页</p></header>
            <div class="settings-column">
              <section class="settings-section" aria-labelledby="desktop-layout-title">
                <h2 id="desktop-layout-title" class="settings-section-title">桌面布局</h2>
                <div class="settings-card">
                  <div class="settings-control-row">
                    <div class="settings-row-heading"><SystemSymbol name="grid" :size="20" class="action-icon" /><span class="action-text">布局模式</span></div>
                    <div class="size-segmented" role="group" aria-label="布局模式">
                      <button type="button" class="size-seg-btn" :aria-pressed="desktopLayout === 'grid'" :class="{ 'size-seg-btn--active': desktopLayout === 'grid' }" @click="onSelectLayout('grid')">网格</button>
                      <button type="button" class="size-seg-btn" :aria-pressed="desktopLayout === 'dock'" :class="{ 'size-seg-btn--active': desktopLayout === 'dock' }" @click="onSelectLayout('dock')">仅 Dock</button>
                    </div>
                  </div>
                  <div class="settings-control-row">
                    <div class="settings-row-heading"><SystemSymbol name="grid" :size="20" class="action-icon" /><span class="action-text">图标密度</span></div>
                    <div class="size-segmented" role="group" aria-label="图标密度">
                      <button v-for="opt in densityOptions" :key="opt.value" type="button" class="size-seg-btn" :aria-pressed="gridRows === opt.value" :class="{ 'size-seg-btn--active': gridRows === opt.value }" @click="onSelectDensity(opt.value)">{{ opt.label }}</button>
                    </div>
                  </div>
                </div>
                <p class="settings-section-tip">固定 6 列，选择行数。较高密度可搭配小图标；当前屏幕一页放不下的图标会自动顺延到下一页。</p>
              </section>

              <section class="settings-section" aria-labelledby="desktop-appearance-title">
                <h2 id="desktop-appearance-title" class="settings-section-title">桌面外观</h2>
                <div class="settings-card">
                  <div class="settings-switch-row">
                    <SystemSymbol name="eye" :size="20" class="action-icon" /><span class="action-text">显示图标标签</span>
                    <button type="button" class="settings-label-switch" role="switch" aria-label="显示图标标签" :aria-checked="showIconLabels ? 'true' : 'false'" @click="onToggleIconLabels(!showIconLabels)">
                      <span class="settings-switch-track" :class="{ 'settings-switch-track--on': showIconLabels }" aria-hidden="true"><span class="settings-switch-thumb"></span></span>
                    </button>
                  </div>
                  <div class="settings-control-row">
                    <div class="settings-row-heading"><SystemSymbol name="expand" :size="20" class="action-icon" /><span class="action-text">图标大小</span></div>
                    <div class="size-segmented" role="group" aria-label="图标大小">
                      <button v-for="opt in iconSizeOptions" :key="opt.value" type="button" class="size-seg-btn" :aria-pressed="iconSize === opt.value" :class="{ 'size-seg-btn--active': iconSize === opt.value }" @click="onSelectIconSize(opt.value)">{{ opt.label }}</button>
                    </div>
                  </div>
                </div>
                <p class="settings-section-tip">标签与大小即时生效，Dock 图标保持原样。</p>
              </section>

              <section class="settings-section" aria-labelledby="desktop-theme-title">
                <h2 id="desktop-theme-title" class="settings-section-title">主题</h2>
                <div class="settings-card">
                  <button v-for="theme in availableThemes" :key="theme.id" type="button" class="settings-action-btn theme-btn" :aria-pressed="theme.id === currentThemeId ? 'true' : 'false'" :class="{ 'theme-btn--active': theme.id === currentThemeId }" @click="onSelectTheme(theme.id)">
                    <SystemSymbol :name="theme.type === 'dark' ? 'moon' : 'sun'" :size="20" class="action-icon" />
                    <span class="action-text">{{ theme.name }}</span>
                    <SystemSymbol v-if="theme.id === currentThemeId" name="check" :size="20" class="theme-check" />
                  </button>
                </div>
                <p class="settings-section-tip">主题选择即时生效，已安装的主题包也会在这里显示。</p>
              </section>
            </div>

            <div class="settings-column">
              <section class="settings-section" aria-labelledby="desktop-pages-title">
                <h2 id="desktop-pages-title" class="settings-section-title">桌面页面</h2>
                <div class="settings-card">
                  <button type="button" class="settings-action-btn" aria-label="添加桌面页" @click="onAddPage" :disabled="totalPages >= maxPages"><SystemSymbol name="plus" :size="20" class="action-icon" /><span class="action-text">添加桌面页</span><span class="action-hint">{{ totalPages }} / {{ maxPages }}</span></button>
                  <button type="button" class="settings-action-btn" aria-label="删除当前页" @click="onRemovePage" :disabled="totalPages <= 1"><SystemSymbol name="minus" :size="20" class="action-icon" /><span class="action-text">删除当前页</span><span class="action-hint">第 {{ currentPage + 1 }} 页</span></button>
                  <button type="button" class="settings-action-btn" aria-label="整理当前页" @click="onTidy"><SystemSymbol name="grid" :size="20" class="action-icon" /><span class="action-text">整理当前页</span></button>
                </div>
              </section>

              <section class="settings-section" aria-labelledby="desktop-widgets-title">
                <h2 id="desktop-widgets-title" class="settings-section-title">当前页小组件</h2>
                <div class="settings-card">
                  <button ref="widgetPickerTrigger" type="button" class="settings-action-btn" aria-label="添加小组件" @click="showWidgetPicker = true"><SystemSymbol name="plus" :size="20" class="action-icon" /><span class="action-text">添加小组件</span><span class="action-hint">第 {{ currentPage + 1 }} 页</span></button>
                  <div v-for="w in currentWidgets" :key="w.id" class="widget-list-item">
                    <SystemSymbol name="grid" :size="20" class="action-icon" />
                    <span class="widget-list-name">{{ getWidgetName(w.type) }}</span>
                    <span class="widget-list-size">{{ w.w }}×{{ w.h }}</span>
                    <button type="button" class="widget-list-remove" :aria-label="'移除' + getWidgetName(w.type)" @click="onRemoveWidget(w.id)"><SystemSymbol name="minus" :size="18" /></button>
                  </div>
                </div>
                <p v-if="!currentWidgets.length" class="settings-section-tip">当前页暂无小组件，可从可用清单中添加。</p>
              </section>

              <section class="settings-section" aria-labelledby="desktop-advanced-title">
                <h2 id="desktop-advanced-title" class="settings-section-title">高级</h2>
                <div class="settings-card">
                  <button type="button" class="settings-action-btn settings-action-btn--danger" aria-label="重置桌面布局" @click="onReset"><SystemSymbol name="rotate-left" :size="20" class="action-icon" /><span class="action-text">重置桌面布局</span></button>
                </div>
                <p class="settings-section-tip">重置将清除所有图标位置和文件夹，恢复默认布局。操作前需要确认。</p>
              </section>
            </div>
          </div>
        </div>
      </div>

      <!-- 选择器是设置内容的兄弟层，不嵌入导航工具的玻璃或滚动容器。 -->
      <transition name="picker-slide">
        <div v-if="showWidgetPicker" class="widget-picker-overlay" @click.self="showWidgetPicker = false">
          <div ref="widgetPickerDialog" class="widget-picker" role="dialog" aria-modal="true" aria-labelledby="desktop-widget-picker-title" tabindex="-1">
            <header class="widget-picker-header">
              <div><h2 id="desktop-widget-picker-title" class="widget-picker-title">添加小组件</h2><p class="widget-picker-subtitle">添加到第 {{ currentPage + 1 }} 页</p></div>
              <div v-optical-glass="{ variant: 'regular' }" class="widget-picker-tools"><button type="button" class="widget-picker-close" aria-label="关闭小组件选择器" @click="showWidgetPicker = false"><SystemSymbol name="close" :size="20" /></button></div>
            </header>
            <div class="widget-picker-body">
              <p v-if="availableWidgets.length === 0" class="widget-picker-empty" role="status">暂无可用小组件</p>
              <article v-for="w in availableWidgets" :key="w.id" class="widget-picker-item">
                <button type="button" class="widget-picker-select" :aria-label="'添加' + w.name" @click="onAddWidget(w.id)">
                  <SystemSymbol name="grid" :size="24" class="widget-picker-icon" />
                  <span class="widget-picker-info"><span class="widget-picker-name">{{ w.name }}</span><span v-if="w.description" class="widget-picker-desc">{{ w.description }}</span><span class="widget-picker-size">默认 {{ w.defaultSize.w }}×{{ w.defaultSize.h }}<template v-if="w.widenable"> · 可加宽至 {{ widenSize(w).w }}×{{ w.defaultSize.h }}</template></span></span>
                  <SystemSymbol name="plus" :size="20" class="widget-picker-add" />
                </button>
                <button v-if="w.widenable" type="button" class="widget-picker-wide" :aria-label="'加宽添加' + w.name" @click="onAddWidget(w.id, { wide: true })"><SystemSymbol name="expand" :size="18" /><span>加宽</span></button>
              </article>
            </div>
          </div>
        </div>
      </transition>
    </div>
  </transition>
</template>

<script>
import AppNavBar from './AppNavBar.vue';
import SystemSymbol from './SystemSymbol.vue';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';
import { listWidgets, getWidget as getWidgetDef } from '@/core/widget-aggregator';
import { listThemes } from '@/core/theme-engine';

export default {
  name: 'DesktopSettingsPanel',
  components: { AppNavBar: AppNavBar, SystemSymbol: SystemSymbol },
  props: {
    visible: { type: Boolean, default: false },
    totalPages: { type: Number, default: 1 },
    currentPage: { type: Number, default: 0 },
    maxPages: { type: Number, default: 9 }
  },
  data: function() {
    return {
      showWidgetPicker: false,
      iconSizeOptions: [
        { value: 'small', label: '小' },
        { value: 'standard', label: '标准' },
        { value: 'large', label: '大' }
      ],
      densityOptions: [
        { value: 4, label: '6×4' },
        { value: 5, label: '6×5' },
        { value: 6, label: '6×6' },
        { value: 7, label: '6×7' }
      ]
    };
  },
  computed: {
    // 当前页的 pageId（从 store 获取实际 id）
    currentPageId: function() {
      var layout = this.$store.state.desktop.layout;
      if (!layout || !layout.pages || !layout.pages[this.currentPage]) return 'page-0';
      return layout.pages[this.currentPage].id;
    },
    // 当前页的小组件列表
    currentWidgets: function() {
      return this.$store.getters['desktop/widgetsByPage'](this.currentPageId);
    },
    // 可用小组件列表（按当前用户权限过滤）
    availableWidgets: function() {
      // 注册表本身非响应式，再次进入设置或选择器时读取最新注册结果。
      this.visible;
      this.showWidgetPicker;
      var all = listWidgets();
      var self = this;
      return all.filter(function(w) {
        if (!w.permission) return true;
        return self.$store.getters['auth/canManage'](w.permission);
      });
    },
    // 当前主题 ID
    currentThemeId: function() {
      return this.$store.state.settings.theme || 'light';
    },
    // 可用主题列表
    availableThemes: function() {
      this.visible;
      return listThemes();
    },
    // 桌面网格图标是否显示文字标签
    showIconLabels: function() {
      return this.$store.state.settings.showIconLabels;
    },
    // 图标尺寸档位
    iconSize: function() {
      return this.$store.state.settings.iconSize;
    },
    // 桌面布局模式（grid / dock）
    desktopLayout: function() {
      return this.$store.state.settings.desktopLayout;
    },
    // 图标密度（行数）
    gridRows: function() {
      return this.$store.getters['desktop/gridRows'];
    }
  },
  watch: {
    visible: function(active) {
      if (!active) {
        bindControlledDialog(this, 'widgetPicker', false, 'widgetPickerDialog', this.closeWidgetPicker);
        this.showWidgetPicker = false;
      }
      bindControlledDialog(this, 'settings', active, 'settingsDialog', this.onClose);
    },
    showWidgetPicker: function(active) {
      bindControlledDialog(this, 'widgetPicker', this.visible && active, 'widgetPickerDialog', this.closeWidgetPicker);
    }
  },
  mounted: function() {
    if (this.visible) bindControlledDialog(this, 'settings', true, 'settingsDialog', this.onClose);
    if (this.visible && this.showWidgetPicker) bindControlledDialog(this, 'widgetPicker', true, 'widgetPickerDialog', this.closeWidgetPicker);
  },
  beforeDestroy: function() {
    releaseControlledDialogs(this);
  },
  methods: {
    closeWidgetPicker: function() {
      this.showWidgetPicker = false;
    },
    onClose: function() {
      this.$emit('close');
    },
    onDone: function() {
      this.$emit('done');
    },
    onAddPage: function() {
      if (this.totalPages >= this.maxPages) return;
      this.$emit('add-page');
    },
    onRemovePage: function() {
      if (this.totalPages <= 1) return;
      this.$emit('remove-page');
    },
    onTidy: function() {
      this.$emit('tidy');
    },
    onReset: function() {
      var self = this;
      this.$modal.confirm({
        title: '重置桌面布局',
        message: '将清除所有图标位置和文件夹，恢复默认布局。确定继续吗？',
        confirmText: '重置',
        cancelText: '取消'
      }).then(function(result) {
        if (!result) return;
        self.$emit('reset');
      }).catch(function() {});
    },
    // ===== 小组件 =====
    getWidgetName: function(type) {
      var def = getWidgetDef(type);
      return def ? def.name : type;
    },
    onAddWidget: function(type, opts) {
      var payload = { pageId: this.currentPageId, type: type };
      // 加宽 2×（widenable widget）：宽度翻倍并夹紧 maxSize，高度维持默认
      if (opts && opts.wide) {
        payload.w = this.widenSize(getWidgetDef(type)).w;
      }
      this.$store.dispatch('desktop/addWidget', payload);
      this.showWidgetPicker = false;
    },
    // 加宽后的尺寸：默认宽 ×2 夹紧 maxSize
    widenSize: function(def) {
      if (!def) return { w: 4, h: 2 };
      var maxW = (def.maxSize && def.maxSize.w) || 4;
      return { w: Math.min((def.defaultSize.w || 2) * 2, maxW), h: def.defaultSize.h || 2 };
    },
    onRemoveWidget: function(widgetId) {
      this.$store.dispatch('desktop/removeWidget', {
        pageId: this.currentPageId,
        widgetId: widgetId
      });
    },
    // ===== 主题 =====
    onSelectTheme: function(themeId) {
      this.$store.dispatch('settings/setTheme', themeId);
    },
    // ===== 桌面外观 =====
    onToggleIconLabels: function(val) {
      this.$store.commit('settings/SET_SHOW_ICON_LABELS', val);
    },
    onSelectIconSize: function(size) {
      this.$store.commit('settings/SET_ICON_SIZE', size);
    },
    // ===== 桌面布局 =====
    onSelectLayout: function(mode) {
      this.$store.commit('settings/SET_DESKTOP_LAYOUT', mode);
    },
    // 图标密度（行数）：收缩时自动腾挪放不下的图标（返回迁移数供 toast）
    onSelectDensity: function(rows) {
      var self = this;
      this.$store.dispatch('desktop/setGridRows', rows).then(function(moved) {
        if (moved > 0 && self.$store.state.toast) {
          self.$store.commit('toast/SHOW_TOAST', { message: '已将 ' + moved + ' 个图标移往其他位置', type: 'info' });
        }
      });
    }
  }
};
</script>

<style scoped>
.desktop-settings-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1100;
  overflow: hidden;
  background: var(--bg-color);
  color: var(--text-primary);
  -webkit-tap-highlight-color: transparent;
}
.desktop-settings-panel { position: relative; z-index: 0; width: 100%; height: 100%; min-height: 0; display: flex; flex-direction: column; background: var(--bg-color); font-size: 16px; line-height: 24px; }
.desktop-settings-panel:focus, .widget-picker:focus { outline: none; }
.settings-page-count { display: block; margin-left: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.settings-done-link { min-width: 60px; min-height: 44px; padding: 8px 14px; border: 0; border-radius: var(--ci-radius-control); background: transparent; color: var(--text-primary); font: inherit; font-size: 16px; font-weight: 600; cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard); }
.settings-done-link:active { transform: scale(0.96); }
.settings-panel-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; }
.settings-content { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-column-gap: 24px; max-width: 1000px; margin: 0 auto; padding: 16px 24px 32px; box-sizing: border-box; }
.settings-column { min-width: 0; }
.settings-section + .settings-section { margin-top: 24px; }
.settings-section-title { margin: 0 4px 8px; color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; }
.settings-card { overflow: hidden; min-width: 0; border-radius: var(--ci-radius-group); background: var(--card-bg); border: 1px solid var(--ci-divider); }
.settings-section-tip { margin: 8px 4px 0; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); overflow-wrap: break-word; }
.settings-control-row { padding: 12px 16px; }
.settings-control-row + .settings-control-row, .settings-switch-row + .settings-control-row { border-top: 1px solid var(--ci-divider); }
.settings-row-heading { display: flex; align-items: center; min-width: 0; min-height: 24px; }
.action-icon { flex-shrink: 0; margin-right: 12px; color: var(--text-primary); background: transparent; }
.action-text { flex: 1; min-width: 0; text-align: left; overflow-wrap: break-word; }
.size-segmented { display: flex; width: 100%; min-width: 0; padding: 3px; margin-top: 8px; box-sizing: border-box; border-radius: var(--ci-radius-row); background: var(--ci-sidebar-selected); }
.size-seg-btn { flex: 1; min-width: 44px; min-height: 44px; padding: 8px 4px; border: 0; border-radius: calc(var(--ci-radius-row) - 3px); background: transparent; color: var(--ci-secondary-text); font: inherit; font-size: 14px; line-height: 20px; cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard); }
.size-seg-btn--active { background: var(--card-bg); color: var(--text-primary); font-weight: 600; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08); }
.size-seg-btn:active { transform: scale(0.97); }
.settings-switch-row { display: flex; align-items: center; min-height: 60px; padding: 4px 16px; box-sizing: border-box; }
.settings-label-switch { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 52px; min-width: 44px; min-height: 44px; margin-left: 12px; padding: 0; border: 0; border-radius: var(--ci-radius-control); color: var(--text-primary); background: transparent; cursor: pointer; }
.settings-switch-track { position: relative; display: block; width: 48px; height: 28px; border-radius: inherit; background: var(--ci-sidebar-selected); }
.settings-switch-track--on { background: var(--text-primary); }
.settings-switch-thumb { position: absolute; left: 3px; top: 3px; width: 22px; height: 22px; border-radius: 50%; background: var(--card-bg); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18); transition: transform var(--duration-fast) var(--ease-standard); }
.settings-switch-track--on .settings-switch-thumb { transform: translateX(20px); }
.settings-action-btn { display: flex; align-items: center; width: 100%; min-height: 52px; padding: 12px 16px; box-sizing: border-box; border: 0; color: var(--text-primary); background: transparent; font: inherit; font-size: 16px; line-height: 24px; text-align: left; cursor: pointer; transition: transform var(--duration-fast) var(--ease-standard), background var(--duration-fast) var(--ease-standard); }
.settings-action-btn + .settings-action-btn, .widget-list-item { border-top: 1px solid var(--ci-divider); }
.settings-action-btn:active { background: var(--ci-sidebar-selected); }
.settings-action-btn:disabled { opacity: 0.45; cursor: default; }
.action-hint { flex-shrink: 0; margin-left: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.theme-check { color: var(--text-primary); flex-shrink: 0; margin-left: 8px; }
.theme-btn--active .action-text { font-weight: 600; }
.settings-action-btn--danger .action-text { color: var(--ci-danger-text); }
.widget-list-item { display: flex; align-items: center; padding: 6px 8px 6px 16px; }
.widget-list-name { flex: 1; min-width: 0; overflow-wrap: break-word; font-size: 15px; line-height: 22px; }
.widget-list-size { flex-shrink: 0; margin-left: 8px; color: var(--ci-secondary-text); font-size: 13px; font-variant-numeric: tabular-nums; }
.widget-list-remove { display: flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 44px; min-height: 44px; margin-left: 4px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--text-primary); cursor: pointer; }
.widget-picker-overlay { position: absolute; top: 0; right: 0; bottom: 0; left: 0; z-index: 1; display: flex; align-items: center; justify-content: center; box-sizing: border-box; padding: 12px; background: rgba(0, 0, 0, 0.32); }
.widget-picker { position: relative; display: flex; flex-direction: column; min-height: 0; max-height: 100%; width: 100%; max-width: 640px; overflow: hidden; box-sizing: border-box; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-panel); background: var(--card-bg); color: var(--text-primary); box-shadow: var(--shadow-lg); }
.widget-picker-header { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding: 12px 16px; border-bottom: 1px solid var(--ci-divider); }
.widget-picker-header > div:first-child { min-width: 0; }
.widget-picker-title { margin: 0; font-size: 22px; line-height: 28px; font-weight: 600; overflow-wrap: break-word; }
.widget-picker-subtitle { margin: 4px 0 0; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.widget-picker-tools { flex-shrink: 0; position: relative; margin-left: 12px; border-radius: 50%; }
.widget-picker-close { display: flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--text-primary); cursor: pointer; }
.widget-picker-body { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; padding: 4px 12px 12px; }
.widget-picker-empty { padding: 32px 12px; margin: 0; text-align: center; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.widget-picker-item { display: flex; align-items: center; min-width: 0; padding: 8px 0; }
.widget-picker-item + .widget-picker-item { border-top: 1px solid var(--ci-divider); }
.widget-picker-select { display: flex; align-items: center; flex: 1; min-width: 0; min-height: 44px; padding: 8px 4px; border: 0; border-radius: var(--ci-radius-row); text-align: left; background: transparent; color: var(--text-primary); font: inherit; cursor: pointer; }
.widget-picker-icon { flex-shrink: 0; margin: 0 12px 0 4px; color: var(--text-primary); }
.widget-picker-info { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.widget-picker-info > * + * { margin-top: 3px; }
.widget-picker-name { font-size: 16px; line-height: 24px; font-weight: 600; overflow-wrap: break-word; }
.widget-picker-desc, .widget-picker-size { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); white-space: normal; overflow-wrap: break-word; }
.widget-picker-add { flex-shrink: 0; margin-left: 12px; color: var(--text-primary); }
.widget-picker-wide { display: flex; align-items: center; justify-content: center; flex-shrink: 0; min-width: 64px; min-height: 44px; padding: 8px 10px; margin-left: 8px; border: 0; border-radius: var(--ci-radius-row); background: var(--ci-sidebar-bg); color: var(--text-primary); font: inherit; font-size: 13px; cursor: pointer; }
.widget-picker-wide > * + * { margin-left: 6px; }
.widget-picker-wide:active, .widget-picker-select:active, .widget-list-remove:active { transform: scale(0.97); }
.desktop-settings-overlay button:focus { outline: 2px solid var(--ios27-focus-ring-color, var(--ci-link-text)); outline-offset: -3px; }
@supports selector(:focus-visible) { .desktop-settings-overlay button:focus:not(:focus-visible) { outline: none; } }
/* 只移动层，不淡化含玻璃工具的祖先。 */
.settings-panel-enter-active, .settings-panel-leave-active { transition: transform var(--duration-normal) var(--ease-standard); }
.settings-panel-enter, .settings-panel-leave-to { transform: translateX(100%); }
.picker-slide-enter-active .widget-picker, .picker-slide-leave-active .widget-picker { transition: transform var(--duration-normal) var(--ease-standard); }
.picker-slide-enter .widget-picker, .picker-slide-leave-to .widget-picker { transform: translateY(20px); }
@media (hover: hover) and (pointer: fine) { .settings-action-btn:hover:not(:disabled), .widget-picker-select:hover, .widget-list-remove:hover { background: var(--ci-sidebar-selected); } }
@media (max-width: 760px) {
  .settings-content { grid-template-columns: minmax(0, 1fr); grid-row-gap: 24px; padding: 12px 16px 24px; }
  .settings-page-count { font-size: 12px; margin-left: 8px; }
  .widget-picker-header { padding: 12px; }
  .widget-picker-body { padding-right: 8px; padding-left: 8px; }
  .widget-picker-icon { margin-right: 8px; margin-left: 0; }
  .widget-picker-wide { min-width: 56px; padding-right: 8px; padding-left: 8px; }
}
@media (max-width: 420px) {
  .widget-picker-icon { display: none; }
  .widget-picker-wide .system-symbol { display: none; }
  .widget-picker-wide > * + * { margin-left: 0; }
}
@media (max-height: 420px) {
  .settings-content { padding-top: 8px; }
  .settings-section + .settings-section { margin-top: 20px; }
  .widget-picker-header { padding-top: 8px; padding-bottom: 8px; }
  .widget-picker-subtitle { display: none; }
}
[data-perf="low"] .desktop-settings-overlay, [data-no-motion="true"] .desktop-settings-overlay { --duration-fast: 0s; --duration-normal: 0s; }
[data-perf="low"] .settings-panel-enter-active, [data-perf="low"] .settings-panel-leave-active,
[data-no-motion="true"] .settings-panel-enter-active, [data-no-motion="true"] .settings-panel-leave-active,
[data-perf="low"] .widget-picker, [data-no-motion="true"] .widget-picker { transition: none !important; transform: none !important; }
@media (prefers-reduced-motion: reduce) {
  .desktop-settings-overlay { --duration-fast: 0s; --duration-normal: 0s; }
  .settings-panel-enter-active, .settings-panel-leave-active, .settings-panel-enter, .settings-panel-leave-to,
  .widget-picker { transition: none !important; transform: none !important; }
}

/* 标题属于正文，与悬浮完成按钮共享首行；整块设置视口仍从y=0开始。 */
.settings-content { padding-top: 4px; }
.desktop-settings-heading { grid-column: 1 / -1; min-height: 48px; display: flex; align-items: center; padding-right: 88px; margin: 0 0 12px; box-sizing: border-box; }
.desktop-settings-heading h1 { margin: 0; font-size: 22px; line-height: 28px; font-weight: 600; }
.desktop-settings-heading p { margin: 0 0 0 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
@media (max-width: 380px) { .desktop-settings-heading { flex-wrap: wrap; padding-right: 76px; } .desktop-settings-heading p { margin-left: 0; width: 100%; } }
</style>
