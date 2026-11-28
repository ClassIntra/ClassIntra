<template>
  <div class="timetable-widget">
    <div v-if="loading" class="tw-loading">
      <div class="tw-spinner"></div>
    </div>
    <div v-else-if="error" class="tw-error">
      <i class="fa-solid fa-circle-exclamation"></i>
      <span>加载失败</span>
    </div>
    <div v-else-if="todayHoliday" class="tw-holiday">
      <i class="fa-solid fa-umbrella-beach"></i>
      <div class="tw-holiday-text">
        <span class="tw-holiday-name">{{ todayHoliday.name }}</span>
        <span class="tw-holiday-label">今日放假</span>
      </div>
    </div>
    <div v-else class="tw-content">
      <div class="tw-header">
        <span class="tw-date">{{ dateLabel }}</span>
        <span class="tw-week-type" :class="weekType">{{ weekType === 'odd' ? '单' : '双' }}</span>
      </div>
      <div v-if="nextClassInfo.class" class="tw-next" :class="nextClassInfo.status">
        <div
          class="tw-next-subject"
          :style="{ background: getSubjectColor(nextClassInfo.class.subject) }"
        >{{ getSimplified(nextClassInfo.class.subject) }}</div>
        <div class="tw-next-info">
          <span class="tw-next-name">{{ nextClassInfo.class.subject }}</span>
          <span class="tw-next-time">{{ formatTime(nextClassInfo.class.start_time) }}</span>
        </div>
        <span class="tw-next-countdown" v-if="nextClassInfo.status === 'upcoming'">{{ countdown }}</span>
        <span class="tw-next-countdown ongoing" v-else-if="nextClassInfo.status === 'ongoing'">进行中</span>
      </div>
      <div v-else class="tw-next tw-next-done">
        <i class="fa-solid fa-circle-check"></i>
        <span>今日课程已结束</span>
      </div>
      <div class="tw-classes" v-if="todayClasses.length">
        <div
          v-for="(cls, idx) in todayClasses"
          :key="idx"
          class="tw-class-dot"
          :class="{ ongoing: isOngoing(cls), ended: isEnded(cls) }"
          :style="{ background: getSubjectColor(cls.subject) }"
          :title="cls.subject + ' ' + formatTime(cls.start_time)"
        ></div>
      </div>
    </div>
  </div>
</template>

<script>
import api from '@/utils/api';
import {
  calcWeekNumber,
  formatDateStr,
  getDayClasses,
  findHoliday,
  findAdjustment,
  getEffectiveDay,
  findNextClass,
  formatCountdown,
  timeStrToTodayMs,
  formatTime,
  getSubjectColor,
  loadOverrides,
  applyOverrides
} from './timetable-helpers';

var DAY_LABELS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export default {
  name: 'TimetableTodayWidget',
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
      error: '',
      raw: null,
      termStart: '',
      weekType: 'odd',
      nowTime: Date.now()
    };
  },
  watch: {
    // 监听 refreshKey 变化，触发数据重新加载
    refreshKey: function() {
      this.loadData();
    }
  },
  computed: {
    todayDateStr: function() {
      return formatDateStr(new Date());
    },
    dateLabel: function() {
      var d = new Date();
      var day = d.getDay();
      var label = day === 0 ? '周日' : DAY_LABELS[day];
      return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + label;
    },
    todayHoliday: function() {
      if (!this.raw || !this.raw.holidays) return null;
      return findHoliday(this.todayDateStr, this.raw.holidays);
    },
    todayAdjustment: function() {
      if (!this.raw || !this.raw.adjustments) return null;
      return findAdjustment(this.todayDateStr, this.raw.adjustments);
    },
    todayClasses: function() {
      if (!this.raw || this.todayHoliday) return [];
      var eff = getEffectiveDay(new Date().getDay(), this.todayDateStr, this.raw.adjustments, this.weekType);
      var baseClasses = getDayClasses(this.raw, eff.day, eff.weekType);
      // 应用本地调课（与 Timetable.vue 共享同一份 localStorage 数据）
      var overrides = loadOverrides(this.todayDateStr);
      return applyOverrides(baseClasses, overrides);
    },
    nextClassInfo: function() {
      var _ = this.nowTime;
      return findNextClass(this.todayClasses, this.nowTime);
    },
    countdown: function() {
      if (!this.nextClassInfo.class || this.nextClassInfo.status !== 'upcoming') return '';
      var targetMs = timeStrToTodayMs(this.nextClassInfo.class.start_time);
      return formatCountdown(targetMs, this.nowTime);
    }
  },
  mounted: function() {
    var self = this;
    // 不缓存：每次 mounted 都重新请求
    self.termStart = localStorage.getItem('timetable_term_start') || self.guessTermStart();
    var weekNum = calcWeekNumber(self.termStart);
    self.weekType = weekNum % 2 === 1 ? 'odd' : 'even';
    self.loadData();
    // 每分钟刷新时间（用于下节课倒计时和当前课高亮）
    self._timer = setInterval(function() { self.nowTime = Date.now(); }, 60000);
    // 页面重新可见时重新加载
    self._visibilityHandler = function() {
      if (!document.hidden) self.loadData();
    };
    document.addEventListener('visibilitychange', self._visibilityHandler);
  },
  beforeDestroy: function() {
    var self = this;
    if (self._timer) clearInterval(self._timer);
    if (self._visibilityHandler) {
      document.removeEventListener('visibilitychange', self._visibilityHandler);
    }
  },
  methods: {
    loadData: function() {
      var self = this;
      self.loading = true;
      api.get('/timetable').then(function(res) {
        self.loading = false;
        if (res.data && res.data.code === 200) {
          self.raw = res.data.data;
        } else {
          self.error = (res.data && res.data.message) || '加载失败';
        }
      }).catch(function(err) {
        self.loading = false;
        self.error = (err && err.message) || '网络错误';
      });
    },
    guessTermStart: function() {
      var now = new Date();
      var year = now.getFullYear();
      if (now.getMonth() < 8) year = year - 1;
      return year + '-09-01';
    },
    getSimplified: function(subjectName) {
      if (!this.raw || !this.raw.subjects) return subjectName;
      for (var i = 0; i < this.raw.subjects.length; i++) {
        if (this.raw.subjects[i].name === subjectName) {
          return this.raw.subjects[i].simplified_name || subjectName;
        }
      }
      return subjectName;
    },
    isOngoing: function(cls) {
      var _ = this.nowTime;
      if (!cls || !cls.start_time) return false;
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var sp = cls.start_time.split(':');
      var ep = cls.end_time.split(':');
      var s = parseInt(sp[0], 10) * 60 + parseInt(sp[1], 10);
      var e = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
      return nowMin >= s && nowMin <= e;
    },
    isEnded: function(cls) {
      if (!cls || !cls.end_time) return false;
      if (this.isOngoing(cls)) return false;
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var ep = cls.end_time.split(':');
      var e = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
      return nowMin > e;
    },
    formatTime: function(t) { return formatTime(t); },
    getSubjectColor: function(name) { return getSubjectColor(name); }
  }
};
</script>

<style scoped>
.timetable-widget, .timetable-widget * { box-sizing: border-box; }
.timetable-widget { width: 100%; height: 100%; min-width: 0; display: flex; flex-direction: column; overflow: hidden; padding: 12px 14px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); color: var(--text-primary); box-shadow: 0 3px 12px rgba(25, 35, 50, .04); letter-spacing: 0; }
.tw-loading, .tw-error { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.tw-spinner { width: 24px; height: 24px; border: 2px solid var(--ci-divider); border-top-color: var(--ci-link-text); border-radius: 50%; animation: tw-spin .9s linear infinite; }
@keyframes tw-spin { to { transform: rotate(360deg); } }
.tw-error i { margin-bottom: 8px; font-size: 24px; color: var(--ci-link-text); }
.tw-holiday { flex: 1; display: flex; align-items: center; color: var(--text-primary); }
.tw-holiday i { margin-right: 12px; font-size: 28px; color: var(--ci-link-text); }
.tw-holiday-text { min-width: 0; display: flex; flex-direction: column; }
.tw-holiday-name { font-size: 18px; line-height: 26px; font-weight: 600; overflow-wrap: break-word; }
.tw-holiday-label { margin-top: 2px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.tw-content { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; }
.tw-header { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding-bottom: 8px; }
.tw-date { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-weight: 600; }
.tw-week-type { margin-left: 8px; padding: 2px 8px; border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-weight: 600; }
.tw-week-type.even { background: var(--ci-sidebar-selected); color: var(--ci-link-text); }
.tw-next { display: flex; flex-wrap: wrap; align-items: center; flex-shrink: 0; padding: 8px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); background: var(--ci-sidebar-bg); }
.tw-next.ongoing { border-color: var(--success-color); }
.tw-next.upcoming { border-color: var(--ci-link-text); }
.tw-next-subject { width: 36px; height: 36px; margin-right: 8px; border-radius: calc(var(--radius-md) - 2px); display: flex; align-items: center; justify-content: center; font-size: 17px; line-height: 24px; font-weight: 600; color: #fff; flex-shrink: 0; }
.tw-next-info { flex: 1; min-width: 44px; display: flex; flex-direction: column; }
.tw-next-name { font-size: 15px; line-height: 22px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tw-next-time { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.tw-next-countdown { margin-left: 6px; color: var(--ci-link-text); font-size: 13px; line-height: 20px; font-weight: 600; white-space: nowrap; }
.tw-next-done { justify-content: center; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.tw-next-done i { margin-right: 8px; color: var(--ci-link-text); font-size: 20px; }
.tw-classes { display: flex; flex-wrap: wrap; align-items: center; flex-shrink: 0; margin: 6px -2px 0; }
.tw-class-dot { width: 10px; height: 10px; margin: 2px; border-radius: 50%; }
.tw-class-dot.ongoing { box-shadow: 0 0 0 2px var(--card-bg), 0 0 0 3px var(--ci-link-text); }
.tw-class-dot.ended { opacity: .5; }
@media (prefers-reduced-motion: reduce) { .tw-spinner { animation: none; } }
</style>
