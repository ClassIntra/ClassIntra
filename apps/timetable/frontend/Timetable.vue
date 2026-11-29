<template>
  <div class="timetable-page">
    <AppNavBar title="课程表" />
    <div class="timetable-toolbar">
      <div class="nav-actions">
          <div class="view-toggle">
            <button
              class="view-toggle-btn"
              :class="{ active: viewMode === 'week' }"
              :aria-pressed="viewMode === 'week' ? 'true' : 'false'"
              @click="viewMode = 'week'"
            >周</button>
            <button
              class="view-toggle-btn"
              :class="{ active: viewMode === 'today' }"
              :aria-pressed="viewMode === 'today' ? 'true' : 'false'"
              @click="viewMode = 'today'"
            >日</button>
          </div>
          <button class="week-toggle" :class="weekType" @click="toggleWeekType">
            {{ weekType === 'odd' ? '单周' : '双周' }}
          </button>
      </div>
      <div class="today-info">{{ todayLabel }}</div>
    </div>

    <div class="status-bar">
      <button class="week-info" @click="showTermStartPicker = !showTermStartPicker" v-if="!showTermStartPicker" title="设置开学日期">
        <span class="week-num">第 {{ weekNumber }} 周</span>
        <span class="week-sep">·</span>
        <span class="week-type-label" :class="weekType">{{ weekType === 'odd' ? '单周' : '双周' }}</span>
        <span v-if="weekOffset !== 0" class="week-offset-tag">{{ weekOffset > 0 ? '+' + weekOffset + '周' : weekOffset + '周' }}</span>
        <i class="fa-solid fa-pen-to-square edit-icon"></i>
      </button>
      <div class="term-picker" v-else>
        <span class="picker-label">开学日期</span>
        <input type="date" v-model="termStart" @change="onTermStartChange" aria-label="开学日期" />
        <button class="picker-confirm" @click="showTermStartPicker = false">确定</button>
      </div>
      <!-- 周次导航（仅周视图） -->
      <div class="week-nav" v-if="viewMode === 'week'">
        <button class="week-nav-btn" @click="shiftWeek(-1)" title="上一周"><i class="fa-solid fa-chevron-left"></i></button>
        <button class="week-nav-btn week-nav-now" v-if="weekOffset !== 0" @click="shiftWeek(0)" title="回到本周">本周</button>
        <button class="week-nav-btn" @click="shiftWeek(1)" title="下一周"><i class="fa-solid fa-chevron-right"></i></button>
      </div>
    </div>

    <div v-if="loading && !raw" class="loading-state">
      <div class="skeleton-pulse"></div>
      <p class="loading-text">加载课表中...</p>
    </div>

    <div v-else-if="error" class="error-state">
      <i class="fa-solid fa-circle-exclamation"></i>
      <p>{{ error }}</p>
      <button class="btn-retry" @click="loadData">重试</button>
    </div>

    <!-- ========== 周视图 ========== -->
    <div v-else-if="viewMode === 'week' && rows.length" class="timetable-scroll">
      <table class="timetable-table">
        <thead>
          <tr>
            <th class="corner-cell"></th>
            <th
              v-for="day in days"
              :key="day.value"
              class="day-header"
              :class="{ today: isToday(day.value), weekend: day.value === 6 || day.value === 7 }"
            >
              <span class="day-name">{{ day.label }}</span>
              <span class="day-date">{{ day.dateStr }}</span>
              <span v-if="day.holiday" class="day-tag tag-holiday" :title="day.holiday.name">休</span>
              <span v-else-if="day.adjustment" class="day-tag tag-adjust" :title="day.adjustment.note">调</span>
              <span v-else-if="!day.hasSchool" class="no-school-tag">无课</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, ri) in rows" :key="ri" :class="{ 'period-start': row.period }">
            <td class="period-cell">
              <span v-if="row.period" class="period-name">{{ row.period }}</span>
            </td>
            <td
              v-for="day in days"
              :key="day.value"
              class="class-cell"
              :class="{ today: isToday(day.value) }"
            >
              <button
                v-if="row.cells[day.value]"
                class="class-item week-class-item"
                :style="{ background: row.cells[day.value].bg, '--subject-color': row.cells[day.value].color }"
                :class="{ current: isCurrentClass(row.cells[day.value], day.value), adjusted: row.cells[day.value]._adjusted }"
                @click.stop="openWeekOverrideEditor(row.cells[day.value], day.value)"
                :title="cellTitle(row.cells[day.value])"
              >
                <span v-if="row.cells[day.value]._adjusted" class="week-adjust-tag">调</span>
                <span class="class-name">{{ row.cells[day.value].simplified }}</span>
                <span class="class-time">{{ formatTime(row.cells[day.value].start) }}</span>
                <i class="fa-solid fa-pen class-edit-icon"></i>
              </button>
              <button
                v-else
                class="empty-cell-add"
                @click.stop="openAddClassEditor(row, day.value)"
                title="添加课程"
                :aria-label="day.label + '添加课程'"
              ><i class="fa-solid fa-plus"></i></button>
            </td>
          </tr>
        </tbody>
      </table>

      <div class="legend">
        <div class="legend-title">科目图例</div>
        <div class="legend-grid">
          <div v-for="subj in legendSubjects" :key="subj.name" class="legend-item">
            <span class="legend-dot" :style="{ background: subj.color }"></span>
            <span class="legend-text">{{ subj.name }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ========== 当天视图 ========== -->
    <div v-else-if="viewMode === 'today' && raw" class="today-view">
      <!-- 节假日/调休横幅 -->
      <div v-if="todayHoliday" class="banner banner-holiday">
        <i class="fa-solid fa-umbrella-beach"></i>
        <span>今日放假 · {{ todayHoliday.name }}</span>
      </div>
      <div v-else-if="todayAdjustment" class="banner banner-adjust">
        <i class="fa-solid fa-shuffle"></i>
        <span>按{{ dayLabel(todayAdjustment.as_day) }}课表 · {{ todayAdjustment.note }}</span>
      </div>

      <!-- 下节课卡片 -->
      <div v-if="!todayHoliday" class="next-class-card" :class="nextClassInfo.status">
        <div class="next-class-header">
          <span class="next-class-label">{{ nextClassLabel }}</span>
          <span class="next-class-countdown" v-if="nextClassInfo.class">{{ nextClassCountdown }}</span>
        </div>
        <div v-if="nextClassInfo.class" class="next-class-body">
          <div
            class="next-class-subject"
            :style="{ background: hexToRgba(getSubjectColor(nextClassInfo.class.subject), 0.16), '--subject-color': getSubjectColor(nextClassInfo.class.subject) }"
          >{{ getSimplified(nextClassInfo.class.subject) }}</div>
          <div class="next-class-time">
            <span class="ncs-name">{{ nextClassInfo.class.subject }}</span>
            <span class="ncs-time">{{ formatTime(nextClassInfo.class.start_time) }} - {{ formatTime(nextClassInfo.class.end_time) }}</span>
          </div>
        </div>
        <div v-else class="next-class-empty">
          <i class="fa-solid fa-circle-check"></i>
          <span>今日课程已结束</span>
        </div>
      </div>

      <!-- 今日课节列表 -->
      <div v-if="!todayHoliday" class="today-list">
        <div class="today-list-header">
          <span>今日课节（{{ todayClassesWithOverride.length }}节）</span>
          <button v-if="hasOverrides" class="reset-overrides-btn" @click="resetOverrides">
            <i class="fa-solid fa-rotate-left"></i> 重置调课
          </button>
        </div>
        <div class="today-list-body">
          <div
            v-for="(cls, idx) in todayClassesWithOverride"
            :key="idx"
            class="today-item"
            :class="{
              ongoing: isOngoingClass(cls),
              upcoming: isUpcomingClass(cls),
              ended: isEndedClass(cls),
              adjusted: cls._adjusted
            }"
          >
            <div class="today-item-time">
              <span class="ti-time-start">{{ formatTime(cls.start_time) }}</span>
              <span class="ti-time-end">{{ formatTime(cls.end_time) }}</span>
            </div>
            <div
              class="today-item-subject"
              :style="{ background: hexToRgba(getSubjectColor(cls.subject), 0.16), '--subject-color': getSubjectColor(cls.subject) }"
            >
              <span class="ti-simplified">{{ getSimplified(cls.subject) }}</span>
              <span v-if="cls._adjusted" class="ti-adjusted-tag">调</span>
              <span v-if="isOngoingClass(cls)" class="ti-remaining">{{ remainingText(cls) }}</span>
              <div class="ti-progress" v-if="isOngoingClass(cls)">
                <div class="ti-progress-fill" :style="{ transform: 'scaleX(' + classProgress(cls) / 100 + ')' }"></div>
              </div>
            </div>
            <button class="today-item-edit" @click="openOverrideEditor(cls._overrideKey || buildClassKey(cls))" title="调课">
              <i class="fa-solid fa-pen"></i>
            </button>
          </div>
          <div v-if="!todayClassesWithOverride.length" class="today-empty">
            <i class="fa-solid fa-calendar-xmark"></i>
            <p>今日无课</p>
          </div>
        </div>
      </div>
    </div>

    <div v-else class="empty-state">
      <i class="fa-solid fa-calendar-xmark"></i>
      <p>今天没有课，好好享受这段自由时间吧</p>
    </div>

    <!-- ========== 调课编辑弹窗 ========== -->
    <div v-if="overrideEditor.open" class="override-editor-mask" @click.self="closeOverrideEditor">
      <div class="override-editor" ref="overrideDialog" role="dialog" aria-modal="true" aria-labelledby="timetable-editor-title" @keydown.esc.stop="closeOverrideEditor" @keydown.tab="trapOverrideFocus">
        <div class="oe-header">
          <span class="oe-title" id="timetable-editor-title">{{ overrideEditor.mode === 'insert' ? '添加课程' : '调课' }}<template v-if="overrideEditor.targetDate"> · {{ overrideEditor.targetDate.substring(5) }}</template><template v-else> · 今天</template><template v-if="overrideEditor.mode !== 'insert' && overrideEditor.origClass"> · {{ overrideEditor.origClass.subject }} {{ formatTime(overrideEditor.origClass.start_time) }}</template></span>
          <button class="oe-close" @click="closeOverrideEditor" aria-label="关闭调课编辑"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="oe-body">
          <div class="oe-field">
            <label>科目</label>
            <select ref="oeSubject" v-model="overrideEditor.form.subject" aria-label="科目">
              <option value="">-- 选择科目 --</option>
              <option v-for="s in raw.subjects" :key="s.name" :value="s.name">{{ s.name }}</option>
            </select>
          </div>
          <div class="oe-field-row">
            <div class="oe-field">
              <label>开始时间</label>
              <input type="time" v-model="overrideEditor.form.start_time" aria-label="开始时间">
            </div>
            <div class="oe-field">
              <label>结束时间</label>
              <input type="time" v-model="overrideEditor.form.end_time" aria-label="结束时间">
            </div>
          </div>
        </div>
        <div class="oe-actions">
          <button class="oe-btn oe-btn-delete" @click="deleteOverride" v-if="overrideEditor.key !== null">
            <i class="fa-solid fa-trash"></i> 删除此节
          </button>
          <button class="oe-btn oe-btn-insert" @click="insertOverrideAfter" v-if="overrideEditor.key !== null && overrideEditor.mode !== 'insert'">
            <i class="fa-solid fa-plus"></i> 后插一节
          </button>
          <button class="oe-btn oe-btn-save" @click="saveOverride">{{ overrideEditor.mode === 'insert' ? '添加' : '保存' }}</button>
          <button class="oe-btn oe-btn-cancel" @click="closeOverrideEditor">取消</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import AppNavBar from '@/components/AppNavBar.vue';
import api from '@/utils/api';
import {
  SUBJECT_COLORS,
  DAY_LABELS,
  PERIOD_ORDER,
  getPeriodKey,
  hexToRgba,
  formatTime,
  calcWeekNumber,
  getWeekMonday,
  getWeekDates,
  getWeekDateStrs,
  formatDateStr,
  jsDayToCompDay,
  getDayClasses,
  findHoliday,
  findAdjustment,
  getEffectiveDay,
  findNextClass,
  formatCountdown,
  timeStrToTodayMs,
  getSubjectColor,
  buildClassKey,
  loadOverrides,
  saveOverrides,
  clearOverrides,
  dedupeOverride,
  applyOverrides
} from './widgets/timetable-helpers';

// 构建周视图表格行
// overridesByDay: { [day]: 调课列表 } —— 构建前先应用到每天的 classes，
// 使 replace/delete/insert 在周视图一致生效（insert 的新课节自动落入对应时段行）
function buildTimetable(data, weekType, overridesByDay) {
  var subjectsMap = {};
  if (data && data.subjects) {
    data.subjects.forEach(function(s) {
      subjectsMap[s.name] = s;
    });
  }

  // 按天筛选当前周次适用的 schedule，并应用当天调课
  var dayClassLists = {};
  for (var d0 = 1; d0 <= 7; d0++) {
    dayClassLists[d0] = [];
  }
  if (data && data.schedules) {
    data.schedules.forEach(function(sch) {
      if (sch.weeks === 'all' || sch.weeks === weekType) {
        var overrides = (overridesByDay && overridesByDay[sch.enable_day]) || [];
        dayClassLists[sch.enable_day] = applyOverrides(sch.classes || [], overrides);
      }
    });
  }

  // 按天 -> 时段 -> 课节分组
  var dayPeriodClasses = {};
  for (var day = 1; day <= 7; day++) {
    dayPeriodClasses[day] = {};
    dayClassLists[day].forEach(function(cls) {
      var period = getPeriodKey(cls.start_time);
      if (!dayPeriodClasses[day][period]) dayPeriodClasses[day][period] = [];
      dayPeriodClasses[day][period].push(cls);
    });
    Object.keys(dayPeriodClasses[day]).forEach(function(p) {
      dayPeriodClasses[day][p].sort(function(a, b) {
        return (a.start_time || '').localeCompare(b.start_time || '');
      });
    });
  }

  // 找出每个时段的最大节次数
  var periodMaxSlots = {};
  PERIOD_ORDER.forEach(function(p) {
    var max = 0;
    for (var d = 1; d <= 7; d++) {
      var classes = dayPeriodClasses[d][p] || [];
      if (classes.length > max) max = classes.length;
    }
    periodMaxSlots[p] = max;
  });

  // 构建 rows
  var rows = [];
  PERIOD_ORDER.forEach(function(p) {
    if (periodMaxSlots[p] === 0) return;
    for (var slot = 0; slot < periodMaxSlots[p]; slot++) {
      var row = { period: slot === 0 ? p : '', periodKey: p, slotIndex: slot, cells: {} };
      for (var day2 = 1; day2 <= 7; day2++) {
        var classes = dayPeriodClasses[day2][p] || [];
        if (slot < classes.length) {
          var cls = classes[slot];
          var subj = subjectsMap[cls.subject] || { name: cls.subject, simplified_name: cls.subject };
          var color = getSubjectColor(cls.subject);
          row.cells[day2] = {
            subject: cls.subject,
            simplified: subj.simplified_name || cls.subject,
            start: cls.start_time,
            end: cls.end_time,
            color: color,
            bg: hexToRgba(color, 0.16),
            _adjusted: !!cls._adjusted,
            _overrideKey: cls._overrideKey || buildClassKey({ start_time: cls.start_time, subject: cls.subject }),
            _origKey: cls._origKey || null
          };
        } else {
          row.cells[day2] = null;
        }
      }
      rows.push(row);
    }
  });

  return rows;
}

// 构建图例：只展示当前课表中实际出现的科目
function buildLegend(data, weekType) {
  if (!data || !data.schedules) return [];
  var appeared = {};
  data.schedules.forEach(function(sch) {
    if (sch.weeks === 'all' || sch.weeks === weekType) {
      (sch.classes || []).forEach(function(cls) {
        appeared[cls.subject] = true;
      });
    }
  });
  var result = [];
  Object.keys(appeared).forEach(function(name) {
    result.push({
      name: name,
      color: getSubjectColor(name)
    });
  });
  result.sort(function(a, b) { return a.name.localeCompare(b.name, 'zh'); });
  return result;
}

export default {
  name: 'Timetable',
  components: { AppNavBar },
  data: function() {
    return {
      loading: false,
      error: '',
      raw: null,
      termStart: '',
      weekOffset: 0,          // 周视图偏移：0=本周，±N=前/后 N 周
      weekTypeOverride: null, // 手动切换单双周（null=按周次自动）
      showTermStartPicker: false,
      weekStamp: 0,           // 页面可见性变化时自增，驱动周日期重新计算
      overrideStamp: 0,       // 调课保存/删除后自增，驱动周视图与今日视图重算（localStorage 非响应式）
      nowTime: Date.now(),
      viewMode: 'week',
      // 调课编辑器（基于稳定 key 引用原课节，避免 idx 漂移）
      overrideEditor: {
        open: false,
        mode: 'replace',    // 'replace'=调既有课节 / 'insert'=空格新增一节
        key: null,          // 当前编辑课节的稳定 key（start_time|subject）；insert 模式为 null
        afterKey: null,     // insert 模式：插入位置锚点（前一节课的 key）
        origClass: null,    // 当前编辑的原课节对象（用于显示初始值）
        targetDate: null,   // 当前编辑的目标日期（YYYY-MM-DD）；null 表示今日视图
        form: {
          subject: '',
          start_time: '',
          end_time: ''
        }
      }
    };
  },
  computed: {
    // 周次与单双周（跟随周偏移推算；weekTypeOverride 为手动预览切换）
    weekNumber: function() {
      var _ = this.weekStamp;
      var monday = getWeekMonday(this.weekOffset);
      return calcWeekNumber(this.termStart, monday);
    },
    weekType: function() {
      if (this.weekTypeOverride) return this.weekTypeOverride;
      return (this.weekNumber % 2 === 1) ? 'odd' : 'even';
    },
    // 本周（或偏移周）各天日期
    weekDates: function() {
      var _ = this.weekStamp;
      return getWeekDates(this.weekOffset);
    },
    weekDateStrs: function() {
      var _ = this.weekStamp;
      return getWeekDateStrs(this.weekOffset);
    },
    days: function() {
      var hasSchool = {};
      if (this.raw && this.raw.schedules) {
        var self = this;
        this.raw.schedules.forEach(function(sch) {
          if (sch.weeks === 'all' || sch.weeks === self.weekType) {
            hasSchool[sch.enable_day] = true;
          }
        });
      }
      var result = [];
      for (var i = 1; i <= 7; i++) {
        var dateStr = this.weekDateStrs[i] || '';
        var holiday = findHoliday(dateStr, this.raw && this.raw.holidays);
        var adjustment = findAdjustment(dateStr, this.raw && this.raw.adjustments);
        result.push({
          value: i,
          label: DAY_LABELS[i],
          dateStr: this.weekDates[i] || '',
          hasSchool: !!hasSchool[i],
          holiday: holiday,
          adjustment: adjustment
        });
      }
      return result;
    },
    rows: function() {
      if (!this.raw) return [];
      var _ = this.weekStamp; // 触发 weekDateStrs 依赖（页面可见性变化时重新计算）
      var __ = this.overrideStamp; // 调课变更后强制重算
      // 批量加载本周 7 天的调课，构建时应用到每天的 classes
      var overridesByDay = {};
      for (var d = 1; d <= 7; d++) {
        var dateStr = this.weekDateStrs[d];
        overridesByDay[d] = dateStr ? loadOverrides(dateStr) : [];
      }
      return buildTimetable(this.raw, this.weekType, overridesByDay);
    },
    legendSubjects: function() {
      return buildLegend(this.raw, this.weekType);
    },
    todayLabel: function() {
      var d = new Date();
      var day = d.getDay();
      var label = day === 0 ? '周日' : DAY_LABELS[day];
      return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + label;
    },
    // 今日日期字符串 'YYYY-MM-DD'
    todayDateStr: function() {
      return formatDateStr(new Date());
    },
    // 今日是节假日？
    todayHoliday: function() {
      if (!this.raw || !this.raw.holidays) return null;
      return findHoliday(this.todayDateStr, this.raw.holidays);
    },
    // 今日是调休日？
    todayAdjustment: function() {
      if (!this.raw || !this.raw.adjustments) return null;
      return findAdjustment(this.todayDateStr, this.raw.adjustments);
    },
    // 今日实际上课的 day 值（考虑调休）
    todayEffectiveDay: function() {
      var jsDay = new Date().getDay();
      var eff = getEffectiveDay(jsDay, this.todayDateStr, this.raw && this.raw.adjustments, this.weekType);
      return eff.day;
    },
    // 今日原始课表（不考虑调课覆盖）
    todayBaseClasses: function() {
      if (!this.raw) return [];
      if (this.todayHoliday) return [];
      var eff = getEffectiveDay(new Date().getDay(), this.todayDateStr, this.raw.adjustments, this.weekType);
      return getDayClasses(this.raw, eff.day, eff.weekType);
    },
    // 今日调课数据
    todayOverrides: function() {
      var _ = this.overrideStamp; // 调课变更后强制重算
      return loadOverrides(this.todayDateStr);
    },
    // 是否有调课
    hasOverrides: function() {
      return this.todayOverrides.length > 0;
    },
    // 应用调课后的今日课表
    todayClassesWithOverride: function() {
      return applyOverrides(this.todayBaseClasses, this.todayOverrides);
    },
    // 下节课信息
    nextClassInfo: function() {
      var _ = this.nowTime; // 触发响应
      return findNextClass(this.todayClassesWithOverride, this.nowTime);
    },
    nextClassLabel: function() {
      var status = this.nextClassInfo.status;
      if (status === 'ongoing') return '正在进行';
      if (status === 'upcoming') return '下节课';
      return '今日课程';
    },
    nextClassCountdown: function() {
      var info = this.nextClassInfo;
      if (!info.class) return '';
      if (info.status === 'ongoing') return '进行中';
      if (info.status === 'upcoming') {
        var targetMs = timeStrToTodayMs(info.class.start_time);
        return formatCountdown(targetMs, this.nowTime);
      }
      return '';
    }
  },
  watch: {
    'overrideEditor.open': function(open) {
      var self = this;
      if (open) {
        self._editorReturnFocus = document.activeElement;
        self.$nextTick(function() {
          var dialog = self.$refs.overrideDialog;
          var field = dialog && dialog.querySelector('select');
          if (field && self.overrideEditor.open) field.focus();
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
    // 不缓存：每次进入页面都重新请求后端
    this.termStart = localStorage.getItem('timetable_term_start') || this.guessTermStart();
    this.loadData();
    // 每分钟刷新当前时间，用于高亮"正在上的课"和下节课倒计时
    var self = this;
    this._timer = setInterval(function() { self.nowTime = Date.now(); }, 60000);
    // 页面重新可见时重新加载（不使用轮询，符合项目约定）
    this._visibilityHandler = function() {
      if (!document.hidden) {
        self.weekStamp++;  // 驱动周日期/周次重算（跨天/跨周场景）
        self.loadData();
      }
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);
  },
  beforeDestroy: function() {
    if (this._timer) clearInterval(this._timer);
    if (this._visibilityHandler) {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
    }
  },
  methods: {
    // Tab 在当前弹窗内循环，关闭后回到原操作入口。
    trapOverrideFocus: function(e) {
      var dialog = this.$refs.overrideDialog;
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
    loadData: function() {
      var self = this;
      self.loading = true;
      self.error = '';
      api.get('/timetable').then(function(res) {
        self.loading = false;
        if (res.data && res.data.code === 200) {
          self.raw = res.data.data;
        } else {
          self.error = (res.data && res.data.message) || '加载课表失败';
        }
      }).catch(function(err) {
        self.loading = false;
        self.error = '网络错误：' + (err && err.message ? err.message : '请求失败');
      });
    },
    // 周次切换：-1 上一周 / 0 回本周 / 1 下一周
    shiftWeek: function(delta) {
      this.weekOffset = (delta === 0) ? 0 : this.weekOffset + delta;
      this.weekTypeOverride = null;  // 切周后按该周周次自动定单双周
    },
    toggleWeekType: function() {
      this.weekTypeOverride = (this.weekType === 'odd') ? 'even' : 'odd';
    },
    onTermStartChange: function() {
      localStorage.setItem('timetable_term_start', this.termStart);
      this.weekTypeOverride = null;
    },
    guessTermStart: function() {
      var now = new Date();
      var year = now.getFullYear();
      if (now.getMonth() < 8) year = year - 1;
      return year + '-09-01';
    },
    isToday: function(dayValue) {
      // 仅本周（offset=0）才高亮"今天"列
      if (this.weekOffset !== 0) return false;
      var target = jsDayToCompDay(new Date().getDay());
      return target === dayValue;
    },
    isCurrentClass: function(cell, dayValue) {
      if (!cell || !this.isToday(dayValue)) return false;
      var _ = this.nowTime;
      var now = new Date();
      var minutes = now.getHours() * 60 + now.getMinutes();
      var sp = cell.start.split(':');
      var ep = cell.end.split(':');
      var s = parseInt(sp[0], 10) * 60 + parseInt(sp[1], 10);
      var e = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
      return minutes >= s && minutes <= e;
    },
    dayLabel: function(dayValue) {
      return DAY_LABELS[dayValue] || '';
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
    formatTime: function(t) { return formatTime(t); },
    hexToRgba: function(hex, alpha) { return hexToRgba(hex, alpha); },
    getSubjectColor: function(name) { return getSubjectColor(name); },
    // 判断今日课节状态
    isOngoingClass: function(cls) {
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
    isUpcomingClass: function(cls) {
      var _ = this.nowTime;
      if (!cls || !cls.start_time) return false;
      if (this.isOngoingClass(cls)) return false;
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var sp = cls.start_time.split(':');
      var s = parseInt(sp[0], 10) * 60 + parseInt(sp[1], 10);
      return nowMin < s;
    },
    isEndedClass: function(cls) {
      if (!cls || !cls.end_time) return false;
      if (this.isOngoingClass(cls)) return false;
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var ep = cls.end_time.split(':');
      var e = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
      return nowMin > e;
    },
    // 进行中课程的进度百分比（0-100）
    classProgress: function(cls) {
      var _ = this.nowTime;
      if (!cls || !cls.start_time || !cls.end_time) return 0;
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var sp = cls.start_time.split(':');
      var ep = cls.end_time.split(':');
      var s = parseInt(sp[0], 10) * 60 + parseInt(sp[1], 10);
      var e = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
      if (e <= s) return 0;
      var pct = Math.round(((nowMin - s) / (e - s)) * 100);
      return Math.max(0, Math.min(100, pct));
    },
    // 进行中课程的剩余时间文案
    remainingText: function(cls) {
      var _ = this.nowTime;
      if (!cls || !cls.end_time) return '';
      var now = new Date();
      var nowMin = now.getHours() * 60 + now.getMinutes();
      var ep = cls.end_time.split(':');
      var e = parseInt(ep[0], 10) * 60 + parseInt(ep[1], 10);
      var remain = e - nowMin;
      if (remain <= 0) return '即将下课';
      return '剩 ' + remain + ' 分钟';
    },
    // ===== 调课编辑器（基于稳定 key，避免 idx 漂移）=====
    buildClassKey: function(cls) { return buildClassKey(cls); },
    openOverrideEditor: function(key) {
      // 优先在原始课表中查找（保证调课基准一致）
      var cls = null;
      for (var i = 0; i < this.todayBaseClasses.length; i++) {
        if (buildClassKey(this.todayBaseClasses[i]) === key) {
          cls = this.todayBaseClasses[i];
          break;
        }
      }
      // 兜底：在已调课的列表中查（用户点击了被 replace 过的节）
      if (!cls) {
        for (var j = 0; j < this.todayClassesWithOverride.length; j++) {
          if (buildClassKey(this.todayClassesWithOverride[j]) === key) {
            cls = this.todayClassesWithOverride[j];
            break;
          }
        }
      }
      if (!cls) return;
      this.overrideEditor.mode = 'replace';
      this.overrideEditor.key = key;
      this.overrideEditor.origClass = cls;
      this.overrideEditor.targetDate = null; // 今日视图：targetDate 留空，回退到 todayDateStr
      this.overrideEditor.form.subject = cls.subject || '';
      this.overrideEditor.form.start_time = formatTime(cls.start_time);
      this.overrideEditor.form.end_time = formatTime(cls.end_time);
      this.overrideEditor.open = true;
    },
    // 周视图调课入口：cell 是 buildTimetable 构建的单元格对象（字段为 start/end）
    openWeekOverrideEditor: function(cell, dayValue) {
      if (!cell) return;
      var targetDate = this.weekDateStrs[dayValue] || this.todayDateStr;
      // 优先用 _origKey（已被 replace 过的 cell），否则用当前值构造 key
      // 这样再次编辑已调课的节时，仍能引用原课节，避免 key 漂移
      var key = cell._origKey || buildClassKey({ start_time: cell.start, subject: cell.subject });
      this.overrideEditor.mode = 'replace';
      this.overrideEditor.key = key;
      this.overrideEditor.origClass = {
        subject: cell.subject,
        start_time: cell.start,
        end_time: cell.end
      };
      this.overrideEditor.targetDate = targetDate;
      this.overrideEditor.form.subject = cell.subject || '';
      this.overrideEditor.form.start_time = formatTime(cell.start);
      this.overrideEditor.form.end_time = formatTime(cell.end);
      this.overrideEditor.open = true;
    },
    // 格子悬浮提示：完整科目名 + 时间段
    cellTitle: function(cell) {
      if (!cell) return '';
      return cell.subject + ' ' + formatTime(cell.start) + '-' + formatTime(cell.end) + '（点击调课）';
    },
    // 周视图空格子：新增一节（insert 模式，锚定到上方最近一节课之后）
    openAddClassEditor: function(row, dayValue) {
      var targetDate = this.weekDateStrs[dayValue] || this.todayDateStr;
      // 从当前行向上找同列最近一节课，作为插入锚点与默认开始时间
      var rows = this.rows;
      var rowIdx = rows.indexOf(row);
      var anchor = null;
      for (var i = rowIdx - 1; i >= 0; i--) {
        if (rows[i].cells[dayValue]) { anchor = rows[i].cells[dayValue]; break; }
      }
      this.overrideEditor.mode = 'insert';
      this.overrideEditor.key = null;
      this.overrideEditor.afterKey = anchor ? anchor._overrideKey : null;
      this.overrideEditor.origClass = null;
      this.overrideEditor.targetDate = targetDate;
      this.overrideEditor.form.subject = '';
      this.overrideEditor.form.start_time = anchor ? formatTime(anchor.end) : '';
      this.overrideEditor.form.end_time = '';
      this.overrideEditor.open = true;
      var self = this;
      this.$nextTick(function() {
        if (self.$refs.oeSubject) self.$refs.oeSubject.focus();
      });
    },
    closeOverrideEditor: function() {
      this.overrideEditor.open = false;
      this.overrideEditor.mode = 'replace';
      this.overrideEditor.key = null;
      this.overrideEditor.afterKey = null;
      this.overrideEditor.origClass = null;
      this.overrideEditor.targetDate = null;
      this.overrideEditor.form.subject = '';
      this.overrideEditor.form.start_time = '';
      this.overrideEditor.form.end_time = '';
    },
    saveOverride: function() {
      if (this.overrideEditor.mode === 'insert') {
        this.saveInsertOverride();
        return;
      }
      if (!this.overrideEditor.key) return;
      var form = this.overrideEditor.form;
      if (!form.subject) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请选择科目', type: 'warning' });
        return;
      }
      var startTime = form.start_time.length === 5 ? form.start_time + ':00' : form.start_time;
      var endTime = form.end_time.length === 5 ? form.end_time + ':00' : form.end_time;
      // 周视图调课用 targetDate，今日视图回退到 todayDateStr
      var targetDate = this.overrideEditor.targetDate || this.todayDateStr;
      var overrides = loadOverrides(targetDate);
      var newOverride = {
        key: this.overrideEditor.key,
        action: 'replace',
        subject: form.subject,
        start_time: startTime,
        end_time: endTime
      };
      overrides = dedupeOverride(overrides, newOverride);
      saveOverrides(targetDate, overrides);
      this.overrideStamp++;
      this.closeOverrideEditor();
      this.$store.commit('toast/SHOW_TOAST', { message: '调课已保存', type: 'success' });
    },
    // insert 模式保存（周视图空格新增）
    saveInsertOverride: function() {
      var form = this.overrideEditor.form;
      if (!form.subject) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请选择科目', type: 'warning' });
        return;
      }
      var startTime = form.start_time.length === 5 ? form.start_time + ':00' : form.start_time;
      var endTime = form.end_time.length === 5 ? form.end_time + ':00' : form.end_time;
      if (!startTime || !endTime) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请填写开始和结束时间', type: 'warning' });
        return;
      }
      var targetDate = this.overrideEditor.targetDate || this.todayDateStr;
      var overrides = loadOverrides(targetDate);
      var newOverride = {
        key: buildClassKey({ start_time: startTime, subject: form.subject }),
        action: 'insert',
        subject: form.subject,
        start_time: startTime,
        end_time: endTime,
        afterKey: this.overrideEditor.afterKey  // null = 追加到当天末尾
      };
      overrides = dedupeOverride(overrides, newOverride);
      saveOverrides(targetDate, overrides);
      this.overrideStamp++;
      this.closeOverrideEditor();
      this.$store.commit('toast/SHOW_TOAST', { message: '已添加课程', type: 'success' });
    },
    deleteOverride: function() {
      if (!this.overrideEditor.key) return;
      var targetDate = this.overrideEditor.targetDate || this.todayDateStr;
      var overrides = loadOverrides(targetDate);
      overrides = dedupeOverride(overrides, {
        key: this.overrideEditor.key,
        action: 'delete'
      });
      saveOverrides(targetDate, overrides);
      this.overrideStamp++;
      this.closeOverrideEditor();
      this.$store.commit('toast/SHOW_TOAST', { message: '已删除该节调课', type: 'success' });
    },
    insertOverrideAfter: function() {
      if (!this.overrideEditor.key) return;
      var form = this.overrideEditor.form;
      if (!form.subject) {
        this.$store.commit('toast/SHOW_TOAST', { message: '请选择科目', type: 'warning' });
        return;
      }
      var startTime = form.start_time.length === 5 ? form.start_time + ':00' : form.start_time;
      var endTime = form.end_time.length === 5 ? form.end_time + ':00' : form.end_time;
      var targetDate = this.overrideEditor.targetDate || this.todayDateStr;
      var overrides = loadOverrides(targetDate);
      // insert：afterKey 引用插入位置，key 用新课节的稳定标识
      var newOverride = {
        key: buildClassKey({ start_time: startTime, subject: form.subject }),
        action: 'insert',
        subject: form.subject,
        start_time: startTime,
        end_time: endTime,
        afterKey: this.overrideEditor.key
      };
      overrides = dedupeOverride(overrides, newOverride);
      saveOverrides(targetDate, overrides);
      this.overrideStamp++;
      this.closeOverrideEditor();
      this.$store.commit('toast/SHOW_TOAST', { message: '已插入新课节', type: 'success' });
    },
    resetOverrides: function() {
      var self = this;
      this.$modal.confirm('确定要清除今日所有调课吗？').then(function(ok) {
        if (!ok) return;
        clearOverrides(self.todayDateStr);
        self.overrideStamp++;
        self.closeOverrideEditor();
        self.$store.commit('toast/SHOW_TOAST', { message: '已清除今日调课', type: 'success' });
      });
    }
  }
};
</script>

<style scoped>
.timetable-page, .timetable-page * { box-sizing: border-box; }
.timetable-page {
  position: relative; width: 100%; height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--bg-primary, var(--bg-color)); color: var(--text-primary); letter-spacing: 0; }
.timetable-page button { min-width: 44px; min-height: 44px; font-family: inherit; cursor: pointer; transition: transform .16s ease, opacity .16s ease; }
.timetable-page button:focus, .timetable-page input:focus, .timetable-page select:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.timetable-page button:disabled { opacity: .5; cursor: default; }
.timetable-toolbar { flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 20px 8px; }
.nav-actions { display: flex; align-items: center; }
.view-toggle { display: flex; padding: 3px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); }
.view-toggle-btn { min-width: 56px; padding: 8px 18px; border: 0; border-radius: var(--ci-radius-control, 999px); color: var(--ci-secondary-text); background: transparent; font-size: 15px; font-weight: 600; }
.view-toggle-btn + .view-toggle-btn { margin-left: 4px; }
.view-toggle-btn.active { color: var(--ci-link-text); background: var(--card-bg); box-shadow: 0 1px 5px rgba(25, 35, 50, .08); }
.week-toggle { margin-left: 12px; padding: 8px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--card-bg); color: var(--ci-link-text); font-size: 15px; font-weight: 600; }
.week-toggle.odd { border-color: rgba(var(--danger-rgb), .3); color: var(--text-primary); }
.week-toggle.even { border-color: rgba(var(--primary-rgb), .3); }
.today-info { margin-left: 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; text-align: right; }
.status-bar { flex-shrink: 0; display: flex; align-items: center; flex-wrap: wrap; margin: 0 20px 12px; padding: 4px 8px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--ci-sidebar-bg); }
.week-info { display: flex; align-items: center; padding: 6px 8px; border: 0; border-radius: var(--ci-radius-row, 12px); background: transparent; color: var(--text-primary); text-align: left; }
.week-info > * + * { margin-left: 6px; }
.week-num { font-size: 17px; line-height: 24px; font-weight: 600; }
.week-sep, .edit-icon { color: var(--ci-secondary-text); }
.week-type-label, .week-offset-tag { font-size: 13px; line-height: 20px; padding: 2px 8px; border-radius: var(--ci-radius-control, 999px); background: var(--card-bg); color: var(--ci-secondary-text); }
.week-offset-tag { color: var(--ci-link-text); }
.edit-icon { font-size: 13px; }
.term-picker { display: flex; flex-wrap: wrap; align-items: center; min-width: 0; }
.picker-label { margin: 0 8px; color: var(--ci-secondary-text); font-size: 13px; }
.term-picker input { min-height: 44px; min-width: 0; padding: 8px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); background: var(--card-bg); color: var(--text-primary); font-family: inherit; font-size: 16px; }
.picker-confirm { margin-left: 8px; padding: 8px 12px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-action-fill); color: #fff; font-size: 15px; }
.week-nav { display: flex; align-items: center; margin-left: auto; }
.week-nav-btn { min-width: 44px; padding: 8px 12px; border: 0; border-radius: var(--ci-radius-control, 999px); background: transparent; color: var(--ci-link-text); font-size: 15px; }
.week-nav-btn + .week-nav-btn { margin-left: 4px; }
.week-nav-now { background: var(--card-bg); font-weight: 600; }
/* 横向滚动保留可读列宽，日期表头与时段列各自固定。 */
.timetable-scroll { flex: 1; min-height: 0; overflow: auto; margin: 0 20px 20px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); -webkit-overflow-scrolling: touch; }
.timetable-table { border-collapse: separate; border-spacing: 0; width: 100%; min-width: 700px; table-layout: fixed; }
.corner-cell, .day-header { position: sticky; top: 0; z-index: 2; height: 62px; padding: 8px 4px; border-bottom: 1px solid var(--ci-divider); background: var(--card-bg); text-align: center; }
.corner-cell { left: 0; z-index: 4; width: 56px; border-right: 1px solid var(--ci-divider); background: var(--ci-sidebar-bg); }
.day-name { display: block; font-size: 15px; line-height: 24px; font-weight: 600; color: var(--text-primary); }
.day-date { display: block; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); font-variant-numeric: tabular-nums; }
.day-header.today { background: var(--ci-sidebar-selected); }
.day-header.today .day-name { color: var(--ci-link-text); }
.no-school-tag { display: block; color: var(--ci-secondary-text); font-size: 13px; line-height: 18px; }
.day-tag { position: absolute; top: 4px; right: 4px; width: 20px; height: 20px; border-radius: 50%; font-size: 12px; line-height: 20px; font-weight: 600; color: #fff; }
.tag-holiday { background: var(--danger-color); }
.tag-adjust { background: var(--ci-action-fill); }
.period-cell { position: sticky; left: 0; z-index: 1; width: 56px; text-align: center; padding: 4px; border-right: 1px solid var(--ci-divider); background: var(--ci-sidebar-bg); }
.period-name { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); font-weight: 600; }
.class-cell { height: 64px; padding: 4px; border-bottom: 1px solid var(--ci-divider); vertical-align: top; text-align: center; }
.class-cell.today { background: var(--bg-secondary, var(--bg-color)); }
.period-start .class-cell, .period-start .period-cell { border-top: 1px solid var(--ci-divider); }
.class-item { position: relative; width: 100%; min-height: 54px; height: 100%; padding: 6px 4px; display: flex; flex-direction: column; align-items: center; justify-content: center; border: 0; border-left: 3px solid var(--subject-color, var(--primary-color)); border-radius: var(--ci-radius-row, 12px); color: var(--text-primary); }
.class-item.current { box-shadow: inset 0 0 0 2px var(--ci-link-text); }
.class-item.adjusted { border-top: 1px dashed var(--ci-secondary-text); }
.class-name { max-width: 100%; font-size: 16px; line-height: 22px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.class-time { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); font-variant-numeric: tabular-nums; }
.class-edit-icon { position: absolute; top: 6px; right: 6px; font-size: 10px; opacity: 0; pointer-events: none; }
.class-item:hover .class-edit-icon, .class-item:focus .class-edit-icon { opacity: 1; }
.week-adjust-tag { position: absolute; top: 2px; left: 2px; padding: 0 3px; border-radius: var(--radius-xs); font-size: 11px; line-height: 16px; background: var(--card-bg); color: var(--ci-secondary-text); }
.empty-cell-add { width: 100%; height: 100%; min-height: 54px; display: flex; align-items: center; justify-content: center; border: 1px dashed var(--ci-divider); border-radius: var(--ci-radius-row, 12px); background: transparent; color: var(--ci-secondary-text); font-size: 13px; }
.empty-cell-add:hover { background: var(--ci-sidebar-selected); color: var(--ci-link-text); }
.legend { padding: 12px 16px 16px; }
.legend-title { margin-bottom: 8px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); font-weight: 600; }
.legend-grid { display: flex; flex-wrap: wrap; margin: -4px -8px; }
.legend-item { display: flex; align-items: center; margin: 4px 8px; }
.legend-dot { flex-shrink: 0; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; }
.legend-text { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
/* 日视图用紧凑概览与课节清单并排，600px 高度优先留给课程。 */
.today-view { flex: 1; min-height: 0; display: grid; grid-template-columns: 240px minmax(0, 1fr); grid-gap: 16px; align-content: start; align-items: start; overflow-y: auto; padding: 0 20px 20px; -webkit-overflow-scrolling: touch; }
.banner { grid-column: 1 / -1; display: flex; align-items: center; padding: 12px 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); background: var(--card-bg); color: var(--text-primary); font-size: 15px; line-height: 24px; }
.banner i { color: var(--ci-link-text); margin-right: 10px; font-size: 18px; }
.next-class-card { grid-column: 1; min-width: 0; padding: 16px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--ci-sidebar-bg); }
.next-class-card.ongoing { border-color: var(--success-color); }
.next-class-card.upcoming { border-color: var(--ci-link-text); }
.next-class-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.next-class-label { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); font-weight: 600; }
.next-class-countdown { font-size: 15px; line-height: 24px; font-weight: 600; color: var(--ci-link-text); }
.next-class-body { display: flex; align-items: center; }
.next-class-subject { flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 52px; height: 52px; margin-right: 12px; border: 1px solid var(--subject-color); border-radius: var(--ci-radius-row, 12px); color: var(--text-primary); font-size: 22px; font-weight: 600; }
.next-class-time { display: flex; flex-direction: column; min-width: 0; }
.ncs-name { font-size: 20px; line-height: 28px; font-weight: 600; overflow-wrap: break-word; }
.ncs-time { margin-top: 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.next-class-empty { display: flex; align-items: center; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.next-class-empty i { margin-right: 8px; color: var(--ci-link-text); font-size: 22px; }
.today-list { grid-column: 2; min-width: 0; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); padding: 8px 12px; background: var(--card-bg); }
.today-list-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: 4px 4px 8px; min-height: 44px; font-size: 15px; line-height: 24px; font-weight: 600; }
.reset-overrides-btn { padding: 8px 12px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); color: var(--ci-link-text); font-size: 13px; }
.today-item { display: flex; align-items: center; min-width: 0; padding: 10px 0; border-top: 1px solid var(--ci-divider); position: relative; }
.today-item-time { width: 56px; flex-shrink: 0; display: flex; flex-direction: column; color: var(--text-primary); font-size: 13px; line-height: 20px; font-variant-numeric: tabular-nums; }
.ti-time-end { color: var(--ci-secondary-text); }
.today-item-subject { flex: 1; min-width: 0; position: relative; display: flex; flex-wrap: wrap; align-items: center; padding: 8px 12px; min-height: 44px; border-left: 3px solid var(--subject-color); border-radius: var(--ci-radius-row, 12px); color: var(--text-primary); }
.today-item.ongoing .today-item-subject { box-shadow: inset 0 0 0 1px var(--success-color); }
.today-item.ended .ti-simplified { color: var(--ci-secondary-text); }
.ti-simplified { font-size: 17px; line-height: 24px; font-weight: 600; }
.ti-adjusted-tag { padding: 1px 6px; margin-left: 8px; border-radius: var(--ci-radius-control, 999px); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 12px; line-height: 18px; }
.ti-remaining { margin-left: auto; padding-left: 8px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.ti-progress { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; overflow: hidden; border-radius: 0 0 var(--ci-radius-row, 12px) var(--ci-radius-row, 12px); background: var(--ci-divider); }
.ti-progress-fill { width: 100%; height: 100%; transform-origin: left center; background: var(--success-color); transition: transform .3s ease; }
.today-item-edit { flex-shrink: 0; width: 44px; margin-left: 4px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ci-link-text); font-size: 14px; }
.today-empty { text-align: center; color: var(--ci-secondary-text); padding: 24px 8px; }
.today-empty i { color: var(--ci-link-text); font-size: 30px; }
.today-empty p { font-size: 15px; line-height: 24px; }
.loading-state, .error-state, .empty-state { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 20px; text-align: center; color: var(--ci-secondary-text); }
.loading-state p, .error-state p, .empty-state p { margin: 12px 0; font-size: 15px; line-height: 24px; }
.error-state i, .empty-state i { color: var(--ci-link-text); font-size: 36px; }
.skeleton-pulse { width: 44px; height: 44px; border: 3px solid var(--ci-divider); border-top-color: var(--ci-link-text); border-radius: 50%; animation: timetable-spin .9s linear infinite; }
@keyframes timetable-spin { to { transform: rotate(360deg); } }
.btn-retry { padding: 8px 20px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-action-fill); color: #fff; font-size: 15px; }
/* 弹窗头尾固定，缩短的视口仍可滚动科目与时间字段。 */
.override-editor-mask { position: fixed; top: 0; right: 0; bottom: 0; left: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, .38); }
.override-editor { display: flex; flex-direction: column; min-height: 0; width: 100%; max-width: 480px; max-height: 100%; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-panel, 28px); overflow: hidden; background: var(--card-bg); box-shadow: 0 16px 56px rgba(0, 0, 0, .2); }
.oe-header { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding: 10px 12px 10px 20px; border-bottom: 1px solid var(--ci-divider); }
.oe-title { min-width: 0; padding-right: 8px; font-size: 18px; line-height: 26px; font-weight: 600; overflow-wrap: break-word; }
.oe-close { flex-shrink: 0; width: 44px; padding: 0; border: 0; border-radius: 50%; background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); font-size: 18px; }
.oe-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 20px 4px; -webkit-overflow-scrolling: touch; }
.oe-field { flex: 1; min-width: 0; margin-bottom: 14px; }
.oe-field-row { display: flex; }
.oe-field-row .oe-field + .oe-field { margin-left: 12px; }
.oe-field label { display: block; margin-bottom: 6px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.oe-field select, .oe-field input { display: block; width: 100%; min-width: 0; min-height: 44px; padding: 10px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); background: var(--bg-secondary, var(--bg-color)); color: var(--text-primary); font-family: inherit; font-size: 16px; line-height: 24px; }
.oe-actions { flex-shrink: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-gap: 8px; padding: 12px 20px 16px; border-top: 1px solid var(--ci-divider); }
.oe-btn { padding: 8px 12px; border: 0; border-radius: var(--ci-radius-control, 999px); font-size: 15px; line-height: 24px; font-weight: 600; background: var(--ci-sidebar-bg); color: var(--ci-link-text); }
.oe-btn-save { background: var(--ci-action-fill); color: #fff; }
.oe-btn-delete { color: var(--danger-color); }
@media (max-width: 699px) {
  .timetable-toolbar { padding: 0 12px 8px; flex-wrap: wrap; }
  .today-info { margin: 8px 0 0; width: 100%; text-align: left; }
  .status-bar { margin-right: 12px; margin-left: 12px; }
  .week-info { padding-right: 0; padding-left: 0; }
  .week-num { font-size: 15px; }
  .week-type-label { padding: 2px 6px; }
  .week-offset-tag { padding: 2px 4px; }
  .term-picker { width: 100%; }
  .term-picker input { flex: 1; width: 120px; }
  .picker-label { margin-left: 0; }
  .timetable-scroll { margin: 0 12px 12px; }
  .today-view { display: block; padding: 0 12px 12px; }
  .today-view > * + * { margin-top: 12px; }
  .next-class-card { padding: 14px; }
  .today-list { padding: 8px; }
  .week-nav { flex-shrink: 0; }
}
@media (max-height: 420px) { .override-editor-mask { padding: 8px 16px; } .oe-header { padding-top: 6px; padding-bottom: 6px; } .oe-actions { padding-top: 8px; padding-bottom: 8px; } }
@media (prefers-reduced-motion: reduce) { .timetable-page button, .ti-progress-fill { transition: none; } .skeleton-pulse { animation: none; } }

/* 周/日与周次本身占据首行内容，不为返回另留整行。 */
.timetable-toolbar { min-height: 56px; padding-top: 4px; padding-left: 76px; flex-wrap: wrap; box-sizing: border-box; }
.timetable-toolbar > .nav-actions { flex-wrap: wrap; min-width: 0; }

</style>
