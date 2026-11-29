<template>
  <div class="island-body">
    <div class="weather-compact-content">
      <!-- 前方图标：天气 SVG 图标（无边框） 或 圆框感叹号 -->
      <WeatherIcon v-if="weatherCode" :code="weatherCode" :size="20" class="iw-weather-svg" />
      <i v-else class="fa-solid fa-circle-exclamation iw-icon" :style="{ color: alertColor }"></i>

      <!-- 单行滚动文字 -->
      <div class="iw-scroll-wrap">
        <span class="iw-scroll-text" ref="scrollText" :style="{ '--scroll-duration': scrollDuration + 'ms' }">{{ scrollContent }}</span>
      </div>

      <!-- 后方感叹号：仅当前方是天气 SVG 图标时 -->
      <span class="iw-state" aria-hidden="true"><i v-if="weatherCode" class="fa-solid fa-circle-exclamation iw-end" :style="{ color: alertColor }"></i></span>
    </div>
  </div>
</template>

<script>
import WeatherIcon from '@/components/WeatherIcon.vue';

// 事件类型关键词 → 和风天气图标代码
var EVENT_CODE_MAP = {
  rain: '306',     // 雨
  snow: '400',     // 雪
  thunder: '302',  // 雷雨
  heat: '900',     // 高温
  cold: '901',     // 寒潮
  wind: '300',     // 大风
  sand: '503',     // 沙尘
  fog: '500',      // 雾
  ice: '404'       // 冻雨/冰
};

function detectWeather(eventName) {
  var name = (eventName || '').toLowerCase();
  // 雷/电/对流 → 雷雨
  if (name.indexOf('雷') > -1 || name.indexOf('电') > -1 || name.indexOf('对流') > -1 || name.indexOf('thunder') > -1) return 'thunder';
  // 雨/降水/暴雨
  if (name.indexOf('雨') > -1 || name.indexOf('降水') > -1 || name.indexOf('rain') > -1) return 'rain';
  // 雪
  if (name.indexOf('雪') > -1 || name.indexOf('snow') > -1) return 'snow';
  // 高温/热浪
  if (name.indexOf('高温') > -1 || name.indexOf('热浪') > -1 || name.indexOf('heat') > -1) return 'heat';
  // 寒潮/低温/霜冻/降温
  if (name.indexOf('寒') > -1 || name.indexOf('低温') > -1 || name.indexOf('霜冻') > -1 || name.indexOf('降温') > -1 || name.indexOf('cold') > -1) return 'cold';
  // 风/台风/飓风/大风
  if (name.indexOf('风') > -1 || name.indexOf('台风') > -1 || name.indexOf('飓风') > -1 || name.indexOf('wind') > -1) return 'wind';
  // 沙尘/扬沙/浮尘
  if (name.indexOf('沙') > -1 || name.indexOf('尘') > -1 || name.indexOf('dust') > -1 || name.indexOf('sand') > -1) return 'sand';
  // 雾/霾
  if (name.indexOf('雾') > -1 || name.indexOf('霾') > -1 || name.indexOf('fog') > -1 || name.indexOf('haze') > -1) return 'fog';
  // 冰雹/冻雨/道路结冰
  if (name.indexOf('冰') > -1 || name.indexOf('冻') > -1 || name.indexOf('ice') > -1) return 'ice';
  return null;
}

export default {
  name: 'IslandWeatherPanel',
  components: {
    WeatherIcon: WeatherIcon
  },
  props: {
    alert: { type: Object, default: null },
    startTime: { type: Number, default: 0 }
  },
  data: function() {
    return {
      scrollDuration: 0,
      _autoCloseTimer: null
    };
  },
  computed: {
    alertColor: function() {
      var w = this.alert;
      if (!w) return 'var(--island-black-warning, #f4c57d)';
      if (w.color) {
        var c = w.color;
        return 'rgba(' + c.red + ',' + c.green + ',' + c.blue + ',' + (c.alpha != null ? c.alpha : 1) + ')';
      }
      // 保留预警级别的语义，回退色不随全局浅色主题改变。
      var sevMap = { minor: 'var(--island-black-secondary, #b8b8bf)', moderate: 'var(--island-black-warning, #f4c57d)', severe: 'var(--island-black-warning, #f4c57d)', extreme: 'var(--island-black-urgent, #ffb4ab)' };
      return sevMap[w.severity] || 'var(--island-black-warning, #f4c57d)';
    },

    // 天气图标代码：根据事件类型匹配，无匹配返回 null → 用感叹号
    weatherCode: function() {
      var w = this.alert;
      var eventName = (w && w.eventType && w.eventType.name) || '';
      var key = detectWeather(eventName);
      return key ? EVENT_CODE_MAP[key] : null;
    },

    // 滚动内容：headline（预报台+发布时间+预警信号）+ description（详细内容）
    scrollContent: function() {
      var w = this.alert;
      if (!w) return '';
      var parts = [];
      if (w.headline) parts.push(w.headline);
      if (w.description && w.description !== w.headline) parts.push(w.description);
      if (parts.length === 0) {
        parts.push((w.eventType && w.eventType.name) || '天气预警');
      }
      var line = parts.join('  ');
      return line + '          ' + line;
    }
  },
  mounted: function() {
    var self = this;
    var charWidth = 8;
    var singleLineLen = (self.scrollContent.length / 2) * charWidth;
    var totalDuration = Math.max(6000, singleLineLen / 30 * 1000);
    // 若有 startTime，计算剩余时长（通知打断后恢复时不会从头开始）
    if (self.startTime) {
      var elapsed = Date.now() - self.startTime;
      self.scrollDuration = Math.max(1000, totalDuration - elapsed);
    } else {
      self.scrollDuration = totalDuration;
    }
    self._autoCloseTimer = setTimeout(function() {
      self.$emit('request-close');
    }, self.scrollDuration + 500);
  },
  beforeDestroy: function() {
    if (this._autoCloseTimer) {
      clearTimeout(this._autoCloseTimer);
      this._autoCloseTimer = null;
    }
  }
};
</script>

<style scoped>
.weather-compact-content {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) 20px;
  grid-column-gap: 8px;
  align-items: center;
  overflow: hidden;
  width: 100%;
  height: 44px;
}

/* 天气 SVG 图标 */
.iw-weather-svg {
  flex-shrink: 0;
}

/* 前方感叹号 */
.iw-icon {
  flex-shrink: 0;
  font-size: 18px;
}

/* 后方感叹号 */
.iw-end {
  flex-shrink: 0;
  font-size: 14px;
}
.iw-state { display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; }

/* 单行滚动 */
.iw-scroll-wrap {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.iw-scroll-text {
  display: inline-block;
  font-size: 13px;
  font-weight: 500;
  color: var(--island-black-text, #f5f5f7);
  white-space: nowrap;
  line-height: 44px;
  animation: iw-marquee var(--scroll-duration, 12s) linear forwards;
}

@keyframes iw-marquee {
  0%   { transform: translateX(0); }
  100% { transform: translateX(-50%); }
}

@media (prefers-reduced-motion: reduce) {
  .iw-scroll-text { animation: none !important; }
}
</style>
