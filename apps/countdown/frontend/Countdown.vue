<template>
  <div class="countdown-page">
    <AppNavBar title="倒数日">
      <template slot="actions">
        <div class="nav-actions">
          <button class="nav-btn today-nav-btn" @click="goToToday" title="跳到今天">
            <i class="fa-solid fa-calendar-day"></i>
          </button>
          <button class="nav-btn add-nav-btn" @click="openEditor(null)" title="新建倒数日">
            <i class="fa-solid fa-plus"></i>
          </button>
        </div>
      </template>
    </AppNavBar>

    <div class="countdown-body scrollbar-thin">
      <!-- 加载中 -->
      <div v-if="loading && !events.length && !linkedCalendarEvents.length" class="state-block" role="status">
        <div class="state-spinner"></div>
        <p class="state-text">加载中...</p>
      </div>

      <!-- 错误 -->
      <div v-else-if="error" class="state-block">
        <i class="fa-solid fa-circle-exclamation state-icon"></i>
        <p class="state-text">{{ error }}</p>
        <button class="state-retry" @click="loadData">重试</button>
      </div>

      <!-- 空状态 -->
      <div v-else-if="!events.length && !linkedCalendarEvents.length" class="state-block">
        <i class="fa-solid fa-hourglass-half state-icon empty-icon"></i>
        <p class="state-text">还没有倒数日</p>
        <p class="state-sub">点右上角 ＋，给值得期待的日子起个名字</p>
        <button class="state-retry" @click="openEditor(null)">添加倒数日</button>
      </div>

      <template v-else>
        <!-- ========== 搜索 ========== -->
        <div class="search-bar" v-if="events.length || linkedCalendarEvents.length">
          <i class="fa-solid fa-magnifying-glass"></i>
          <input
            v-model="searchQuery"
            placeholder="搜索标题或备注"
            class="search-input"
            aria-label="搜索倒数日标题或备注"
          />
          <button v-if="searchQuery" class="search-clear" @click="searchQuery = ''" aria-label="清除搜索">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <!-- 置顶内容跟随搜索与分类，单项使用完整阅读宽度。 -->
        <div v-if="pinnedEvents.length" class="pinned-section">
          <div class="section-label">
            <i class="fa-solid fa-thumbtack"></i>
            <h2>置顶日程</h2>
            <span class="section-count">{{ pinnedEvents.length }} 项</span>
          </div>
          <div class="pinned-scroll" :class="{ 'single-pinned': pinnedEvents.length === 1 }">
            <div
              v-for="ev in pinnedEvents"
              :key="ev.id"
              class="pinned-card"
              role="button"
              tabindex="0"
              :aria-label="'编辑倒数日：' + ev.title"
              :style="{ '--card-color': getEventColor(ev) }"
              @click="openEditor(ev)"
              @keydown.enter.self.prevent="openEditor(ev)"
              @keydown.space.self.prevent="openEditor(ev)"
            >
              <div class="pc-header">
                <div class="pc-identity">
                  <span class="pc-icon">{{ getEventIcon(ev) }}</span>
                  <span class="pc-category">{{ getCategoryLabel(ev) }}</span>
                </div>
                <div class="pc-header-right">
                  <span v-if="isRepeat(ev)" class="pc-repeat" title="重复事件">
                    <i class="fa-solid fa-arrows-rotate"></i>
                  </span>
                  <button class="pc-unpin-btn" @click.stop="togglePin(ev)" title="取消置顶" :aria-label="'取消置顶：' + ev.title">
                    <i class="fa-solid fa-thumbtack"></i>
                  </button>
                </div>
              </div>
              <div class="pc-content">
                <div class="pc-summary">
                  <h3 class="pc-title">{{ ev.title }}</h3>
                  <div class="pc-date">{{ formatPinnedDate(getEffectiveDate(ev)) }}{{ repeatLabel(ev) }}</div>
                  <p class="pc-note" v-if="ev.note">{{ ev.note }}</p>
                </div>
                <div class="pc-countdown" :class="getCountdown(ev).status">
                  <span class="pc-countdown-label">{{ getCountdown(ev).status === 'past' ? '已经过去' : (getCountdown(ev).status === 'today' ? '就是今天' : '还有') }}</span>
                  <div class="pc-number-line">
                    <span class="pc-days-num">{{ getCountdown(ev).status === 'today' ? '今天' : getCountdown(ev).days }}</span>
                    <span v-if="getCountdown(ev).status !== 'today'" class="pc-days-unit">天</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ========== 分类筛选 ========== -->
        <div class="filter-bar scrollbar-thin">
          <button
            class="filter-chip"
            :class="{ active: activeCategory === 'all' }"
            :aria-pressed="activeCategory === 'all' ? 'true' : 'false'"
            @click="activeCategory = 'all'"
          >全部</button>
          <button
            v-for="cat in categoryList"
            :key="cat.value"
            class="filter-chip"
            :class="{ active: activeCategory === cat.value }"
            :aria-pressed="activeCategory === cat.value ? 'true' : 'false'"
            :style="{ '--chip-color': cat.color }"
            @click="activeCategory = cat.value"
          >
            <span class="chip-icon">{{ cat.icon }}</span>
            <span>{{ cat.label }}</span>
          </button>
        </div>

        <!-- ========== 事件列表 ========== -->
        <div class="list-section">
          <!-- 今天 -->
          <div v-if="todayEvents.length" class="group-block" ref="todayGroup">
            <div class="group-header today-header">
              <i class="fa-solid fa-star"></i>
              <span>今天</span>
              <span class="group-count">{{ todayEvents.length }}</span>
            </div>
            <div class="event-list">
              <div
                v-for="ev in todayEvents"
                :key="ev.id"
                class="event-row"
                :style="{ '--row-color': getEventColor(ev) }"
              >
                <div class="er-icon" :style="{ background: getEventColor(ev) }">{{ getEventIcon(ev) }}</div>
                <div class="er-main" role="button" tabindex="0" :aria-label="'编辑倒数日：' + ev.title" @click="openEditor(ev)" @keydown.enter.prevent="openEditor(ev)" @keydown.space.prevent="openEditor(ev)">
                  <div class="er-title">
                    {{ ev.title }}
                    <span v-if="isRepeat(ev)" class="er-repeat" title="重复事件"><i class="fa-solid fa-arrows-rotate"></i></span>
                  </div>
                  <div class="er-date">{{ formatDateLabel(getEffectiveDate(ev)) }}{{ repeatLabel(ev) }}{{ ev.note ? ' · ' + ev.note : '' }}</div>
                </div>
                <div class="er-days today">今天</div>
                <div class="er-actions">
                  <button class="er-btn" @click="togglePin(ev)" :title="ev.pinned ? '取消置顶' : '置顶'">
                    <i :class="ev.pinned ? 'fa-solid fa-thumbtack' : 'fa-regular fa-star'"></i>
                  </button>
                  <button class="er-btn danger" @click="deleteEvent(ev)" title="删除">
                    <i class="fa-solid fa-trash"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 未来 -->
          <div v-if="futureEvents.length" class="group-block">
            <div class="group-header">
              <i class="fa-solid fa-clock"></i>
              <span>即将到来</span>
              <span class="group-count">{{ futureEvents.length }}</span>
            </div>
            <div class="event-list">
              <div
                v-for="ev in futureEvents"
                :key="ev.id"
                class="event-row"
                :style="{ '--row-color': getEventColor(ev) }"
              >
                <div class="er-icon" :style="{ background: getEventColor(ev) }">{{ getEventIcon(ev) }}</div>
                <div class="er-main" role="button" tabindex="0" :aria-label="'编辑倒数日：' + ev.title" @click="openEditor(ev)" @keydown.enter.prevent="openEditor(ev)" @keydown.space.prevent="openEditor(ev)">
                  <div class="er-title">
                    {{ ev.title }}
                    <span v-if="isRepeat(ev)" class="er-repeat" title="重复事件"><i class="fa-solid fa-arrows-rotate"></i></span>
                  </div>
                  <div class="er-date">{{ formatDateLabel(getEffectiveDate(ev)) }}{{ repeatLabel(ev) }}{{ ev.note ? ' · ' + ev.note : '' }}</div>
                </div>
                <div class="er-days future">{{ getCountdown(ev).days }}<span class="er-unit">天</span></div>
                <div class="er-actions">
                  <button class="er-btn" @click="togglePin(ev)" :title="ev.pinned ? '取消置顶' : '置顶'">
                    <i :class="ev.pinned ? 'fa-solid fa-thumbtack' : 'fa-regular fa-star'"></i>
                  </button>
                  <button class="er-btn danger" @click="deleteEvent(ev)" title="删除">
                    <i class="fa-solid fa-trash"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 已过 -->
          <div v-if="pastEvents.length" class="group-block">
            <button class="group-header past-header past-toggle" @click="togglePastCollapsed" :aria-expanded="pastCollapsed ? 'false' : 'true'">
              <i class="fa-solid fa-history"></i>
              <span>已过</span>
              <span class="group-count">{{ pastEvents.length }}</span>
              <i class="fa-solid collapse-arrow" :class="pastCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'"></i>
            </button>
            <div class="event-list" v-show="!pastCollapsed">
              <div
                v-for="ev in pastEvents"
                :key="ev.id"
                class="event-row past"
                :style="{ '--row-color': getEventColor(ev) }"
              >
                <div class="er-icon" :style="{ background: getEventColor(ev) }">{{ getEventIcon(ev) }}</div>
                <div class="er-main" role="button" tabindex="0" :aria-label="'编辑倒数日：' + ev.title" @click="openEditor(ev)" @keydown.enter.prevent="openEditor(ev)" @keydown.space.prevent="openEditor(ev)">
                  <div class="er-title">
                    {{ ev.title }}
                    <span v-if="isRepeat(ev)" class="er-repeat" title="重复事件"><i class="fa-solid fa-arrows-rotate"></i></span>
                  </div>
                  <div class="er-date">{{ formatDateLabel(getEffectiveDate(ev)) }}{{ repeatLabel(ev) }}{{ ev.note ? ' · ' + ev.note : '' }}</div>
                </div>
                <div class="er-days past">{{ getCountdown(ev).days }}<span class="er-unit">天前</span></div>
                <div class="er-actions">
                  <button class="er-btn" @click="togglePin(ev)" :title="ev.pinned ? '取消置顶' : '置顶'">
                    <i :class="ev.pinned ? 'fa-solid fa-thumbtack' : 'fa-regular fa-star'"></i>
                  </button>
                  <button class="er-btn danger" @click="deleteEvent(ev)" title="删除">
                    <i class="fa-solid fa-trash"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 筛选无结果 -->
          <div v-if="!pinnedEvents.length && !todayEvents.length && !futureEvents.length && !pastEvents.length" class="empty-filter" role="status">
            <i class="fa-solid fa-filter-circle-xmark"></i>
            <p>{{ emptyFilterText }}</p>
            <button class="empty-filter-reset" @click="searchQuery = ''; activeCategory = 'all'">查看全部日程</button>
          </div>
        </div>
      </template>
    </div>

    <!-- ========== 编辑弹窗 ========== -->
    <div v-if="editor.open" class="editor-mask" @click.self="closeEditor">
      <div class="editor" ref="editorDialog" role="dialog" aria-modal="true" aria-labelledby="countdown-editor-title" @keydown.esc.stop="closeEditor" @keydown.tab="trapEditorFocus">
        <div class="editor-header">
          <span class="editor-title" id="countdown-editor-title">{{ editor.id ? '编辑倒数日' : '新建倒数日' }}</span>
          <button class="editor-close" @click="closeEditor" aria-label="关闭倒数日编辑"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="editor-body scrollbar-thin">
          <div class="form-row">
            <label>标题</label>
            <input v-model="editor.form.title" class="form-input" placeholder="如：期末考试" maxlength="50" aria-label="标题" />
          </div>
          <div class="form-row">
            <label>目标日期</label>
            <input type="date" v-model="editor.form.target_date" class="form-input" aria-label="目标日期" />
            <div class="quick-dates">
              <button
                v-for="q in quickDates"
                :key="q.label"
                type="button"
                class="quick-date-btn"
                @click="setQuickDate(q)"
              >{{ q.label }}</button>
            </div>
          </div>
          <div class="form-row">
            <label>分类</label>
            <div class="category-picker">
              <button
                v-for="cat in categoryList"
                :key="cat.value"
                class="category-btn"
                :class="{ active: editor.form.category === cat.value }"
                :aria-pressed="editor.form.category === cat.value ? 'true' : 'false'"
                :style="{ '--cat-color': cat.color }"
                @click="editor.form.category = cat.value"
              >
                <span class="cat-icon">{{ cat.icon }}</span>{{ cat.label }}
              </button>
            </div>
          </div>
          <div class="form-row">
            <label>图标（emoji，留空用分类默认）</label>
            <input v-model="editor.form.icon" class="form-input" placeholder="如：🎉" maxlength="4" aria-label="自定义图标" />
          </div>
          <div class="form-row">
            <label>颜色（留空用分类默认）</label>
            <div class="color-picker">
              <button
                class="color-btn"
                :class="{ active: !editor.form.color }"
                :aria-pressed="!editor.form.color ? 'true' : 'false'"
                aria-label="使用分类默认颜色"
                @click="editor.form.color = ''"
                title="默认"
              >
                <span class="color-dot auto"><i class="fa-solid fa-palette"></i></span>
              </button>
              <button
                v-for="c in presetColors"
                :key="c"
                class="color-btn"
                :class="{ active: editor.form.color === c }"
                :aria-pressed="editor.form.color === c ? 'true' : 'false'"
                :aria-label="'选择颜色 ' + c"
                @click="editor.form.color = c"
              >
                <span class="color-dot" :style="{ background: c }"></span>
              </button>
            </div>
          </div>
          <div class="form-row-inline">
            <div class="form-row half">
              <label>重复</label>
              <select v-model="editor.form.repeat_type" class="form-input" aria-label="重复">
                <option value="none">不重复</option>
                <option value="weekly">每周</option>
                <option value="monthly">每月</option>
                <option value="yearly">每年</option>
              </select>
            </div>
            <div class="form-row half">
              <label>提醒</label>
              <select v-model="editor.form.reminder_minutes" class="form-input" aria-label="提醒">
                <option v-for="r in reminderOptions" :key="r.value" :value="r.value">{{ r.label }}</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <label class="checkbox-label">
              <input type="checkbox" v-model="editor.form.pinned" />
              <span>置顶（最多 3 个）</span>
            </label>
          </div>
          <div class="form-row">
            <label>备注</label>
            <textarea v-model="editor.form.note" class="form-input" placeholder="备注（可选）" rows="2" maxlength="100" aria-label="备注"></textarea>
          </div>
          <div class="form-row">
            <label class="checkbox-label">
              <input type="checkbox" v-model="editor.form.show_in_calendar" />
              <span>同步显示到日历</span>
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
// 分类与提醒选项从共享层导入（前后端通用）
import { CATEGORIES, REMINDER_OPTIONS, findCategory } from '@shared/categories';
import { IOS_PALETTE_SHORT } from '@/utils/ios-palette';

// 预设颜色色板：与全站 iOS 色板同源（精简 8 色）
var PRESET_COLORS = IOS_PALETTE_SHORT;

// 格式化日期为 YYYY-MM-DD
function formatDate(d) {
  var y = d.getFullYear();
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return y + '-' + (m < 10 ? '0' + m : m) + '-' + (day < 10 ? '0' + day : day);
}

export default {
  name: 'Countdown',
  components: { AppNavBar: AppNavBar },
  data: function() {
    return {
      events: [],
      linkedCalendarEvents: [],  // 来自日历的虚拟倒数日（show_in_countdown=1）
      loading: true,
      error: '',
      activeCategory: 'all',
      searchQuery: '',
      pastCollapsed: false,
      categoryList: CATEGORIES,
      quickDates: [
        { label: '今天', offset: 0, unit: 'day' },
        { label: '明天', offset: 1, unit: 'day' },
        { label: '一周后', offset: 7, unit: 'day' },
        { label: '下月', offset: 1, unit: 'month' }
      ],
      presetColors: PRESET_COLORS,
      reminderOptions: REMINDER_OPTIONS,
      editor: {
        open: false,
        id: null,
        form: {
          title: '',
          target_date: formatDate(new Date()),
          category: 'anniversary',
          color: '',
          icon: '',
          pinned: false,
          repeat_type: 'none',
          reminder_minutes: 0,
          note: '',
          show_in_calendar: false
        }
      }
    };
  },
  computed: {
    // 搜索词（小写）
    searchKey: function() {
      return this.searchQuery.trim().toLowerCase();
    },
    // 筛选/搜索空结果文案
    emptyFilterText: function() {
      var q = this.searchQuery.trim();
      if (q) return '没有匹配「' + q + '」的倒数日';
      return '这个分类还空着，等一个值得期待的日子';
    },
    // 搜索匹配：标题/备注包含关键词（空词全通过）
    _matchSearch: function() {
      var key = this.searchKey;
      return function(ev) {
        if (!key) return true;
        return String(ev.title || '').toLowerCase().indexOf(key) !== -1 ||
               String(ev.note || '').toLowerCase().indexOf(key) !== -1;
      };
    },
    // 合并原生倒数日 + 来自日历的虚拟倒数日
    // 虚拟事件标记 _source: 'linked'，原生事件标记 _source: 'native'
    allEventsWithLinked: function() {
      var native = this.events.map(function(e) {
        return Object.assign({}, e, { _source: 'native' });
      });
      var linked = this.linkedCalendarEvents.map(function(e) {
        // 为虚拟事件预计算 _countdown
        var copy = Object.assign({}, e, { _source: 'linked' });
        copy._countdown = this.calcDays(this.getEffectiveDate(copy));
        return copy;
      }.bind(this));
      return native.concat(linked);
    },
    // 置顶事件（仅原生倒数日可置顶；跟随分类筛选与搜索）
    pinnedEvents: function() {
      var self = this;
      var match = self._matchSearch;
      return self.allEventsWithLinked.filter(function(ev) {
        return ev.pinned && ev._source === 'native' &&
          (self.activeCategory === 'all' || ev.category === self.activeCategory) &&
          match(ev);
      });
    },
    // 非置顶事件（含来自日历的虚拟事件；跟随分类筛选与搜索）
    nonPinnedEvents: function() {
      var self = this;
      var match = self._matchSearch;
      return self.allEventsWithLinked.filter(function(ev) {
        return !ev.pinned &&
          (self.activeCategory === 'all' || ev.category === self.activeCategory) &&
          match(ev);
      });
    },
    todayEvents: function() {
      return this.nonPinnedEvents.filter(function(ev) {
        return ev._countdown.status === 'today';
      });
    },
    futureEvents: function() {
      return this.nonPinnedEvents
        .filter(function(ev) { return ev._countdown.status === 'future'; })
        .sort(function(a, b) { return a._countdown.days - b._countdown.days; });
    },
    pastEvents: function() {
      return this.nonPinnedEvents
        .filter(function(ev) { return ev._countdown.status === 'past'; })
        .sort(function(a, b) { return b._countdown.days - a._countdown.days; });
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
    // 恢复"已过"折叠状态
    try { this.pastCollapsed = localStorage.getItem('classintra_countdown_past_collapsed') === '1'; } catch (e) {}
    this.loadData();
  },
  activated: function() {
    // 页面重新可见时刷新（keep-alive 场景）
    this.loadData();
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
    loadData: function() {
      var self = this;
      self.loading = true;
      self.error = '';
      // 日历联动：拉取「可显示到倒数日」的日历事件作为虚拟倒数日。
      // 后端 /calendar/events/for-countdown 早已就绪，但一直没人调用 →
      // linkedCalendarEvents 恒为空 → 日历里勾了「显示在倒数日」也联动不起来。
      self.loadLinkedCalendarEvents();
      api.get('/countdown/events').then(function(res) {
        if (res.data && res.data.code === 200) {
          self.events = (res.data.data || []).map(function(ev) {
            // 预计算倒计时，避免模板多次调用
            ev._countdown = self.calcDays(self.getEffectiveDate(ev));
            return ev;
          });
        } else {
          self.error = (res.data && res.data.message) || '加载失败';
        }
      }).catch(function() {
        self.error = '网络错误，加载失败';
      }).finally(function() {
        self.loading = false;
      });
    },
    // 拉取联动日历事件（失败静默：联动是增强项，不该让倒数日本体报错）
    loadLinkedCalendarEvents: function() {
      var self = this;
      api.get('/calendar/events/for-countdown').then(function(res) {
        if (res.data && res.data.code === 200) {
          self.linkedCalendarEvents = res.data.data || [];
        } else {
          self.linkedCalendarEvents = [];
        }
      }).catch(function() {
        self.linkedCalendarEvents = [];
      });
    },
    // 获取生效日期（重复事件用 next_date）
    getEffectiveDate: function(ev) {
      return ev.next_date || ev.target_date;
    },
    // 计算倒计时天数
    calcDays: function(dateStr) {
      if (!dateStr) return { days: 0, status: 'future' };
      var parts = dateStr.split('-');
      var target = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      var now = new Date();
      var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var diff = Math.round((target - today) / 86400000);
      if (diff > 0) return { days: diff, status: 'future' };
      if (diff === 0) return { days: 0, status: 'today' };
      return { days: -diff, status: 'past' };
    },
    // 模板辅助：获取倒计时（已预计算）
    getCountdown: function(ev) {
      return ev._countdown || this.calcDays(this.getEffectiveDate(ev));
    },
    // 是否重复事件
    isRepeat: function(ev) {
      return ev.repeat_type && ev.repeat_type !== 'none';
    },
    // 重复事件文案（行内展示）
    repeatLabel: function(ev) {
      if (!this.isRepeat(ev)) return '';
      var map = { weekly: ' · 每周', monthly: ' · 每月', yearly: ' · 每年' };
      return map[ev.repeat_type] || ' · 重复';
    },
    // 快捷日期：offset 天后 / 下月同日（月末自动钳制）
    setQuickDate: function(q) {
      var base = new Date();
      var target;
      if (q.unit === 'month') {
        var day = base.getDate();
        target = new Date(base.getFullYear(), base.getMonth() + 1, 1);
        var lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
        target.setDate(Math.min(day, lastDay));
      } else {
        target = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (q.offset || 0));
      }
      var y = target.getFullYear();
      var m = target.getMonth() + 1;
      var d = target.getDate();
      this.editor.form.target_date = y + '-' + (m < 10 ? '0' + m : m) + '-' + (d < 10 ? '0' + d : d);
    },
    // 获取事件颜色（自定义 > 分类默认）
    getEventColor: function(ev) {
      if (ev.color) return ev.color;
      return findCategory(ev.category).color;
    },
    // 获取事件图标（自定义 > 分类默认）
    getEventIcon: function(ev) {
      if (ev.icon) return ev.icon;
      return findCategory(ev.category).icon;
    },
    getCategoryLabel: function(ev) {
      return findCategory(ev.category).label;
    },
    // 主内容日期保留年份，跨年倒数不依赖用户猜测。
    formatPinnedDate: function(dateStr) {
      if (!dateStr) return '';
      return dateStr.split('-')[0] + '年' + this.formatDateLabel(dateStr);
    },
    // 格式化日期标签
    formatDateLabel: function(dateStr) {
      if (!dateStr) return '';
      var parts = dateStr.split('-');
      var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      var weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
      return (parseInt(parts[1], 10)) + '月' + parseInt(parts[2], 10) + '日 · ' + weekdays[d.getDay()];
    },
    // 已过分组折叠/展开（状态持久化）
    togglePastCollapsed: function() {
      this.pastCollapsed = !this.pastCollapsed;
      try { localStorage.setItem('classintra_countdown_past_collapsed', this.pastCollapsed ? '1' : '0'); } catch (e) {}
    },
    // 跳到今天
    goToToday: function() {
      var el = this.$refs.todayGroup;
      if (el) {
        var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
      } else {
        // 没有今天的事件，提示
        this.toast('今天没有倒数日');
      }
    },
    openEditor: function(event) {
      var self = this;
      // 联动事件（来自日历）不可在倒数日中编辑，提示用户去日历编辑
      if (event && event._source === 'linked') {
        self.$store.commit('toast/SHOW_TOAST', { message: '此事件来自日历，请在日历应用中编辑', type: 'info' });
        return;
      }
      if (event && event.id) {
        // 编辑
        self.editor.id = event.id;
        self.editor.form = {
          title: event.title,
          target_date: event.target_date,
          category: event.category || 'other',
          color: event.color || '',
          icon: event.icon || '',
          pinned: !!event.pinned,
          repeat_type: event.repeat_type || 'none',
          reminder_minutes: event.reminder_minutes || 0,
          note: event.note || '',
          show_in_calendar: !!event.show_in_calendar
        };
      } else {
        // 新建
        self.editor.id = null;
        self.editor.form = {
          title: '',
          target_date: formatDate(new Date()),
          category: 'anniversary',
          color: '',
          icon: '',
          pinned: false,
          repeat_type: 'none',
          reminder_minutes: 0,
          note: '',
          show_in_calendar: false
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
      if (!form.target_date) {
        self.toast('请选择目标日期');
        return;
      }
      var payload = {
        title: form.title.trim(),
        target_date: form.target_date,
        category: form.category,
        color: form.color,
        icon: form.icon,
        pinned: form.pinned ? 1 : 0,
        repeat_type: form.repeat_type,
        reminder_minutes: parseInt(form.reminder_minutes, 10) || 0,
        note: form.note,
        show_in_calendar: form.show_in_calendar ? 1 : 0
      };
      if (self.editor.id) {
        api.put('/countdown/events/' + self.editor.id, payload).then(function(res) {
          if (res.data && res.data.code === 200) {
            self.closeEditor();
            self.loadData();
          } else {
            self.toast((res.data && res.data.message) || '保存失败', 'error');
          }
        }).catch(function() { self.toast('保存失败', 'error'); });
      } else {
        api.post('/countdown/events', payload).then(function(res) {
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
      self.$modal.confirm({
        title: '删除倒数日',
        message: '确定删除「' + ev.title + '」？此操作不可恢复。',
        confirmText: '删除',
        cancelText: '取消'
      }).then(function(result) {
        if (!result) return;
        api.delete('/countdown/events/' + ev.id).then(function(res) {
          if (res.data && res.data.code === 200) {
            self.loadData();
            self.toast('已删除', 'success');
          } else {
            self.toast((res.data && res.data.message) || '删除失败', 'error');
          }
        }).catch(function() { self.toast('删除失败', 'error'); });
      }).catch(function() {});
    },
    togglePin: function(ev) {
      var self = this;
      api.put('/countdown/events/' + ev.id + '/pin').then(function(res) {
        if (res.data && res.data.code === 200) {
          self.loadData();
        } else {
          self.toast((res.data && res.data.message) || '操作失败', 'error');
        }
      }).catch(function() { self.toast('操作失败', 'error'); });
    }
  }
};
</script>

<style scoped>
.countdown-page, .countdown-page * { box-sizing: border-box; }
.countdown-page {
  position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; background: var(--bg-primary, var(--bg-color)); color: var(--text-primary); letter-spacing: 0; }
.countdown-page button { min-height: 44px; min-width: 44px; font-family: inherit; cursor: pointer; transition: transform .16s ease, opacity .16s ease; }
.countdown-page button:focus, .countdown-page input:focus, .countdown-page select:focus, .countdown-page textarea:focus, .countdown-page [tabindex]:focus { outline: 2px solid var(--ci-link-text); outline-offset: -2px; }
.countdown-page button:disabled { opacity: .5; cursor: default; }
.nav-actions { display: flex; align-items: center; }
.nav-btn { width: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ci-link-text); font-size: 17px; }
.nav-btn + .nav-btn { margin-left: 8px; }
.add-nav-btn { background: var(--ci-action-fill); color: #fff; }
.countdown-body { flex: 1; min-height: 0; width: 100%; max-width: 1040px; margin: 0 auto; overflow-y: auto; padding: 8px 24px 28px; -webkit-overflow-scrolling: touch; }
.state-block { min-height: 320px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 32px 20px; color: var(--ci-secondary-text); text-align: center; }
.state-spinner { width: 32px; height: 32px; border: 3px solid var(--ci-divider); border-top-color: var(--ci-link-text); border-radius: 50%; animation: countdown-spin .9s linear infinite; }
@keyframes countdown-spin { to { transform: rotate(360deg); } }
.state-icon { margin-bottom: 12px; font-size: 36px; color: var(--ci-link-text); }
.state-text { font-size: 17px; line-height: 24px; font-weight: 600; margin: 8px 0 0; color: var(--text-primary); }
.state-sub { font-size: 13px; line-height: 20px; margin: 8px 0 0; }
.state-retry { margin-top: 16px; padding: 8px 20px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-action-fill); color: #fff; font-size: 15px; font-weight: 600; }
.search-bar { display: flex; align-items: center; box-sizing: border-box; min-height: 44px; height: 44px; margin-bottom: 20px; padding: 0 6px 0 12px; border: 1px solid var(--ci-glass-border); border-radius: var(--ci-radius-control, 999px); background: var(--ci-glass-fill); box-shadow: var(--ci-glass-shadow); -webkit-backdrop-filter: blur(var(--ci-glass-blur)); backdrop-filter: blur(var(--ci-glass-blur)); }
.search-bar > i { margin-right: 10px; color: var(--ci-secondary-text); font-size: 15px; }
.search-input { flex: 1; min-width: 0; min-height: 42px; padding: 0 4px; border: 0; border-radius: var(--ci-radius-row, 12px); background: transparent; color: var(--text-primary); font-family: inherit; font-size: 15px; line-height: 24px; outline: none; }
.search-input::placeholder { color: var(--ci-secondary-text); opacity: 1; }
.search-clear { flex-shrink: 0; width: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ci-secondary-text); font-size: 14px; }
/* 事件色仅作装饰，正文和数字使用语义色，兼顾自选浅色与深色主题。 */
.pinned-section { margin-bottom: 20px; }
.section-label { display: flex; align-items: center; padding: 0 2px 12px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.section-label i { margin-right: 8px; font-size: 12px; }
.section-label h2 { margin: 0; color: var(--text-primary); font-size: 17px; line-height: 24px; font-weight: 600; }
.section-count { margin-left: auto; font-variant-numeric: tabular-nums; }
.pinned-scroll { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); grid-gap: 16px; }
.pinned-card { min-width: 0; min-height: 248px; position: relative; overflow: hidden; padding: 20px; border: 1px solid var(--ci-divider); border-radius: var(--radius-2xl); background: var(--card-bg); cursor: pointer; }
.pinned-card::before { content: ''; position: absolute; top: 0; right: 0; left: 0; height: 4px; background: var(--card-color); }
.pinned-card:hover { border-color: var(--card-color); }
.pinned-card:active { transform: scale(.99); }
.pc-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.pc-identity { display: flex; align-items: center; min-width: 0; }
.pc-icon { display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin-right: 10px; border-radius: calc(var(--radius-lg) - 2px); background: var(--bg-secondary, var(--bg-color)); font-size: 26px; line-height: 32px; }
.pc-category { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.pc-header-right { display: flex; align-items: center; }
.pc-repeat { margin-right: 4px; font-size: 13px; color: var(--ci-secondary-text); }
.pc-unpin-btn { width: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ci-secondary-text); font-size: 13px; }
.pc-unpin-btn:hover { background: var(--ci-sidebar-bg); }
.pc-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; word-break: break-word; margin: 0; font-size: 22px; line-height: 30px; font-weight: 600; letter-spacing: -.4px; }
.pc-countdown { margin-top: 20px; min-width: 0; }
.pc-countdown-label { display: block; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.pc-number-line { display: flex; align-items: baseline; min-width: 0; margin-top: 4px; }
.pc-days-num { font-size: 64px; line-height: 1.1; font-weight: 600; letter-spacing: -2.4px; font-variant-numeric: tabular-nums; color: var(--text-primary); overflow-wrap: anywhere; }
.pc-countdown.past .pc-days-num { color: var(--ci-secondary-text); }
.pc-countdown.today .pc-days-num { font-size: 44px; letter-spacing: -1px; }
.pc-days-unit { margin-left: 8px; color: var(--ci-secondary-text); font-size: 17px; line-height: 24px; }
.pc-date, .pc-note { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.pc-date { margin-top: 8px; }
.pc-note { margin: 8px 0 0; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; word-break: break-word; }
.pinned-scroll.single-pinned .pinned-card { min-height: 264px; padding: 24px 28px; }
.single-pinned .pc-header { margin-bottom: 28px; }
.single-pinned .pc-content { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, auto); grid-column-gap: 32px; align-items: center; }
.single-pinned .pc-countdown { margin-top: 0; padding-left: 32px; border-left: 1px solid var(--ci-divider); }
.single-pinned .pc-title { font-size: 28px; line-height: 36px; }
.single-pinned .pc-days-num { font-size: 84px; letter-spacing: -3px; }
.single-pinned .pc-countdown.today .pc-days-num { font-size: 60px; }
.single-pinned .pc-date { margin-top: 12px; font-size: 15px; line-height: 24px; }
.filter-bar { display: flex; overflow-x: auto; padding: 2px 2px 12px; margin-bottom: 4px; }
.filter-chip { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; padding: 8px 14px; border: 1px solid transparent; border-radius: var(--ci-radius-control, 999px); background: transparent; color: var(--ci-secondary-text); font-size: 15px; line-height: 24px; }
.filter-chip + .filter-chip { margin-left: 8px; }
.filter-chip.active { border-color: transparent; background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-weight: 600; }
.chip-icon { margin-right: 6px; font-size: 14px; }
.list-section { min-width: 0; }
.group-block + .group-block { margin-top: 16px; }
.group-header { display: flex; align-items: center; min-height: 32px; margin: 0 0 8px; padding: 0 4px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-weight: 600; }
.group-header > i:first-child { margin-right: 6px; font-size: 12px; }
.group-header.today-header { color: var(--ci-link-text); }
.past-toggle { width: 100%; padding: 6px 12px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-row, 12px); background: var(--ci-sidebar-bg); text-align: left; }
.collapse-arrow { margin-left: auto; font-size: 12px; }
.group-count { margin-left: 8px; padding: 2px 8px; border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
/* 列表使用连续分组面与细分隔线，保留紧凑信息密度。 */
.event-list { min-width: 0; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-group, 20px); background: var(--card-bg); overflow: hidden; }
.event-row { display: flex; align-items: center; min-width: 0; padding: 10px 12px; }
.event-row + .event-row { border-top: 1px solid var(--ci-divider); }
.er-icon { flex-shrink: 0; display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; margin-right: 12px; border-radius: var(--ci-radius-row, 12px); font-size: 20px; color: #fff; }
.er-main { flex: 1; min-width: 0; min-height: 44px; padding: 2px 4px; border-radius: var(--radius-sm); cursor: pointer; }
.er-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 16px; line-height: 24px; font-weight: 600; }
.er-repeat { margin-left: 4px; color: var(--ci-secondary-text); font-size: 12px; }
.er-date { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.er-days { flex-shrink: 0; min-width: 56px; margin-left: 12px; color: var(--ci-link-text); font-size: 24px; line-height: 32px; font-weight: 600; text-align: right; font-variant-numeric: tabular-nums; }
.er-days.today { font-size: 16px; line-height: 24px; }
.er-days.past { color: var(--ci-secondary-text); }
.er-unit { margin-left: 3px; color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; font-weight: 400; }
.er-actions { flex-shrink: 0; display: flex; margin-left: 12px; }
.er-btn { width: 44px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--ci-link-text); font-size: 14px; }
.er-btn.danger { color: var(--danger-color); }
.er-btn:hover { background: var(--ci-sidebar-bg); }
.empty-filter { padding: 28px 16px; text-align: center; color: var(--ci-secondary-text); }
.empty-filter i { font-size: 32px; color: var(--ci-link-text); margin-bottom: 10px; }
.empty-filter p { margin: 0; font-size: 15px; line-height: 24px; }
.empty-filter-reset { margin-top: 12px; padding: 8px 16px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-sidebar-selected); color: var(--ci-link-text); font-size: 15px; }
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
.quick-dates { display: flex; flex-wrap: wrap; margin: 5px -3px -3px; }
.quick-date-btn { padding: 8px 12px; margin: 3px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--card-bg); color: var(--ci-link-text); font-size: 13px; line-height: 20px; }
.category-picker { display: flex; flex-wrap: wrap; margin: -3px; }
.category-btn { display: inline-flex; align-items: center; padding: 8px 12px; margin: 3px; border: 1px solid var(--ci-divider); border-radius: var(--ci-radius-control, 999px); background: var(--card-bg); color: var(--ci-secondary-text); font-size: 15px; }
.category-btn.active { background: var(--ci-sidebar-selected); color: var(--ci-link-text); border-color: var(--ci-link-text); }
.cat-icon { margin-right: 6px; font-size: 15px; }
.color-picker { display: flex; flex-wrap: wrap; margin: -2px; }
.color-btn { display: flex; align-items: center; justify-content: center; width: 44px; padding: 0; margin: 2px; border: 2px solid transparent; border-radius: 50%; background: transparent; }
.color-btn.active { border-color: var(--ci-link-text); }
.color-dot { width: 26px; height: 26px; display: flex; align-items: center; justify-content: center; border-radius: 50%; }
.color-dot.auto { background: var(--ci-sidebar-bg); color: var(--ci-secondary-text); font-size: 14px; }
.form-row .checkbox-label { display: flex; align-items: center; min-height: 44px; margin: 0; color: var(--text-primary); font-size: 15px; line-height: 24px; cursor: pointer; }
.checkbox-label input { flex-shrink: 0; width: 20px; height: 20px; margin: 0 10px 0 0; }
.editor-actions { flex-shrink: 0; display: flex; padding: 12px 20px 16px; border-top: 1px solid var(--ci-divider); }
.ea-save, .ea-cancel { flex: 1; padding: 10px 16px; border: 0; border-radius: var(--ci-radius-control, 999px); background: var(--ci-action-fill); color: #fff; font-size: 15px; font-weight: 600; }
.ea-cancel { margin-left: 12px; background: var(--ci-sidebar-bg); color: var(--ci-link-text); }
@media (max-width: 600px) {
  .countdown-body { padding: 4px 16px 20px; }
  .pinned-scroll { grid-template-columns: minmax(0, 1fr); grid-row-gap: 12px; }
  .pinned-card, .pinned-scroll.single-pinned .pinned-card { min-height: 240px; padding: 20px; }
  .single-pinned .pc-header { margin-bottom: 16px; }
  .single-pinned .pc-content { display: block; }
  .single-pinned .pc-countdown { margin-top: 20px; padding-left: 0; border-left: 0; }
  .single-pinned .pc-title { font-size: 24px; line-height: 32px; }
  .single-pinned .pc-days-num { font-size: 64px; }
  .event-row { display: grid; grid-template-columns: 32px minmax(0, 1fr) auto; grid-column-gap: 8px; padding: 10px; }
  .er-icon { width: 32px; height: 32px; margin-right: 0; font-size: 18px; }
  .er-main { padding: 0; }
  .er-days { min-width: 44px; margin-left: 0; font-size: 22px; }
  .er-actions { grid-column: 2 / -1; justify-content: flex-end; margin: 4px 0 0; }
  .editor-mask { padding: 10px; }
  .editor-body { padding-right: 16px; padding-left: 16px; }
}
[data-glass='flat'] .search-bar, [data-perf='low'] .search-bar, [data-glass-transparency='fully-tinted'] .search-bar { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; }
@media (prefers-reduced-transparency: reduce) { .search-bar { background: var(--card-bg); -webkit-backdrop-filter: none; backdrop-filter: none; } }
@media (max-height: 420px) { .state-block { min-height: 200px; } .editor-mask { padding-top: 8px; padding-bottom: 8px; } .editor-header { padding-top: 6px; padding-bottom: 6px; } .editor-actions { padding-top: 8px; padding-bottom: 8px; } }
@media (prefers-reduced-motion: reduce) { .countdown-page button { transition: none; } .pinned-card:active { transform: none; } .state-spinner { animation: none; } }

/* 搜索属于正文滚动面，首屏使用返回与工具之间的可用空间。 */
.countdown-body > .search-bar { margin-left: 52px; margin-right: 112px; min-height: 44px; }
@media (max-width: 600px) { .countdown-body > .search-bar { margin-left: 56px; margin-right: 100px; } }

</style>
