<template>
  <transition name="modal-fade">
    <div v-if="visible" class="modal-overlay" @click.self="handleOverlayClick">
      <div ref="dialog" class="modal-container" :class="modalClass" role="dialog" aria-modal="true" :aria-label="title || '提示'" tabindex="-1">
        <div v-if="title" class="modal-header">
          <h3 class="modal-title">{{ title }}</h3>
        </div>
        <div class="modal-body">
          <p v-if="message && !html" class="modal-message">{{ message }}</p>
          <!-- html 为已净化的 HTML 片段（调用方负责转义动态内容） -->
          <div v-else-if="html" class="modal-html" v-html="html"></div>
          <div v-if="type === 'prompt'" class="modal-input-wrapper">
            <input
              ref="promptInput"
              v-model="inputValue"
              class="modal-input"
              :aria-label="placeholder || title || '请输入'"
              :placeholder="placeholder"
              @keydown.enter="handleConfirm"
            />
          </div>
        </div>
        <div class="modal-footer">
          <button
            v-if="type !== 'alert'"
            class="modal-btn modal-btn-cancel"
            @click="handleCancel"
          >
            {{ cancelText }}
          </button>
          <button
            class="modal-btn modal-btn-confirm"
            :class="'modal-btn-' + type"
            @click="handleConfirm"
          >
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<script>
export default {
  name: 'ModalDialog',
  data: function() {
    return {
      visible: false,
      type: 'alert',
      title: '',
      message: '',
      // 富文本内容（HTML 字符串）。设置后优先于 message 渲染。
      // 调用方必须自行转义所有动态内容。
      html: '',
      // 宽版布局：用于阅读型长内容（如完整公告）。默认关闭，不影响既有短提示。
      wide: false,
      inputValue: '',
      placeholder: '',
      confirmText: '确定',
      cancelText: '取消',
      closeOnOverlay: false,
      _resolve: null,
      _reject: null
    };
  },
  computed: {
    modalClass: function() {
      return 'modal-type-' + this.type + (this.wide ? ' modal-wide' : '');
    }
  },
  watch: {
    visible: function(val) {
      var self = this;
      if (val) {
        self._returnFocus = document.activeElement;
        self.$nextTick(function() {
          if (!self.visible) return;
          var target = self.type === 'prompt' ? self.$refs.promptInput : self.$refs.dialog;
          if (target) target.focus({ preventScroll: true });
          document.addEventListener('keydown', self.onDialogKeydown, true);
        });
      } else {
        document.removeEventListener('keydown', self.onDialogKeydown, true);
        if (self._returnFocus && document.documentElement.contains(self._returnFocus)) self._returnFocus.focus({ preventScroll: true });
        self._returnFocus = null;
      }
    }
  },
  beforeDestroy: function() {
    document.removeEventListener('keydown', this.onDialogKeydown, true);
  },
  methods: {
    onDialogKeydown: function(event) {
      var dialog = this.$refs.dialog;
      if (!this.visible || !dialog) return;
      var dialogs = document.querySelectorAll('.modal-container[role="dialog"]');
      if (dialogs.length && dialogs[dialogs.length - 1] !== dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (this.type === 'alert') this.handleConfirm();
        else this.handleCancel();
      } else if (event.key === 'Tab') {
        var controls = Array.prototype.filter.call(dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href], [tabindex="0"]'), function(el) { return el.offsetParent !== null; });
        var first = controls[0];
        var last = controls[controls.length - 1];
        if (!first) { event.preventDefault(); dialog.focus({ preventScroll: true }); return; }
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last.focus({ preventScroll: true }); }
        else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) { event.preventDefault(); first.focus({ preventScroll: true }); }
      }
    },
    alert: function(options) {
      var self = this;
      var opts = typeof options === 'string' ? { message: options } : (options || {});
      self.type = 'alert';
      self.title = opts.title || '提示';
      self.message = opts.message || '';
      self.html = opts.html || '';
      self.wide = opts.wide === true;
      self.confirmText = opts.confirmText || '确定';
      self.closeOnOverlay = opts.closeOnOverlay !== false;
      self.visible = true;
      return new Promise(function(resolve) {
        self._resolve = resolve;
        self._reject = null;
      });
    },
    confirm: function(options) {
      var self = this;
      var opts = typeof options === 'string' ? { message: options } : (options || {});
      self.type = 'confirm';
      self.title = opts.title || '确认';
      self.message = opts.message || '';
      self.html = opts.html || '';
      self.wide = opts.wide === true;
      self.confirmText = opts.confirmText || '确定';
      self.cancelText = opts.cancelText || '取消';
      self.closeOnOverlay = false;
      self.visible = true;
      return new Promise(function(resolve, reject) {
        self._resolve = resolve;
        self._reject = reject;
      });
    },
    prompt: function(options) {
      var self = this;
      var opts = typeof options === 'string' ? { message: options } : (options || {});
      self.type = 'prompt';
      self.title = opts.title || '输入';
      self.message = opts.message || '';
      self.html = opts.html || '';
      self.wide = opts.wide === true;
      self.placeholder = opts.placeholder || '';
      self.inputValue = opts.defaultValue || '';
      self.confirmText = opts.confirmText || '确定';
      self.cancelText = opts.cancelText || '取消';
      self.closeOnOverlay = false;
      self.visible = true;
      return new Promise(function(resolve, reject) {
        self._resolve = resolve;
        self._reject = reject;
      });
    },
    handleConfirm: function() {
      var result;
      if (this.type === 'prompt') {
        result = this.inputValue;
      } else if (this.type === 'confirm') {
        result = true;
      } else {
        result = true;
      }
      this.visible = false;
      if (this._resolve) {
        this._resolve(result);
        this._resolve = null;
        this._reject = null;
      }
    },
    handleCancel: function() {
      this.visible = false;
      if (this.type === 'prompt') {
        if (this._reject) {
          this._reject(null);
        } else if (this._resolve) {
          this._resolve(null);
        }
      } else {
        if (this._resolve) {
          this._resolve(false);
        }
      }
      this._resolve = null;
      this._reject = null;
    },
    handleOverlayClick: function() {
      if (this.closeOnOverlay) {
        this.handleCancel();
      }
    }
  }
};
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.34);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: var(--z-modal, 10001);
}

.modal-container {
  outline: none;
  background: var(--ci-glass-fill);
  backdrop-filter: blur(18px) saturate(1.2);
  -webkit-backdrop-filter: blur(18px) saturate(1.2);
  border-radius: var(--radius-3xl);
  box-shadow: var(--shadow-xl), 0 0 0 0.5px var(--glass-border);
  min-width: 0;
  max-width: 440px;
  width: calc(100% - 32px);
  max-height: calc(100% - 32px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 宽版：阅读型内容（完整公告）需要更长行宽，窄屏仍受 width:90% 约束 */
.modal-wide {
  max-width: 680px;
}

.modal-fade-enter-active, .modal-fade-leave-active { transition: background-color var(--duration-normal) var(--ease-standard); }
.modal-fade-enter-active .modal-container { transition: transform var(--duration-normal) var(--ease-emphasized); }
.modal-fade-leave-active .modal-container { transition: transform var(--duration-fast) var(--ease-accelerate); }
.modal-fade-enter, .modal-fade-leave-to { opacity: 1; transform: none; background-color: rgba(0, 0, 0, 0); }
.modal-fade-enter .modal-container { transform: translateY(8px) scale(0.97); }
.modal-fade-leave-to .modal-container { transform: translateY(4px) scale(0.98); }
[data-no-motion='true'] .modal-container, [data-perf='low'] .modal-container { transform: none; transition: none; }
@media (prefers-reduced-motion: reduce) { .modal-container, .modal-fade-enter .modal-container, .modal-fade-leave-to .modal-container { transform: none; transition: none; } }
.modal-header, .modal-footer { flex-shrink: 0; }

.modal-header {
  padding: 20px 24px 0;
}

.modal-title {
  font-size: 20px;
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 0;
}

.modal-body {
  min-height: 0;
  padding: 16px 24px;
  /* 长内容（完整公告等）可滚动：短内容高度自适应不受影响，长内容不撑破容器 */
  max-height: calc(100vh - 220px);
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
}

.modal-message {
  font-size: 15px;
  color: var(--text-secondary);
  line-height: var(--line-height-relaxed);
  margin: 0;
  word-break: break-word;
  /* 保留正文换行：公告正文与更新日志用 \n\n 分段，默认会被折叠成空格 */
  white-space: pre-wrap;
}

.modal-input-wrapper {
  margin-top: 12px;
}

.modal-input {
  min-height: 44px;
  width: 100%;
  padding: 10px 14px;
  border: 0.5px solid var(--border-color);
  border-radius: var(--radius-md);
  font-size: var(--font-size-base);
  color: var(--text-primary);
  background: var(--bg-color);
  transition: border-color var(--transition-fast), box-shadow var(--transition-fast);
  box-sizing: border-box;
}

.modal-input:focus {
  border-color: var(--primary-color);
  box-shadow: 0 0 0 3px var(--primary-light);
  outline: none;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 0 24px 20px;
}

.modal-btn {
  min-height: 48px;
  flex: 1;
  padding: 10px 18px;
  border-radius: var(--radius-pill);
  font-size: 16px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  border: none;
  transition: background var(--transition-fast), transform var(--transition-fast);
  min-width: 72px;
  text-align: center;
}

.modal-btn:active {
  transform: scale(0.94);
  opacity: 0.7;
}

.modal-btn-cancel {
  background: var(--ci-sidebar-selected);
  color: var(--text-primary);
}

.modal-btn-cancel:hover {
  background: rgba(var(--primary-rgb), 0.18);
}

[data-theme="dark"] .modal-btn-cancel:hover {
  background: rgba(255, 255, 255, 0.08);
}

.modal-btn-confirm {
  color: #fff;
}

.modal-btn-alert {
  background: var(--ci-action-fill);
}

.modal-btn-alert:hover {
  background: var(--ci-action-fill);
}

.modal-btn-confirm.modal-btn-confirm {
  background: var(--ci-action-fill);
}

.modal-btn-confirm.modal-btn-confirm:hover {
  background: var(--ci-action-fill);
}

.modal-btn-danger {
  background: var(--danger-color);
}

.modal-btn-danger:hover {
  background: var(--danger-pressed);
}

@media (min-width: 1024px) and (orientation: landscape) {
  .modal-container {
    min-width: 360px;
    max-width: 480px;
  }

  .modal-wide {
    max-width: 760px;
  }
}
</style>
