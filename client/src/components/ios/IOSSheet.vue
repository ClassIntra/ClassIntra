<template>
  <transition name="ios-sheet">
    <div v-if="visible" class="ios-sheet-overlay" @click.self="close">
      <div ref="dialog" class="ios-sheet" :class="['ios-sheet-' + detent, { 'is-dragging': grabbing }]" :style="dragOffset ? { transform: 'translateY(' + dragOffset + 'px)' } : null" role="dialog" aria-modal="true" :aria-label="label" tabindex="-1">
        <div class="ios-sheet-grabber" role="button" tabindex="0" aria-label="关闭面板" @keydown.enter="close" @keydown.space.prevent="close" @touchstart="onGrabStart" @touchmove.prevent="onGrabMove" @touchend="onGrabEnd" @touchcancel="onGrabCancel"></div>
        <div class="ios-sheet-content">
          <slot></slot>
        </div>
      </div>
    </div>
  </transition>
</template>

<script>
import { focusDialog } from '@/utils/dialog-focus';
export default {
  name: 'IOSSheet',
  props: {
    visible: { type: Boolean, default: false },
    detent: { type: String, default: 'large' },
    label: { type: String, default: '面板' }
  },
  data: function() { return { dragOffset: 0, grabbing: false }; },
  watch: {
    visible: function(value) {
      this.dragOffset = 0;
      this.grabbing = false;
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
        if (self.visible && !self._isDestroyed) self._releaseFocus = focusDialog(self.$refs.dialog, self.close);
      });
    },
    close: function() {
      this.$emit('close');
    },
    onGrabStart: function(event) {
      if (!event.touches || !event.touches.length) return;
      this._grabStart = event.touches[0].clientY;
      this.grabbing = true;
    },
    onGrabMove: function(event) {
      if (this.grabbing && event.touches && event.touches.length) this.dragOffset = Math.max(0, Math.min(240, event.touches[0].clientY - this._grabStart));
    },
    onGrabEnd: function() {
      var dismiss = this.dragOffset >= 72;
      this.onGrabCancel();
      if (dismiss) this.close();
    },
    onGrabCancel: function() { this.grabbing = false; this.dragOffset = 0; }
  }
};
</script>

<style scoped>
.ios-sheet-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.4);
  z-index: var(--z-overlay);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.ios-sheet {
  width: 100%;
  max-width: 620px;
  background: var(--card-bg);
  border-radius: var(--ci-radius-panel) var(--ci-radius-panel) 0 0;
  box-shadow: var(--shadow-xl);
  display: flex;
  flex-direction: column;
  max-height: calc(100% - 24px);
  transition: transform var(--duration-normal) var(--ease-standard);
}

.ios-sheet-medium {
  height: 50vh;
}

.ios-sheet-large {
  height: 80vh;
}

.ios-sheet-grabber {
  width: 80px;
  min-height: 44px;
  position: relative;
  background: transparent;
  border-radius: var(--radius-pill);
  margin: 0 auto;
  cursor: pointer;
  flex-shrink: 0;
}
.ios-sheet-grabber::before { content: ''; position: absolute; top: 10px; left: 11px; width: 58px; height: 4px; border-radius: var(--radius-pill); background: var(--ci-secondary-text); opacity: .6; }
.ios-sheet.is-dragging { transition: none; }

.ios-sheet-content {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 var(--spacing-md) var(--spacing-lg);
}

.ios-sheet-enter-active {
  transition: opacity var(--duration-slow) var(--ease-standard);
}
.ios-sheet-enter-active .ios-sheet {
  transition: transform var(--duration-slow) var(--ease-decelerate);
}
.ios-sheet-leave-active {
  transition: opacity var(--duration-normal) var(--ease-standard);
}
.ios-sheet-leave-active .ios-sheet {
  transition: transform var(--duration-normal) var(--ease-accelerate);
}
.ios-sheet-enter,
.ios-sheet-leave-to {
  opacity: 0;
}
.ios-sheet-enter .ios-sheet,
.ios-sheet-leave-to .ios-sheet {
  transform: translateY(100%);
}
</style>
