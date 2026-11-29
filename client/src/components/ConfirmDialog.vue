<template>
  <transition name="modal-fade">
    <div v-if="visible" class="confirm-overlay" @click.self="cancel">
      <div ref="dialog" class="confirm-box" :class="{ 'confirm-long': (message || '').length > 120 || !!html }" role="dialog" aria-modal="true" :aria-label="title" tabindex="-1">
        <div v-if="icon" class="confirm-icon" :style="{ color: iconColor }">
          <i :class="icon"></i>
        </div>
        <h3 class="confirm-title">{{ title }}</h3>
        <p v-if="message && !html" class="confirm-message">{{ message }}</p>
        <!-- html 由调用方负责转义（如市场安装页的能力披露清单）。
            这里仅承载已净化的片段，非用户输入直出。 -->
        <div v-else-if="html" class="confirm-html" v-html="html"></div>
        <div class="confirm-actions">
          <button class="btn-secondary" @click="cancel">{{ cancelText }}</button>
          <button class="btn-confirm" :class="confirmClass" @click="confirm">{{ confirmText }}</button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script>
import { focusDialog } from '@/utils/dialog-focus';
export default {
  name: 'ConfirmDialog',
  props: {
    visible: { type: Boolean, default: false },
    title: { type: String, default: '确认' },
    message: { type: String, default: '' },
    // 富文本内容（HTML 字符串）。设置后优先于 message 渲染。
    // 调用方必须自行转义所有动态内容（模板中已用 escapeHtml 处理）。
    html: { type: String, default: '' },
    icon: { type: String, default: 'fa-solid fa-triangle-exclamation' },
    iconColor: { type: String, default: '#FF9500' },
    confirmText: { type: String, default: '确认' },
    cancelText: { type: String, default: '取消' },
    confirmClass: { type: String, default: 'btn-danger' }
  },
  watch: {
    visible: function(value) {
      if (this._releaseFocus) { this._releaseFocus(); this._releaseFocus = null; }
      if (value) this.bindFocus();
    }
  },
  mounted: function() { if (this.visible) this.bindFocus(); },
  beforeDestroy: function() { if (this._releaseFocus) this._releaseFocus(); },
  methods: {
    bindFocus: function() {
      var self = this;
      self.$nextTick(function() {
        if (self.visible && !self._isDestroyed) self._releaseFocus = focusDialog(self.$refs.dialog, self.cancel);
      });
    },
    confirm: function() { this.$emit('confirm'); },
    cancel: function() { this.$emit('cancel'); }
  }
};
</script>

<style scoped>
.confirm-overlay {
  position: fixed; top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.34);
  display: flex; align-items: center; justify-content: center; z-index: var(--z-modal, 10001);
}
.confirm-box {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  outline: none;
  width: 320px;
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 32px);
  background: var(--ci-glass-fill);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border-radius: var(--ci-radius-panel);
  padding: 20px; text-align: center;
  box-shadow: var(--shadow-xl), 0 0 0 0.5px var(--glass-border);
  overflow: hidden;
}
.confirm-icon { font-size: 36px; margin-bottom: 14px; }
.confirm-title { font-size: 20px; font-weight: var(--font-weight-semibold); color: var(--text-primary); margin: 0 0 8px; }
.confirm-message { font-size: 15px; color: var(--ci-secondary-text); margin: 0 0 20px; line-height: 24px; overflow-wrap: break-word; }
.confirm-actions { display: flex; margin: 16px 0 0; }
.confirm-icon, .confirm-title, .confirm-actions { flex-shrink: 0; }
.confirm-message, .confirm-html { min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain; }
.confirm-html { font-size: 15px; line-height: 24px; color: var(--ci-secondary-text); text-align: left; overflow-wrap: break-word; }
.confirm-long .confirm-message { text-align: left; }
.confirm-actions > button { flex: 1; min-width: 0; min-height: 48px; border-radius: var(--radius-pill); border: 0; font-size: 15px; }
.confirm-actions > button + button { margin-left: 8px; }
.btn-secondary {
  display: flex; align-items: center; justify-content: center;
  padding: 0 20px; border-radius: 0; border: none;
  border-top: 0.5px solid var(--separator-color);
  background: var(--ci-sidebar-selected); color: var(--text-primary); font-size: var(--font-size-callout);
  cursor: pointer; transition: background var(--transition-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-emphasized);
  min-height: 44px; font-weight: var(--font-weight-regular);
}
.btn-secondary:hover { background: var(--ci-sidebar-selected); }
.btn-secondary:active { transform: scale(0.97); opacity: 0.7; }
.btn-confirm {
  display: flex; align-items: center; justify-content: center;
  padding: 0 20px; border-radius: 0; border: none;
  border-top: 0.5px solid var(--separator-color);
  font-size: var(--font-size-callout); font-weight: var(--font-weight-semibold); cursor: pointer;
  transition: background var(--transition-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-emphasized);
  min-height: 44px;
}
.btn-confirm:active { transform: scale(0.97); opacity: 0.7; }
.btn-danger { background: var(--ci-destructive-fill); color: #fff; }
.btn-danger:hover { background: var(--ci-destructive-pressed); }
.btn-primary-confirm { background: var(--ci-action-fill); color: #fff; }
.btn-primary-confirm:hover { background: var(--ci-action-fill); }
/* 遮罩只改变自身底色；面板保持玻璃采样，不淡化/缩放整屏祖先。 */
.modal-fade-enter-active, .modal-fade-leave-active { transition: background-color var(--duration-normal) var(--ease-standard); }
.modal-fade-enter-active .confirm-box { transition: transform var(--duration-normal) var(--ease-emphasized); }
.modal-fade-leave-active .confirm-box { transition: transform var(--duration-fast) var(--ease-accelerate); }
.modal-fade-enter, .modal-fade-leave-to { opacity: 1; transform: none; background-color: rgba(0, 0, 0, 0); }
.modal-fade-enter .confirm-box { transform: translateY(8px) scale(0.97); }
.modal-fade-leave-to .confirm-box { transform: translateY(4px) scale(0.98); }
[data-no-motion='true'] .confirm-box, [data-perf='low'] .confirm-box { transform: none; transition: none; }
@media (prefers-reduced-motion: reduce) { .confirm-box, .modal-fade-enter .confirm-box, .modal-fade-leave-to .confirm-box { transform: none; transition: none; } }
</style>
