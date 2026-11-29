<template>
  <div class="emoji-picker" :class="{ 'emoji-picker--compact': compact }" v-if="visible" v-optical-glass="{ variant: 'regular' }" role="dialog" aria-modal="true" aria-label="选择表情" ref="picker" tabindex="-1">
    <div class="emoji-heading"><span>表情</span><button type="button" class="emoji-close" aria-label="关闭表情" @click="$emit('close')"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>
    <div class="emoji-tabs" role="tablist" aria-label="表情分类">
      <button
        v-for="cat in categories"
        :key="cat.key"
        class="emoji-tab"
        type="button"
        role="tab"
        :aria-label="cat.label"
        :aria-selected="activeCategory === cat.key ? 'true' : 'false'"
        :class="{ active: activeCategory === cat.key }"
        @click="activeCategory = cat.key"
      ><i :class="cat.icon" aria-hidden="true"></i></button>
    </div>
    <div class="emoji-category-label">{{ categoryLabel }}</div>
    <div class="emoji-grid" role="group" :aria-label="categoryLabel">
      <button
        v-for="emoji in currentEmojis"
        :key="emoji"
        class="emoji-btn"
        type="button"
        :aria-label="emoji"
        @click="selectEmoji(emoji)"
      >{{ emoji }}</button>
    </div>
  </div>
</template>

<script>
import { filterRenderable } from '@/utils/emoji-support';
import { bindControlledDialog, releaseControlledDialogs } from '@/utils/dialog-focus';

var emojiData = {
  smileys: ['😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😚', '😙', '🥲', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🫡', '🤐', '🤨', '😐', '😑', '😶', '🫥', '😏', '😒', '🙄', '😬', '🤥', '😌', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '🥸', '😎', '🤓', '🧐'],
  gestures: ['👋', '🤚', '🖐️', '✋', '🖖', '🫱', '🫲', '🫳', '🫴', '👌', '🤌', '🤏', '✌️', '🤞', '🫰', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '🫵', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '🫶', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦿', '🦵', '🦶', '👂', '🦻', '👃', '🧠', '🫀', '🫁', '🦷', '🦴', '👀', '👁️', '👅', '👄'],
  hearts: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❤️‍🔥', '❤️‍🩹', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '♥️', '🫶', '😍', '🥰', '😘', '💋', '💏', '💑'],
  objects: ['🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '🥈', '🥉', '⚽', '🏀', '🏈', '⚾', '🥎', '🎾', '🏐', '🏉', '🎱', '🪀', '🏓', '🏸', '🏒', '🏑', '🥍', '🏏', '🪃', '🥅', '⛳', '🪁', '🏹', '🎣', '🤿', '🥊', '🥋', '🎽', '🛹', '🛼', '🛷', '⛸️', '🥌', '🎿', '⛷️', '🏂', '🪂', '🔥', '⭐', '🌟', '✨', '💫', '🌈', '☀️', '🌙', '⛅', '❄️', '💧', '🎵', '🎶', '🎸', '🎹', '🎺', '🎻', '🥁', '📱', '💻', '⌨️', '🖥️', '📷', '📹', '🎥', '📚', '📖', '✏️', '📝', '📌', '📎', '🔑', '🔒', '💡', '🔋', '🔌', '💰', '💵', '💳', '💎', '🔔']
};

var moreEmojis = ['😂', '🌚', '🌝', '😊', '😱', '😏', '😃', '😄', '😭', '😍', '😘', '❤', '💔', '💝', '👍', '👩', '🔫', '💣', '🙈', '🙊', '🙉', '😚', '😜', '😝', '😔', '😒', '😌', '😉', '😁', '😳', '😥', '😢', '😪', '😞', '😀', '😅', '😇', '😫', '☺', '😷', '😠', '😡', '😨', '😰', '😣', '😖', '😓', '😲', '😆', '😩', '😛', '😋', '😵', '😤', '😎', '😬', '😕', '😐', '😑', '😟'];

export default {
  name: 'EmojiPicker',
  props: {
    visible: {
      type: Boolean,
      default: false
    },
    // 通过函数读取当前输入胶囊，避免把DOM节点放进Vue响应式数据。
    anchor: { type: Function, default: null }
  },
  data: function() {
    return {
      compact: false,
      activeCategory: 'smileys',
      categories: [
        { key: 'smileys', label: '笑脸与表情', icon: 'fa-regular fa-face-smile' },
        { key: 'gestures', label: '手势与人物', icon: 'fa-regular fa-hand' },
        { key: 'hearts', label: '心形与情感', icon: 'fa-regular fa-heart' },
        { key: 'objects', label: '物品与活动', icon: 'fa-solid fa-gift' },
        { key: 'more', label: '更多表情', icon: 'fa-regular fa-star' }
      ]
    };
  },
  computed: {
    categoryLabel: function() {
      var active = this.activeCategory;
      var category = this.categories.filter(function(item) { return item.key === active; })[0];
      return category ? category.label : '表情';
    },
    currentEmojis: function() {
      if (this.activeCategory === 'more') {
        return filterRenderable(moreEmojis);
      }
      return filterRenderable(emojiData[this.activeCategory] || []);
    }
  },
  watch: {
    visible: function(active) {
      if (active) this.startPositionTracking();
      else this.stopPositionTracking();
      this.syncDialogFocus();
    },
    anchor: function() { if (this.visible) this.startPositionTracking(); }
  },
  mounted: function() {
    if (this.visible) this.startPositionTracking();
    this.syncDialogFocus();
  },
  beforeDestroy: function() {
    this.stopPositionTracking();
    releaseControlledDialogs(this);
  },
  methods: {
    startPositionTracking: function() {
      this.stopPositionTracking();
      if (!this.visible || typeof window === 'undefined') return;
      var self = this;
      var win = window;
      var run = {};
      this._positionRun = run;
      this._positionWindow = win;
      this._positionHandler = function(event) {
        var picker = self.$refs.picker;
        // 网格内部滚动不会移动输入锚点，无需逐次重测。
        if (event && event.target && event.target.nodeType && picker && picker.contains(event.target)) return;
        self.schedulePosition();
      };
      win.addEventListener('resize', this._positionHandler);
      win.addEventListener('scroll', this._positionHandler, true);
      if (win.visualViewport) {
        win.visualViewport.addEventListener('resize', this._positionHandler);
        win.visualViewport.addEventListener('scroll', this._positionHandler);
      }
      this.$nextTick(function() {
        if (!self.visible || self._isDestroyed || self._positionRun !== run) return;
        var picker = self.$refs.picker;
        var anchor = self.positionAnchor();
        if (win.ResizeObserver && picker) {
          self._positionObserver = new win.ResizeObserver(function() { self.schedulePosition(); });
          if (anchor) self._positionObserver.observe(anchor);
          self._positionObserver.observe(picker);
        }
        // 先定位置，再由既有焦点模块进入弹层，避免聚焦时滚动到屏幕外。
        self.updatePosition();
      });
    },
    stopPositionTracking: function() {
      var win = this._positionWindow;
      if (win && this._positionHandler) {
        win.removeEventListener('resize', this._positionHandler);
        win.removeEventListener('scroll', this._positionHandler, true);
        if (win.visualViewport) {
          win.visualViewport.removeEventListener('resize', this._positionHandler);
          win.visualViewport.removeEventListener('scroll', this._positionHandler);
        }
      }
      if (win && this._positionFrame != null && win.cancelAnimationFrame) win.cancelAnimationFrame(this._positionFrame);
      if (this._positionObserver) this._positionObserver.disconnect();
      this._positionWindow = null;
      this._positionRun = null;
      this._positionHandler = null;
      this._positionObserver = null;
      this._positionFrame = null;
    },
    schedulePosition: function() {
      var win = this._positionWindow;
      if (!this.visible || !win || this._positionFrame != null) return;
      var self = this;
      if (!win.requestAnimationFrame) { this.updatePosition(); return; }
      this._positionFrame = win.requestAnimationFrame(function() {
        self._positionFrame = null;
        self.updatePosition();
      });
    },
    positionAnchor: function() {
      return this.anchor ? this.anchor() : this.$el && this.$el.parentNode;
    },
    updatePosition: function() {
      var picker = this.$refs.picker;
      var win = this._positionWindow;
      if (!this.visible || !picker || !win || this._isDestroyed) return;
      var viewport = win.visualViewport;
      var width = viewport && viewport.width || win.innerWidth;
      var height = viewport && viewport.height || win.innerHeight;
      if (!(width > 0 && height > 0)) return;
      var leftEdge = (viewport && viewport.offsetLeft || 0) + 8;
      var topEdge = (viewport && viewport.offsetTop || 0) + 8;
      var rightEdge = leftEdge + width - 16;
      var bottomEdge = topEdge + height - 16;
      var anchor = this.positionAnchor();
      var anchorRect = anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { top: bottomEdge, bottom: bottomEdge, right: rightEdge };
      var panelWidth = Math.max(0, Math.min(352, width - 16));
      var maxHeight = Math.max(0, Math.min(384, height - 16));
      var above = anchorRect.top - 12 - topEdge;
      var below = bottomEdge - anchorRect.bottom - 12;
      var minimum = Math.min(200, maxHeight);
      var placement = 'viewport';
      if (above >= minimum) { maxHeight = Math.min(maxHeight, above); placement = 'above'; }
      else if (below >= minimum) { maxHeight = Math.min(maxHeight, below); placement = 'below'; }
      // 极短可视区把分类名视觉隐藏，保留关闭、分类和至少一行表情的空间。
      this.compact = maxHeight < 240;
      picker.classList.toggle('emoji-picker--compact', this.compact);
      picker.style.width = panelWidth + 'px';
      picker.style.maxWidth = panelWidth + 'px';
      picker.style.maxHeight = maxHeight + 'px';
      var panelHeight = Math.min(picker.getBoundingClientRect().height, maxHeight);
      var top = placement === 'below' ? anchorRect.bottom + 12 : anchorRect.top - 12 - panelHeight;
      picker.style.top = Math.max(topEdge, Math.min(top, bottomEdge - panelHeight)) + 'px';
      picker.style.left = Math.max(leftEdge, Math.min(anchorRect.right - 44 - panelWidth, rightEdge - panelWidth)) + 'px';
      picker.style.right = 'auto';
      picker.style.bottom = 'auto';
    },
    syncDialogFocus: function() {
      bindControlledDialog(this, 'emojiPicker', this.visible, 'picker', function() { this.$emit('close'); });
    },
    selectEmoji: function(emoji) {
      this.$emit('select', emoji);
    }
  }
};
</script>

<style scoped>
.emoji-picker {
  position: fixed;
  top: 8px;
  right: 44px;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 352px;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 16px);
  min-height: 0;
  overflow: hidden;
  border-radius: var(--ci-radius-panel, 30px);
  padding: 8px 12px 12px;
  z-index: 41;
  color: var(--text-primary);
}
.emoji-heading { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding-left: 8px; font-size: 17px; font-weight: 600; }
.emoji-close { display: flex; align-items: center; justify-content: center; width: 44px; min-height: 44px; border-radius: 50%; color: var(--text-secondary); background: transparent; }
.emoji-tabs { display: flex; flex-shrink: 0; min-width: 0; padding: 4px 0 8px; overflow-x: auto; border-bottom: .5px solid var(--separator-color); }
.emoji-tab { flex: 1; min-width: 44px; min-height: 44px; padding: 0; color: var(--text-secondary); font-size: 20px; border-radius: var(--radius-lg); background: transparent; transition: background var(--duration-fast) var(--ease-standard); }
.emoji-tab.active { background: var(--ci-control-fill, rgba(120, 120, 128, .12)); color: var(--text-primary); }
.emoji-category-label { flex-shrink: 0; padding: 12px 8px 4px; color: var(--text-secondary); font-size: 12px; line-height: 18px; font-weight: 600; }
.emoji-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(44px, 1fr)); grid-auto-rows: 44px; flex: 1 1 auto; min-height: 0; max-height: 220px; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; }
.emoji-btn { display: flex; align-items: center; justify-content: center; min-width: 44px; min-height: 44px; padding: 0; border-radius: var(--radius-md); font-size: 26px; line-height: 1; background: transparent; transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard); }
.emoji-btn:hover, .emoji-tab:hover, .emoji-close:hover { background: var(--ci-control-fill, rgba(120, 120, 128, .12)); }
.emoji-btn:active { transform: scale(.9); }
.emoji-picker:focus { outline: none; }
.emoji-btn:focus, .emoji-tab:focus, .emoji-close:focus { outline: 2px solid var(--text-secondary); outline-offset: -3px; }
.emoji-picker--compact { padding-top: 8px; padding-bottom: 8px; }
.emoji-picker--compact .emoji-tabs { padding-top: 0; padding-bottom: 0; }
.emoji-picker--compact .emoji-category-label { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); }
@media (prefers-reduced-motion: reduce) { .emoji-btn { transition: none; transform: none; } }
</style>
