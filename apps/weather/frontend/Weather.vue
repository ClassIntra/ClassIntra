<template>
  <div class="weather-page" :style="pageBackground">
    <!-- 天空铺满页面，装饰动画只挂一次；遮罩在动画上方统一保证文字对比。 -->
    <div class="weather-sky-scene" aria-hidden="true">
      <WeatherAnimation :category="weatherCategory" :weather-code="current ? current.icon : ''" :is-night="isNight" :paused="isScrolling || reduceMotion" />
    </div>
    <div class="weather-sky-scrim" aria-hidden="true"></div>
    <AppNavBar title="天气">
      <template slot="actions">
        <button type="button" class="nav-btn" @click="refreshAll" :disabled="loading" :aria-label="loading ? '正在刷新天气' : '刷新天气'">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" :class="{ spin: loading }"><path d="M20 7v5h-5"></path><path d="M19.4 7A8 8 0 1 0 20 16"></path></svg>
        </button>
      </template>
    </AppNavBar>

    <div v-if="loading && !current && !hourly.length && !daily.length" class="loading-state" role="status">
      <div class="weather-skeleton" aria-hidden="true"></div>
      <p>正在获取天气</p>
    </div>
    <div v-else-if="error && !current && !hourly.length && !daily.length" class="error-state" role="alert">
      <h1>暂时无法获取天气</h1>
      <p>{{ error }}</p>
      <button type="button" class="btn-retry" @click="refreshAll">重新加载</button>
    </div>

    <main v-else class="weather-main">
      <div class="scroll-all" @scroll="onScroll" :aria-busy="loading ? 'true' : 'false'">
        <div class="weather-document">
          <!-- 所有宽度都先居中读地点、温度与现况，再读逐小时和下方真实信息分组。 -->
          <div class="weather-overview">
            <section class="hero" aria-label="当前天气">
              <h1 class="hero-location">{{ cityName }}</h1>
              <div class="hero-temp">{{ temperatureText(current && current.temp) }}</div>
              <div class="hero-condition">
                <WeatherIcon v-if="current" :code="current.icon" :size="24" :isNight="isNight" aria-hidden="true" />
                <span>{{ current ? current.text : '实况暂不可用' }}</span>
              </div>
              <p v-if="daily.length" class="hero-range">最高 {{ temperatureText(daily[0].tempMax) }} · 最低 {{ temperatureText(daily[0].tempMin) }}</p>
            </section>
            <RainAlert :data="minutelyData" :current-code="current ? current.icon : ''" />

            <div class="weather-forecast">
              <section class="weather-section hourly-section" aria-labelledby="weather-hourly-heading">
                <h2 id="weather-hourly-heading" class="section-title">逐小时预报</h2>
                <p v-if="!hourly.length" class="forecast-empty">暂无逐小时预报，看看今天的整体天气吧</p>
                <div v-else class="hourly-scroll" tabindex="0" role="region" aria-label="逐小时天气，可横向滚动">
                  <div v-for="(h, i) in hourly" :key="h.fxTime || i" class="hourly-item">
                    <span class="h-time">{{ formatHourTime(h.fxTime, i) }}</span>
                    <WeatherIcon :code="h.icon" :size="30" :isNight="isHourNight(h.fxTime)" />
                    <span class="h-temp">{{ temperatureText(h.temp) }}</span>
                  </div>
                </div>
              </section>
              <div class="weather-forecast-columns">
                <section class="weather-section daily-section" aria-labelledby="weather-daily-heading">
                  <h2 id="weather-daily-heading" class="section-title">未来天气</h2>
                  <p v-if="!daily.length" class="forecast-empty">暂无每日预报</p>
                  <div v-for="(d, i) in daily" :key="d.fxDate || i" class="daily-item">
                    <span class="d-day">{{ formatDailyDate(d.fxDate, i) }}</span>
                    <WeatherIcon :code="d.iconDay" :size="24" />
                    <span class="d-condition">{{ d.textDay }}</span>
                    <span class="d-lo">{{ temperatureText(d.tempMin) }}</span>
                    <span class="d-bar" aria-hidden="true"><span class="d-bar-fill" :style="tempBarStyle(d)"></span></span>
                    <span class="d-hi">{{ temperatureText(d.tempMax) }}</span>
                  </div>
                </section>
                <div class="weather-supporting">
                  <section class="weather-section air-section" aria-labelledby="weather-air-heading">
                    <h2 id="weather-air-heading" class="section-title">空气质量</h2>
                    <AirQuality :data="airData" />
                  </section>
                  <section class="weather-section conditions-section" aria-labelledby="weather-conditions-heading">
                    <h2 id="weather-conditions-heading" class="section-title">天气详情</h2>
                    <dl v-if="current" class="hero-stats">
                      <div class="hero-stat"><dt>体感</dt><dd>{{ feelsLikeText }}</dd></div>
                      <div class="hero-stat"><dt>湿度</dt><dd>{{ humidityText }}</dd></div>
                      <div class="hero-stat"><dt>{{ windLabel }}</dt><dd>{{ windText }}</dd></div>
                    </dl>
                    <dl class="daylight-details" aria-label="日出与日落">
                      <div><dt>日出</dt><dd>{{ sunrise || '--' }}</dd></div>
                      <div><dt>日落</dt><dd>{{ sunset || '--' }}</dd></div>
                    </dl>
                  </section>
                </div>
              </div>
            </div>
          </div>

          <div class="weather-details">
            <section class="weather-section warning-section" aria-labelledby="weather-warning-heading">
              <h2 id="weather-warning-heading" class="section-title">天气预警</h2>
              <WarningCard :alerts="warningData.alerts || []" />
            </section>
            <section class="weather-section life-section" aria-labelledby="weather-life-heading">
              <h2 id="weather-life-heading" class="section-title">生活指数</h2>
              <LifeIndex :data="indicesData" />
            </section>
          </div>
          <p v-if="observationTime" class="weather-updated">实况于 {{ observationTime }} 更新</p>
          <div v-if="failedApis.length" class="partial-errors" role="status">
            <p>部分天气信息暂不可用，已获取的内容仍可查看。</p>
            <button v-for="key in failedApis" :key="key" type="button" class="weather-retry-part" @click="retrySingle(key)">
              重试{{ apiDisplayName(key) }}
            </button>
          </div>
        </div>
      </div>
    </main>
  </div>
</template>

<script>
import WeatherIcon from '@/components/WeatherIcon.vue';
import AirQuality from '@/components/AirQuality.vue';
import LifeIndex from '@/components/LifeIndex.vue';
import WarningCard from '@/components/WarningCard.vue';
import RainAlert from '@/components/RainAlert.vue';
import AppNavBar from '@/components/AppNavBar.vue';
import WeatherAnimation from '@/components/WeatherAnimation.vue';
import api from '@/utils/api';
import apiCache from '@/utils/api-cache';

var CACHE_CURRENT = 15 * 60 * 1000;
var CACHE_HOURLY = 30 * 60 * 1000;
var CACHE_DAILY = 60 * 60 * 1000;
var CACHE_AIR = 30 * 60 * 1000;
var CACHE_INDICES = 6 * 60 * 60 * 1000;
var CACHE_WARNING = 10 * 60 * 1000;
var CACHE_MINUTELY = 5 * 60 * 1000;

// 全天空沿用实际天气与晨昏调色，一次背景动画和一次遮罩，不额外叠装饰光晕。
var DAY_GRADIENTS = {
  sunny: 'linear-gradient(172deg, #1d6fc0 0%, #3f8ecf 32%, #74b3e2 62%, #aed8f2 100%)',
  cloudy: 'linear-gradient(172deg, #5b7a94 0%, #7f9cb3 34%, #a6bdce 66%, #cbdde8 100%)',
  overcast: 'linear-gradient(172deg, #3e4e5e 0%, #586b7d 36%, #78909f 70%, #a2b5c3 100%)',
  rain: 'linear-gradient(172deg, #2a3b52 0%, #3e5773 34%, #587893 66%, #7998b0 100%)',
  thunder: 'linear-gradient(172deg, #141b2c 0%, #21304a 30%, #354963 62%, #516d84 100%)',
  snow: 'linear-gradient(172deg, #5f7a94 0%, #88a5bd 38%, #b2c9da 70%, #d7e5ef 100%)',
  fog: 'linear-gradient(172deg, #48596b 0%, #65798c 36%, #859aa9 68%, #aabbc7 100%)'
};

// 晨昏专属渐变：暖色直接融进底色（叠加橙层会与蓝互补变灰）；雨雪雷雾沿用常规渐变
var DAWN_GRADIENTS = {
  sunny: 'linear-gradient(172deg, #3a5580 0%, #6d7ba8 30%, #c08e96 58%, #f2b49a 84%, #f8ccb0 100%)',
  cloudy: 'linear-gradient(172deg, #46506b 0%, #6d7492 30%, #a68e9a 62%, #d4b6b8 100%)',
  overcast: 'linear-gradient(172deg, #3a4254 0%, #5c6178 32%, #8a7f8a 64%, #b5a3a8 100%)'
};
var DUSK_GRADIENTS = {
  sunny: 'linear-gradient(172deg, #33507e 0%, #5d6e9e 28%, #b0767e 56%, #e8a06a 82%, #f4be8a 100%)',
  cloudy: 'linear-gradient(172deg, #3a4258 0%, #5c5f7d 30%, #94707a 62%, #c29a88 100%)',
  overcast: 'linear-gradient(172deg, #333a4d 0%, #545570 32%, #7f6b74 64%, #ab8d84 100%)'
};

var NIGHT_GRADIENTS = {
  clear: 'linear-gradient(172deg, #060b1f 0%, #0d1734 26%, #17244d 52%, #243767 78%, #3a5488 100%)',
  cloudy: 'linear-gradient(172deg, #0c1122 0%, #161e39 30%, #212c4d 62%, #354260 100%)',
  overcast: 'linear-gradient(172deg, #0a0f18 0%, #151d2a 34%, #232f3e 66%, #374755 100%)',
  rain: 'linear-gradient(172deg, #060a12 0%, #0e1727 30%, #17293f 62%, #27425d 100%)',
  thunder: 'linear-gradient(172deg, #030509 0%, #0a101c 30%, #152030 62%, #223244 100%)',
  snow: 'linear-gradient(172deg, #0d1230 0%, #1b2651 38%, #2d4178 70%, #4b679a 100%)',
  fog: 'linear-gradient(172deg, #0c1119 0%, #161f2c 34%, #263341 66%, #3d4d5b 100%)'
};

var API_NAMES = {
  current: '实时天气',
  hourly: '逐时预报',
  daily: '每日预报',
  air: '空气质量',
  indices: '生活指数',
  warning: '天气预警',
  minutely: '分钟降水'
};

var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function getWeatherCategory(code) {
  var num = parseInt(code, 10);
  if (isNaN(num)) return 'cloudy';
  if (num === 100 || num === 150) return 'sunny';
  if (num >= 101 && num <= 103) return 'cloudy';
  if (num >= 151 && num <= 153) return 'cloudy';
  if (num === 104 || num === 154) return 'overcast';
  if (num >= 300 && num <= 399) return 'rain';
  if (num >= 200 && num <= 299) return 'thunder';
  if (num >= 400 && num <= 499) return 'snow';
  if (num >= 500 && num <= 599) return 'fog';
  return 'cloudy';
}

export default {
  name: 'Weather',
  components: { WeatherIcon, AirQuality, LifeIndex, WarningCard, RainAlert, AppNavBar, WeatherAnimation },
  data: function() {
    return {
      cityName: '庐江',
      loading: false,
      error: '',
      current: null,
      hourly: [],
      daily: [],
      airData: { indexes: [], pollutants: [] },
      indicesData: [],
      warningData: { alerts: [] },
      minutelyData: { summary: '', minutely: [] },
      refreshTimers: [],
      currentTime: new Date(),
      lastUpdateTime: null,
      contentVisible: false,
      failedApis: [],
      retryTimers: [],
      isScrolling: false,
      reduceMotion: false
    };
  },
  computed: {
    observationTime: function() {
      var value = this.current && this.current.obsTime;
      if (!value) return '';
      var time = new Date(value);
      if (isNaN(time.getTime())) return '';
      return String(time.getHours()).padStart(2, '0') + ':' + String(time.getMinutes()).padStart(2, '0');
    },
    isNight: function() {
      if (this.current) {
        var code = parseInt(this.current.icon, 10);
        if (code >= 150 && code < 200) return true;
      }
      if (this.sunrise && this.sunset) {
        var now = this.currentTime;
        var cur = now.getHours() * 60 + now.getMinutes();
        var sr = this.sunrise.split(':');
        var ss = this.sunset.split(':');
        var srMin = parseInt(sr[0], 10) * 60 + parseInt(sr[1], 10);
        var ssMin = parseInt(ss[0], 10) * 60 + parseInt(ss[1], 10);
        return cur < srMin || cur >= ssMin;
      }
      var h = this.currentTime.getHours();
      return h < 6 || h >= 18;
    },
    sunrise: function() {
      return this.daily && this.daily.length > 0 ? this.daily[0].sunrise || '' : '';
    },
    sunset: function() {
      return this.daily && this.daily.length > 0 ? this.daily[0].sunset || '' : '';
    },
    weatherCategory: function() {
      if (!this.current) return 'cloudy';
      return getWeatherCategory(this.current.icon);
    },
    // 现有时钟每 30 秒更新，跨越晨昏与昼夜时同步重算天空。
    dayPhase: function() {
      if (this.isNight) return 'night';
      if (this.sunrise && this.sunset) {
        var now = this.currentTime;
        var cur = now.getHours() * 60 + now.getMinutes();
        var sr = this.sunrise.split(':');
        var ss = this.sunset.split(':');
        var srMin = parseInt(sr[0], 10) * 60 + parseInt(sr[1], 10);
        var ssMin = parseInt(ss[0], 10) * 60 + parseInt(ss[1], 10);
        if (isNaN(srMin) || isNaN(ssMin)) return 'day';
        if (Math.abs(cur - srMin) <= 60) return 'dawn';
        if (Math.abs(cur - ssMin) <= 60) return 'dusk';
      }
      return 'day';
    },
    feelsLikeText: function() {
      if (!this.current || this.current.feelsLike === undefined || this.current.feelsLike === '') return '--';
      return this.temperatureText(this.current.feelsLike);
    },
    humidityText: function() {
      if (!this.current || this.current.humidity === undefined || this.current.humidity === '') return '--';
      return this.current.humidity + '%';
    },
    windLabel: function() {
      return this.current && this.current.windDir ? this.current.windDir : '风';
    },
    windText: function() {
      if (!this.current || !this.current.windScale) return '--';
      return this.current.windScale + ' 级';
    },
    pageBackground: function() {
      var cat = this.weatherCategory;
      if (this.isNight) {
        var nk = cat === 'sunny' ? 'clear' : cat;
        return { background: NIGHT_GRADIENTS[nk] || NIGHT_GRADIENTS.clear };
      }
      // 黄金时刻：日出/日落前后 60 分钟，晴天/多云/阴天换晨昏渐变
      if (this.dayPhase === 'dawn' && DAWN_GRADIENTS[cat]) {
        return { background: DAWN_GRADIENTS[cat] };
      }
      if (this.dayPhase === 'dusk' && DUSK_GRADIENTS[cat]) {
        return { background: DUSK_GRADIENTS[cat] };
      }
      return { background: DAY_GRADIENTS[cat] || DAY_GRADIENTS.cloudy };
    }
  },
  mounted: function() {
    // 减弱动态效果时同时暂停原有天气引擎，保留天气素材与静态氛围。
    if (typeof window.matchMedia === 'function') {
      this._motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this._motionHandler = function(event) { this.reduceMotion = event.matches; }.bind(this);
      this.reduceMotion = this._motionQuery.matches;
      this._motionQuery.addListener(this._motionHandler);
    }
    this.loadAll();
    this.startAutoRefresh();
    this._clock = setInterval(function() { this.currentTime = new Date(); }.bind(this), 30000);
    var self = this;
    this._visibilityHandler = function() {
      if (document.hidden) {
        self.stopAutoRefresh();
      } else {
        self.refreshAll();
        self.startAutoRefresh();
      }
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);
  },
  beforeDestroy: function() {
    if (this._motionQuery && this._motionHandler) {
      this._motionQuery.removeListener(this._motionHandler);
    }
    this.stopAutoRefresh();
    clearInterval(this._clock);
    this.clearRetryTimers();
    if (this._scrollDebounce) clearTimeout(this._scrollDebounce);
    if (this._visibilityHandler) {
      document.removeEventListener('visibilitychange', this._visibilityHandler);
    }
  },
  methods: {
    // 缺测不是零度，逐时与每日预报也不能显示 NaN。
    temperatureText: function(value) {
      var number = parseFloat(value);
      return isFinite(number) ? Math.round(number) + '°' : '--';
    },
    apiDisplayName: function(key) { return API_NAMES[key] || key; },
    // 滚动减载：滚动期间冻结装饰动画（低端机上 blur+动画+滚动同帧合成会卡），
    // 停止滚动 160ms 后恢复
    onScroll: function() {
      var self = this;
      if (!this.isScrolling) this.isScrolling = true;
      if (this._scrollDebounce) clearTimeout(this._scrollDebounce);
      this._scrollDebounce = setTimeout(function() {
        self.isScrolling = false;
        self._scrollDebounce = null;
      }, 160);
    },
    fetchWithCache: function(url, cacheKey, ttl) {
      var cached = apiCache.get(cacheKey);
      if (cached) return Promise.resolve(cached);
      return api.get(url, { timeout: 12000 }).then(function(res) {
        var data = res.data.data;
        apiCache.set(cacheKey, data, ttl);
        return data;
      });
    },
    loadAll: function() {
      var self = this;
      self.loading = true;
      self.error = '';
      self.failedApis = [];

      self.fetchWithCache('/weather/current', 'weather_current', CACHE_CURRENT).then(function(data) {
        self.current = data.now || null;
        self.loading = false;
        self.$nextTick(function() { self.contentVisible = true; });
      }).catch(function() {
        self.failedApis.push('current');
        self.loading = false;
      });

      self.fetchWithCache('/weather/hourly', 'weather_hourly', CACHE_HOURLY).then(function(data) {
        self.hourly = data.hourly || [];
      }).catch(function() { self.failedApis.push('hourly'); });

      self.fetchWithCache('/weather/daily', 'weather_daily', CACHE_DAILY).then(function(data) {
        self.daily = data.daily || [];
      }).catch(function() { self.failedApis.push('daily'); });

      self.fetchWithCache('/weather/air', 'weather_air', CACHE_AIR).then(function(data) {
        self.airData = data || { indexes: [], pollutants: [] };
      }).catch(function() { self.failedApis.push('air'); });

      self.fetchWithCache('/weather/indices', 'weather_indices', CACHE_INDICES).then(function(data) {
        self.indicesData = data.daily || [];
      }).catch(function() { self.failedApis.push('indices'); });

      self.fetchWithCache('/weather/warning', 'weather_warning', CACHE_WARNING).then(function(data) {
        self.warningData = data || { alerts: [] };
      }).catch(function() { self.failedApis.push('warning'); });

      self.fetchWithCache('/weather/minutely', 'weather_minutely', CACHE_MINUTELY).then(function(data) {
        self.minutelyData = data || { summary: '', minutely: [] };
      }).catch(function() { self.failedApis.push('minutely'); });

      setTimeout(function() {
        self.lastUpdateTime = Date.now();
        if (!self.current && !self.hourly.length && !self.daily.length) {
          self.error = '无法获取天气数据';
        }
        if (self.failedApis.length > 0 && self.failedApis.length < 5) {
          self.scheduleRetries();
        }
      }, 8000);
    },
    scheduleRetries: function() {
      var self = this;
      self.clearRetryTimers();
      var copy = self.failedApis.slice();
      for (var i = 0; i < copy.length; i++) {
        (function(k, d) {
          self.retryTimers.push(setTimeout(function() { self.retrySingle(k); }, d));
        })(copy[i], 3000 * (i + 1));
      }
    },
    retrySingle: function(apiKey) {
      var self = this;
      var urls = { current: '/weather/current', hourly: '/weather/hourly', daily: '/weather/daily', air: '/weather/air', indices: '/weather/indices', warning: '/weather/warning', minutely: '/weather/minutely' };
      var keys = { current: 'weather_current', hourly: 'weather_hourly', daily: 'weather_daily', air: 'weather_air', indices: 'weather_indices', warning: 'weather_warning', minutely: 'weather_minutely' };
      var ttls = { current: CACHE_CURRENT, hourly: CACHE_HOURLY, daily: CACHE_DAILY, air: CACHE_AIR, indices: CACHE_INDICES, warning: CACHE_WARNING, minutely: CACHE_MINUTELY };
      var setters = {
        current: function(d) { self.current = d.now || null; },
        hourly: function(d) { self.hourly = d.hourly || []; },
        daily: function(d) { self.daily = d.daily || []; },
        air: function(d) { self.airData = d || { indexes: [], pollutants: [] }; },
        indices: function(d) { self.indicesData = d.daily || []; },
        warning: function(d) { self.warningData = d || { alerts: [] }; },
        minutely: function(d) { self.minutelyData = d || { summary: '', minutely: [] }; }
      };
      apiCache.invalidate(keys[apiKey]);
      self.fetchWithCache(urls[apiKey], keys[apiKey], ttls[apiKey]).then(function(data) {
        setters[apiKey](data);
        var idx = self.failedApis.indexOf(apiKey);
        if (idx !== -1) self.failedApis.splice(idx, 1);
        self.lastUpdateTime = Date.now();
      }).catch(function() {});
    },
    clearRetryTimers: function() {
      for (var i = 0; i < this.retryTimers.length; i++) clearTimeout(this.retryTimers[i]);
      this.retryTimers = [];
    },
    refreshAll: function() {
      ['weather_current', 'weather_hourly', 'weather_daily', 'weather_air', 'weather_indices', 'weather_warning', 'weather_minutely'].forEach(function(k) { apiCache.invalidate(k); });
      this.contentVisible = false;
      this.clearRetryTimers();
      this.loadAll();
    },
    startAutoRefresh: function() {
      var self = this;
      var configs = [
        { url: '/weather/current', key: 'weather_current', ttl: CACHE_CURRENT, setter: function(d) { self.current = d.now || null; } },
        { url: '/weather/hourly', key: 'weather_hourly', ttl: CACHE_HOURLY, setter: function(d) { self.hourly = d.hourly || []; } },
        { url: '/weather/daily', key: 'weather_daily', ttl: CACHE_DAILY, setter: function(d) { self.daily = d.daily || []; } },
        { url: '/weather/air', key: 'weather_air', ttl: CACHE_AIR, setter: function(d) { self.airData = d || { indexes: [], pollutants: [] }; } },
        { url: '/weather/indices', key: 'weather_indices', ttl: CACHE_INDICES, setter: function(d) { self.indicesData = d.daily || []; } },
        { url: '/weather/warning', key: 'weather_warning', ttl: CACHE_WARNING, setter: function(d) { self.warningData = d || { alerts: [] }; } },
        { url: '/weather/minutely', key: 'weather_minutely', ttl: CACHE_MINUTELY, setter: function(d) { self.minutelyData = d || { summary: '', minutely: [] }; } }
      ];
      configs.forEach(function(c) {
        self.refreshTimers.push(setInterval(function() {
          apiCache.invalidate(c.key);
          self.fetchWithCache(c.url, c.key, c.ttl).then(function(data) {
            c.setter(data);
            self.lastUpdateTime = Date.now();
          }).catch(function() {});
        }, c.ttl));
      });
    },
    stopAutoRefresh: function() {
      this.refreshTimers.forEach(clearInterval);
      this.refreshTimers = [];
    },
    formatHourTime: function(fxTime, idx) {
      // 首个预报点也可能是未来一小时，不能拿数组位置冒充实况时间。
      if (!fxTime) return '--';
      var time = new Date(fxTime);
      if (isNaN(time.getTime())) return '--';
      return String(time.getHours()).padStart(2, '0') + ':00';
    },
    isHourNight: function(fxTime) {
      if (!fxTime) return false;
      if (this.sunrise && this.sunset) {
        var d = new Date(fxTime);
        var t = d.getHours() * 60 + d.getMinutes();
        var sr = this.sunrise.split(':');
        var ss = this.sunset.split(':');
        return t < parseInt(sr[0], 10) * 60 + parseInt(sr[1], 10) || t >= parseInt(ss[0], 10) * 60 + parseInt(ss[1], 10);
      }
      var h = new Date(fxTime).getHours();
      return h < 6 || h >= 18;
    },
    formatDailyDate: function(fxDate, idx) {
      if (idx === 0) return '今天';
      if (!fxDate) return '';
      return WEEKDAYS[new Date(fxDate).getDay()];
    },
    tempBarStyle: function(day) {
      var allMin = 100, allMax = -100;
      for (var i = 0; i < this.daily.length; i++) {
        var lo = parseInt(this.daily[i].tempMin, 10);
        var hi = parseInt(this.daily[i].tempMax, 10);
        if (!isNaN(lo) && lo < allMin) allMin = lo;
        if (!isNaN(hi) && hi > allMax) allMax = hi;
      }
      var range = allMax - allMin || 1;
      var lo = parseInt(day.tempMin, 10);
      var hi = parseInt(day.tempMax, 10);
      if (isNaN(lo)) lo = allMin;
      if (isNaN(hi)) hi = allMax;
      var left = ((lo - allMin) / range) * 100;
      var width = Math.max(((hi - lo) / range) * 100, 4);
      return { left: left + '%', width: width + '%' };
    }
  }
};
</script>

<style scoped>
.weather-page {
  /* 应用自己的天空始终配白字，深浅系统主题不再把辅助字切成黑灰。 */
  --text-primary: #fff;
  --ci-secondary-text: rgba(255, 255, 255, 0.9);
  --ci-divider: rgba(255, 255, 255, 0.18);
  --ci-sidebar-bg: rgba(4, 18, 36, 0.22);
  --ios27-label-primary: #fff;
  --label-primary: #fff;
  --ios27-focus-ring-color: #fff;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  position: relative;
  isolation: isolate;
  color: #fff;
  background: #243e5a;
  font-size: 16px;
  line-height: 24px;
}
.weather-sky-scene, .weather-sky-scrim {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
  pointer-events: none;
}
.weather-sky-scene { z-index: 0; }
.weather-sky-scene > .weather-animation { z-index: 0; }
.weather-sky-scrim { z-index: 1; background: rgba(4, 16, 32, 0.62); }
.weather-page > .anb-root { position: relative; z-index: 3; }
.weather-main, .loading-state, .error-state { position: relative; z-index: 2; }
/* 导航沿用一层光学工具底，白色符号在深浅主题都落在同一个深色采样面上。 */
#app .weather-page ::v-deep .anb-back,
#app .weather-page ::v-deep .anb-title,
#app .weather-page ::v-deep .anb-actions-float .ci-floating-control { color: #fff; }
#app .weather-page ::v-deep .anb-back > .ci-optical-backdrop,
#app .weather-page ::v-deep .anb-actions-float .ci-floating-control > .ci-optical-backdrop { background: rgba(4, 18, 36, 0.4); }
.nav-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: #fff;
  background: transparent;
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-standard);
}
.nav-btn:disabled { opacity: 0.5; cursor: default; }
.nav-btn:active { transform: scale(0.94); }
.spin { animation: spin 0.8s ease-in-out infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.loading-state, .error-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px;
  text-align: center;
  color: var(--ci-secondary-text);
}
.error-state h1 { font-size: 22px; line-height: 30px; color: var(--text-primary); }
.weather-skeleton {
  width: 160px;
  height: 80px;
  border-radius: var(--radius-lg);
  background: var(--ci-sidebar-bg);
}
.btn-retry, .weather-retry-part {
  min-height: 44px;
  padding: 10px 18px;
  border: 0;
  border-radius: var(--radius-pill);
  font: inherit;
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-standard);
}
.btn-retry { background: var(--ci-action-fill); color: var(--ci-action-text, #fff); }
.weather-retry-part { color: var(--text-primary); background: var(--ci-sidebar-bg); margin: 4px 8px 0 0; }
.btn-retry:active, .weather-retry-part:active { transform: scale(0.97); }
.weather-main { flex: 1; min-height: 0; overflow: hidden; }
.scroll-all {
  height: 100%;
  box-sizing: border-box;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
  padding: 12px 32px 32px;
}
.weather-document { max-width: 1000px; margin: 0 auto; }
.weather-overview {
  display: block;
}
.hero { min-width: 0; padding: 0 0 20px; text-align: center; }
.hero-location, .hero-temp, .hero-condition, .hero-range, .weather-updated,
.hero-stats, .daylight-details { text-shadow: 0 1px 3px rgba(0, 0, 0, 0.28); }
.hero-location { margin: 0; font-size: 24px; line-height: 30px; font-weight: 500; overflow-wrap: break-word; }
.hero-temp { font-size: 88px; line-height: 96px; font-weight: 300; letter-spacing: -3px; font-variant-numeric: tabular-nums; }
.hero-condition { display: flex; align-items: center; justify-content: center; font-size: 17px; line-height: 24px; }
.hero-condition > * + * { margin-left: 6px; }
.hero-range { margin: 4px 0 0; font-size: 15px; line-height: 22px; }
.weather-updated { margin: 16px 0 0; text-align: center; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); font-variant-numeric: tabular-nums; }
.hero-stats { display: flex; margin: 0; }
.hero-stat { flex: 1; min-width: 0; padding-right: 8px; }
.hero-stat dt { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.hero-stat dd { margin: 4px 0 0; font-size: 17px; font-weight: 500; font-variant-numeric: tabular-nums; }
.daylight-details { display: flex; margin: 12px 0 0; padding-top: 12px; border-top: 1px solid var(--ci-divider); }
.daylight-details > div { flex: 1; min-width: 0; }
.daylight-details dt { color: var(--ci-secondary-text); font-size: 13px; line-height: 20px; }
.daylight-details dd { margin: 4px 0 0; font-size: 17px; line-height: 24px; font-variant-numeric: tabular-nums; }
.weather-forecast { min-width: 0; background: transparent; }
.weather-forecast-columns { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); grid-column-gap: 16px; align-items: start; margin-top: 16px; }
.weather-supporting { min-width: 0; }
.weather-supporting > * + * { margin-top: 16px; }
.weather-section {
  min-width: 0;
  background: transparent;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  padding: 0;
}
.section-title { margin: 0 0 8px; font-size: 17px; line-height: 24px; font-weight: 600; color: var(--text-primary); }
.hourly-section { padding: 12px 16px; }
.forecast-empty { margin: 16px 0; font-size: 15px; line-height: 24px; color: var(--ci-secondary-text); }
.hourly-scroll { display: flex; overflow-x: auto; padding: 0 0 4px; -webkit-overflow-scrolling: touch; overscroll-behavior-x: contain; }
.hourly-item { flex: 1 0 64px; display: flex; flex-direction: column; align-items: center; padding: 4px 0; }
.hourly-item > * + * { margin-top: 8px; }
.h-time { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); white-space: nowrap; }
.h-temp { font-size: 17px; line-height: 24px; font-weight: 500; font-variant-numeric: tabular-nums; }
.daily-section { padding: 16px; }
.daily-item { display: flex; align-items: center; min-height: 44px; border-bottom: 1px solid var(--ci-divider); font-size: 15px; font-variant-numeric: tabular-nums; }
.daily-item:last-child { border-bottom: 0; }
.daily-item > * + * { margin-left: 10px; }
.d-day { width: 38px; flex-shrink: 0; }
.d-condition { width: 56px; color: var(--ci-secondary-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.d-lo, .d-hi { width: 32px; flex-shrink: 0; text-align: right; }
.d-lo { color: var(--ci-secondary-text); }
.d-hi { font-weight: 500; }
.d-bar { flex: 1; min-width: 16px; height: 4px; position: relative; overflow: hidden; border-radius: var(--radius-pill); background: var(--ci-divider); }
.d-bar-fill { position: absolute; top: 0; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent-weather), var(--warning-color)); }
.weather-details { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-column-gap: 16px; align-items: start; margin-top: 16px; }
.warning-section, .air-section, .life-section, .conditions-section { padding: 16px; }
/* 信息分组仅着色，不对正文或其祖先加 backdrop，保留完整天空的空间感。 */
.hourly-section, .daily-section, .conditions-section, .warning-section, .air-section, .life-section {
  background: rgba(4, 18, 36, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: var(--radius-2xl);
  box-sizing: border-box;
}
.partial-errors { margin-top: 24px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.partial-errors p { margin: 0 0 8px; }
/* 共享业务组件保持原始数据与素材，正文在本页统一使用稳定的主题内容色。 */
.weather-page ::v-deep .air-quality, .weather-page ::v-deep .life-index, .weather-page ::v-deep .warning-card { color: var(--text-primary); }
.weather-page ::v-deep .aqi-val { font-size: 32px; line-height: 40px; font-weight: 500; letter-spacing: 0; }
.weather-page ::v-deep .aqi-badge { background-image: linear-gradient(rgba(255, 255, 255, 0.72), rgba(255, 255, 255, 0.72)); color: #15202e; font-size: 13px; line-height: 20px; margin-left: 8px; }
.weather-page ::v-deep .p-row { min-height: 30px; }
.weather-page ::v-deep .p-name, .weather-page ::v-deep .p-val, .weather-page ::v-deep .health-tip,
.weather-page ::v-deep .life-name, .weather-page ::v-deep .no-warning-text,
.weather-page ::v-deep .w-time, .weather-page ::v-deep .w-desc { font-size: 13px; line-height: 20px; opacity: 1; color: var(--ci-secondary-text); }
.weather-page ::v-deep .p-val { color: var(--text-primary); }
.weather-page ::v-deep .health-tip { padding-top: 12px; border-top-color: var(--ci-divider); }
.weather-page ::v-deep .life-grid { grid-gap: 12px 16px; }
.weather-page ::v-deep .life-item { min-height: 44px; padding: 4px 0; }
.weather-page ::v-deep .life-icon { color: var(--text-primary); opacity: 1; font-size: 18px; width: 22px; margin-right: 8px; }
.weather-page ::v-deep .life-cat { font-size: 15px; line-height: 22px; white-space: normal; }
.weather-page ::v-deep .no-warning { justify-content: flex-start; min-height: 32px; }
.weather-page ::v-deep .no-warning-text { margin-left: 8px; }
.weather-page ::v-deep .w-header { flex-wrap: wrap; }
.weather-page ::v-deep .w-type { font-size: 15px; line-height: 22px; }
.weather-page ::v-deep .w-level { font-size: 13px; }
.weather-page ::v-deep .w-headline { font-size: 15px; line-height: 24px; opacity: 1; margin-top: 6px; }
.weather-page ::v-deep .warning-item { padding: 8px 0; border-bottom-color: var(--ci-divider); }
.weather-page ::v-deep .rain-alert { margin: 0 0 16px; padding: 10px 0; background: transparent; border: 0; border-radius: 0; }
.weather-page ::v-deep .rain-text { margin-left: 8px; }
.weather-page ::v-deep .rain-summary { color: var(--text-primary); font-size: 15px; line-height: 24px; white-space: normal; }
.weather-page button:focus, .hourly-scroll:focus { outline: 2px solid var(--ios27-focus-ring-color, var(--ci-link-text)); outline-offset: -3px; }
@supports selector(:focus-visible) { .weather-page button:focus:not(:focus-visible) { outline: none; } }
@media (max-width: 700px) {
  .scroll-all { padding: 8px 20px 24px; }
  .hero { padding-bottom: 16px; }
  .weather-forecast-columns { grid-template-columns: minmax(0, 1fr); grid-row-gap: 16px; }
  .weather-details { grid-template-columns: minmax(0, 1fr); grid-row-gap: 16px; }
  .d-condition { width: 48px; }
}
@media (max-height: 420px) and (min-width: 701px) {
  .scroll-all { padding-top: 4px; }
  .hero { padding-bottom: 12px; }
  .hero-temp { font-size: 64px; line-height: 76px; }
}
[data-perf="low"] .weather-page .spin, [data-no-motion="true"] .weather-page .spin { animation: none; }
@media (prefers-reduced-motion: reduce) {
  .spin { animation: none; }
  .nav-btn, .btn-retry, .weather-retry-part { transition: none; }
}
[data-glass="flat"] #app .weather-page ::v-deep .anb-back > .ci-optical-backdrop,
[data-glass="flat"] #app .weather-page ::v-deep .anb-actions-float .ci-floating-control > .ci-optical-backdrop,
[data-perf="low"] #app .weather-page ::v-deep .anb-back > .ci-optical-backdrop,
[data-perf="low"] #app .weather-page ::v-deep .anb-actions-float .ci-floating-control > .ci-optical-backdrop,
[data-glass-transparency="fully-tinted"] #app .weather-page ::v-deep .anb-back > .ci-optical-backdrop,
[data-glass-transparency="fully-tinted"] #app .weather-page ::v-deep .anb-actions-float .ci-floating-control > .ci-optical-backdrop { background: #132a42; }
@media (prefers-reduced-transparency: reduce) {
  #app .weather-page ::v-deep .anb-back > .ci-optical-backdrop,
  #app .weather-page ::v-deep .anb-actions-float .ci-floating-control > .ci-optical-backdrop { background: #132a42; }
}

/* 天空与正文从顶边铺开，浮动控件不再切走52px。 */
.weather-page > .anb-root.anb-floating { position: absolute; }

</style>
