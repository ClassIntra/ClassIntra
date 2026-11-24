<template>
  <transition name="island-appear">
    <div v-if="shouldShow">
    <div class="island-wrapper" ref="islandEl">
    <div
      class="island"
      ref="islandSurface"
      :class="islandClasses"
      :role="islandIsButton ? 'button' : 'group'"
      :tabindex="islandIsButton ? 0 : -1"
      :aria-label="islandLabel"
      @keydown="onIslandKeydown"
      @click="handleClick"
      @touchstart.passive="onTouchStart"
      @touchmove.passive="onTouchMove"
      @touchend="onTouchEnd"
      @mousedown="onMouseDown"
      @mouseup="onMouseUp"
      @mouseleave="onMouseUp"
      @contextmenu="onContextMenu"
    >
      <transition name="island-content">
        <!-- Compact Mode -->
        <div v-if="islandMode === 'compact'" key="compact" class="island-body">
          <div class="compact-content" :class="{ 'compact-content--text-only': !hasLiveActivities }">
            <span v-if="hasLiveActivities" class="compact-icon compact-icon-pulse" aria-hidden="true">
              <!-- 空闲品牌态：用白色品牌标替代无名圆点 -->
              <img v-if="compactDisplayText === 'ClassIntra'" class="compact-brand-mark" :src="'/resources/public/brand/logo-mark-white.png'" alt="" />
              <i v-else :class="compactIcon"></i>
            </span>
            <span class="compact-text">{{ compactDisplayText }}</span>
          </div>
        </div>

        <!-- Split Mode -->
        <div v-else-if="islandMode === 'split'" key="split" class="island-body">
          <div class="split-content">
            <button type="button" class="split-half" @click.stop="expandActivity(0)">
              <i :class="splitFirst.icon" aria-hidden="true"></i>
              <span class="split-text">{{ splitFirst.compactText }}</span>
            </button>
            <div class="split-sep"></div>
            <button type="button" class="split-half" @click.stop="expandActivity(1)">
              <i :class="splitSecond.icon" aria-hidden="true"></i>
              <span class="split-text">{{ splitSecond.compactText }}</span>
            </button>
          </div>
        </div>

      <!-- Notification Mode -->
      <!-- key 带 notificationAppearTime：每条新通知强制重挂载面板，
           进度条/入场动画自然重启（同 key 时 Vue transition 不会重跑） -->
      <IslandNotificationPanel
        v-else-if="islandMode === 'notification'"
        :key="'notif-' + notificationAppearTime"
        :notification="notification"
        :priority="notificationPriority"
        :timestamp="notificationTimestamp"
        :queue-count="queueCount"
        :is-bouncing="isBouncing"
        :notif-duration="notificationDuration"
      />

        <!-- Actions Mode -->
        <IslandActionsPanel
          v-else-if="islandMode === 'actions'"
          key="actions"
          @navigate="navigateTo"
          @open-browser="openBrowserMode"
          @cancel="closeIslandPanel"
        />

        <!-- Browser Mode -->
        <IslandBrowserPanel
          v-else-if="islandMode === 'browser'"
          key="browser"
          ref="browserPanel"
          :url.sync="browserUrl"
          @submit="openBrowser"
          @cancel="closeIslandPanel"
          @open-home="navigateTo('/browser')"
        />

        <!-- Weather Compact Mode -->
        <IslandWeatherPanel
          v-else-if="islandMode === 'weather-compact'"
          key="weather-compact"
          :alert="currentWeatherAlert"
          :startTime="weatherAlertStartTime"
          @dismiss="dismissWeather"
          @request-close="dismissWeather"
        />

        <!-- Music Compact Mode -->
        <IslandMusicPanel
          v-else-if="islandMode === 'music-compact'"
          key="music-compact"
          mode="compact"
          :song="musicCurrentSong"
          :is-playing="musicIsPlaying"
        />

        <!-- Music Expanded Mode -->
        <IslandMusicPanel
          v-else-if="islandMode === 'music-expanded'"
          key="music-expanded"
          mode="expanded"
          :song="musicCurrentSong"
          :is-playing="musicIsPlaying"
          :current-lyric="musicCurrentLyric"
          :next-lyric="musicNextLyric"
          :progress-percent="musicProgressPercent"
          :formatted-time="musicFormattedTime"
          :formatted-duration="musicFormattedDuration"
          :play-mode-icon="playModeIcon"
          :play-mode="$store.state.music.playMode"
          @go-to-music="goToMusic"
          @toggle-play-mode="togglePlayMode"
          @seek="onMusicProgressClick"
          @seek-percent="onMusicSeekPercent"
          @prev="musicPrev"
          @toggle="musicToggle"
          @next="musicNext"
          @cancel="closeIslandPanel"
        />

        <!-- Share Capsule Mode（由 Campusbili 视频分享按钮触发） -->
        <IslandShareCapsulePanel
          v-else-if="islandMode === 'share-capsule'"
          key="share-capsule"
          :url="shareCapsuleData && shareCapsuleData.url"
          :title="shareCapsuleData && shareCapsuleData.title"
          @cancel="closeIslandPanel"
          @share-to-chat="shareToChat"
          @share-to-community="shareToCommunity"
        />

      </transition>
    </div>
    </div>
    </div>
  </transition>
</template>

<script>
import audioManager from '@/utils/audio-manager';
import islandNotificationsMixin from '@/mixins/island-notifications';
import islandGesturesMixin from '@/mixins/island-gestures';
import IslandNotificationPanel from './island/IslandNotificationPanel.vue';
import IslandActionsPanel from './island/IslandActionsPanel.vue';
import IslandBrowserPanel from './island/IslandBrowserPanel.vue';
import IslandMusicPanel from './island/IslandMusicPanel.vue';
import IslandWeatherPanel from './island/IslandWeatherPanel.vue';
import IslandShareCapsulePanel from './island/IslandShareCapsulePanel.vue';

export default {
  name: 'SuperIsland',
  components: {
    IslandNotificationPanel: IslandNotificationPanel,
    IslandActionsPanel: IslandActionsPanel,
    IslandBrowserPanel: IslandBrowserPanel,
    IslandMusicPanel: IslandMusicPanel,
    IslandWeatherPanel: IslandWeatherPanel,
    IslandShareCapsulePanel: IslandShareCapsulePanel,
  },
  mixins: [islandNotificationsMixin, islandGesturesMixin],
  data: function() {
    return {
      // 模式状态机
      islandMode: 'compact',
      prevMode: 'compact',
      isDismissing: false,
      isBouncing: false,
      // 浏览器
      browserUrl: '',
      browserEnabled: false,
      // 音乐岛关闭标记
      musicIslandDismissed: false,
      // 天气预警
      currentWeatherAlert: null,
      weatherAlertStartTime: 0,
      // 分享胶囊数据（由 Browser.vue 转发 Campusbili share-request 触发）
      shareCapsuleData: null,
    };
  },
  computed: {
    isOnDesktop: function() {
      return this.$route.path === '/';
    },
    currentRoute: function() {
      return this.$route.path;
    },
    islandIsButton: function() {
      return ['compact', 'music-compact', 'weather-compact', 'notification'].indexOf(this.islandMode) !== -1;
    },
    islandLabel: function() {
      if (this.islandMode === 'notification' && this.notification) {
        var priority = this.notificationPriority === 'urgent' ? '紧急通知，' : this.notificationPriority === 'low' ? '低优先级通知，' : '通知，';
        var queue = this.queueCount > 0 ? '，另有' + this.queueCount + '条通知' : '';
        return priority + this.notification.title + '，' + (this.notification.text || '') + queue;
      }
      if (this.islandMode === 'weather-compact') return '查看天气预警：' + ((this.currentWeatherAlert && this.currentWeatherAlert.headline) || '天气预警') + '，' + ((this.currentWeatherAlert && this.currentWeatherAlert.description) || '');
      if (this.islandMode === 'music-compact') return '展开音乐：' + ((this.musicCurrentSong && this.musicCurrentSong.title) || '正在播放');
      if (this.islandMode === 'compact') return (this.compactDisplayText || '超能岛') + '，' + (this.browserEnabled ? '打开快捷操作' : '查看公告');
      if (this.islandMode === 'browser') return '浏览器网址输入';
      if (this.islandMode === 'share-capsule') return '分享视频';
      if (this.islandMode === 'music-expanded') return '音乐播放控制';
      return '超能岛快捷操作';
    },
    currentChatId: function() {
      return this.$store.state.chat.currentChat;
    },
    activeActivities: function() {
      return this.$store.state.island.activities;
    },
    hasLiveActivities: function() {
      return this.activeActivities.length > 0;
    },
    // split 模式安全访问：activities 短暂不足 2 个时兜底占位，防止模板读 null.icon 中断渲染
    splitFirst: function() {
      return (this.activeActivities && this.activeActivities[0]) || { icon: 'fa-solid fa-circle', color: '', compactText: '' };
    },
    splitSecond: function() {
      return (this.activeActivities && this.activeActivities[1]) || { icon: 'fa-solid fa-circle', color: '', compactText: '' };
    },
    shouldShow: function() {
      // 常驻岛（广播/音乐/天气等环境信息）属于桌面，避免占据应用内容区；
      // 但消息通知是短暂横幅，应用内也必须显示 —— 否则只能退化成 toast 提示条。
      if (!this.isOnDesktop && this.islandMode !== 'share-capsule' && this.islandMode !== 'notification') return false;
      if (this.islandMode !== 'compact' && this.islandMode !== 'split') return true;
      if (this.isOnDesktop) return true;
      if (this.activeActivities.length > 0) return true;
      if (this.hasMusicPlaying && !this.musicIslandDismissed) return true;
      if (this.currentWeatherAlert) return true;
      return false;
    },
    compactIcon: function() {
      if (this.hasMusicPlaying && this.islandMode === 'compact' && !this.musicIslandDismissed) return 'fa-solid fa-music';
      // 判据是「当前有无在播的广播」，而不是「有没有未读」——
      // 广播是滚动播报，看过也仍应在屏幕上可见（见 island-notifications.js 的语义说明）
      if (this.isOnDesktop && this.broadcastText && this.activeActivities.length === 0) return 'fa-solid fa-bell';
      if (this.activeActivities.length > 0) return this.activeActivities[0].icon;
      return 'fa-solid fa-circle';
    },
    compactDisplayText: function() {
      if (this.hasMusicPlaying && this.islandMode === 'compact' && !this.musicIslandDismissed) return this.musicCurrentSong ? this.musicCurrentSong.title : '';
      if (this.isOnDesktop && this.broadcastText && this.activeActivities.length === 0) return this.broadcastText;
      if (this.activeActivities.length > 0) return this.activeActivities[0].compactText;
      if (this.isOnDesktop) return 'ClassIntra';
      return '';
    },
    islandClasses: function() {
      var cls = 'island-mode-' + this.islandMode;
      if (this.isDismissing) cls += ' island-dismissing';
      // 不给容器加 island-bouncing：容器 transform 由 FLIP morph 独占
      // （WAAPI），CSS pop-in 动画会与其互相覆盖造成「跳一下再变形」。
      // 新通知的灵动感由 island-content transition（内容入场）+ notif-icon-pop
      // （图标弹跳，isBouncing 驱动）提供 —— 2026-10-24 动效整备。
      if (this.islandMode === 'notification') {
        if (this.notificationPriority === 'urgent') cls += ' island-urgent';
        else if (this.notificationPriority === 'normal') cls += ' island-normal';
        else cls += ' island-low';
      }
      return cls;
    },
    // ===== Music Computed =====
    musicCurrentSong: function() { return this.$store.state.music.currentSong; },
    musicIsPlaying: function() { return this.$store.state.music.isPlaying; },
    musicCurrentTime: function() { return this.$store.state.music.currentTime; },
    musicDuration: function() { return this.$store.state.music.duration; },
    musicCurrentLyric: function() {
      var lyrics = this.$store.state.music.lyrics;
      var idx = this.$store.state.music.currentLyricIndex;
      if (!lyrics || !lyrics.lines || idx < 0 || idx >= lyrics.lines.length) return '';
      return lyrics.lines[idx].text || '';
    },
    musicNextLyric: function() {
      var lyrics = this.$store.state.music.lyrics;
      var idx = this.$store.state.music.currentLyricIndex;
      if (!lyrics || !lyrics.lines || idx + 1 < 0 || idx + 1 >= lyrics.lines.length) return '';
      return lyrics.lines[idx + 1].text || '';
    },
    musicProgressPercent: function() {
      var d = this.$store.state.music.duration;
      var t = this.$store.state.music.currentTime;
      return d > 0 ? Math.min(100, (t / d) * 100) : 0;
    },
    musicFormattedTime: function() {
      var t = this.$store.state.music.currentTime || 0;
      var m = Math.floor(t / 60);
      var s = Math.floor(t % 60);
      return m + ':' + (s < 10 ? '0' : '') + s;
    },
    musicFormattedDuration: function() {
      var d = this.$store.state.music.duration || 0;
      var m = Math.floor(d / 60);
      var s = Math.floor(d % 60);
      return m + ':' + (s < 10 ? '0' : '') + s;
    },
    hasMusicPlaying: function() {
      if (this.$route && this.$route.path === '/music') return false;
      return !!this.$store.state.music.currentSong;
    },
    playModeIcon: function() {
      var mode = this.$store.state.music.playMode;
      if (mode === 'repeat-one') return 'fa-solid fa-repeat';
      if (mode === 'repeat-all') return 'fa-solid fa-repeat';
      if (mode === 'shuffle') return 'fa-solid fa-shuffle';
      return 'fa-solid fa-arrow-right-long';
    }
  },
  watch: {
    isOnDesktop: function(onDesktop) {
      // 离开桌面：常驻信息立即收起；正在展示的通知保留到自然消失/点击，
      // 这样从桌面点进应用时通知不会被瞬间掐断。
      if (!onDesktop && this.islandMode !== 'share-capsule' && this.islandMode !== 'notification') {
        this.cleanupNotificationTimers();
        this.notificationQueue.splice(0);
        this.notification = null;
        this.isDismissing = false;
        this.goCompact();
      }
    },
    activeActivities: function(newVal) {
      if (this.islandMode === 'compact' || this.islandMode === 'split') {
        if (newVal.length >= 2) {
          this.islandMode = 'split';
        } else if (this.islandMode === 'split' && newVal.length < 2) {
          this.islandMode = (this.hasMusicPlaying && !this.musicIslandDismissed) ? 'music-compact' : 'compact';
        }
      }
    },
    islandMode: function(newMode, oldMode) {
      this.cancelSwipeTransition();
      // apple-design §3: FLIP morph —— 从当前视觉尺寸平滑过渡到新尺寸，
      // 用 transform scale 驱动（合成层），避免 layout 回流导致卡顿
      if (newMode !== oldMode) {
        this.animateIslandHeight();
      }
       // 展开模式（菜单/音乐/浏览器/分享胶囊）监听 document 点击，点击外部则收起
      var collapsibleModes = ['actions', 'music-expanded', 'browser', 'share-capsule'];
      var isNewCollapsible = collapsibleModes.indexOf(newMode) !== -1;
      var wasOldCollapsible = collapsibleModes.indexOf(oldMode) !== -1;
      if (isNewCollapsible && !wasOldCollapsible) {
        var self = this;
        self.$nextTick(function() {
          if (!self._isDestroyed && !self._isBeingDestroyed && collapsibleModes.indexOf(self.islandMode) !== -1) document.addEventListener('click', self.onDocumentClick);
        });
      } else if (!isNewCollapsible && wasOldCollapsible) {
        document.removeEventListener('click', this.onDocumentClick);
      }
    },
    hasMusicPlaying: function(val) {
      if (val && (this.islandMode === 'compact' || this.islandMode === 'split')) {
        this.musicIslandDismissed = false;
        if (this.activeActivities.length >= 2) {
          this.islandMode = 'split';
        } else {
          this.islandMode = 'music-compact';
        }
      } else if (!val && this.islandMode === 'music-compact') {
        this.islandMode = 'compact';
      } else if (!val && this.islandMode === 'music-expanded') {
        this.islandMode = 'compact';
      }
    },
    musicCurrentSong: function(newSong, oldSong) {
      if (newSong && (!oldSong || newSong.id !== oldSong.id)) {
        this.musicIslandDismissed = false;
      }
    },
    // 别处（公告中心等）标记已读后重算未读快讯，避免收起态继续显示已看过的那条
    '$store.state.island.readStateSeq': function() {
      this.reloadBroadcastDisplay();
    }
  },
  created: function() {
    var self = this;
    var user = this.$store.state.auth.user;
    if (user && user.info && user.info.browser_enabled) {
      self.browserEnabled = true;
    }
    self.$store.watch(function(state) { return state.auth.user; }, function(newUser) {
      self.browserEnabled = !!(newUser && newUser.info && newUser.info.browser_enabled);
    });
  },
  mounted: function() {
    this.installGestureMotionPolicy();
    this.loadBroadcasts();
    this.connectWS();
  },
  beforeDestroy: function() {
    this.cleanupNotificationTimers();
    this.cleanupGestureTimers();
    this.cleanupWSListeners();
    document.removeEventListener('click', this.onDocumentClick);
  },
  methods: {
    // 仅岛体本身处理确认键，内部按钮和输入框保留原生键盘行为。
    onIslandKeydown: function(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.closeIslandPanel();
        return;
      }
      if (e.target !== e.currentTarget || !this.islandIsButton || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      e.stopPropagation();
      this.handleClick();
      this.$nextTick(this.focusIslandControl);
    },
    focusIslandSurface: function() {
      var el = this.$refs.islandSurface;
      if (el) el.focus({ preventScroll: true });
    },
    focusIslandControl: function() {
      var el = this.$refs.islandSurface;
      if (!el) return;
      var control = el.querySelector('input') || el.querySelector('button, [role="slider"]');
      if (control) control.focus({ preventScroll: true });
      else el.focus({ preventScroll: true });
    },
    closeIslandPanel: function() {
      // 使用原有关闭分支，保留通知队列、天气计时和分享数据清理。
      if (this.islandMode === 'notification') this.dismissNotification();
      else if (this.islandMode === 'weather-compact') this.dismissWeather();
      else if (this.islandMode === 'share-capsule') this.dismissShareCapsule();
      else this.goCompact();
      this.$nextTick(this.focusIslandSurface);
    },
    goCompact: function() {
      if (this.islandMode === 'music-expanded') {
        this.islandMode = 'music-compact';
        return;
      }
      if (this.activeActivities.length >= 2) {
        this.islandMode = 'split';
      } else if (this.hasMusicPlaying && !this.musicIslandDismissed) {
        this.islandMode = 'music-compact';
      } else {
        this.islandMode = 'compact';
      }
    },
    onDocumentClick: function(e) {
      // 点击 island 外部区域时收起展开的菜单/面板
      var collapsibleModes = ['actions', 'music-expanded', 'browser', 'share-capsule'];
      if (collapsibleModes.indexOf(this.islandMode) === -1) return;
      var el = this.$refs.islandEl;
      if (el && !el.contains(e.target)) {
        this.goCompact();
      }
    },

    // ===== 天气预警 =====
    showWeatherAlert: function(alert) {
      // 已在显示天气预警中，不重复触发
      if (this.islandMode === 'weather-compact') return;
      this.currentWeatherAlert = alert;
      this.weatherAlertStartTime = Date.now();
      this.prevMode = this.islandMode;
      this.islandMode = 'weather-compact';
    },

    dismissWeather: function() {
      this.currentWeatherAlert = null;
      this.weatherAlertStartTime = 0;
      this.goCompact();
    },

    handleClick: function() {
      if (this.isDismissing) return;
      // 长按（含右键）已处理过本次交互，抑制浏览器补发的 click
      if (this.longPressFired) return;
      var self = this;
      if (self.islandMode === 'weather-compact') {
        // 点击天气预警岛 → 跳转天气页
        self.$router.push('/weather').catch(function() {});
        self.dismissWeather();
      } else if (self.islandMode === 'music-compact') {
        self.islandMode = 'music-expanded';
      } else if (self.islandMode === 'music-expanded') {
        self.islandMode = 'music-compact';
      } else if (self.islandMode === 'notification' && self.notification) {
        if (self.notification.route) {
          if (self.notification.chatId) {
            self.$store.commit('chat/SET_CURRENT_CHAT', self.notification.chatId);
            // 通过 query 传递 chatId，让 Chat.vue mounted 时自动打开对应会话
            self.$router.push({ path: self.notification.route, query: { chat: self.notification.chatId } }).catch(function() {});
          } else {
            self.$router.push(self.notification.route).catch(function() {});
          }
        }
        self.dismissNotification();
      } else if (self.islandMode === 'compact' || self.islandMode === 'split') {
        // 点击广播 → 标记已读，作用是「以后这条不再弹通知」，
        // 但**不清空收起态内容** —— 广播是滚动播报，看过仍应在屏上可见。
        if (self.latestBroadcast && self.latestBroadcast.id !== undefined) {
          self.markBroadcastRead(self.latestBroadcast.id);
        }
        if (self.isOnDesktop && self.browserEnabled) {
          self.islandMode = 'actions';
        } else if (self.isOnDesktop) {
          self.islandMode = 'compact';
          self.$router.push('/announcements').catch(function() {});
        } else {
          self.islandMode = 'actions';
        }
      }
    },

    expandActivity: function(index) {
      var activity = this.activeActivities[index];
      if (!activity) return;
      if (activity.route) {
        this.$router.push(activity.route).catch(function() {});
      } else {
        this.islandMode = 'actions';
      }
    },

    navigateTo: function(route) {
      this.islandMode = 'compact';
      this.$router.push(route).catch(function() {});
    },

    openBrowserMode: function() {
      this.islandMode = 'compact';
      this.$router.push({ name: 'Browser' }).catch(function() {});
    },

    openBrowser: function() {
      var self = this;
      var url = self.browserUrl.trim();
      if (!url) return;
      if (!/^https?:\/\//i.test(url)) {
        url = 'https://' + url;
      }
      self.islandMode = 'compact';
      self.$router.push({ name: 'Browser', query: { url: url } }).catch(function() {});
    },

    // ===== 分享胶囊（由 Browser.vue 转发 Campusbili share-request 触发）=====
    showShareCapsule: function(data) {
      if (!data || !data.url) return;
      this.shareCapsuleData = {
        url: data.url,
        title: data.title || 'CampusBili 视频',
        aid: data.aid || 0,
        bvid: data.bvid || '',
        pic: data.pic || '',
        owner: data.owner || ''
      };
      this.prevMode = this.islandMode;
      this.islandMode = 'share-capsule';
      // 入场反馈由 island-content transition（spring）负责，不再驱动容器 bounce
    },

    dismissShareCapsule: function() {
      this.shareCapsuleData = null;
      this.goCompact();
    },

    shareToChat: function() {
      if (!this.shareCapsuleData) return;
      var d = this.shareCapsuleData;
      this.shareCapsuleData = null;
      this.islandMode = 'compact';
      // 传递完整视频数据，Chat.vue 据此生成 markdown 链接预填
      var query = { prefill: encodeURIComponent(d.url) };
      if (d.title) query.title = encodeURIComponent(d.title);
      this.$router.push({ name: 'Chat', query: query }).catch(function() {});
    },

    shareToCommunity: function() {
      if (!this.shareCapsuleData) return;
      var d = this.shareCapsuleData;
      this.shareCapsuleData = null;
      this.islandMode = 'compact';
      // 传递完整视频数据，Community.vue 据此生成富文本帖子预填
      var query = { shareLink: encodeURIComponent(d.url) };
      if (d.title) query.title = encodeURIComponent(d.title);
      if (d.pic) query.pic = encodeURIComponent(d.pic);
      if (d.owner) query.owner = encodeURIComponent(d.owner);
      this.$router.push({ name: 'Community', query: query }).catch(function() {});
    },

    // ===== Music Controls =====
    goToMusic: function() {
      this.islandMode = this.hasMusicPlaying ? 'music-compact' : 'compact';
      this.$router.push('/music').catch(function() {});
    },
    musicToggle: function() {
      audioManager.toggle();
    },
    musicPrev: function() {
      this.$store.dispatch('music/prev');
    },
    musicNext: function() {
      this.$store.dispatch('music/next');
    },
    onMusicProgressClick: function(e) {
      var d = this.$store.state.music.duration;
      if (!d) return;
      var rect = e.currentTarget.getBoundingClientRect();
      var pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      audioManager.seek(pct * d);
    },
    onMusicSeekPercent: function(percent) {
      var d = this.$store.state.music.duration;
      if (!d) return;
      audioManager.seek(Math.max(0, Math.min(100, percent)) / 100 * d);
    },
    togglePlayMode: function() {
      var modes = ['sequence', 'repeat-all', 'repeat-one', 'shuffle'];
      var current = this.$store.state.music.playMode;
      var idx = modes.indexOf(current);
      var next = modes[(idx + 1) % modes.length];
      this.$store.commit('music/SET_PLAY_MODE', next);
    }
  }
};
</script>

<style scoped>
/* 岛专属黑色令牌在宿主内定义，深浅主题和全局玻璃透明度均不参与计算。 */
.island {
  --island-black-bg: #000000;
  --island-black-control: #121214;
  --island-black-hover: #202023;
  --island-black-pressed: #2a2a2e;
  --island-black-text: #f5f5f7;
  --island-black-secondary: #b8b8bf;
  --island-black-muted: #98989f;
  --island-black-line: #303034;
  --island-black-urgent: #ffb4ab;
  --island-black-warning: #f4c57d;
  --island-black-radius: 28px;
  --island-black-inner-radius: 16px;
  --island-black-pill: 9999px;
  position: relative;
  box-sizing: border-box;
  max-width: 100%;
  overflow: hidden;
  background: var(--island-black-bg);
  color: var(--island-black-text);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.3), 0 0 0 1px rgba(255, 255, 255, 0.14) inset;
  border-radius: var(--island-black-radius);
  contain: layout style paint;
  -webkit-tap-highlight-color: transparent;
  user-select: none;
  -webkit-user-select: none;
  transition: transform var(--duration-fast) var(--ease-emphasized), opacity var(--duration-fast) var(--ease-standard);
  transform-origin: top center;
}

.island[role='button'] { cursor: pointer; }
.island[role='button']:active { transform: scale(0.98); }

/* Chrome80 使用 :focus，描边向内避免 overflow 裁掉键盘提示。 */
.island:focus,
.split-half:focus {
  outline: 2px solid var(--island-black-text);
  outline-offset: -3px;
}
@supports selector(:focus-visible) {
  .island:focus:not(:focus-visible), .split-half:focus:not(:focus-visible) { outline: none; }
}

.island-wrapper {
  position: fixed;
  top: 12px;
  left: 50%;
  width: max-content;
  max-width: calc(100vw - 24px);
  transform: translateX(-50%);
  z-index: 10000;
}

.island-mode-compact {
  min-width: 144px;
  max-width: 320px;
  height: 44px;
  padding: 0 16px;
  display: inline-flex;
  align-items: center;
  border-radius: var(--island-black-pill);
}

.island-mode-split {
  width: 300px;
  height: 52px;
  padding: 4px;
  display: inline-flex;
  align-items: center;
  border-radius: var(--island-black-pill);
}

.island-mode-notification { width: 380px; padding: 12px 16px; }
.island-mode-actions { width: 280px; padding: 12px; }
.island-mode-browser { width: 360px; padding: 12px; }
.island-mode-music-expanded { width: 320px; padding: 12px; }
.island-mode-share-capsule { width: 320px; padding: 12px; }

.island-mode-music-compact {
  min-width: 144px;
  max-width: 280px;
  height: 44px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  border-radius: var(--island-black-pill);
}

.island-mode-weather-compact {
  width: 320px;
  height: 44px;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  border-radius: var(--island-black-pill);
}

/* 紧急级别保留文字、计时和克制描边，去掉大面积红色外光晕。 */
.island-urgent::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  border-radius: inherit;
  box-shadow: 0 0 0 1px var(--island-black-urgent) inset;
  pointer-events: none;
  animation: island-urgent-breathe 1.6s var(--ease-standard) infinite;
}

@keyframes island-urgent-breathe {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 0.7; }
}

.island-dismissing {
  opacity: 0.55;
  transform: translateY(-2px) scale(0.98);
  transition: opacity var(--duration-fast) var(--ease-accelerate), transform var(--duration-fast) var(--ease-accelerate) !important;
}

/* 容器尺寸仍由原有 FLIP 控制；内容只过渡合成层属性。 */
.island-appear-enter-active,
.island-content-enter-active {
  transition: opacity var(--duration-normal) var(--ease-standard), transform var(--duration-normal) var(--ease-spring);
}
.island-appear-leave-active,
.island-content-leave-active {
  transition: opacity var(--duration-fast) var(--ease-accelerate), transform var(--duration-fast) var(--ease-accelerate);
}
/* 离场内容不能继续占据流内高度，否则新旧面板叠出一次错误尺寸。 */
.island-content-leave-active { position: absolute; top: 0; right: 0; left: 0; pointer-events: none; }
.island-appear-enter,
.island-content-enter { opacity: 0; transform: translateY(-4px) scale(0.98); }
.island-appear-leave-to,
.island-content-leave-to { opacity: 0; transform: translateY(-2px) scale(0.98); }

.island-body {
  width: 100%;
  min-width: 0;
  color: var(--island-black-text, #f5f5f7);
}

.compact-content {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) 22px;
  grid-column-gap: 8px;
  align-items: center;
  width: 100%;
  height: 44px;
  min-width: 0;
}
.compact-content::after { content: ''; width: 22px; height: 22px; }
.compact-content--text-only { grid-template-columns: minmax(0, 1fr); }
.compact-content--text-only::after { display: none; }
.compact-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  flex-shrink: 0;
  font-size: 13px;
  color: var(--island-black-text);
}
.compact-brand-mark { width: 19px; height: 15px; object-fit: contain; }
.compact-icon-pulse { animation: compact-pulse 2s var(--ease-standard) infinite; }
@keyframes compact-pulse {
  0%, 100% { opacity: 0.8; }
  50% { opacity: 1; }
}
.compact-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: center;
  font-size: 13px;
  font-weight: 500;
  line-height: 20px;
}

.split-content { display: flex; align-items: center; width: 100%; }
.split-half {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) 20px;
  grid-column-gap: 6px;
  align-items: center;
  justify-content: center;
  flex: 1;
  min-width: 44px;
  min-height: 44px;
  padding: 0 8px;
  border: none;
  border-radius: var(--island-black-pill);
  background: transparent;
  color: var(--island-black-text);
  font: inherit;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-standard);
}
.split-half:hover { background: var(--island-black-hover); }
.split-half:active { background: var(--island-black-pressed); }
.split-half::after { content: ''; width: 20px; height: 20px; }
.split-half i { display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; font-size: 13px; }
.split-text { min-width: 0; font-size: 12px; line-height: 20px; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.split-sep { width: 1px; height: 20px; background: var(--island-black-line); flex-shrink: 0; }

@media (prefers-reduced-motion: reduce) {
  .island,
  .island-dismissing,
  .island-appear-enter-active,
  .island-appear-leave-active,
  .island-content-enter-active,
  .island-content-leave-active { transition: opacity var(--duration-fast) var(--ease-standard) !important; }
  .island-dismissing,
  .island-appear-enter,
  .island-appear-leave-to,
  .island-content-enter,
  .island-content-leave-to { transform: none !important; }
  .island-urgent::after,
  .compact-icon-pulse { animation: none !important; }
}

@media (prefers-reduced-transparency: reduce) {
  .island { background: var(--island-black-bg); }
}

@media (max-width: 480px) {
  .island { max-width: 100%; min-width: 0; }
}

@media (max-height: 640px) {
  .island-wrapper { top: 6px; }
}
</style>
