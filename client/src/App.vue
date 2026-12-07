<template>
  <div
    id="app"
    :data-theme="theme"
    :style="showDesktopBackdrop ? desktopBackdropStyle : null"
    @click="handleGlobalTap"
  >
    <!-- 应用页时 #app 自身铺桌面壁纸：容器缩放转场必须露出「桌面」而不是纯黑，
         否则「从图标展开」会变成「从黑洞里冒出来」。
         用根容器背景而不是额外的一层 div —— 零层叠风险，页面内容天然盖在上面。 -->
    <SuperIsland ref="superIsland" v-show="!isLocked && !desktopSettingsPanelOpen" />
    <!-- 页面切换：保持与原版完全一致的结构（本系统数月的稳定基线）。
         应用打开动画不挂在这里 —— 由 appOpenTransition 在导航完成后以 WAAPI 播放
         （后置动画不可能阻塞导航；此前挂在 transition 钩子上曾导致真机卡死） -->
    <transition name="page-fade" mode="out-in">
      <ErrorBoundary ref="pageBoundary" :class="{ 'ci-system-app': isSystemSurface }">
        <router-view></router-view>
      </ErrorBoundary>
    </transition>
    <transition name="toast-fade">
      <div :key="toast.seq" v-if="toast.show" class="global-toast" :class="[toast.type, { 'global-toast--link': !!toast.link }]" role="status" aria-live="polite" @click="goToastLink">
        <i :class="toastIconClass" class="toast-icon" aria-hidden="true"></i>
        <span class="toast-text">{{ toast.message }}</span>
        <span v-if="toast.link" class="toast-link">{{ toast.link.label || '查看' }}<i class="fa-solid fa-chevron-right" aria-hidden="true"></i></span>
        <!-- 常驻提示也要能关掉，否则会一直挡在灵动岛下方 -->
        <button type="button" class="toast-close" aria-label="关闭提示" @click.stop="$store.commit('toast/HIDE_TOAST')">
          <i class="fa-solid fa-xmark" aria-hidden="true"></i>
        </button>
        <!-- 会自己走完的细线：不用数字倒计时，也能预感到提示即将消失；常驻提示不画 -->
        <span v-if="toast.duration > 0" class="toast-progress" :style="{ '--toast-duration': toast.duration + 'ms' }" aria-hidden="true"></span>
      </div>
    </transition>
    <ModalDialog ref="modalDialog" />
    <GlobalSearch ref="globalSearch" />
    <BigTextOverlay ref="bigTextOverlay" />
    <transition name="lock-fade">
      <LockScreen v-if="isLocked" @unlock="unlockScreen" />
    </transition>
  </div>
</template>

<script>
import SuperIsland from '@/components/SuperIsland.vue';
import LockScreen from '@/components/LockScreen.vue';
import GlobalSearch from '@/components/GlobalSearch.vue';
import BigTextOverlay from '@/components/BigTextOverlay.vue';
import api from '@/utils/api';
import updateChecker from '@/utils/update-checker';
import wsManager from '@/utils/websocket';
import commandInbox from '@/utils/command-inbox';
import audioManager from '@/utils/audio-manager';
import islandNotify from '@/utils/island-notify';
import reminderChecker from '@/utils/reminder-checker';
import { getThemeEngine } from '@/core/theme-engine';
import { getHotkeyManager } from '@/core/hotkey-manager';
import router from '@/router';
import { marketRegistry } from '@/core/market-registry';
import { syncOverlays, setOverlaysVisible, setActiveRoute } from '@/core/market-overlay-host';
import { syncMarketWidgets } from '@/core/widget-aggregator';
import { syncMarketThemes } from '@/core/theme-market';
import appOpenTransition from '@/core/app-open-transition';
import experimental from '@/core/experimental-features';
import { createPageMotion } from '@/core/page-motion';
import { initEdgeSwipeBack } from '@/core/edge-swipe-back';
import { WALLPAPER_MAP, isVideoWallpaper, resolveStaticWallpaper } from '@/utils/wallpaper-bg';
import { scheduleDesktopWarmup, warmWallpaper } from '@/utils/desktop-preload';

// 等待懒加载页面就绪，但只允许当前这次导航播放；不持有路由完成回调。
function waitPageReady(vm, callback, tries, epoch, routeKey) {
  if (vm._isDestroyed || vm._isBeingDestroyed || vm._routeMotionEpoch !== epoch ||
      !vm.$route || (vm.$route.fullPath || vm.$route.path) !== routeKey) return;
  var boundary = vm.$refs.pageBoundary;
  var el = boundary && boundary.$el;
  if (el && (el.querySelector('*') || tries >= 30)) {
    vm._pageReadyFrame = null;
    callback(el);
    return;
  }
  if (tries >= 30) return;
  vm._pageReadyFrame = window.requestAnimationFrame(function() {
    vm._pageReadyFrame = null;
    waitPageReady(vm, callback, tries + 1, epoch, routeKey);
  });
}

export default {
  name: 'App',
  components: {
    SuperIsland: SuperIsland,
    LockScreen: LockScreen,
    GlobalSearch: GlobalSearch,
    BigTextOverlay: BigTextOverlay
  },
  data: function() {
    return {
      isLocked: localStorage.getItem('app_locked') === 'true',
      lockTapTimes: [],
      lockScreenEnabled: true,
      marketSyncPromise: null,
      marketSyncEventKey: ''
    };
  },
  watch: {
    // 应用打开/返回动画（WAAPI 后置播放）：导航已完成才启动动画 —— 从结构上不可能阻塞导航。
    // （此前把动画挂在 transition 钩子上，真机时序竞态导致"卡在应用界面"，已彻底移除）
    '$route': function(to, from) {
      var self = this;
      // 悬浮层门禁：登录/注册/封禁页、未登录、账号被封 —— 必须整体隐藏。
      // 放在动画分支之前：后面有 early return，漏在这里就会「登录页上还蹲着桌宠」。
      this.syncOverlayGate(to);
      // 离开桌面（去应用/设置）后空闲预热动态壁纸：限制并发，也不与当前页面抢首屏
      if (from && from.path === '/' && to && to.path !== '/') scheduleDesktopWarmup(null, 1500);
      this.cancelRouteMotion();
      var fromDesktop = !!from && (from.name === 'Desktop' || from.path === '/');
      var toDesktop = !to || to.name === 'Desktop' || to.path === '/';
      // 应用内前进/后退方向（iPadOS push 从右入、pop 从左入）
      var back = !!this._navBack;
      this._navBack = false;
      // 先判定动画种类，再过实验性开关——开关关闭时不消费图标 rect，
      // 这样用户在设置里开启后，下一次从桌面打开应用仍能正常播放。
      var kind = null;
      if (fromDesktop && !toDesktop && appOpenTransition.hasPendingOrigin()) {
        kind = 'open';
      } else if (!fromDesktop && toDesktop && appOpenTransition.canCollapse(from && from.path)) {
        kind = 'home';
      } else if (!fromDesktop && !toDesktop && from && to && from.path !== to.path) {
        kind = back ? 'pop' : 'push';
      }
      if (!kind || !appOpenTransition.enabled(kind)) return;
      if (kind === 'open') {
        var o = appOpenTransition.consumeOrigin(to.path);
        if (!o) return;
        this.scheduleRouteMotion('open', o);
      } else if (kind === 'home') {
        // 返回桌面保留壁纸原尺寸，不再把整屏缩成小图标然后放大。
        var origin = appOpenTransition.getLastOrigin();
        appOpenTransition.clearLast();
        if (!origin) return;
        this.scheduleRouteMotion('home');
      } else {
        // 应用内页面切换：push 从右侧滑入、pop 从左侧滑入
        this.scheduleRouteMotion(kind);
      }
    },
    // 登录 / 登出 / 被封禁（WS 推送改 user.status）时也要立即生效，不必等路由跳转
    '$store.state.auth.token': function() { this.syncOverlayGate(); },
    '$store.state.auth.user': function() { this.syncOverlayGate(); },
    // 壁纸变更（设置页切换 / 服务端水合）后立刻预热静态图；
    // 动态壁纸不在这里预热 —— 设置页的「自动轮换」每 30s 换一张，逐张拉视频会白耗流量，
    // 视频改由启动期/离开桌面后的空闲预热负责。
    '$store.state.settings.wallpaper': function(wp) {
      if (!isVideoWallpaper(wp)) warmWallpaper(wp);
    }
  },
  computed: {
    // 共享视觉契约只作用于宿主应用，不重绘市场游戏、用户桌面或认证页。
    isSystemSurface: function() {
      var route = this.$route || {};
      var meta = route.meta || {};
      if (!route.path || route.path === '/' || meta.market) return false;
      return !!meta.appName || ['/announcements', '/browser', '/dev/runtime', '/dev/perf'].indexOf(route.path) !== -1;
    },
    theme: function() {
      return this.$store.state.settings.theme;
    },
    // 只在「应用页」需要桌面底色：桌面自己有壁纸层，登录/注册/封禁页有认证壁纸
    showDesktopBackdrop: function() {
      var r = this.$route;
      if (!r) return false;
      return !!(r.meta && r.meta.appName) && r.path !== '/';
    },
    desktopBackdropStyle: function() {
      var wp = this.$store.state.settings.wallpaper;
      // 视频壁纸在应用背后无法播放（页面已卸载），用同色系渐变代表桌面
      if (isVideoWallpaper(wp)) return { background: WALLPAPER_MAP['default'] };
      return resolveStaticWallpaper(wp);
    },
    toast: function() {
      return this.$store.state.toast || { show: false, message: '', type: 'info' };
    },
    toastIconClass: function() {
      if (this.toast.type === 'success') return 'fa-solid fa-circle-check';
      if (this.toast.type === 'error') return 'fa-solid fa-circle-xmark';
      return 'fa-solid fa-circle-info';
    },
    isBannedPage: function() {
      return this.$route.name === 'Banned';
    },
    // 桌面设置面板打开时隐藏超能岛（面板全屏覆盖，避免顶部叠层冲突）
    desktopSettingsPanelOpen: function() {
      return this.$store.state.desktop && this.$store.state.desktop.settingsPanelOpen;
    }
  },
  methods: {
    installRouteMotionPolicy: function() {
      var self = this;
      this._routePolicyChanged = function() { if (!appOpenTransition.enabled()) self.cancelRouteMotion(); };
      this._routePolicyObserver = new window.MutationObserver(this._routePolicyChanged);
      this._routePolicyObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-perf', 'data-no-motion'] });
      this._routeMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
      if (this._routeMotionMedia.addListener) this._routeMotionMedia.addListener(this._routePolicyChanged);
    },
    cancelRouteMotion: function() {
      this._routeMotionEpoch = (this._routeMotionEpoch || 0) + 1;
      if (this._pageReadyFrame) window.cancelAnimationFrame(this._pageReadyFrame);
      this._pageReadyFrame = null;
      if (this._routeMotion) this._routeMotion.cancel();
    },
    scheduleRouteMotion: function(kind, origin) {
      var self = this;
      var epoch = this._routeMotionEpoch;
      var routeKey = this.$route.fullPath || this.$route.path;
      if (!this._routeMotion) this._routeMotion = createPageMotion(function(active) {
        if (active) document.documentElement.setAttribute('data-page-moving', 'true');
        else document.documentElement.removeAttribute('data-page-moving');
      });
      this.$nextTick(function() {
        waitPageReady(self, function(el) {
          if (!appOpenTransition.enabled()) return;
          self._routeMotion.play(el, kind, origin, window.innerWidth, window.innerHeight);
        }, 0, epoch, routeKey);
      });
    },

    // 带 link 的 toast：整条可点，跳到 link.route —— 通知的最后一公里
    goToastLink: function() {
      var link = this.toast && this.toast.link;
      if (!link || !link.route) return;
      this.$store.commit('toast/HIDE_TOAST');
      this.$router.push(link.route).catch(function() {});
    },
    // 悬浮层门禁：未登录 / 登录页 / 注册页 / 封禁页 / 账号被封 → 隐藏
    // 同时算出当前路由归属的全屏应用，让常驻悬浮层（桌宠）让位
    syncOverlayGate: function(route) {
      var r = route || this.$route || {};
      var name = r.name;
      var isGatePage = (name === 'Login' || name === 'Register' || name === 'Banned');
      var auth = (this.$store && this.$store.state && this.$store.state.auth) || {};
      var token = auth.token || null;
      if (!token) { try { token = localStorage.getItem('token'); } catch (e) { token = null; } }
      var user = auth.user || null;
      if (!user) { try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { user = null; } }
      var disabled = !!(user && user.status === 'disabled');
      setOverlaysVisible(!!token && !isGatePage && !disabled);
      setActiveRoute(r.path || r.fullPath || '');
    },

    handleGlobalTap: function() {
      if (this.isLocked) return;
      // 管理员在管控中心关闭锁屏功能后，锁屏手势不再生效
      if (!this.lockScreenEnabled) return;
      var now = Date.now();
      this.lockTapTimes.push(now);
      if (this.lockTapTimes.length > 5) {
        this.lockTapTimes = this.lockTapTimes.slice(-5);
      }
      if (this.lockTapTimes.length === 5) {
        var diff = this.lockTapTimes[4] - this.lockTapTimes[0];
        if (diff < 1000) {
          this.lockScreen();
          this.lockTapTimes = [];
        }
      }
    },
    lockScreen: function() {
      this.isLocked = true;
      localStorage.setItem('app_locked', 'true');
      if (this.$store.state.music.isPlaying) {
        this._wasPlayingBeforeLock = true;
        audioManager.pause();
      } else {
        this._wasPlayingBeforeLock = false;
      }
      this._mutedBeforeLock = this.$store.state.music.isMuted;
      audioManager.getAudio().muted = true;
      this.$store.commit('music/SET_MUTED', true);
    },
    unlockScreen: function() {
      this.isLocked = false;
      localStorage.removeItem('app_locked');
      audioManager.getAudio().muted = !!this._mutedBeforeLock;
      this.$store.commit('music/SET_MUTED', !!this._mutedBeforeLock);
      if (this._wasPlayingBeforeLock) {
        audioManager.resume();
      }
    },
    // 加载锁屏功能开关（由管理员在管控中心配置）
    // 复用 router.getAppControl() 的缓存：与路由守卫 / 桌面共享同一次 /system/app-control 请求，
    // 避免冷启动时同一接口被重复拉取（原先此处是裸 api.get，与守卫、桌面各拉一次）。
    loadLockScreenState: function() {
      var self = this;
      router.getAppControl().then(function(data) {
        if (data && typeof data.lock_screen !== 'undefined') {
          self.lockScreenEnabled = !!data.lock_screen;
        }
      }).catch(function() {
      });
    },
    // 开发预览挂载/注销（devkit preview 推送 market_app_changed action=preview-*）：
    // 只同步预览清单与路由，不动 app_control / 桌面布局（预览不落库）
    syncPreviewApps: function() {
      var self = this;
      return marketRegistry.fetchPreviews().then(function(apps) {
        if (router.registerMarketApps) router.registerMarketApps(apps);
        syncOverlays(apps);
        syncMarketWidgets(apps);
        var meta = self.$route.meta || {};
        if (meta.market && meta.appName && !marketRegistry.getInstalled(meta.appName)) {
          return self.$router.push({ name: 'Desktop' });
        }
        return apps;
      });
    },
    syncMarketAppControl: function(appName, enabled, action) {
      var self = this;
      var eventKey = [appName || '', enabled ? 'enabled' : 'disabled', action || 'control'].join(':');
      if (self.marketSyncEventKey === eventKey && self.marketSyncPromise) {
        return self.marketSyncPromise;
      }
      self.marketSyncEventKey = eventKey;
      if (router.clearAppControlCache) router.clearAppControlCache();
      self.marketSyncPromise = api.get('/system/app-control').then(function(response) {
        var data = response.data.data || {};
        var enabledApps = Array.isArray(data.enabled_apps) ? data.enabled_apps : [];
        self.$store.commit('desktop/SET_ENABLED_APPS', enabledApps);
        return marketRegistry.refresh().then(function(apps) {
          if (router.registerMarketApps) router.registerMarketApps(apps);
          // 全局悬浮层 + 市场小组件随清单同步（安装/卸载/启停/更新都会走到这里）
          syncOverlays(apps);
          syncMarketWidgets(apps);
          // 市场应用图标在空闲时进缓存：回到桌面不出现字标占位
          scheduleDesktopWarmup(apps, 1200);
          return self.$store.dispatch('desktop/loadDesktopLayout', enabledApps).then(function() {
            var currentApp = self.$route.meta && self.$route.meta.appName;
            if ((!enabled || action === 'uninstalled') && currentApp === appName) {
              return self.$router.push({ name: 'Desktop' }).then(function() {
                self.$store.commit('toast/SHOW_TOAST', {
                  message: action === 'uninstalled' ? '应用已卸载，已返回桌面' : '应用已被班管暂停，已返回桌面',
                  type: 'info'
                });
                return apps;
              });
            }
            if (action === 'installed') {
              self.$store.commit('toast/SHOW_TOAST', { message: '班管已安装新应用，桌面已更新', type: 'info' });
            } else if (action === 'updated') {
              self.$store.commit('toast/SHOW_TOAST', { message: '应用已更新', type: 'success' });
            }
            return apps;
          });
        });
      }).catch(function(error) {
        self.$store.commit('toast/SHOW_TOAST', {
          message: error && error.message ? '应用状态同步失败，请刷新重试' : '应用状态同步失败，请刷新重试',
          type: 'error'
        });
        throw error;
      }).finally(function() {
        self.marketSyncPromise = null;
      });
      return self.marketSyncPromise;
    },
    // 服务端设置水合：wallpaper / theme / avatar_color（登录后与已登录刷新共用）
    hydrateServerSettings: function(serverSettings) {
      if (!serverSettings) return;
      if (serverSettings.wallpaper && serverSettings.wallpaper !== 'default') {
        var localWp = localStorage.getItem('wallpaper') || 'default';
        if (localWp !== serverSettings.wallpaper) {
          this.$store.commit('settings/SET_WALLPAPER', serverSettings.wallpaper);
        }
      }
      if (serverSettings.theme) {
        var localTheme = localStorage.getItem('theme');
        if (!localTheme) {
          this.$store.commit('settings/SET_THEME', serverSettings.theme);
        }
      }
      // 同步头像颜色到 localStorage（服务端优先）
      if (serverSettings.avatar_color) {
        var uid = '';
        try {
          var storedUser = JSON.parse(localStorage.getItem('user') || 'null');
          uid = (storedUser && storedUser.user_id) || '';
        } catch (e) { uid = ''; }
        if (uid) {
          localStorage.setItem('avatar_color_' + uid, serverSettings.avatar_color);
        }
      }
    },
    // 断网时立即锁屏并隐藏敏感信息（同步执行，零延迟，不删除本地数据）
    lockForOffline: function() {
      if (this.isLocked && this._offlineLocked) return;
      this._offlineSince = Date.now();
      // 第一步：同步隐藏所有内容（CSS优先，0ms生效）
      document.documentElement.classList.add('offline-secure');
      // 黑匣子（2026-12-07）：拉起黑幕的同一毫秒上报一次，只为在服务端留下时间线。
      // ⚠️ 断网时这请求必然发不出去 —— 所以失败后写本地队列，等心跳恢复时补发
      //    （见 _flushOfflineQueue）。否则"断网黑幕"这条最关键的证据永远落不了地。
      try {
        var wsOk = false;
        try { wsOk = !!(wsManager && wsManager.isReady && wsManager.isReady()); } catch (e0) {}
        var payload = {
          at: Date.now(),
          path: location.pathname,
          ws: wsOk,
          online: !!(this.$store.state.network && this.$store.state.network.online)
        };
        var self0 = this;
        api.post('/system/offline-report', payload, { timeout: 4000 }).catch(function() {
          try {
            var q = JSON.parse(localStorage.getItem('_ci_offline_q') || '[]');
            q.push(payload);
            if (q.length > 20) q = q.slice(-20);
            localStorage.setItem('_ci_offline_q', JSON.stringify(q));
          } catch (e2) { /* 队列写不进去也不影响黑幕 */ }
        });
      } catch (e1) {}
      // 第二步：清除标题
      this._savedTitle = document.title;
      document.title = '';
      // 第三步：立即触发锁屏
      this.lockScreen();
      // 第四步：异步清空敏感DOM内容（防止查看源码泄露，不删除localStorage）
      var self = this;
      requestAnimationFrame(function() {
        self._clearSensitiveContent();
      });
    },
    // 补发断网期间沉没的上报（心跳恢复成功时调用）
    _flushOfflineQueue: function() {
      var q = [];
      try { q = JSON.parse(localStorage.getItem('_ci_offline_q') || '[]'); } catch (e) { q = []; }
      if (!q.length) return;
      try { localStorage.removeItem('_ci_offline_q'); } catch (e2) {}
      for (var i = 0; i < q.length; i++) {
        try {
          api.post('/system/offline-report', q[i], { timeout: 5000 }).catch(function() {});
        } catch (e3) {}
      }
    },
    // 恢复网络时解锁
    restoreFromOffline: function() {
      if (!this._offlineLocked) return;
      this._offlineLocked = false;
      this.isLocked = false;
      localStorage.removeItem('app_locked');
      document.documentElement.classList.remove('offline-secure');
      // 恢复标题
      if (this._savedTitle) {
        document.title = this._savedTitle;
        this._savedTitle = '';
      }
    },
    // 清空页面中所有敏感区域的DOM内容
    _clearSensitiveContent: function() {
      var sensitiveSelectors = [
        '.chat-page', '.chat-messages', '.message-list', '.message-item',
        '.community-page', '.post-list', '.post-content', '.post-card',
        '.comment-list', '.comment-item', '.comment-content',
        '.private-chat', '.group-chat',
        '.message-input', '.chat-input', '.chat-sidebar',
        '.community-sidebar', '.user-profile', '.profile-info'
      ];
      for (var i = 0; i < sensitiveSelectors.length; i++) {
        var els = document.querySelectorAll(sensitiveSelectors[i]);
        for (var j = 0; j < els.length; j++) {
          els[j].textContent = '';
        }
      }
    },
    detectPerformance: function() {
      var cores = navigator.hardwareConcurrency || 2;
      var memory = navigator.deviceMemory || 4;
      // 结果只跟硬件有关，但 getContext('webgl') 在没有可用 GPU 的机型上会退化成
      // 软件上下文，个别平板一次要几百毫秒 —— 而它只是启动期的一次性档位判断。
      // 缓存 7 天：换设备（核数/内存变）或浏览器内核升级（UA 变）时指纹不同，
      // 缓存自动失效，不会把降级状态永久钉在旧判断上。
      var fp = cores + 'x' + memory + 'x' + String(navigator.userAgent || '').slice(0, 48);
      var cacheKey = 'ci:perf-level';
      try {
        var cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        if (cached && cached.fp === fp && cached.level && (Date.now() - cached.at) < 7 * 86400000) {
          return cached.level;
        }
      } catch (e) { /* 缓存损坏按未命中处理 */ }

      var level = 'high';
      try {
        var canvas = document.createElement('canvas');
        var gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
        var isLow = cores <= 2 || memory <= 2;
        if (!gl || isLow) level = 'low';
        else if (cores <= 4 && memory <= 4) level = 'medium';
        // 探测用的上下文立刻回收，别让它占着一个 GL 上下文（某些机型上限只有 8 个）
        if (gl && gl.getExtension) {
          var lose = gl.getExtension('WEBGL_lose_context');
          if (lose && typeof lose.loseContext === 'function') lose.loseContext();
        }
      } catch (e) {
        level = 'low';
      }
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ fp: fp, level: level, at: Date.now() }));
      } catch (e) { /* 隐私模式写入失败不影响本次结果 */ }
      return level;
    },

    /**
     * 统一落地的账号状态变更（封禁/解封）。
     * 三个来源共用：WS 实时消息、指令信箱补拉、check-status 的 403 响应。
     * 幂等：重复调用只会重复 set 同一个状态，不会叠加副作用。
     */
    applyAccountStatus: function(status, reason, banExpiresAt) {
      var self = this;
      var user = null;
      try { user = JSON.parse(localStorage.getItem('user') || 'null'); } catch (e) { user = null; }
      if (!user) return;

      if (status === 'disabled') {
        self.$store.commit('auth/SET_USER', Object.assign({}, user, {
          status: 'disabled',
          ban_reason: reason || '',
          ban_expires_at: banExpiresAt || null
        }));
        if (self.$route.name !== 'Banned') {
          self.$router.push({ name: 'Banned' });
        }
      } else if (status === 'active') {
        self.$store.commit('auth/SET_USER', Object.assign({}, user, {
          status: 'active',
          ban_reason: null,
          ban_expires_at: null
        }));
        // 若当前停在小黑屋页面，通知 Banned 组件解封
        if (self.$route.name === 'Banned') {
          window.dispatchEvent(new CustomEvent('classintra-unban'));
        }
      }
    },

    /**
     * 处理 /auth/check-status 的失败响应。
     * ⚠️ 此前所有调用点的 catch 都是空的 —— 服务端在账号被封时返回
     * code 403「该账号已被禁用」，axios 视为 error 走 catch，封禁信号被整个吞掉，
     * 设备要等到下一次偶然的推送才知道自己被封了。这是「封禁不及时」的第二大成因。
     */
    handleStatusCheckError: function(err) {
      // 服务端在账号被封时返回的是 **HTTP 200 + body.code 403**（见 routes/auth.js:230），
      // 所以 axios 走的是 .then 而不是 .catch。这个函数两种形态都接：
      // 既处理真正的网络错误（err.response.data），也处理 200 里的 403 body。
      var body = null;
      if (err && err.response && err.response.data) body = err.response.data;
      else if (err && err.data) body = err.data;
      else if (err && err.code !== undefined) body = err;
      if (body && body.code === 403 && body.message === '该账号已被禁用') {
        this.applyAccountStatus('disabled', body.ban_reason || '账号已被禁用', body.ban_expires_at || null);
      }
    },

    /** 指令信箱：大字显示 / 撤回 */
    handleBigTextCommand: function(payload) {
      if (this.$refs.bigTextOverlay) {
        this.$refs.bigTextOverlay.show(payload);
      }
    },

    handleBigTextRecallCommand: function(payload) {
      if (this.$refs.bigTextOverlay) {
        this.$refs.bigTextOverlay.hide(payload && payload.id);
      }
    },

    /** 指令信箱：账号状态（离线设备上线后补执行封禁/解封） */
    handleAccountStatusCommand: function(payload) {
      if (payload && payload.status) {
        this.applyAccountStatus(payload.status, payload.reason || '', payload.ban_expires_at || null);
      }
    }
  },
  mounted: function() {
    this.installRouteMotionPolicy();
    var self = this;
    this.syncOverlayGate();
    // 调试/探针钩子：直接切悬浮层门禁（登录页 / 封禁页两条路径由路由驱动，
    // 但真机封禁态不好造，探针用它验证同一条链路）
    try {
      window.__ciOverlayGate = function(route) { self.syncOverlayGate(route); return 1; };
    } catch (e) {}
    // 全局搜索里的「锁定屏幕」命令：isLocked 是组件内状态（不在 store），
    // 命令侧通过自定义事件解耦，避免 search-sources 反向依赖 App 组件。
    this._onLockRequest = function() { self.lockScreen(); };
    window.addEventListener('classintra:lock', this._onLockRequest);
    // 浏览器/手势返回时 Vue Router 由 popstate 驱动：在这里打标，
    // 交给 $route watcher 选择反向过渡。400ms 后自动复位，避免异常路径残留。
    this._onPopState = function() {
      self._navBack = true;
      if (self._navBackTimer) clearTimeout(self._navBackTimer);
      self._navBackTimer = setTimeout(function() { self._navBack = false; }, 400);
    };
    window.addEventListener('popstate', this._onPopState);
    // 左边缘右滑返回（iPadOS 手势）：全局单例，内部按路由/锁屏状态自行门禁
    try { initEdgeSwipeBack(); } catch (e) {}
    self._unwatchToken = null;
    if (self.$modal && self.$refs.modalDialog) {
      self.$modal._setInstance(self.$refs.modalDialog);
    }
    var perfLevel = self.detectPerformance();
    document.documentElement.setAttribute('data-perf', perfLevel);
    // 深色为主基调：无历史偏好时默认深色
    var savedTheme = localStorage.getItem('theme') || 'dark';
    this.$store.commit('settings/SET_THEME', savedTheme);
    // 阶段 2：初始化动画开关（localStorage > prefers-reduced-motion > 默认启用）
    // 主题已由 SET_THEME 委托 ThemeEngine 应用，此处仅初始化动画降级
    try { getThemeEngine().initMotion(); } catch (e) {}
    var storedUser = (function() { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch(e) { localStorage.removeItem('user'); return null; } })();
    if (storedUser && self.$store.state.auth.token) {
      // 加载锁屏功能开关（管理员管控中心配置）
      self.loadLockScreenState();
      api.get('/auth/check-status').then(function(response) {
        if (response.data.code === 200 && response.data.data && response.data.data.user_info) {
          self.$store.commit('auth/SET_USER', response.data.data.user_info);
          if (response.data.data.token) {
            self.$store.commit('auth/SET_TOKEN', response.data.data.token);
          }
        }
        // 封禁是 200 + body.code 403，必须在 then 里接（catch 永远等不到）
        if (response.data.code === 403) self.handleStatusCheckError(response.data);
      }).catch(function(err) { self.handleStatusCheckError(err); });
      api.get('/user/settings').then(function(response) {
        if (response.data.code === 200 && response.data.data) {
          self.hydrateServerSettings(response.data.data);
        }
      }).catch(function() {});
    }
    self._banWsHandler = function(data) {
      if (data.type === 'admin_user_status_changed' || data.type === 'account_banned') {
        var user = (function() { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch(e) { return null; } })();
        if (!user) return;
        // account_banned是直接发给本用户的，无需匹配user_id
        var isTargetUser = data.type === 'account_banned' || (data.user_id === user.user_id);
        if (isTargetUser) {
          self.applyAccountStatus(data.status, data.reason || '', data.ban_expires_at || null);
        }
      }
      if (data.type === 'app_update_available') {
        updateChecker.handleWsUpdateNotification(data);
      }
      if (data.type === 'officer_permissions_changed') {
        var curUser = (function() { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch(e) { return null; } })();
        if (curUser && data.user_id === curUser.user_id) {
          var permUser = Object.assign({}, curUser, {
            role: data.role || curUser.role,
            officer_permissions: data.permissions ? JSON.stringify(data.permissions) : curUser.officer_permissions,
            officer_title: data.title !== undefined ? data.title : curUser.officer_title
          });
          self.$store.commit('auth/SET_USER', permUser);
        }
      }
      if (data.type === 'weather_alert') {
        // 天气预警以超能岛专用样式显示（滚动文字，两遍后自动关闭）
        if (self.$refs.superIsland && self.$refs.superIsland.showWeatherAlert) {
          var w = data;
          var hasWarning = !!(w.has_warning || w.alert_type === 'warning' || w.alert_type === 'both');
          var hasRain = !!(w.has_rain || w.alert_type === 'rain' || w.alert_type === 'both');
          var warningsArr = w.warnings || [];
          // 优先使用预警数组中的第一条（后端已映射为统一格式）
          if (hasWarning && warningsArr.length > 0) {
            self.$refs.superIsland.showWeatherAlert(warningsArr[0]);
          } else if (hasRain) {
            // 降雨提醒
            self.$refs.superIsland.showWeatherAlert({
              eventType: { name: '降雨提醒' },
              severity: 'minor',
              color: { red: 59, green: 130, blue: 246, alpha: 1 },
              headline: '降雨提醒',
              description: w.rain_text || '预计将有降雨，请注意出行安全'
            });
          }
        }
      }
      if (data.type === 'market_app_control_changed') {
        self.syncMarketAppControl(data.appName, !!data.enabled, 'control').catch(function() {});
      }
      if (data.type === 'market_app_changed') {
        if (data.action === 'preview-mounted' || data.action === 'preview-unmounted') {
          self.syncPreviewApps().catch(function() {});
        } else {
          self.syncMarketAppControl(data.appName, true, data.action).catch(function() {});
        }
      }
      if (data.type === 'market_theme_changed') {
        // 市场主题安装/卸载：重同步主题注册（失败静默，仅影响新主题可见性）
        syncMarketThemes().catch(function() {});
      }
      if (data.type === 'lock_screen_changed') {
        // 管理员切换锁屏开关，实时生效
        self.lockScreenEnabled = !!data.enabled;
        // 关闭开关时，若当前处于手动锁屏状态则自动解锁（断网保护锁除外）
        if (!data.enabled && self.isLocked && !self._offlineLocked) {
          self.unlockScreen();
        }
      }
      if (data.type === 'experimental_features_changed') {
        // 管理员调整实验性功能，在线客户端即时同步（无需刷新页面）
        experimental.hydrateFromServer(data.features);
      }
      if (data.type === 'announcements_changed') {
        // 公告实时变更通知：刷新桌面未读公告列表
        try {
          window.dispatchEvent(new CustomEvent('classintra:announcements-changed', { detail: data }));
        } catch (e) {
          console.error('[App] announcements_changed dispatch failed:', e.message);
        }
      }
    };
    wsManager.on('_message', self._banWsHandler);

    // 学元到账通知（2026-11-15）：转账到账 / 红包被领 / 红包过期退回。
    // 服务端 wallet-notify 经实时总线推 xy.* 事件，这里全局弹 toast ——
    // 以前钱到了只躺在流水里，收钱的人要主动打开钱包才知道。
    // 聊天里发的转账带 via=chat（聊天里已有一张转账卡片），这里不再重复打扰。
    self._xyNotifyUnsubs = [
      wsManager.subscribe('xy.received', function (p) {
        if (!p || p.via === 'chat') return;
        self.$store.commit('toast/SHOW_TOAST', {
          message: (p.from_name || '同学') + ' 转给你 ' + Number(p.amount || 0).toFixed(2) + ' 学元' + (p.note ? ' · ' + p.note : ''),
          type: 'success',
          duration: 4500,
          link: { route: '/wallet', label: '去钱包' }
        });
      }),
      wsManager.subscribe('xy.packet.claimed', function (p) {
        if (!p) return;
        // 全班抢同一个红包时会连珠炮式到达：12 秒内只弹第一条，避免刷屏。
        // 例外：领完的那一刻（remaining_count=0）必弹 —— 这是发送者最关心的终点。
        var done = Number(p.remaining_count || 0) === 0;
        var now = Date.now();
        if (!done && self._xyClaimToastAt && now - self._xyClaimToastAt < 12000) return;
        self._xyClaimToastAt = now;
        self.$store.commit('toast/SHOW_TOAST', {
          message: done
            ? ((p.note ? '「' + p.note + '」' : '你的红包') + '已被领完，最后一份 ' + Number(p.amount || 0).toFixed(2) + ' 学元进了 ' + (p.claimer_name || '同学') + ' 口袋')
            : ((p.claimer_name || '同学') + ' 领了你的红包 ' + Number(p.amount || 0).toFixed(2) + ' 学元'),
          type: done ? 'success' : 'info',
          duration: 4500,
          link: { route: '/wallet?tab=packets&packet=' + (p.packet_id || ''), label: '看记录' }
        });
      }),
      wsManager.subscribe('xy.packet.refund', function (p) {
        if (!p) return;
        self.$store.commit('toast/SHOW_TOAST', {
          message: (p.note ? '红包「' + p.note + '」' : '你的红包') + '没人领完，剩余 ' + Number(p.amount || 0).toFixed(2) + ' 学元已退回',
          type: 'info',
          duration: 5000,
          link: { route: '/wallet?tab=packets', label: '看记录' }
        });
      }),
      // 待收款转账（2026-11-27）：钱不再直接进账，通知要能把人带到「收款」按钮
      wsManager.subscribe('xy.transfer.incoming', function (p) {
        if (!p) return;
        self.$store.commit('toast/SHOW_TOAST', {
          message: (p.from_name || '同学') + ' 转给你 ' + Number(p.amount || 0).toFixed(2) + ' 学元' +
            (p.note ? ' · ' + p.note : '') + '，点开收款',
          type: 'success',
          duration: 6000,
          link: { route: '/wallet?tab=transfer&claim=' + (p.transfer_id || ''), label: '去收款' }
        });
      }),
      wsManager.subscribe('xy.transfer.claimed', function (p) {
        if (!p) return;
        self.$store.commit('toast/SHOW_TOAST', {
          message: (p.claimer_name || '同学') + ' 收下了你的转账 ' + Number(p.amount || 0).toFixed(2) + ' 学元',
          type: 'success',
          duration: 4500,
          link: { route: '/wallet?tab=transfer', label: '看记录' }
        });
      }),
      wsManager.subscribe('xy.transfer.returned', function (p) {
        if (!p) return;
        self.$store.commit('toast/SHOW_TOAST', {
          message: '转账 ' + Number(p.amount || 0).toFixed(2) + ' 学元没人收，已退回你的可用余额',
          type: 'info',
          duration: 5000,
          link: { route: '/wallet?tab=transfer', label: '看记录' }
        });
      })
    ];

    self._updateUnsubscribe = updateChecker.onUpdateAvailable(function(event, info) {
      if (event === 'force_update') {
        self.$modal.alert({
          title: '应用需要更新',
          message: '检测到新版本 v' + info.serverVersion + '，当前版本过旧，需要更新后才能继续使用。',
          confirmText: '立即更新'
        }).then(function() {
          updateChecker.forceReload();
        });
      } else if (event === 'update_available' && updateChecker.shouldPromptUpdate()) {
        updateChecker.markPromptShown();
        self.$modal.confirm({
          title: '发现新版本',
          message: '新版本 v' + info.serverVersion + ' 已发布，是否立即更新？' + (info.changelog ? '\n\n更新内容: ' + info.changelog : ''),
          confirmText: '立即更新',
          cancelText: '稍后再说'
        }).then(function(result) {
          if (result) {
            updateChecker.forceReload();
          }
        }).catch(function() {});
      }
    });

    if (storedUser && self.$store.state.auth.token) {
      updateChecker.startPeriodicCheck();
    }

    self._unwatchToken = self.$store.watch(function(state) { return state.auth.token; }, function(token) {
      if (token) {
        updateChecker.startPeriodicCheck();
        // 登录成功后拉取锁屏功能开关
        self.loadLockScreenState();
        // 已认证 bootstrap 重放：SPA 内登录时，boot 期的市场同步/设置水合
        // 都发生在未登录期（401 降级为空），不重放则桌面缺第三方应用与壁纸
        self.syncMarketAppControl(null, true, 'control').catch(function() {});
        syncMarketThemes().catch(function() {});
        api.get('/user/settings').then(function(response) {
          if (response.data.code === 200 && response.data.data) {
            self.hydrateServerSettings(response.data.data);
          }
        }).catch(function() {});
      } else {
        updateChecker.stopPeriodicCheck();
        // 退出登录后恢复默认开启，避免影响下一次登录
        self.lockScreenEnabled = true;
      }
    });

    // 心跳检测：基础节拍 2s，实际发送频率自适应（100 台设备同网时最大的常量负载就是它）：
    //   · WS 已鉴权 → 每 3 拍（6s）一次：实时消息/封禁走 WS，HTTP 心跳只做兜底；
    //   · WS 断开   → 每拍（2s）一次：尽快发现服务器不可达并触发离线锁屏；
    //   · 页面隐藏  → 不发请求（平板息屏/切后台不空转），回前台后下一拍立即补。
    // 超时 8s、连续 3 次失败才锁屏（WS 正常时最坏约 24s 发现断网，期间 WS 也会暴露）。
    // 2026-12-07：原为「超时 3s / 连续 5 次」。现场反馈「人多时动不动就黑」——
    // 人多时服务端偶发整秒级停顿（十几个无关接口同时卡 5.7s），3s 探针被瞬间击穿，
    // 全班同一秒一起判「断网」→ 一起拉 offline-secure 黑幕。放宽到 8s 留出排队余量。
    self._heartbeatPending = false;
    self._heartbeatFailCount = 0;
    self._heartbeatTick = 0;
    self._heartbeatTimer = setInterval(function() {
      // 未登录时不发送心跳，避免401把注册页用户踢回登录页
      if (!self.$store.state.auth.token) return;
      if (document.hidden) return;
      self._heartbeatTick = (self._heartbeatTick + 1) % 3;
      var wsReady = false;
      try { wsReady = !!(wsManager && wsManager.isReady && wsManager.isReady()); } catch (e) {}
      if (wsReady && self._heartbeatTick !== 0) return;
      if (self._heartbeatPending) return;
      self._heartbeatPending = true;
      api.get('/auth/check-status', { timeout: 8000 }).then(function(res) {
        self._heartbeatPending = false;
        self._heartbeatFailCount = 0;
        // 成功响应拦截器可能已先设 online=true，仍须释放此前的断网遮罩。
        if (!self.$store.state.network.online || self._offlineLocked) {
          self.$store.commit('network/SET_ONLINE', true);
          self.restoreFromOffline();
        }
        // 网络一恢复就补发断网期间沉没的黑匣子记录
        self._flushOfflineQueue();
        // 心跳同时检测封禁状态（200 + body.code 403）
        if (res.data && res.data.code === 403) self.handleStatusCheckError(res.data);
      }).catch(function(err) {
        self._heartbeatPending = false;
        if (!err.response) {
          self._heartbeatFailCount++;
          // 连续 3 次失败才触发锁屏（约 24s），容忍服务端偶发秒级停顿与 PM2 重启
          if (self._heartbeatFailCount >= 3 && self.$store.state.network.online) {
            self.$store.commit('network/SET_ONLINE', false);
            self._offlineLocked = true;
            self.lockForOffline();
          }
        } else {
          // 有响应（如403/401/500），说明服务器在线，重置计数
          self._heartbeatFailCount = 0;
        }
      });
    }, 2000);

    // WebSocket重连后检查封禁状态
    // ⚠️ 此前 catch 是空的：被封时服务端返回 403，信号被整个吞掉。
    // 现在交给 handleStatusCheckError 识别并落地。
    self._onWsOpen = function() {
      api.get('/auth/check-status', { timeout: 3000 }).then(function(res) {
        if (res.data && res.data.code === 403) self.handleStatusCheckError(res.data);
      }).catch(function(err) {
        self.handleStatusCheckError(err);
      });
    };
    wsManager.on('_wsOpen', self._onWsOpen);

    // WebSocket断连检测：延迟验证 + 连续两次失败才认定离线
    // 2026-12-07：原实现「3s 后一次 check-status 超时即黑」。人多时服务端偶发整秒级
    // 停顿（十几个无关接口同时卡 5.7s），单次 3s 超时会把全班同一秒一起拉黑幕。
    // 改为：3s 后探测，间隔 2s 再探测一次，两次都失败才锁屏；任一次成功即清零。
    self._onWsClose = function() {
      if (!self.$store.state.network.online || self._offlineLocked) return;
      var attempt = 0;
      function probe() {
        attempt++;
        api.get('/auth/check-status', { timeout: 8000 }).then(function(res) {
          if (res.data && res.data.code === 403) self.handleStatusCheckError(res.data);
        }).catch(function(err) {
          if (err.response) return self.handleStatusCheckError(err);
          if (!self.$store.state.network.online || self._offlineLocked) return;
          if (attempt >= 3) {
            self.$store.commit('network/SET_ONLINE', false);
            self._offlineLocked = true;
            self.lockForOffline();
          } else {
            setTimeout(probe, 2500);
          }
        });
      }
      setTimeout(probe, 3000);
    };
    self._onWsError = function() {
      // WS错误不立即触发锁屏，等onclose或心跳检测
    };
    wsManager.on('_wsClose', self._onWsClose);
    wsManager.on('_wsError', self._onWsError);

    // 浏览器网络事件监听
    self._onBrowserOffline = function() {
      // 浏览器报告离线：同样要求连续两次探测失败才锁屏（避免信号波动误触发）
      if (self._offlineLocked) return;
      var attempt = 0;
      function probe() {
        attempt++;
        api.get('/auth/check-status', { timeout: 8000 }).catch(function(err) {
          if (err.response) return self.handleStatusCheckError(err);
          if (self._offlineLocked) return;
          if (attempt >= 3) {
            self.$store.commit('network/SET_ONLINE', false);
            self._offlineLocked = true;
            self.lockForOffline();
          } else {
            setTimeout(probe, 2500);
          }
        });
      }
      setTimeout(probe, 2000);
    };
    self._onBrowserOnline = function() {
      // 浏览器报告在线时，验证服务器可达性
      api.get('/auth/check-status', { timeout: 3000 }).then(function(res) {
        self.$store.commit('network/SET_ONLINE', true);
        self.restoreFromOffline();
        // 恢复在线时若发现账号已被封，同样要落地
        if (res.data && res.data.code === 403) self.handleStatusCheckError(res.data);
      }).catch(function(err) {
        // 浏览器说在线但服务器不可达，保持当前状态；
        // 但若服务器明确返回 403（已被封禁），仍需落地封禁状态。
        self.handleStatusCheckError(err);
      });
    };
    window.addEventListener('offline', self._onBrowserOffline);
    window.addEventListener('online', self._onBrowserOnline);
    // 注入灵动岛桥接 + 启动提醒检查器
    islandNotify.setSuperIslandRef(self.$refs.superIsland);
    reminderChecker.start();

    // ===== 设备指令信箱 =====
    // 控制类指令（封禁/解封、大字广播）的必达通道：
    // 在线走 WS 实时推送，离线则由上线/重连后的补拉兜底。
    commandInbox.registerHandler('big_text', function(payload) {
      self.handleBigTextCommand(payload);
    });
    commandInbox.registerHandler('big_text_recall', function(payload) {
      self.handleBigTextRecallCommand(payload);
    });
    commandInbox.registerHandler('account_status', function(payload) {
      self.handleAccountStatusCommand(payload);
    });
    commandInbox.start();
    // 从后台切回前台时立刻补拉一次（移动端切后台会挂起定时器）
    // _heartbeatTick=2 让下一拍（≤2s）命中「WS 已连也发送」的窗口，无需等 6s。
    self._onVisibilityChange = function() {
      if (document.visibilityState === 'visible') {
        self._heartbeatTick = 2;
        commandInbox.syncNow();
      }
    };
    document.addEventListener('visibilitychange', self._onVisibilityChange);

    // 任意接口返回「该账号已被禁用」时，api.js 会广播这个事件：
    // 统一走 applyAccountStatus，避免各页面各自静默降级成空数据
    self._onAccountDisabled = function(e) {
      var d = (e && e.detail) || {};
      self.applyAccountStatus('disabled', d.reason, d.expiresAt);
    };
    window.addEventListener('classintra-account-disabled', self._onAccountDisabled);

    // 阶段 5：注册 Ctrl+K 全局搜索快捷键（global: true，输入框中也触发）
    try {
      var hotkeyManager = getHotkeyManager();
      self._unregisterGlobalSearch = hotkeyManager.register({
        id: 'global-search',
        combo: 'Ctrl+K',
        description: '打开全局搜索',
        global: true,
        handler: function(e) {
          if (self.$refs.globalSearch) {
            self.$refs.globalSearch.open();
          }
        }
      });
    } catch (e) {
      console.warn('[App] 全局搜索快捷键注册失败:', e.message);
    }
  },
  beforeDestroy: function() {
    this.cancelRouteMotion();
    if (this._routePolicyObserver) this._routePolicyObserver.disconnect();
    if (this._routeMotionMedia && this._routeMotionMedia.removeListener) this._routeMotionMedia.removeListener(this._routePolicyChanged);
    try { delete window.__ciOverlayGate; } catch (e) { window.__ciOverlayGate = null; }
    reminderChecker.stop();
    if (this._onLockRequest) {
      window.removeEventListener('classintra:lock', this._onLockRequest);
    }
    if (this._onPopState) {
      window.removeEventListener('popstate', this._onPopState);
    }
    if (this._navBackTimer) {
      clearTimeout(this._navBackTimer);
      this._navBackTimer = null;
    }
    if (this._onAccountDisabled) {
      window.removeEventListener('classintra-account-disabled', this._onAccountDisabled);
    }
    commandInbox.stop();
    if (this._onVisibilityChange) {
      document.removeEventListener('visibilitychange', this._onVisibilityChange);
    }
    if (this._banWsHandler) {
      wsManager.off('_message', this._banWsHandler);
    }
    if (this._xyNotifyUnsubs) {
      for (var i = 0; i < this._xyNotifyUnsubs.length; i++) this._xyNotifyUnsubs[i]();
      this._xyNotifyUnsubs = null;
    }
    if (this._onWsClose) {
      wsManager.off('_wsClose', this._onWsClose);
    }
    if (this._onWsError) {
      wsManager.off('_wsError', this._onWsError);
    }
    if (this._onWsOpen) {
      wsManager.off('_wsOpen', this._onWsOpen);
    }
    if (this._unwatchToken) { this._unwatchToken(); }
    if (this._updateUnsubscribe) {
      this._updateUnsubscribe();
    }
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
    }
    if (this._onBrowserOffline) {
      window.removeEventListener('offline', this._onBrowserOffline);
    }
    if (this._onBrowserOnline) {
      window.removeEventListener('online', this._onBrowserOnline);
    }
    if (this._unregisterGlobalSearch) {
      this._unregisterGlobalSearch();
    }
    updateChecker.stopPeriodicCheck();
  },
};
</script>

<style>
/* ===== 应用打开/关闭过渡（安卓容器变换式，详见 core/app-open-transition.js）=====
   展开：before-enter 把容器定到图标 rect，这里驱动它过渡回自然态（全屏）；
   离开（app-open 的桌面退场）：桌面轻微缩小淡出，衬托新页展开。
   全程 transform/opacity/border-radius，合成层动画，Chrome 80 平板流畅。 */
.app-open-enter-active {
  transition:
    transform var(--duration-slow, 0.3s) var(--ease-decelerate, cubic-bezier(0, 0, 0.2, 1)),
    opacity var(--duration-slow, 0.3s) var(--ease-decelerate, cubic-bezier(0, 0, 0.2, 1)),
    border-radius var(--duration-slow, 0.3s) var(--ease-decelerate, cubic-bezier(0, 0, 0.2, 1));
  will-change: transform;
  z-index: 100;
}
.app-open-leave-active {
  transition:
    transform var(--duration-fast, 0.15s) var(--ease-accelerate, cubic-bezier(0.4, 0, 1, 1)),
    opacity var(--duration-fast, 0.15s) var(--ease-accelerate, cubic-bezier(0.4, 0, 1, 1));
  transform: scale(0.96);
  opacity: 0.6;
}
.app-open-leave-to { opacity: 0; }
/* 收缩（app-close）：before-leave 把图标 rect 写进 --ac-* 变量，纯 CSS 类驱动
   （Vue 原生 CSS 过渡检测，无 JS done 竞态）；终点 = 图标位置与大小 */
.app-close-leave-active {
  transition:
    transform var(--duration-slow, 0.3s) var(--ease-accelerate, cubic-bezier(0.4, 0, 1, 1)),
    opacity var(--duration-slow, 0.3s) var(--ease-accelerate, cubic-bezier(0.4, 0, 1, 1)),
    border-radius var(--duration-slow, 0.3s) var(--ease-accelerate, cubic-bezier(0.4, 0, 1, 1));
  transform-origin: 0 0;
  overflow: hidden;
}
.app-close-leave-to {
  transform: translate(var(--ac-x, 0px), var(--ac-y, 0px)) scale(var(--ac-sx, 1), var(--ac-sy, 1));
  opacity: 0;
  border-radius: var(--radius-3xl);
}
/* 桌面回场快速淡入 */
.app-close-enter-active {
  transition: opacity var(--duration-fast, 0.15s) var(--ease-standard, ease);
}
.app-close-enter-from { opacity: 0; }

/* 应用页背后的桌面壁纸：直接铺在 #app 上（页面内容天然盖住它）。
   转场时容器缩小，露出的就是这套壁纸。 */
#app {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background-size: cover;
  background-position: center;
}

#app > .page-fade-enter-active,
#app > .page-fade-leave-active,
#app > .page-fade-enter,
#app > .page-fade-leave-to,
#app > .page-fade-enter-active > *,
#app > .page-fade-leave-active > * {
  height: 100%;
  width: 100%;
}

/* iPadOS 风格路由切换：从右滑入 + 微缩放（仿 iOS push view controller）
   - 进入：translateX(40px) + scale(0.96) → 0 + 1，--duration-normal + 强减速曲线
   - 离开：translateX(0) → translateX(-20px) + scale(0.98)，--duration-fast + 加速曲线
   - 注意：先离开再进入（mode="out-in"），避免两层重叠导致 backdrop-filter 性能问题。

   关键：out-in 是串行的——总观感时长 = leave + enter。
   若 leave 取 0.15s + enter 取 0.22s，则新页面要等 0.37s 才完全静止，
   期间屏幕处于「旧页已淡出、新页还在滑」的半空状态，这正是「切换太慢」的来源。
   因此把 leave 压到 instant 档（0.1s，纯让位，不需要被看清），
   enter 保留 normal（新内容需要被看清，且减速曲线前段位移大、观感本身就快）。
   调整后总时长约 0.32s，且「空白期」从 0.15s 降到 0.1s。 */
.page-fade-enter-active {
  transition: opacity var(--duration-normal) var(--ease-decelerate),
              transform var(--duration-normal) var(--ease-decelerate);
  /* 进入时提升合成层，避免 backdrop-filter 闪烁 */
  will-change: transform, opacity;
}
.page-fade-leave-active {
  transition: opacity var(--duration-instant) var(--ease-accelerate),
              transform var(--duration-instant) var(--ease-accelerate);
  will-change: transform, opacity;
}
.page-fade-enter {
  opacity: 0;
  /* 从右侧滑入 + 微缩放（emil-design：never animate from scale(0)，从 0.96 起步） */
  transform: translateX(40px) scale(0.96);
}
.page-fade-leave-to {
  opacity: 0;
  /* 向左轻推 + 微缩放，模拟被推走的页面 */
  transform: translateX(-20px) scale(0.98);
}

/* Reduced motion：纯淡入淡出，无位移与缩放 */
@media (prefers-reduced-motion: reduce) {
  .page-fade-enter-active,
  .page-fade-leave-active {
    transition: opacity var(--duration-fast) var(--ease-standard);
  }
  .page-fade-enter,
  .page-fade-leave-to {
    transform: none;
  }
}

.global-toast {
  position: fixed;
  /* 64px = 灵动岛常态（top 12 + 高 40）下方再留 12px 呼吸位。
     早先是 80px，配合当时偏低的 z-index(9999) 会被岛/模态盖住；
     现在层级提到 --z-toast(99997) 永不被挡，位置反而要贴着岛下沿，
     免得浮在岛的标题栏上挡它的关闭按钮。 */
  top: 64px;
  left: 50%;
  transform: translateX(-50%);
  padding: 12px 24px;
  border-radius: var(--radius-md);
  font-size: 14px;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 8px;
  z-index: var(--z-toast, 99997);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
  -webkit-backdrop-filter: var(--glass-blur-thin);
  backdrop-filter: var(--glass-blur-thin);
}

/* 提示条的生命周期可视化：一条极细的底边，随停留时间缓缓收拢。
   :key=seq 保证连续 toast 重新起跑；减弱动态偏好下直接不画。 */
.toast-progress {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: 2px;
  background: currentColor;
  opacity: .35;
  transform-origin: left center;
  animation: toast-progress-shrink var(--toast-duration, 3000ms) linear forwards;
}
@keyframes toast-progress-shrink {
  from { transform: scaleX(1); }
  to { transform: scaleX(0); }
}
@media (prefers-reduced-motion: reduce) {
  .toast-progress { animation: none; opacity: 0; }
}
.global-toast.success {
  background: rgba(var(--success-rgb), 0.95);
  color: #fff;
}
/* 带 link 的 toast：整条可点，右侧「查看 ›」是可点性的视觉暗示 */
.global-toast--link {
  cursor: pointer;
}
.global-toast--link:active { transform: translateX(-50%) scale(0.98); }
.toast-link {
  display: flex;
  align-items: center;
  margin-left: 2px;
  padding-left: 10px;
  border-left: 1px solid rgba(255, 255, 255, 0.35);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.toast-link i {
  margin-left: 5px;
  font-size: 10px;
  opacity: 0.85;
}
.global-toast.error {
  background: rgba(var(--danger-rgb), 0.95);
  color: #fff;
}
.global-toast.info {
  background: rgba(var(--primary-rgb), 0.95);
  color: #fff;
}
.toast-icon {
  font-size: 16px;
}
.toast-text {
  white-space: normal;
  max-width: min(70vw, 420px);
}
.toast-close { border: 0; padding: 2px; color: inherit; background: transparent; opacity: .8; cursor: pointer; }
.toast-close:hover { opacity: 1; }
@media (prefers-reduced-motion: reduce) {
  .toast-fade-enter-active,
  .toast-fade-leave-active { transition: opacity var(--duration-fast) var(--ease-standard); }
  .toast-fade-enter,
  .toast-fade-leave-to { transform: translateX(-50%); }
}
.toast-fade-enter-active {
  /* 弹层入场（iOS 语义）：snappy 利落收起，不用 bouncy 以免玩具感 */
  transition: opacity var(--duration-normal) var(--ease-emphasized), transform var(--duration-normal) var(--motion-spring-snappy);
}
.toast-fade-leave-active {
  transition: opacity var(--duration-fast) var(--ease-emphasized), transform var(--duration-fast) var(--ease-accelerate);
}
.toast-fade-enter {
  opacity: 0;
  transform: translateX(-50%) translateY(-16px) scale(0.9);
}
.toast-fade-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(-8px) scale(0.95);
}

.lock-fade-enter-active {
  transition: opacity var(--duration-normal) var(--ease-standard);
}
.lock-fade-leave-active {
  transition: opacity var(--duration-normal) var(--ease-standard);
}
.lock-fade-enter,
.lock-fade-leave-to {
  opacity: 0;
}

/* 断网安全模式：同步隐藏所有页面内容，0ms生效 */
html.offline-secure {
  background: #000 !important;
}
html.offline-secure body {
  background: #000 !important;
  overflow: hidden !important;
}
html.offline-secure #app > *:not(.lock-screen) {
  visibility: hidden !important;
  opacity: 0 !important;
  pointer-events: none !important;
  position: absolute !important;
  left: -9999px !important;
}
html.offline-secure #app .lock-screen {
  visibility: visible !important;
  opacity: 1 !important;
  position: fixed !important;
  z-index: 99999 !important;
}
/* 断网时黑屏遮罩：在LockScreen渲染前立即覆盖
   2026-12-07：原来是一块纯黑，用户只能看到「什么都没有」，既恐慌又无法归因。
   现在补一行弱提示，同时它变成一支探针：
     · 看到这行字  → LockScreen 没渲染出来（锁屏组件或状态有问题）
     · 看到挂锁「锁屏中」→ 锁屏正常，走的是断网保护
     · 两样都没有却仍全黑 → 根本不是这条路径（设备层/MDM/系统息屏） */
html.offline-secure::after {
  content: '网络不稳定，正在重连…';
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: rgba(255, 255, 255, 0.45);
  font-size: 15px;
  letter-spacing: 1px;
  background: #000;
  z-index: 99998;
}
html.offline-secure .lock-screen ~ * {
  display: none !important;
}
</style>
