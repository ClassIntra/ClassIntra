<template>
  <div class="island-body" :class="{ 'notif-broadcast': isBroadcast }">
    <div class="notif-row">
      <div class="notif-icon" :class="iconClasses">
        <i :class="notification.icon || 'fa-solid fa-comment'" aria-hidden="true"></i>
      </div>
      <div class="notif-body">
        <div class="notif-title">
          <span v-if="priority === 'urgent'" class="ptag ptag-urgent">紧急</span>
          <span v-if="priority === 'low'" class="ptag ptag-low">低</span>
          {{ notification.title }}
        </div>
        <div class="notif-text">{{ notification.text }}</div>
      </div>
      <div class="notif-meta">
        <span v-if="timestamp" class="notif-time" :title="timestamp">{{ timestamp }}</span>
        <span v-if="queueCount > 0" class="notif-queue" :class="queueClass">{{ queueCount > 99 ? '99+' : '+' + queueCount }}</span>
      </div>
    </div>
    <div class="notif-progress" :class="progressClass" :style="progressStyle"></div>
  </div>
</template>

<script>
export default {
  name: 'IslandNotificationPanel',
  props: {
    notification: { type: Object, required: true },
    priority: { type: String, default: 'normal' },
    timestamp: { type: String, default: '' },
    queueCount: { type: Number, default: 0 },
    isBouncing: { type: Boolean, default: false },
    /**
     * 通知展示时长（ms）—— 由 SuperIsland 的 notificationDuration 统一推入
     * （collapseTimer 与进度条共用同一真相源，见 island-notifications.js）。
     * 进度条是 CSS animation：duration 走自定义属性注入，零 JS tick。
     */
    notifDuration: { type: Number, default: 3000 }
  },
  computed: {
    isBroadcast: function() {
      return this.notification.type === 'broadcast' || this.notification.category === 'broadcast';
    },
    iconClasses: function() {
      return {
        'notif-icon-urgent': this.priority === 'urgent',
        'notif-icon-pulse': this.isBouncing
      };
    },
    // 保留通知类型与优先级标记，呈现使用岛内中性色，紧急提示单独强调。
    progressClass: function() {
      if (this.priority === 'urgent') return 'notif-progress--urgent';
      if (this.priority === 'low') return 'notif-progress--low';
      if (this.notification && this.notification.type === 'group_event') return 'notif-progress--group';
      if (this.notification && this.notification.type === 'online') return 'notif-progress--online';
      return '';
    },
    queueClass: function() {
      if (this.notification && this.notification.type === 'group_event') return 'notif-queue--group';
      if (this.notification && this.notification.type === 'online') return 'notif-queue--online';
      return '';
    },
    progressStyle: function() {
      return { '--notif-duration': this.notifDuration + 'ms' };
    }
  }
};
</script>

<style scoped>
.notif-row { display: flex; align-items: center; min-height: 64px; }
.notif-icon { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; margin-right: 12px; flex-shrink: 0; border-radius: var(--radius-md); background: var(--island-black-control, #121214); color: var(--island-black-text, #f5f5f7); font-size: 17px; }
.notif-icon-pulse { animation: notif-icon-pop 0.3s var(--ease-spring); }
@keyframes notif-icon-pop {
  0% { transform: scale(0.94); }
  65% { transform: scale(1.04); }
  100% { transform: scale(1); }
}
.notif-icon-urgent { color: var(--island-black-urgent, #ffb4ab); }
.notif-body { flex: 1; min-width: 0; }
.notif-title { font-size: 14px; font-weight: 600; line-height: 20px; color: var(--island-black-text, #f5f5f7); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.notif-text { margin-top: 3px; font-size: 13px; line-height: 20px; color: var(--island-black-secondary, #b8b8bf); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.notif-meta { display: flex; flex-direction: column; align-items: flex-end; margin-left: 12px; flex-shrink: 0; }
/* 广播正文两侧留出相同宽度，图标和计时信息不能把文案推离岛体中心。 */
.notif-broadcast .notif-row { display: grid; grid-template-columns: 36px minmax(0, 1fr) 36px; grid-column-gap: 12px; }
.notif-broadcast .notif-icon { margin-right: 0; }
.notif-broadcast .notif-body { text-align: center; }
.notif-broadcast .notif-meta { width: 36px; min-width: 0; margin-left: 0; }
.notif-broadcast .notif-time { width: 100%; overflow: hidden; text-overflow: ellipsis; text-align: right; }
.notif-broadcast .notif-text { white-space: normal; overflow-wrap: break-word; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.notif-time { font-size: 11px; line-height: 18px; color: var(--island-black-secondary, #b8b8bf); white-space: nowrap; }
.notif-queue { margin-top: 4px; padding: 1px 6px; border-radius: var(--island-black-pill, 9999px); background: var(--island-black-hover, #202023); color: var(--island-black-text, #f5f5f7); font-size: 11px; line-height: 18px; font-weight: 600; white-space: nowrap; }
/* 计时与队列继续共用原始时长，仅去除普通通知的装饰性色彩。 */
.notif-progress { position: absolute; bottom: 0; left: 0; width: 100%; height: 2px; background: var(--island-black-secondary, #b8b8bf); transform-origin: left center; animation: notif-progress-shrink var(--notif-duration, 3000ms) linear forwards; }
.notif-progress--urgent { background: var(--island-black-urgent, #ffb4ab); }
.notif-progress--low { background: var(--island-black-muted, #98989f); }
@keyframes notif-progress-shrink {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}
.ptag { display: inline-block; margin-right: 4px; padding: 0 5px; border-radius: var(--radius-xs); font-size: 11px; font-weight: 600; line-height: 18px; vertical-align: middle; }
.ptag-urgent { background: var(--island-black-control, #121214); color: var(--island-black-urgent, #ffb4ab); }
.ptag-low { background: var(--island-black-control, #121214); color: var(--island-black-secondary, #b8b8bf); }
@media (prefers-reduced-motion: reduce) {
  .notif-icon-pulse { animation: none !important; }
  .notif-progress { animation: none !important; transform: scaleX(1) !important; }
}
</style>
