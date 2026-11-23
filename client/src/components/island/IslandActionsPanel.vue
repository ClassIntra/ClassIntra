<template>
  <div class="island-body">
    <div class="panel-head">
      <span class="panel-title">快捷操作</span>
      <button type="button" class="panel-close" aria-label="收起快捷操作" @click.stop="$emit('cancel')">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>
    <div class="action-grid">
      <button type="button" class="action-btn" @click.stop="$emit('navigate', '/announcements')">
        <span class="action-icon"><svg class="action-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 9h4l10-5v16L8 15H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1ZM8 9v6M7 15l1.5 5h3L10 16M21 9v6" /></svg></span>
        <span class="action-label">公告页</span>
      </button>
      <button type="button" class="action-btn" @click.stop="$emit('open-browser')">
        <span class="action-icon"><svg class="action-symbol" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" /><path d="M12 3c5 5 5 13 0 18-5-5-5-13 0-18ZM3 12h18" /></svg></span>
        <span class="action-label">浏览器</span>
      </button>
    </div>
  </div>
</template>

<script>
export default {
  name: 'IslandActionsPanel'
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
/* 黑色岛体内保留呼吸空间；两项原生操作并排，不套灰色设置列表。 */
.action-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-column-gap: 12px; padding: 0 8px 12px; background: transparent; }
.action-btn { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 116px; min-width: 44px; width: 100%; padding: 12px 8px; border: none; border-radius: var(--island-black-inner-radius, 20px); background: transparent; color: var(--island-black-text, #f5f5f7); font: inherit; cursor: pointer; transition: background var(--duration-fast) var(--ease-standard), transform var(--duration-fast) var(--ease-standard); }
.action-icon { display: flex; align-items: center; justify-content: center; width: 60px; height: 60px; margin-bottom: 12px; border-radius: 50%; background: var(--island-black-control, #121214); font-size: 26px; }
.action-symbol { display: block; width: 28px; height: 28px; flex-shrink: 0; }
.action-label { min-width: 0; font-size: 14px; font-weight: 500; line-height: 20px; }
.action-btn:hover,
.panel-close:hover { background: var(--island-black-hover, #202023); }
.action-btn:active,
.panel-close:active { background: var(--island-black-pressed, #2a2a2e); }
.action-btn:focus,
.panel-close:focus { outline: 2px solid var(--island-black-text, #f5f5f7); outline-offset: -3px; }
@supports selector(:focus-visible) { .action-btn:focus:not(:focus-visible), .panel-close:focus:not(:focus-visible) { outline: none; } }
</style>
