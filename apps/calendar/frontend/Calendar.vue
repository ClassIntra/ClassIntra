<template>
  <div class="calendar-page">
    <AppNavBar title="日历">
      <template slot="actions">
        <div class="nav-actions">
          <button class="add-btn" @click="openEditor(null)" title="新建事件" aria-label="新建事件"><i class="fa-solid fa-plus"></i></button>
        </div>
      </template>
    </AppNavBar>

    <div class="calendar-toolbar">
      <h2 class="month-label" aria-live="polite">{{ navLabel }}</h2>
      <div class="period-actions">
        <button class="nav-btn" @click="prevPeriod" :title="navPrevTitle" :aria-label="navPrevTitle"><i class="fa-solid fa-chevron-left"></i></button>
        <button class="today-btn" @click="goToday">今天</button>
        <button class="nav-btn" @click="nextPeriod" :title="navNextTitle" :aria-label="navNextTitle"><i class="fa-solid fa-chevron-right"></i></button>
      </div>
      <div class="view-switcher" role="group" aria-label="日历视图">
        <button class="view-btn" :class="{ active: view === 'year' }" :aria-pressed="view === 'year' ? 'true' : 'false'" @click="switchView('year')">年</button>
        <button class="view-btn" :class="{ active: view === 'month' }" :aria-pressed="view === 'month' ? 'true' : 'false'" @click="switchView('month')">月</button>
        <button class="view-btn" :class="{ active: view === 'day' }" :aria-pressed="view === 'day' ? 'true' : 'false'" @click="switchView('day')">日</button>
      </div>
    </div>

    <div class="calendar-body" :class="'calendar-body-' + view">
      <!-- 年视图：12 个月小日历 -->
      <div v-if="view === 'year'" class="year-view scrollbar-thin">
        <div
          v-for="m in yearMonths"
          :key="m.month"
          class="year-month-card"
          :class="{ 'ym-current': m.isCurrentMonth }"
          role="button"
          tabindex="0"
          :aria-label="year + '年' + m.month + '月'"
          @click="selectMonth(m.month)"
          @keydown.enter.prevent="selectMonth(m.month)"
          @keydown.space.prevent="selectMonth(m.month)"
        >
          <div class="ym-header">
            <span class="ym-label">{{ m.month }}月</span>
            <span v-if="m.isCurrentMonth" class="ym-today-tag">本月</span>
          </div>
          <div class="ym-weekdays">
            <span v-for="(wd, wi) in weekdays" :key="wi" class="ym-wd" :class="{ weekend: wi === 0 || wi === 6 }">{{ wd }}</span>
          </div>
          <div class="ym-grid">
            <span
              v-for="(c, ci) in m.cells"
              :key="ci"
              class="ym-cell"
              :class="{ 'ym-today': c.isToday, 'ym-other': !c.inMonth, 'ym-has-event': c.hasEvent }"
            >{{ c.day || '' }}</span>
          </div>
        </div>
      </div>

      <!-- 月视图网格 -->
      <div v-if="view === 'month'" class="calendar-grid">
        <div class="weekday-row">
          <div v-for="(wd, i) in weekdays" :key="i" class="weekday-cell" :class="{ weekend: i === 0 || i === 6 }">{{ wd }}</div>
        </div>
        <div class="day-grid">
          <div
            v-for="(cell, idx) in calendarCells"
            :key="idx"
            class="day-cell"
            tabindex="0"
            :aria-label="cell.dateStr + (cell.festival ? ' ' + cell.festival : '') + '，' + cell.events.length + '项事件'"
            :aria-current="cell.isToday ? 'date' : null"
            :class="{
              today: cell.isToday,
              'other-month': !cell.inMonth,
              selected: cell.dateStr === selectedDate,
              hasEvents: cell.events.length > 0
            }"
            @click="selectDate(cell)"
            @keydown.enter.self.prevent="selectDate(cell)"
            @keydown.space.self.prevent="selectDate(cell)"
          >
            <div class="day-cell-head">
              <span class="day-num-wrap"><span class="day-num">{{ cell.day }}</span></span>
              <span class="day-lunar" v-if="cell.lunar">{{ cell.lunarLabel }}</span>
            </div>
            <div class="day-festival" v-if="cell.festival">{{ cell.festival }}</div>
            <div class="day-solar-term" v-else-if="cell.solarTerm">{{ cell.solarTerm }}</div>
            <div class="day-events" v-if="cell.events.length || cell.birthdays.length">
              <button
                v-for="(ev, ei) in cell.events.slice(0, 2)"
                :key="ei"
                class="event-bar"
                :style="{ borderLeftColor: getCategoryColor(ev.category) }"
                @click.stop="openEditor(ev)"
                :aria-label="'编辑事件：' + ev.title"
                title="点击编辑"
              >
                <i v-if="ev._repeat" class="fa-solid fa-arrows-rotate eb-repeat" title="重复事件"></i>
                <span class="eb-title">{{ ev.start_time ? ev.start_time.substring(0, 5) + ' ' : '' }}{{ ev.title }}</span>
              </button>
              <div class="day-events-foot" v-if="cell.events.length > 2 || cell.birthdays.length">
                <span v-if="cell.events.length > 2" class="event-more">+{{ cell.events.length - 2 }}</span>
                <span v-if="cell.birthdays.length" class="birthday-icon" title="生日"><i class="fa-solid fa-cake-candles"></i></span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 当日详情（月视图侧边 / 日视图全宽） -->
      <div class="day-detail" :class="{ 'day-detail-full': view === 'day' }" v-if="selectedDate && view !== 'year'">
        <div class="day-detail-header">
          <div class="ddh-info">
            <span class="ddh-date">{{ selectedDateLabel }}</span>
            <span class="ddh-lunar" v-if="selectedDateLunar">{{ selectedDateLunar }}</span>
          </div>
          <button class="ddh-add" @click="openEditor({ event_date: selectedDate })" title="新建事件" aria-label="为所选日期新建事件">
            <i class="fa-solid fa-plus"></i>
          </button>
        </div>
        <div class="day-detail-body scrollbar-thin">
          <!-- 事件列表 -->
          <div
            v-for="(ev, idx) in selectedDateEvents"
            :key="idx"
            class="event-item"
            :style="{ borderLeftColor: getCategoryColor(ev.category) }"
          >
            <div class="event-main">
              <div class="event-time" v-if="ev.start_time">
                <i class="fa-regular fa-clock"></i>
                {{ ev.start_time }}{{ ev.end_time ? ' - ' + ev.end_time : '' }}
              </div>
              <div class="event-title">
                {{ ev.title }}
                <span v-if="ev._repeat" class="ev-repeat-tag" title="重复事件"><i class="fa-solid fa-arrows-rotate"></i></span>
              </div>
              <div class="event-desc" v-if="ev.description">{{ ev.description }}</div>
              <div class="event-reminder" v-if="ev.reminder_minutes">
                <i class="fa-solid fa-bell"></i> 提前 {{ ev.reminder_minutes }} 分钟提醒
              </div>
            </div>
            <div class="event-actions">
              <button class="ea-btn" @click="openEditor(ev)" title="编辑"><i class="fa-solid fa-pen"></i></button>
              <button class="ea-btn ea-delete" @click="deleteEvent(ev)" title="删除"><i class="fa-solid fa-trash"></i></button>
            </div>
          </div>
          <!-- 生日列表 -->
          <div v-for="(bd, bi) in selectedDateBirthdays" :key="'bd' + bi" class="birthday-item">
            <span class="bi-icon"><i class="fa-solid fa-cake-candles"></i></span>
            <span class="bi-name">{{ bd.net_name || bd.real_name }}</span>
            <span class="bi-label">生日</span>
          </div>
          <!-- 空状态 -->
          <div v-if="!selectedDateEvents.length && !selectedDateBirthdays.length" class="empty-day">
            <i class="fa-regular fa-calendar-plus"></i>
            <span>这一天暂无事件</span>
            <button class="empty-add" @click="openEditor({ event_date: selectedDate })">添加事件</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 事件编辑弹窗 -->
    <div v-if="editor.open" class="editor-mask" @click.self="closeEditor">
      <div class="editor" ref="editorDialog" role="dialog" aria-modal="true" aria-labelledby="calendar-editor-title" @keydown.esc.stop="closeEditor" @keydown.tab="trapEditorFocus">
        <div class="editor-header">
          <span class="editor-title" id="calendar-editor-title">{{ editor.id ? '编辑事件' : '新建事件' }}</span>
          <button class="editor-close" @click="closeEditor" aria-label="关闭事件编辑"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="editor-body scrollbar-thin">
          <div class="form-row">
            <label>标题</label>
            <input v-model="editor.form.title" class="form-input" placeholder="事件标题" aria-label="标题">
          </div>
          <div class="form-row">
            <label>日期</label>
            <input type="date" v-model="editor.form.event_date" class="form-input" aria-label="日期">
          </div>
          <div class="form-row-inline">
            <div class="form-row half">
              <label>开始时间</label>
              <input type="time" v-model="editor.form.start_time" class="form-input" aria-label="开始时间">
            </div>
            <div class="form-row half">
              <label>结束时间</label>
              <input type="time" v-model="editor.form.end_time" class="form-input" aria-label="结束时间">
            </div>
          </div>
          <div class="form-row">
            <label>分类</label>
            <div class="category-picker">
              <button
                v-for="cat in categories"
                :key="cat.value"
                class="category-btn"
                :class="{ active: editor.form.category === cat.value }"
                :aria-pressed="editor.form.category === cat.value ? 'true' : 'false'"
                :style="{ '--cat-color': cat.color }"
                @click="editor.form.category = cat.value"
              >
                <span class="cat-dot"></span>{{ cat.label }}
              </button>
            </div>
          </div>
          <div class="form-row">
            <label>提醒</label>
            <select v-model="editor.form.reminder_minutes" class="form-input" aria-label="提醒">
              <option :value="0">不提醒</option>
              <option :value="5">提前 5 分钟</option>
              <option :value="15">提前 15 分钟</option>
              <option :value="30">提前 30 分钟</option>
              <option :value="60">提前 1 小时</option>
              <option :value="1440">提前 1 天</option>
            </select>
          </div>
          <div class="form-row">
            <label>重复</label>
            <select v-model="editor.form.repeat_type" class="form-input" aria-label="重复">
              <option value="none">不重复</option>
              <option value="daily">每天</option>
              <option value="weekly">每周</option>
              <option value="monthly">每月</option>
              <option value="yearly">每年</option>
            </select>
          </div>
          <div class="form-row" v-if="editor.form.repeat_type !== 'none'">
            <label>重复至（可选，留空表示一直重复）</label>
            <input type="date" v-model="editor.form.repeat_end" class="form-input" aria-label="重复结束日期">
          </div>
          <div class="form-row" v-if="editor.repeatBase">
            <div class="repeat-hint"><i class="fa-solid fa-circle-info"></i> 此为重复事件，修改将作用于整个系列</div>
          </div>
          <div class="form-row">
            <label>描述</label>
            <textarea v-model="editor.form.description" class="form-input" placeholder="事件描述（可选）" rows="3" aria-label="事件描述"></textarea>
          </div>
          <div class="form-row">
            <label class="checkbox-label">
              <input type="checkbox" v-model="editor.form.show_in_countdown" />
              <span>同步显示到倒数日</span>
            </label>
          </div>
        </div>
        <div class="editor-actions">
          <button class="ea-save" @click="saveEvent">保存</button>
          <button class="ea-cancel" @click="closeEditor">取消</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import api from '@/utils/api';
import { getDateInfo } from '@/utils/lunar-helper.js';

var WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

var CATEGORIES = [
  { value: 'general', label: '一般', color: 'var(--text-tertiary)' },
  { value: 'work', label: '工作', color: 'var(--primary-color)' },
  { value: 'study', label: '学习', color: '#AF52DE' },
  { value: 'anniversary', label: '纪念', color: 'var(--danger-color)' },
  { value: 'festival', label: '节日', color: 'var(--warning-color)' },
  { value: 'birthday', label: '生日', color: 'var(--success-color)' }
];

function getCategoryColor(category) {
  for (var i = 0; i < CATEGORIES.length; i++) {
    if (CATEGORIES[i].value === category) return CATEGORIES[i].color;
  }
  return CATEGORIES[0].color;
}

// 格式化日期为 YYYY-MM-DD
function formatDate(d) {
  var y = d.getFullYear();
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

export default {
  name: 'Calendar',
  components: { AppNavBar: AppNavBar },
  data: function() {
    var now = new Date();
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      view: 'month',          // 视图：'year' / 'month' / 'day'
      weekdays: WEEKDAYS,
      categories: CATEGORIES, // 分类选择器数据（修复模板引用未定义导致的空列表）
      events: [],
      birthdays: [],
      linkedCountdowns: [],  // 来自倒数日的虚拟事件（show_in_calendar=1）
      selectedDate: formatDate(now),
      lunarCache: {},
      editor: {
        open: false,
        id: null,
        repeatBase: false,   // 编辑的是重复事件（系列）
        form: {
          title: '',
          event_date: '',
          start_time: '',
          end_time: '',
          category: 'general',
          reminder_minutes: 0,
          repeat_type: 'none',
          repeat_end: '',
          description: '',
          show_in_countdown: false
        }
      }
    };
  },
  computed: {
    // 顶部导航标签（根据视图显示年/月/日）
    navLabel: function() {
      if (this.view === 'year') return this.year + '年';
      if (this.view === 'day') {
        var parts = this.selectedDate.split('-');
        return parseInt(parts[1], 10) + '月' + parseInt(parts[2], 10) + '日';
      }
      return this.year + '年' + this.month + '月';
    },
    navPrevTitle: function() {
      if (this.view === 'year') return '上一年';
      if (this.view === 'day') return '前一天';
      return '上一月';
    },
    navNextTitle: function() {
      if (this.view === 'year') return '下一年';
      if (this.view === 'day') return '后一天';
      return '下一月';
    },
    // 当前月份的日历单元格（含上下月填充）
    calendarCells: function() {
      var self = this;
      var firstDay = new Date(self.year, self.month - 1, 1);
      var firstWeekday = firstDay.getDay();
      var daysInMonth = new Date(self.year, self.month, 0).getDate();
      var prevMonthDays = new Date(self.year, self.month - 1, 0).getDate();
      var todayStr = formatDate(new Date());
      var cells = [];
      // 前置填充（上月末尾）
      for (var i = firstWeekday - 1; i >= 0; i--) {
        var d = prevMonthDays - i;
        var prevDate = new Date(self.year, self.month - 2, d);
        cells.push(self.buildCell(prevDate, false, todayStr));
      }
      // 当月
      for (var j = 1; j <= daysInMonth; j++) {
        var curDate = new Date(self.year, self.month - 1, j);
        cells.push(self.buildCell(curDate, true, todayStr));
      }
      // 后置填充（下月开头，补齐 42 格 = 6 行）
      var remaining = 42 - cells.length;
      for (var k = 1; k <= remaining; k++) {
        var nextDate = new Date(self.year, self.month, k);
        cells.push(self.buildCell(nextDate, false, todayStr));
      }
      return cells;
    },
    selectedDateEvents: function() {
      var self = this;
      var native = self.events.filter(function(ev) {
        return ev.event_date === self.selectedDate;
      });
      var linked = self.linkedCountdowns.filter(function(ev) {
        return ev.event_date === self.selectedDate;
      });
      return native.concat(linked).sort(function(a, b) {
        return (a.start_time || '').localeCompare(b.start_time || '');
      });
    },
    selectedDateBirthdays: function() {
      var self = this;
      return self.birthdays.filter(function(bd) {
        if (!bd.birthday) return false;
        var parts = bd.birthday.split('-');
        return parts[1] + '-' + parts[2] === self.selectedDate.substring(5);
      });
    },
    selectedDateLabel: function() {
      var self = this;
      if (!self.selectedDate) return '';
      var parts = self.selectedDate.split('-');
      var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      return parseInt(parts[1], 10) + '月' + parseInt(parts[2], 10) + '日 周' + WEEKDAYS[d.getDay()];
    },
    selectedDateLunar: function() {
      var self = this;
      var info = self.getLunarInfo(self.selectedDate);
      if (!info) return '';
      var parts = [];
      if (info.solarFestivals && info.solarFestivals.length) parts.push(info.solarFestivals[0]);
      if (info.lunarFestivals && info.lunarFestivals.length) parts.push(info.lunarFestivals[0]);
      if (info.solarTerm) parts.push(info.solarTerm);
      if (info.lunar) parts.push(info.lunar.lunarMonthName + '月' + info.lunar.lunarDayName);
      return parts.join(' · ');
    },
    // 年视图：12 个月的小日历数据（含事件标记）
    yearMonths: function() {
      var self = this;
      var todayStr = formatDate(new Date());
      var now = new Date();
      var currentMonth = (self.year === now.getFullYear()) ? now.getMonth() + 1 : -1;
      var months = [];
      for (var m = 1; m <= 12; m++) {
        var firstDay = new Date(self.year, m - 1, 1);
        var firstWeekday = firstDay.getDay();
        var daysInMonth = new Date(self.year, m, 0).getDate();
        var prevMonthDays = new Date(self.year, m - 1, 0).getDate();
        var cells = [];
        // 前置填充（上月末尾）
        for (var i = firstWeekday - 1; i >= 0; i--) {
          cells.push({ day: prevMonthDays - i, inMonth: false, isToday: false, hasEvent: false });
        }
        // 当月
        for (var j = 1; j <= daysInMonth; j++) {
          var dateStr = self.year + '-' + (m < 10 ? '0' + m : m) + '-' + (j < 10 ? '0' + j : j);
          var hasEvent = self.events.some(function(ev) { return ev.event_date === dateStr; })
                      || self.linkedCountdowns.some(function(ev) { return ev.event_date === dateStr; });
          cells.push({ day: j, inMonth: true, isToday: dateStr === todayStr, hasEvent: hasEvent });
        }
        // 后置填充补齐 42 格
        var remaining = 42 - cells.length;
        for (var k = 1; k <= remaining; k++) {
          cells.push({ day: k, inMonth: false, isToday: false, hasEvent: false });
        }
        months.push({ month: m, isCurrentMonth: m === currentMonth, cells: cells });
      }
      return months;
    }
  },
  watch: {
    'editor.open': function(open) {
      var self = this;
      if (open) {
        self._editorReturnFocus = document.activeElement;
        self.$nextTick(function() {
          var dialog = self.$refs.editorDialog;
          var field = dialog && dialog.querySelector('input');
          if (field && self.editor.open) field.focus();
        });
      } else {
        self.$nextTick(function() {
          var previous = self._editorReturnFocus;
          if (previous && previous.isConnected && previous.focus) previous.focus();
          self._editorReturnFocus = null;
        });
      }
    }
  },
  mounted: function() {
    var self = this;
    self.loadData();
    self.loadBirthdays();
    self.loadLinkedCountdowns();
    // 农历库（302KB）按需加载：首屏先显示公历，库就绪后清缓存重渲染补上农历
    self._onLunarReady = function() {
      self.lunarCache = {};
      self.$forceUpdate();
    };
    window.addEventListener('ci-lunar-ready', self._onLunarReady);
  },
  beforeDestroy: function() {
    if (this._onLunarReady) {
      window.removeEventListener('ci-lunar-ready', this._onLunarReady);
      this._onLunarReady = null;
    }
  },
  methods: {
    // Tab 在当前弹窗内循环，关闭后回到原操作入口。
    trapEditorFocus: function(e) {
      var dialog = this.$refs.editorDialog;
      if (!dialog) return;
      var nodes = dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]');
      var controls = Array.prototype.filter.call(nodes, function(node) { return node.offsetWidth || node.offsetHeight; });
      if (!controls.length) return;
      var first = controls[0];
      var last = controls[controls.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    // 轻量提示 toast
    toast: function(message, type) {
      this.$store.commit('toast/SHOW_TOAST', { message: message, type: type || 'info' });
    },
    getCategoryColor: getCategoryColor,
    buildCell: function(date, inMonth, todayStr) {
      var self = this;
      var dateStr = formatDate(date);
      var info = self.getLunarInfo(dateStr);
      // 农历标签：初一显示月名，其他显示日名
      var lunarLabel = '';
      if (info && info.lunar) {
        if (info.lunar.lunarDay === 1) {
          lunarLabel = info.lunar.lunarMonthName + '月';
        } else {
          lunarLabel = info.lunar.lunarDayName;
        }
      }
      // 节日优先级：公历节日 > 农历节日 > 节气
      var festival = '';
      if (info) {
        if (info.solarFestivals && info.solarFestivals.length) {
          festival = info.solarFestivals[0];
        } else if (info.lunarFestivals && info.lunarFestivals.length) {
          festival = info.lunarFestivals[0];
        }
      }
      var solarTerm = info ? info.solarTerm : '';
      // 当日事件
      var dayEvents = self.events.filter(function(ev) { return ev.event_date === dateStr; });
      // 合并联动倒数日（show_in_calendar=1 的倒数日虚拟事件）
      var linkedEvents = self.linkedCountdowns.filter(function(ev) { return ev.event_date === dateStr; });
      var mergedEvents = dayEvents.concat(linkedEvents);
      // 当日生日（按月-日匹配）
      var dayBirthdays = self.birthdays.filter(function(bd) {
        if (!bd.birthday) return false;
        var p = bd.birthday.split('-');
        return p[1] + '-' + p[2] === dateStr.substring(5);
      });
      return {
        day: date.getDate(),
        dateStr: dateStr,
        inMonth: inMonth,
        isToday: dateStr === todayStr,
        lunar: info ? info.lunar : null,
        lunarLabel: lunarLabel,
        festival: festival,
        solarTerm: solarTerm,
        events: mergedEvents,
        birthdays: dayBirthdays
      };
    },
    getLunarInfo: function(dateStr) {
      var self = this;
      if (self.lunarCache[dateStr]) return self.lunarCache[dateStr];
      var parts = dateStr.split('-');
      var date = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      var info = getDateInfo(date);
      self.lunarCache[dateStr] = info;
      return info;
    },
    loadData: function() {
      var self = this;
      var monthStr = self.year + '-' + (self.month < 10 ? '0' + self.month : self.month);
      api.get('/calendar/events', { params: { month: monthStr } }).then(function(res) {
        if (res.data && res.data.code === 200) {
          self.events = res.data.data || [];
        }
      }).catch(function() {});
      self.loadLinkedCountdowns();
    },
    loadBirthdays: function() {
      var self = this;
      var monthStr = self.year + '-' + (self.month < 10 ? '0' + self.month : self.month);
      api.get('/calendar/birthdays', { params: { month: monthStr } }).then(function(res) {
        if (res.data && res.data.code === 200) {
          self.birthdays = res.data.data || [];
        }
      }).catch(function() {});
    },
    // 加载联动倒数日（show_in_calendar=1 的倒数日虚拟事件，按月过滤）
    loadLinkedCountdowns: function() {
      var self = this;
      var monthStr = self.year + '-' + (self.month < 10 ? '0' + self.month : self.month);
      api.get('/countdown/events/for-calendar', { params: { month: monthStr } }).then(function(res) {
        if (res.data && res.data.code === 200) {
          self.linkedCountdowns = res.data.data || [];
        }
      }).catch(function() {});
    },
    prevMonth: function() {
      var self = this;
      if (self.month === 1) {
        self.year--;
        self.month = 12;
      } else {
        self.month--;
      }
      self.loadData();
      self.loadBirthdays();
      self.loadLinkedCountdowns();
    },
    nextMonth: function() {
      var self = this;
      if (self.month === 12) {
        self.year++;
        self.month = 1;
      } else {
        self.month++;
      }
      self.loadData();
      self.loadBirthdays();
      self.loadLinkedCountdowns();
    },
    goToday: function() {
      var self = this;
      var now = new Date();
      self.year = now.getFullYear();
      self.month = now.getMonth() + 1;
      self.selectedDate = formatDate(now);
      self.loadData();
      self.loadBirthdays();
      self.loadLinkedCountdowns();
    },
    // 视图切换
    switchView: function(v) {
      this.view = v;
      if (v === 'year') {
        // 年视图加载全年事件数据
        this.loadFullYearEvents();
      } else if (v === 'month') {
        this.loadData();
        this.loadBirthdays();
        this.loadLinkedCountdowns();
      }
    },
    // 年视图点击某月：切到月视图
    selectMonth: function(m) {
      this.month = m;
      this.view = 'month';
      this.loadData();
      this.loadBirthdays();
      this.loadLinkedCountdowns();
    },
    // 上一周期（根据视图：年/月/日）
    prevPeriod: function() {
      if (this.view === 'year') {
        this.year--;
        this.loadFullYearEvents();
      } else if (this.view === 'day') {
        this.shiftSelectedDate(-1);
      } else {
        this.prevMonth();
      }
    },
    // 下一周期
    nextPeriod: function() {
      if (this.view === 'year') {
        this.year++;
        this.loadFullYearEvents();
      } else if (this.view === 'day') {
        this.shiftSelectedDate(1);
      } else {
        this.nextMonth();
      }
    },
    // 日视图：前后切换日期（delta 为 -1/1）
    shiftSelectedDate: function(delta) {
      var parts = this.selectedDate.split('-');
      var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      d.setDate(d.getDate() + delta);
      this.selectedDate = formatDate(d);
      // 跨月时同步 year/month 并加载数据
      if (d.getFullYear() !== this.year || d.getMonth() + 1 !== this.month) {
        this.year = d.getFullYear();
        this.month = d.getMonth() + 1;
        this.loadData();
        this.loadBirthdays();
        this.loadLinkedCountdowns();
      }
    },
    // 加载全年事件（年视图用）：循环请求 12 个月并合并
    loadFullYearEvents: function() {
      var self = this;
      var allEvents = [];
      var allLinked = [];
      var pending = 24;  // 12 月 × 2 接口
      var done = function() {
        pending--;
        if (pending === 0) {
          self.events = allEvents;
          self.linkedCountdowns = allLinked;
        }
      };
      for (var m = 1; m <= 12; m++) {
        var monthStr = self.year + '-' + (m < 10 ? '0' + m : m);
        api.get('/calendar/events', { params: { month: monthStr } }).then(function(res) {
          if (res.data && res.data.code === 200) {
            allEvents = allEvents.concat(res.data.data || []);
          }
        }).catch(function() {}).then(done);
        api.get('/countdown/events/for-calendar', { params: { month: monthStr } }).then(function(res) {
          if (res.data && res.data.code === 200) {
            allLinked = allLinked.concat(res.data.data || []);
          }
        }).catch(function() {}).then(done);
      }
    },
    selectDate: function(cell) {
      // 点击非当月日期：跳转到该月并选中（数据自动加载）
      if (!cell.inMonth) {
        var parts = cell.dateStr.split('-');
        this.year = parseInt(parts[0], 10);
        this.month = parseInt(parts[1], 10);
        this.loadData();
        this.loadBirthdays();
        this.loadLinkedCountdowns();
      }
      this.selectedDate = cell.dateStr;
    },
    openEditor: function(event) {
      var self = this;
      // 联动事件（来自倒数日）不可在日历中编辑，提示用户去倒数日编辑
      if (event && event.source === 'countdown') {
        self.toast('此事件来自倒数日，请在倒数日应用中编辑', 'info');
        return;
      }
      if (event && event.id) {
        // 编辑现有事件（重复实例 → 定位到系列原始行）
        self.editor.id = event._repeat ? event.source_event_id : event.id;
        self.editor.repeatBase = !!event._repeat;
        self.editor.form = {
          title: event.title,
          event_date: event._repeat ? (event._series_start || event.event_date) : event.event_date,
          start_time: event.start_time || '',
          end_time: event.end_time || '',
          category: event.category || 'general',
          reminder_minutes: event.reminder_minutes || 0,
          repeat_type: event.repeat_type || 'none',
          repeat_end: event.repeat_end || '',
          description: event.description || '',
          show_in_countdown: !!event.show_in_countdown
        };
      } else if (event && event.event_date) {
        // 指定日期新建
        self.editor.id = null;
        self.editor.repeatBase = false;
        self.editor.form = {
          title: '',
          event_date: event.event_date,
          start_time: '',
          end_time: '',
          category: 'general',
          reminder_minutes: 0,
          repeat_type: 'none',
          repeat_end: '',
          description: '',
          show_in_countdown: false
        };
      } else {
        // 全新新建
        self.editor.id = null;
        self.editor.repeatBase = false;
        self.editor.form = {
          title: '',
          event_date: self.selectedDate,
          start_time: '',
          end_time: '',
          category: 'general',
          reminder_minutes: 0,
          repeat_type: 'none',
          repeat_end: '',
          description: '',
          show_in_countdown: false
        };
      }
      self.editor.open = true;
    },
    closeEditor: function() {
      this.editor.open = false;
    },
    saveEvent: function() {
      var self = this;
      var form = self.editor.form;
      if (!form.title.trim()) {
        self.toast('请输入标题');
        return;
      }
      if (!form.event_date) {
        self.toast('请选择日期');
        return;
      }
      // 时间合法性：填了结束时间时必须晚于开始时间
      if (form.start_time && form.end_time && form.end_time <= form.start_time) {
        self.toast('结束时间需晚于开始时间');
        return;
      }
      var payload = {
        title: form.title.trim(),
        event_date: form.event_date,
        start_time: form.start_time,
        end_time: form.end_time,
        category: form.category,
        reminder_minutes: parseInt(form.reminder_minutes, 10) || 0,
        repeat_type: form.repeat_type || 'none',
        repeat_end: (form.repeat_type && form.repeat_type !== 'none') ? (form.repeat_end || '') : '',
        description: form.description,
        show_in_countdown: form.show_in_countdown ? 1 : 0
      };
      if (self.editor.id) {
        api.put('/calendar/events/' + self.editor.id, payload).then(function(res) {
          if (res.data && res.data.code === 200) {
            self.closeEditor();
            self.loadData();
          } else {
            self.toast((res.data && res.data.message) || '保存失败', 'error');
          }
        }).catch(function() { self.toast('保存失败', 'error'); });
      } else {
        api.post('/calendar/events', payload).then(function(res) {
          if (res.data && res.data.code === 200) {
            self.closeEditor();
            self.loadData();
          } else {
            self.toast((res.data && res.data.message) || '创建失败', 'error');
          }
        }).catch(function() { self.toast('创建失败', 'error'); });
      }
    },
    deleteEvent: function(ev) {
      var self = this;
      var isRepeat = !!ev._repeat;
      self.$modal.confirm({
        title: '删除事件',
        message: isRepeat
          ? '「' + ev.title + '」是重复事件，将删除整个系列。此操作不可恢复。'
          : '确定删除「' + ev.title + '」？此操作不可恢复。',
        confirmText: '删除',
        cancelText: '取消'
      }).then(function(result) {
        if (!result) return;
        var deleteId = isRepeat ? ev.source_event_id : ev.id;
        api.delete('/calendar/events/' + deleteId).then(function(res) {
          if (res.data && res.data.code === 200) {
            self.loadData();
            self.toast('已删除', 'success');
          } else {
            self.toast((res.data && res.data.message) || '删除失败', 'error');
          }
        }).catch(function() { self.toast('删除失败', 'error'); });
      }).catch(function() {});
    }
  }
};
</script>

<style scoped>
.calendar-page, .calendar-page * { box-sizing: border-box; }
.calendar-page {
  position: relative; height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--bg-primary, var(--bg-color)); color: var(--text-primary); letter-spacing: 0; }
.calendar-page button { min-height: 44px; min-width: 44px; font-family: inherit; cursor: pointer; transition: transform .16s ease, opacity .16s ease; }
.calendar-page button:focus, .calendar-page input:focus, .calendar-page select:focus, .calendar-page textarea:focus, .calendar-page [tabindex]:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.calendar-page button:disabled { opacity: .5; cursor: default; }
.nav-actions { display: flex; align-items: center; }
.add-btn { width: 44px; padding: 0; border: 0; border-radius: 50%; background: var(--ci-action-fill); color: #fff; font-size: 18px; }
/* 周期与视图在内容工具条中排列，避免挤占居中的浮动标题。 */
.calendar-toolbar { display: flex; align-items: center; flex-shrink: 0; padding: 0 20px 12px; }
.month-label { flex: 1; min-width: 0; margin: 0 12px 0 0; font-size: 24px; line-height: 32px; font-weight: 700; }
.period-actions { display: flex; align-items: center; margin-right: 16px; }
.period-actions > * + * { margin-left: 4px; }
.nav-btn, .today-btn, .empty-add { padding: 8px 14px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); color: var(--ci-link-text); font-size: 15px; font-weight: 600; }
.nav-btn { width: 44px; padding: 0; }
.view-switcher { display: flex; padding: 3px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); }
.view-btn { padding: 8px 14px; border: 0; border-radius: var(--ci-radius-control, 999px); background: transparent; color: var(--ci-secondary-text); font-size: 15px; font-weight: 600; }
.view-btn + .view-btn { margin-left: 2px; }
.view-btn.active { color: var(--ci-link-text); background: var(--card-bg); box-shadow: 0 1px 5px rgba(25, 35, 50, .08); }
.calendar-body { flex: 1; min-height: 0; display: flex; overflow: hidden; padding: 0 20px 20px; }
/* 月格与议程是两种信息密度，不共享巨型卡片样式。 */
.calendar-grid { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; padding: 8px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); -webkit-overflow-scrolling: touch; }
.weekday-row { position: sticky; top: -8px; z-index: 2; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); flex-shrink: 0; margin: -8px -8px 4px; padding: 8px 8px 4px; background: var(--card-bg); border-bottom: 1px solid var(--ci-divider); }
.weekday-cell { text-align: center; padding: 4px 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--ci-secondary-text); }
.weekday-cell.weekend { color: var(--danger-color); }
.day-grid { flex: 1 0 auto; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); grid-auto-rows: minmax(64px, auto); grid-gap: 4px; align-content: stretch; }
.day-cell { min-width: 0; min-height: 64px; padding: 4px; position: relative; display: flex; flex-direction: column; border: 1px solid transparent; border-radius: var(--ci-radius-row, 12px); cursor: pointer; }
.day-cell:hover { background: var(--ci-sidebar-bg); }
.day-cell.other-month { color: var(--ci-secondary-text); background: var(--bg-secondary, var(--bg-color)); }
.day-cell.other-month .day-num-wrap { color: var(--ci-secondary-text); }
.day-cell.selected { border-color: var(--ci-link-text); background: var(--ci-sidebar-selected); }
.day-cell-head { display: flex; align-items: center; justify-content: space-between; min-width: 0; }
.day-num-wrap { flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border-radius: 50%; font-size: 15px; line-height: 24px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.day-cell.today .day-num-wrap { background: var(--ci-action-fill); color: #fff; }
.day-lunar, .day-festival, .day-solar-term { min-width: 0; font-size: 13px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ci-secondary-text); }
.day-lunar { margin-left: 2px; }
.day-festival { color: var(--danger-color); }
.day-solar-term { color: var(--ci-link-text); }
.day-events { margin-top: 3px; min-width: 0; }
/* 有事件的日期自然增高并在月份面内滚动，编辑入口保持 44px 触控高度。 */
.event-bar { width: 100%; min-width: 0; display: flex; align-items: center; padding: 5px 4px; text-align: left; border: 0; border-left: 3px solid var(--ci-secondary-text); border-radius: calc(var(--radius-sm) - 2px); background: var(--bg-secondary, var(--bg-color)); color: var(--text-primary); }
.event-bar + .event-bar { margin-top: 3px; }
.eb-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 18px; }
.eb-repeat { margin-right: 3px; flex-shrink: 0; font-size: 10px; color: var(--ci-secondary-text); }
.day-events-foot { display: flex; align-items: center; padding-top: 2px; color: var(--ci-secondary-text); }
.event-more, .birthday-icon { font-size: 13px; line-height: 18px; }
.birthday-icon { margin-left: auto; color: var(--ci-link-text); }
.day-detail { flex: 0 0 240px; width: 240px; min-height: 0; min-width: 0; display: flex; flex-direction: column; margin-left: 16px; padding: 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--ci-sidebar-bg); overflow: hidden; }
.day-detail-full { flex: 1; width: auto; margin: 0; background: var(--card-bg); padding: 16px 20px; }
.day-detail-full .day-detail-body { max-width: 760px; width: 100%; margin: 0 auto; }
.day-detail-header { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px solid var(--ci-divider); }
.ddh-info { min-width: 0; padding-right: 4px; display: flex; flex-direction: column; }
.ddh-date { font-size: 17px; line-height: 24px; font-weight: 600; }
.ddh-lunar { margin-top: 4px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.ddh-add { flex-shrink: 0; width: 44px; padding: 0; border: 0; border-radius: 50%; background: var(--card-bg); color: var(--ci-link-text); font-size: 17px; }
.day-detail-body { flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; }
.event-item { display: flex; flex-direction: column; min-width: 0; padding: 12px 12px 4px; border-left: 3px solid var(--ci-secondary-text); border-radius: var(--ci-radius-row, 12px); background: var(--card-bg); }
.event-item + .event-item, .birthday-item { margin-top: 8px; }
.event-main { min-width: 0; flex: 1; }
.event-time, .event-reminder { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.event-time i, .event-reminder i { margin-right: 4px; }
.event-title { margin-top: 4px; font-size: 16px; line-height: 24px; font-weight: 600; overflow-wrap: break-word; }
.ev-repeat-tag { margin-left: 4px; font-size: 13px; color: var(--ci-secondary-text); }
.event-desc { margin-top: 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; white-space: pre-wrap; overflow-wrap: break-word; }
.event-reminder { margin-top: 4px; }
.event-actions { display: flex; justify-content: flex-end; }
.ea-btn { width: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ci-link-text); font-size: 14px; }
.ea-btn:hover { background: var(--ci-sidebar-selected); }
.ea-delete { color: var(--danger-color); }
.day-detail-full .event-item { flex-direction: row; border-bottom: 1px solid var(--ci-divider); padding-bottom: 12px; }
.day-detail-full .event-actions { margin-left: 12px; }
.birthday-item { display: flex; align-items: center; min-height: 52px; padding: 8px 12px; border-left: 3px solid var(--success-color); border-radius: var(--ci-radius-row, 12px); background: var(--card-bg); }
.bi-icon { font-size: 20px; margin-right: 8px; }
.bi-name { min-width: 0; flex: 1; font-size: 15px; line-height: 24px; overflow-wrap: break-word; }
.bi-label { margin-left: 8px; font-size: 13px; color: var(--ci-secondary-text); }
.empty-day { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 28px 8px; color: var(--ci-secondary-text); text-align: center; }
.empty-day i { font-size: 32px; color: var(--ci-link-text); margin-bottom: 12px; }
.empty-day span { font-size: 15px; line-height: 24px; }
.empty-add { margin-top: 12px; background: var(--card-bg); }
.year-view { flex: 1; min-width: 0; min-height: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-rows: min-content; grid-gap: 16px; align-content: start; overflow-y: auto; padding: 2px; }
.year-month-card { min-width: 0; padding: 14px; background: var(--card-bg); border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); cursor: pointer; }
.year-month-card.ym-current { border-color: var(--ci-link-text); }
.ym-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.ym-label { color: var(--text-primary); font-size: 18px; line-height: 24px; font-weight: 600; }
.ym-today-tag { padding: 2px 8px; border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-size: 13px; line-height: 20px; }
.ym-weekdays, .ym-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); }
.ym-weekdays { margin-bottom: 4px; }
.ym-wd, .ym-cell { text-align: center; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.ym-wd.weekend { color: var(--danger-color); }
.ym-cell { position: relative; min-height: 28px; padding: 4px 0; border-radius: var(--radius-sm); color: var(--text-primary); }
.ym-cell.ym-other { color: var(--ci-secondary-text); }
.ym-cell.ym-today { background: var(--ci-action-fill); color: #fff; font-weight: 600; }
.ym-cell.ym-has-event::after { content: ''; position: absolute; bottom: 1px; left: 50%; width: 3px; height: 3px; margin-left: -1px; border-radius: 50%; background: var(--ci-link-text); }
.ym-cell.ym-today.ym-has-event::after { background: #fff; }
/* 编辑面只有一层清晰实色，头尾固定、字段独立滚动。 */
.editor-mask { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, .38); }
.editor { width: 100%; max-width: 520px; max-height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-panel, 28px); background: var(--card-bg); box-shadow: 0 16px 56px rgba(0, 0, 0, .2); }
.editor-header { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding: 10px 12px 10px 20px; border-bottom: 1px solid var(--ci-divider); }
.editor-title { font-size: 22px; line-height: 28px; font-weight: 600; }
.editor-close { width: 44px; padding: 0; border: 0; border-radius: 50%; background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); font-size: 18px; }
.editor-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 20px 4px; -webkit-overflow-scrolling: touch; }
.form-row { min-width: 0; margin-bottom: 14px; }
.form-row label { display: block; margin-bottom: 6px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.form-input { display: block; width: 100%; min-width: 0; min-height: 44px; padding: 10px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); background: var(--bg-secondary, var(--bg-color)); color: var(--text-primary); font-family: inherit; font-size: 16px; line-height: 24px; }
.form-input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
textarea.form-input { resize: vertical; }
.form-row-inline { display: flex; }
.form-row.half { flex: 1; min-width: 0; }
.form-row.half + .form-row.half { margin-left: 12px; }
.category-picker { display: flex; flex-wrap: wrap; margin: -3px; }
.category-btn { display: inline-flex; align-items: center; padding: 8px 12px; margin: 3px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 15px; }
.category-btn.active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); border-color: var(--ci-link-text); }
.cat-dot { width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: var(--cat-color); }
.repeat-hint { font-size: 13px; line-height: 20px; padding: 10px 12px; border-radius: var(--ci-radius-row, 12px); background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); }
.repeat-hint i { margin-right: 4px; }
.form-row .checkbox-label { display: flex; align-items: center; min-height: 44px; margin: 0; color: var(--text-primary); font-size: 15px; line-height: 24px; cursor: pointer; }
.checkbox-label input { flex-shrink: 0; width: 20px; height: 20px; margin: 0 10px 0 0; }
.editor-actions { flex-shrink: 0; display: flex; padding: 12px 20px 16px; border-top: 1px solid var(--ci-divider); }
.ea-save, .ea-cancel { flex: 1; padding: 10px 16px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-action-fill); color: #fff; font-size: 15px; font-weight: 600; }
.ea-cancel { margin-left: 12px; background: var(--ci-sidebar-bg); color: var(--ci-link-text); }
@media (max-width: 699px) {
  .calendar-toolbar { flex-wrap: wrap; padding: 0 12px 8px; }
  .month-label { font-size: 22px; }
  .period-actions { margin-right: 0; }
  .view-switcher { width: 100%; margin-top: 8px; }
  .view-btn { flex: 1; }
  .calendar-body { padding: 0 12px 12px; overflow-y: auto; display: block; }
  .calendar-grid { overflow-y: visible; padding: 6px; }
  .calendar-grid .weekday-row { margin: -6px -6px 4px; padding: 6px 6px 4px; }
  .day-grid { grid-gap: 2px; }
  .day-cell { padding: 0; }
  .day-cell-head { flex-direction: column; align-items: center; }
  .day-lunar { margin-left: 0; }
  .day-detail { width: 100%; margin: 12px 0 0; max-height: 320px; }
  .day-detail-full { margin: 0; max-height: none; min-height: 220px; }
  .day-detail-full .event-item { flex-direction: column; }
  .day-detail-full .event-actions { margin-left: 0; }
  .year-view { grid-template-columns: repeat(2, minmax(0, 1fr)); overflow-y: visible; }
  .calendar-grid .weekday-row { position: static; }
}
@media (max-width: 480px) { .year-view { grid-template-columns: minmax(0, 1fr); } .editor-mask { padding: 10px; } .editor-body { padding-right: 16px; padding-left: 16px; } }
@media (max-height: 420px) { .editor-mask { padding-top: 8px; padding-bottom: 8px; } .editor-header { padding-top: 6px; padding-bottom: 6px; } .editor-actions { padding-top: 8px; padding-bottom: 8px; } }
@media (prefers-reduced-motion: reduce) { .calendar-page button { transition: none; } }

/* 日期与真实工具在内容首行，只局部避让两侧悬浮控件。 */
.calendar-toolbar { min-height: 56px; padding-top: 4px; padding-left: 76px; padding-right: 76px; flex-wrap: wrap; box-sizing: border-box; }
@media (max-width: 700px) { .calendar-toolbar { padding-right: 16px; } .month-label { flex-basis: 100%; min-height: 44px; display: flex; align-items: center; } .period-actions { margin-right: 8px; } .view-switcher { margin-left: auto; } }

</style>
