<template>
  <div class="island-body">
    <div class="panel-head">
      <span class="panel-title">分享视频</span>
      <button type="button" class="panel-close" @click.stop="$emit('cancel')" aria-label="取消分享">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>
    <div class="share-target-info">
      <i class="fa-solid fa-video share-target-icon" aria-hidden="true"></i>
      <div class="share-target-text">
        <div class="share-target-title" :title="title">{{ title }}</div>
        <div class="share-target-url" :title="url">{{ displayUrl }}</div>
      </div>
    </div>
    <div class="action-grid">
      <button type="button" class="action-btn" @click.stop="$emit('share-to-chat')">
        <span class="action-icon"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i></span>
        <span class="action-label">分享到聊天</span>
        <i class="fa-solid fa-chevron-right action-chevron" aria-hidden="true"></i>
      </button>
      <button type="button" class="action-btn" @click.stop="$emit('share-to-community')">
        <span class="action-icon"><i class="fa-solid fa-users" aria-hidden="true"></i></span>
        <span class="action-label">分享到社区</span>
        <i class="fa-solid fa-chevron-right action-chevron" aria-hidden="true"></i>
      </button>
    </div>
  </div>
</template>

<script>
export default {
  name: 'IslandShareCapsulePanel',
  props: {
    url: { type: String, default: '' },
    title: { type: String, default: '' }
  },
  computed: {
    displayUrl: function() {
      var u = this.url || '';
      // 显示时去掉协议前缀以节省空间，实际分享地址不变。
      return u.replace(/^https?:\/\//i, '');
    }
  }
};
</script>

<style scoped>
.panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; padding-left: 12px; }
.panel-title { font-size: 13px; font-weight: 600; line-height: 20px; color: var(--island-black-secondary, #b8b8bf); }
.panel-close {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: none;
  border-radius: var(--island-black-pill, 9999px);
  background: transparent;
  color: var(--island-black-secondary, #b8b8bf);
  font-size: 16px;
  cursor: pointer;
}
.share-target-info { display: flex; align-items: center; padding: 4px 12px 12px; }
.share-target-icon { flex-shrink: 0; width: 24px; margin-right: 12px; font-size: 18px; color: var(--island-black-secondary, #b8b8bf); }
.share-target-text { flex: 1; min-width: 0; }
.share-target-title { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--island-black-text, #f5f5f7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.share-target-url { margin-top: 3px; font-size: 12px; line-height: 18px; color: var(--island-black-secondary, #b8b8bf); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.action-grid { overflow: hidden; border-radius: var(--island-black-inner-radius, 16px); background: var(--island-black-control, #121214); }
.action-btn {
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 44px;
  min-height: 48px;
  padding: 0 12px;
  border: none;
  background: transparent;
  color: var(--island-black-text, #f5f5f7);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
}
.action-btn + .action-btn { border-top: 1px solid var(--island-black-line, #303034); }
.action-icon { display: flex; align-items: center; justify-content: center; width: 24px; margin-right: 12px; flex-shrink: 0; font-size: 17px; }
.action-label { flex: 1; min-width: 0; font-size: 14px; line-height: 20px; }
.action-chevron { margin-left: 12px; font-size: 11px; color: var(--island-black-muted, #98989f); }
.action-btn:hover,
.panel-close:hover { background: var(--island-black-hover, #202023); }
.action-btn:active,
.panel-close:active { background: var(--island-black-pressed, #2a2a2e); }
.action-btn:focus,
.panel-close:focus { outline: 2px solid var(--island-black-text, #f5f5f7); outline-offset: -3px; }
</style>
