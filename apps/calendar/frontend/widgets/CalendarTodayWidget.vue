<template>
  <div class="calendar-today-widget">
    <!-- 加载 -->
    <div v-if="loading" class="ct-state">
      <div class="ct-spinner"></div>
    </div>
    <!-- 错误 -->
    <div v-else-if="error" class="ct-state">
      <i class="fa-solid fa-calendar-xmark"></i>
      <span>日程加载失败</span>
    </div>
    <!-- 内容 -->
    <div v-else class="ct-content">
      <div class="ct-header">
        <i class="fa-solid fa-calendar-day ct-header-icon"></i>
        <span class="ct-date">{{ dateText }}</span>
        <span class="ct-count">{{ events.length }} 项</span>
      </div>
      <div v-if="events.length === 0" class="ct-empty">
        <i class="fa-solid fa-mug-hot"></i>
        <span>今天没有日程</span>
      </div>
      <div v-else class="ct-list">
        <div v-for="ev in events" :key="ev.id" class="ct-item">
          <span class="ct-item-time">{{ ev.timeText }}</span>
          <span class="ct-item-title">{{ ev.title }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
// 今日日程小组件：走后端专用端点（重复事件已在服务端按实例展开）
import api from '@/utils/api';

export default {
  name: 'CalendarTodayWidget',
  props: {
    config: {
      type: Object,
      default: function() { return {}; }
    },
    refreshKey: {
      type: Number,
      default: 0
    }
  },
  data: function() {
    return {
      loading: true,
      error: false,
      events: []
    };
  },
  computed: {
    dateText: function() {
      var d = new Date();
      return (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + '日一二三四五六'.charAt(d.getDay());
    }
  },
  mounted: function() {
    this.loadData();
  },
  activated: function() {
    this.loadData();
  },
  methods: {
    loadData: function() {
      var self = this;
      self.loading = true;
      self.error = false;
      api.get('/calendar/events/today').then(function(res) {
        var list = (res.data && res.data.code === 200 && Array.isArray(res.data.data)) ? res.data.data : [];
        // 全天排最前，其余按开始时间升序
        list.sort(function(a, b) {
          var at = a.start_time || '00:00';
          var bt = b.start_time || '00:00';
          var aAllDay = !a.start_time;
          var bAllDay = !b.start_time;
          if (aAllDay !== bAllDay) return aAllDay ? -1 : 1;
          return at < bt ? -1 : (at > bt ? 1 : 0);
        });
        self.events = list.map(function(ev) {
          return {
            id: ev.id,
            title: ev.title || '未命名日程',
            timeText: ev.start_time ? String(ev.start_time).slice(0, 5) : '全天'
          };
        });
        self.loading = false;
      }).catch(function() {
        self.error = true;
        self.loading = false;
      });
    }
  }
};
</script>

<style scoped>
.calendar-today-widget, .calendar-today-widget * { box-sizing: border-box; }
.calendar-today-widget { height: 100%; min-width: 0; overflow: hidden; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); color: var(--text-primary); box-shadow: 0 3px 12px rgba(25, 35, 50, .04); letter-spacing: 0; }
.ct-state { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ct-state i { margin-bottom: 8px; font-size: 24px; color: var(--ci-link-text); }
.ct-spinner { width: 24px; height: 24px; border: 2px solid var(--ci-divider); border-top-color: var(--ci-link-text); border-radius: 50%; animation: ct-spin .9s linear infinite; }
@keyframes ct-spin { to { transform: rotate(360deg); } }
.ct-content { height: 100%; display: flex; flex-direction: column; overflow: hidden; padding: 12px 14px; }
.ct-header { display: flex; align-items: center; flex-shrink: 0; min-width: 0; padding-bottom: 8px; border-bottom: 1px solid var(--ci-divider); }
.ct-header-icon { margin-right: 8px; font-size: 15px; color: var(--ci-link-text); }
.ct-date { flex: 1; min-width: 0; font-size: 15px; line-height: 24px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ct-count { flex-shrink: 0; margin-left: 8px; padding: 2px 8px; border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.ct-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ct-empty i { margin-bottom: 6px; color: var(--ci-link-text); font-size: 20px; }
.ct-list { flex: 1; min-height: 0; overflow-y: auto; padding-top: 4px; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; }
.ct-item { display: flex; align-items: center; min-width: 0; padding: 6px 0; }
.ct-item + .ct-item { border-top: 1px solid var(--ci-divider); }
.ct-item-time { flex-shrink: 0; width: 44px; margin-right: 8px; color: var(--ci-link-text); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.ct-item-title { flex: 1; min-width: 0; font-size: 15px; line-height: 24px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (prefers-reduced-motion: reduce) { .ct-spinner { animation: none; } }
</style>
