<template>
  <div class="countdown-widget">
    <div v-if="loading" class="cw-loading">
      <div class="cw-spinner"></div>
    </div>
    <div v-else-if="error" class="cw-error">
      <i class="fa-solid fa-circle-exclamation"></i>
      <span>加载失败</span>
    </div>
    <div v-else-if="!nearest" class="cw-empty">
      <i class="fa-solid fa-hourglass-half"></i>
      <span class="cw-empty-text">暂无倒数日，加一个期待吧</span>
    </div>
    <div v-else class="cw-content" :style="{ '--cw-color': color }">
      <div class="cw-icon"><i v-if="isFaIcon" :class="icon"></i><template v-else>{{ icon }}</template></div>
      <div class="cw-info">
        <div class="cw-title">{{ nearest.event.title }}</div>
        <div class="cw-date">{{ dateLabel }}</div>
      </div>
      <div class="cw-days" :class="status">
        <template v-if="status === 'today'">
          <span class="cw-days-num">今天</span>
        </template>
        <template v-else>
          <span class="cw-days-num">{{ days }}</span>
          <span class="cw-days-unit">{{ status === 'future' ? '天后' : '天前' }}</span>
        </template>
      </div>
    </div>
  </div>
</template>

<script>
import api from '@/utils/api';

// 分类预设（与 Countdown.vue 保持一致）
var CATEGORIES = {
  anniversary: { color: '#FF3B30', icon: 'fa-solid fa-heart' },
  birthday: { color: '#FF9500', icon: 'fa-solid fa-cake-candles' },
  exam: { color: '#007AFF', icon: 'fa-solid fa-pen-to-square' },
  festival: { color: '#34C759', icon: 'fa-solid fa-champagne-glasses' },
  travel: { color: '#5856D6', icon: 'fa-solid fa-plane' },
  other: { color: '#8E8E93', icon: 'fa-solid fa-thumbtack' }
};

function findCategory(value) {
  return CATEGORIES[value] || CATEGORIES.other;
}

// 计算倒计时
function calcDays(dateStr) {
  if (!dateStr) return { days: 0, status: 'future' };
  var parts = dateStr.split('-');
  var target = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var diff = Math.round((target - today) / 86400000);
  if (diff > 0) return { days: diff, status: 'future' };
  if (diff === 0) return { days: 0, status: 'today' };
  return { days: -diff, status: 'past' };
}

export default {
  name: 'CountdownWidget',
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
  watch: {
    // 监听 refreshKey 变化，触发数据重新加载
    refreshKey: function() {
      this.loadData();
    }
  },
  computed: {
    // 按 config.filter 过滤后的事件
    filteredEvents: function() {
      var filter = (this.config && this.config.filter) || 'all';
      if (filter === 'all') return this.events;
      var now = new Date();
      var todayStr = now.getFullYear() + '-' + (now.getMonth() + 1 < 10 ? '0' + (now.getMonth() + 1) : (now.getMonth() + 1)) + '-' + (now.getDate() < 10 ? '0' + now.getDate() : now.getDate());
      if (filter === 'pinned') {
        return this.events.filter(function(e) { return !!e.pinned; });
      }
      if (filter === 'today') {
        return this.events.filter(function(e) {
          var dateStr = e.next_date || e.target_date;
          return dateStr === todayStr;
        });
      }
      return this.events;
    },
    // 最近的事件：优先未来，其次今天，最后最近的过去
    nearest: function() {
      var events = this.filteredEvents;
      if (!events.length) return null;
      var future = [];
      var today = [];
      var past = [];
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        var dateStr = ev.next_date || ev.target_date;
        var cd = calcDays(dateStr);
        if (cd.status === 'future') future.push({ ev: ev, cd: cd });
        else if (cd.status === 'today') today.push({ ev: ev, cd: cd });
        else past.push({ ev: ev, cd: cd });
      }
      if (future.length) {
        future.sort(function(a, b) { return a.cd.days - b.cd.days; });
        return { event: future[0].ev, countdown: future[0].cd };
      }
      if (today.length) return { event: today[0].ev, countdown: today[0].cd };
      if (past.length) {
        past.sort(function(a, b) { return a.cd.days - b.cd.days; });
        return { event: past[0].ev, countdown: past[0].cd };
      }
      return null;
    },
    days: function() {
      return this.nearest ? this.nearest.countdown.days : 0;
    },
    status: function() {
      return this.nearest ? this.nearest.countdown.status : 'future';
    },
    color: function() {
      if (!this.nearest) return '#007AFF';
      var ev = this.nearest.event;
      return ev.color || findCategory(ev.category).color;
    },
    icon: function() {
      if (!this.nearest) return '📌';
      var ev = this.nearest.event;
      return ev.icon || findCategory(ev.category).icon;
    },
    // 分类预设返回 FA 类名，用户自定义图标是 emoji 文本，两种形态分开渲染
    isFaIcon: function() {
      return typeof this.icon === 'string' && this.icon.indexOf('fa-') === 0;
    },
    dateLabel: function() {
      if (!this.nearest) return '';
      var ev = this.nearest.event;
      var dateStr = ev.next_date || ev.target_date;
      if (!dateStr) return '';
      var parts = dateStr.split('-');
      var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      var weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
      return parseInt(parts[1], 10) + '月' + parseInt(parts[2], 10) + '日 ' + weekdays[d.getDay()];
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
      // 原生倒数日 + 联动日历事件（/calendar/events/for-countdown）。
      // 该接口长期没被调用 → 挂件看不到日历里勾了「显示在倒数日」的事件。
      var nativeReq = api.get('/countdown/events').then(function(res) {
        return (res.data && res.data.code === 200) ? (res.data.data || []) : null;
      }).catch(function() { return null; });
      var linkedReq = api.get('/calendar/events/for-countdown').then(function(res) {
        return (res.data && res.data.code === 200) ? (res.data.data || []) : [];
      }).catch(function() { return []; });
      Promise.all([nativeReq, linkedReq]).then(function(out) {
        var native = out[0];
        var linked = out[1] || [];
        if (native === null) {
          // 倒数日本体失败才算错误；联动只是增强项
          self.error = true;
          self.events = linked;
        } else {
          self.events = native.concat(linked);
        }
      }).finally(function() {
        self.loading = false;
      });
    }
  }
};
</script>

<style scoped>
.countdown-widget, .countdown-widget * { box-sizing: border-box; }
.countdown-widget { height: 100%; min-width: 0; overflow: hidden; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); color: var(--text-primary); box-shadow: 0 3px 12px rgba(25, 35, 50, .04); letter-spacing: 0; }
.cw-loading, .cw-error, .cw-empty { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.cw-error i, .cw-empty i { margin-bottom: 8px; font-size: 24px; color: var(--ci-link-text); }
.cw-spinner { width: 24px; height: 24px; border: 2px solid var(--ci-divider); border-top-color: var(--ci-link-text); border-radius: 50%; animation: cw-spin .9s linear infinite; }
@keyframes cw-spin { to { transform: rotate(360deg); } }
.cw-content { height: 100%; min-width: 0; position: relative; display: flex; align-items: center; padding: 12px 14px; }
.cw-content::before { content: ''; position: absolute; left: 0; top: 16px; bottom: 16px; width: 3px; border-radius: var(--ci-radius-control, 999px); background: var(--cw-color); }
.cw-icon { flex-shrink: 0; margin-right: 10px; font-size: 22px; line-height: 28px; color: var(--ci-link-text); }
.cw-info { flex: 1; min-width: 0; }
.cw-title { color: var(--text-primary); font-size: 15px; line-height: 24px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cw-date { margin-top: 2px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cw-days { display: flex; align-items: baseline; flex-shrink: 0; margin-left: 10px; }
.cw-days-num { color: var(--ci-link-text); font-size: 28px; line-height: 34px; font-weight: 600; font-variant-numeric: tabular-nums; }
.cw-days.today .cw-days-num { font-size: 17px; line-height: 24px; }
.cw-days.past .cw-days-num { color: var(--ci-secondary-text); }
.cw-days-unit { margin-left: 3px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
@media (prefers-reduced-motion: reduce) { .cw-spinner { animation: none; } }
</style>
