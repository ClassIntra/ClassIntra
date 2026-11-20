<template>
  <!-- 桌面状态栏（iPadOS 顶栏）：左侧时间 + 日期，右侧网络与电量
       纯展示层，pointer-events: none —— 不吃任何桌面手势（滑页/长按/下拉） -->
  <div class="desktop-status-bar" aria-hidden="true">
    <div class="status-left">
      <span class="status-time">{{ timeText }}</span>
      <span class="status-date">{{ dateText }}</span>
    </div>
    <div class="status-right">
      <i
        class="status-icon"
        :class="wifiConnected ? 'fa-solid fa-wifi' : 'fa-solid fa-wifi status-wifi-off'"
      ></i>
      <span v-if="batteryLevel >= 0" class="status-battery">
        <i v-if="charging" class="status-bolt fa-solid fa-bolt"></i>
        <i class="status-icon" :class="batteryIcon"></i>
        <span class="status-battery-text">{{ batteryLevel }}%</span>
      </span>
    </div>
  </div>
</template>

<script>
import api from '@/utils/api';

var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export default {
  name: 'DesktopStatusBar',
  data: function() {
    return {
      timeText: '',
      dateText: '',
      wifiConnected: false,
      batteryLevel: -1,
      charging: false,
      _tickTimer: null,
      _netTimer: null
    };
  },
  computed: {
    batteryIcon: function() {
      var lv = this.batteryLevel;
      if (lv <= 10) return 'fa-solid fa-battery-empty';
      if (lv <= 35) return 'fa-solid fa-battery-quarter';
      if (lv <= 65) return 'fa-solid fa-battery-half';
      if (lv <= 90) return 'fa-solid fa-battery-three-quarters';
      return 'fa-solid fa-battery-full';
    }
  },
  mounted: function() {
    var self = this;
    this.refreshClock();
    this.scheduleClock();
    // 首次探测延后 1.2s：服务端要跑 netsh（实测 ~200ms），没必要跟首屏资源抢连接；
    // 空着就空着，Wi-Fi 图标先按「未知」显示，1.2s 后落位。
    this._netDelay = setTimeout(function() {
      self._netDelay = null;
      self.refreshNetwork();
    }, 1200);
    this._netTimer = setInterval(this.refreshNetwork, 60000);
    this.initBattery();
  },
  beforeDestroy: function() {
    if (this._tickTimer) clearTimeout(this._tickTimer);
    if (this._netDelay) clearTimeout(this._netDelay);
    if (this._netTimer) clearInterval(this._netTimer);
  },
  methods: {
    refreshClock: function() {
      var d = new Date();
      var hh = ('0' + d.getHours()).slice(-2);
      var mm = ('0' + d.getMinutes()).slice(-2);
      this.timeText = hh + ':' + mm;
      this.dateText = (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + WEEK[d.getDay()];
    },
    // 对齐到下一个整分再刷新：避免每秒唤醒主线程（状态栏常驻，唤醒成本要压到最低）
    scheduleClock: function() {
      var self = this;
      var now = new Date();
      var delay = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 30;
      this._tickTimer = setTimeout(function() {
        self.refreshClock();
        self.scheduleClock();
      }, delay);
    },
    refreshNetwork: function() {
      var self = this;
      api.get('/system/network-info').then(function(res) {
        var data = (res.data && res.data.data) || {};
        self.wifiConnected = !!data.connected;
      }).catch(function() {
        self.wifiConnected = false;
      });
    },
    // Battery Status API 在非安全上下文（http + 局域网 IP）不可用 → 静默隐藏
    initBattery: function() {
      var self = this;
      if (!navigator.getBattery) return;
      try {
        navigator.getBattery().then(function(bat) {
          function sync() {
            self.batteryLevel = Math.round(bat.level * 100);
            self.charging = !!bat.charging;
          }
          sync();
          bat.addEventListener('levelchange', sync);
          bat.addEventListener('chargingchange', sync);
        }).catch(function() {});
      } catch (e) {}
    }
  }
};
</script>

<style scoped>
.desktop-status-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 64px;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 26px;
  /* 纯展示：桌面手势全部下传 */
  pointer-events: none;
  color: var(--text-on-wallpaper, #fff);
  text-shadow: var(--text-shadow-wallpaper, 0 1px 3px rgba(0, 0, 0, 0.6));
  -webkit-font-smoothing: antialiased;
}

.status-left {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.status-time {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.2px;
  /* 等宽数字：分钟变化时不会左右跳动 */
  font-variant-numeric: tabular-nums;
  -webkit-font-feature-settings: 'tnum';
  font-feature-settings: 'tnum';
}

.status-date {
  font-size: 12px;
  font-weight: 500;
  opacity: 0.82;
  white-space: nowrap;
}

.status-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.status-icon {
  font-size: 13px;
  line-height: 1;
}

/* 未连接：降透明度而不是加斜杠，保持状态栏克制 */
.status-wifi-off {
  opacity: 0.38;
}

.status-battery {
  display: flex;
  align-items: center;
  gap: 5px;
}

.status-battery-text {
  font-size: 11px;
  font-weight: 500;
  opacity: 0.82;
  font-variant-numeric: tabular-nums;
}

/* 充电闪电：比电池图标小一号，放在电池左侧 */
.status-bolt {
  font-size: 9px;
  color: #FFD60A;
  margin-right: -2px;
}
</style>
