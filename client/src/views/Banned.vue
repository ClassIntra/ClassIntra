<template>
  <div class="banned-page" :class="{ 'page-enter': entered }">
    <main class="banned-document" aria-labelledby="banned-title">
      <header class="banned-summary">
        <div class="banned-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="14" height="11" rx="3"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"></path></svg>
        </div>
        <div>
          <p class="banned-eyebrow">账号状态</p>
          <h1 id="banned-title" class="banned-title">账号已被封禁</h1>
          <p class="banned-desc">您的账号已被管理员封禁，暂时无法使用系统功能。</p>
        </div>
      </header>

      <div class="banned-layout">
        <section class="banned-explanation" aria-labelledby="ban-detail-heading">
          <h2 id="ban-detail-heading" class="banned-section-title">封禁详情</h2>
          <dl v-if="banInfo" class="ban-details">
            <div v-if="banInfo.ban_reason" class="ban-row">
              <dt class="ban-row-label">封禁原因</dt>
              <dd class="ban-row-value">{{ banInfo.ban_reason }}</dd>
            </div>
            <div v-if="banInfo.ban_expires_at" class="ban-row">
              <dt class="ban-row-label">解封时间</dt>
              <dd class="ban-row-value">
                <time :datetime="banInfo.ban_expires_at">{{ formatBanTime(banInfo.ban_expires_at) }}</time>
                <span v-if="remainingTime" class="ban-countdown">剩余 <span class="countdown-text">{{ remainingTime }}</span></span>
              </dd>
            </div>
            <div v-else class="ban-row">
              <dt class="ban-row-label">封禁类型</dt>
              <dd class="ban-row-value ban-row-value-danger">永久封禁</dd>
            </div>
          </dl>
          <p v-else class="ban-pending" role="status">正在核实封禁详情，请稍候。</p>
        </section>

        <section class="banned-recovery" aria-labelledby="ban-recovery-heading">
          <h2 id="ban-recovery-heading" class="banned-section-title">接下来可以做什么</h2>
          <p>如对封禁有疑问，请联系管理员核实原因与处理方式。</p>
          <p>页面每 5 秒自动检查账号状态。管理员解除封禁后，将自动返回桌面。</p>
          <div class="banned-actions">
            <button type="button" class="btn-check" @click="checkBanStatus" :disabled="checking" :aria-label="checking ? '正在检查封禁状态' : '检查封禁状态'">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" :class="{ 'check-spin': checking }"><path d="M20 7v5h-5"></path><path d="M19.4 7A8 8 0 1 0 20 16"></path></svg>
              <span>{{ checking ? '检查中' : '重新检查' }}</span>
            </button>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<script>
import api from '@/utils/api';

export default {
  name: 'Banned',
  data: function() {
    return {
      banInfo: null,
      remainingTime: '',
      countdownTimer: null,
      checking: false,
      entered: false
    };
  },
  beforeMount: function() {
    var self = this;
    var originalPush = this.$router.push.bind(this.$router);
    var originalReplace = this.$router.replace.bind(this.$router);
    this._guarded = true;
    this.$router.push = function() {
      if (self._guarded) return self.$router.replace({ name: 'Banned' });
      return originalPush.apply(this, arguments);
    };
    this.$router.replace = function(location) {
      if (self._guarded && (typeof location === 'object' && location.name !== 'Banned')) {
        return originalReplace.call(self.$router, { name: 'Banned' });
      }
      return originalReplace.apply(this, arguments);
    };
    this._originalPush = originalPush;
    this._originalReplace = originalReplace;
  },
  mounted: function() {
    this.loadBanInfo();
    var self = this;
    this._keydownHandler = function(e) {
      if (e.altKey || (e.ctrlKey && (e.key === 'w' || e.key === 'W' || e.key === 't' || e.key === 'T' || e.key === 'n' || e.key === 'N' || e.key === 'l' || e.key === 'L'))) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', this._keydownHandler);
    // 允许外部（App.vue）通过自定义事件触发解封
    this._unbanHandler = function() {
      self._guarded = false;
      self.$router.push({ name: 'Desktop' });
    };
    window.addEventListener('classintra-unban', this._unbanHandler);
    // 自动轮询解封状态（5秒间隔）
    this._banCheckTimer = setInterval(function() {
      self.loadBanInfo();
    }, 5000);
    // 入场动画
    this.$nextTick(function() {
      requestAnimationFrame(function() {
        self.entered = true;
      });
    });
  },
  beforeDestroy: function() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
    }
    if (this._banCheckTimer) {
      clearInterval(this._banCheckTimer);
    }
    if (this._keydownHandler) {
      window.removeEventListener('keydown', this._keydownHandler);
    }
    if (this._unbanHandler) {
      window.removeEventListener('classintra-unban', this._unbanHandler);
    }
    this._guarded = false;
    if (this._originalPush) {
      this.$router.push = this._originalPush;
    }
    if (this._originalReplace) {
      this.$router.replace = this._originalReplace;
    }
  },
  methods: {
    loadBanInfo: function() {
      if (this.checking) return;
      var self = this;
      self.checking = true;
      var user = (function() { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch(e) { return null; } })();
      if (!user || !user.user_id) { self.checking = false; return; }
      api.get('/auth/ban-info', { params: { user_id: user.user_id } }).then(function(response) {
        self.checking = false;
        var data = response.data.data;
        if (data && data.banned) {
          self.banInfo = data;
          if (data.ban_expires_at) {
            self.startCountdown(data.ban_expires_at);
          }
        } else {
          // 解封：先解除路由守卫，再跳转
          self._guarded = false;
          self.$store.commit('auth/SET_USER', Object.assign({}, user, { status: 'active', ban_reason: null, ban_expires_at: null }));
          self.$router.push({ name: 'Desktop' });
        }
      }).catch(function() {
        self.checking = false;
        // 封禁期间 `/auth/ban-info` 自己也会被 403 拦掉（鉴权中间件对 disabled 一律拒绝），
        // 但这不代表我们不知道原因：api.js 的 403 广播 → applyAccountStatus 已经把
        // ban_reason / ban_expires_at 写进了登录态。这里读回来，别让管理员填的原因白填。
        self.banInfo = {
          ban_reason: user.ban_reason || '账号已被管理员禁用',
          ban_expires_at: user.ban_expires_at || null
        };
        if (user.ban_expires_at) self.startCountdown(user.ban_expires_at);
      });
    },
    checkBanStatus: function() {
      this.loadBanInfo();
    },
    startCountdown: function(expiresAt) {
      var self = this;
      self.updateCountdown(expiresAt);
      self.countdownTimer = setInterval(function() {
        self.updateCountdown(expiresAt);
      }, 1000);
    },
    updateCountdown: function(expiresAt) {
      var expires = new Date(expiresAt + (expiresAt.indexOf('Z') === -1 && expiresAt.indexOf('+') === -1 ? 'Z' : ''));
      var now = new Date();
      var diff = expires - now;
      if (diff <= 0) {
        this.remainingTime = '即将解封...';
        if (this.countdownTimer) {
          clearInterval(this.countdownTimer);
        }
        var self = this;
        setTimeout(function() {
          self._guarded = false;
          self.loadBanInfo();
        }, 2000);
        return;
      }
      var hours = Math.floor(diff / 3600000);
      var mins = Math.floor((diff % 3600000) / 60000);
      var secs = Math.floor((diff % 60000) / 1000);
      // 使用 tabular numbers：两位数补零，避免抖动
      this.remainingTime = String(hours).padStart(2, '0') + ':' + String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    },
    formatBanTime: function(timeStr) {
      if (!timeStr) return '';
      var str = String(timeStr);
      if (str.indexOf('T') === -1) str = str.replace(' ', 'T');
      if (str.indexOf('Z') === -1 && str.indexOf('+') === -1) str = str + 'Z';
      var d = new Date(str);
      if (isNaN(d.getTime())) return timeStr;
      var y = d.getFullYear();
      var m = (d.getMonth() + 1).toString().padStart(2, '0');
      var day = d.getDate().toString().padStart(2, '0');
      var h = d.getHours().toString().padStart(2, '0');
      var min = d.getMinutes().toString().padStart(2, '0');
      return y + '-' + m + '-' + day + ' ' + h + ':' + min;
    }
  }
};
</script>

<style scoped>
.banned-page {
  width: 100%;
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  background: var(--bg-color);
  color: var(--text-primary);
  padding: 48px 32px 32px;
  font-size: 16px;
  line-height: 26px;
}
.banned-document { width: 100%; max-width: 840px; margin: 0 auto; }
.banned-summary { display: flex; align-items: flex-start; padding-bottom: 28px; border-bottom: 1px solid var(--ci-divider); }
.banned-summary > div:last-child { min-width: 0; }
.banned-icon { flex: 0 0 52px; height: 52px; display: flex; align-items: center; justify-content: center; margin: 6px 20px 0 0; border-radius: var(--radius-lg); color: var(--ci-danger-text); background: var(--card-bg); }
.banned-eyebrow { margin: 0 0 4px; font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.banned-title { margin: 0; font-size: 28px; line-height: 36px; font-weight: 600; letter-spacing: 0; overflow-wrap: break-word; }
.banned-desc { margin: 12px 0 0; color: var(--ci-secondary-text); max-width: 38em; }
.banned-layout { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); grid-column-gap: 48px; padding-top: 28px; }
.banned-section-title { margin: 0 0 16px; font-size: 17px; line-height: 24px; font-weight: 600; }
.ban-details { margin: 0; }
.ban-row { margin: 0; padding: 0 0 20px; }
.ban-row + .ban-row { padding-top: 16px; border-top: 1px solid var(--ci-divider); }
.ban-row-label { font-size: 13px; line-height: 20px; color: var(--ci-secondary-text); }
.ban-row-value { margin: 6px 0 0; color: var(--text-primary); font-size: 16px; line-height: 26px; white-space: pre-wrap; overflow-wrap: break-word; font-variant-numeric: tabular-nums; }
.ban-row-value-danger { color: var(--ci-danger-text); }
.ban-countdown { display: block; margin-top: 8px; font-size: 15px; line-height: 24px; color: var(--ci-secondary-text); }
.countdown-text { color: var(--text-primary); font-weight: 500; font-variant-numeric: tabular-nums; }
.ban-pending { margin: 0; color: var(--ci-secondary-text); }
.banned-recovery p { margin: 0 0 12px; color: var(--ci-secondary-text); }
.banned-actions { margin-top: 24px; }
.btn-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 132px;
  min-height: 44px;
  padding: 10px 20px;
  box-sizing: border-box;
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--ci-action-fill);
  color: var(--ci-action-text, #fff);
  font: inherit;
  font-weight: 600;
  line-height: 24px;
  cursor: pointer;
  transition: transform var(--duration-fast) var(--ease-standard), opacity var(--duration-fast) var(--ease-standard);
}
.btn-check > * + * { margin-left: 8px; }
.btn-check:active { transform: scale(0.97); }
.btn-check:disabled { opacity: 0.55; cursor: default; transform: none; }
.btn-check:focus { outline: 2px solid var(--ios27-focus-ring-color, var(--ci-link-text)); outline-offset: 3px; }
@supports selector(:focus-visible) { .btn-check:focus:not(:focus-visible) { outline: none; } }
.check-spin { animation: checkSpin 1s ease-in-out infinite; }
@keyframes checkSpin { to { transform: rotate(360deg); } }
@media (hover: hover) and (pointer: fine) { .btn-check:hover:not(:disabled) { opacity: 0.9; } }
@media (max-width: 620px) {
  .banned-page { padding: 28px 20px; }
  .banned-summary { padding-bottom: 24px; }
  .banned-icon { flex-basis: 44px; height: 44px; margin-right: 12px; }
  .banned-title { font-size: 24px; line-height: 32px; }
  .banned-layout { grid-template-columns: minmax(0, 1fr); padding-top: 24px; }
  .banned-recovery { margin-top: 8px; padding-top: 20px; border-top: 1px solid var(--ci-divider); }
}
@media (max-height: 420px) { .banned-page { padding-top: 20px; } .banned-summary { padding-bottom: 20px; } .banned-layout { padding-top: 20px; } }
[data-perf="low"] .check-spin, [data-no-motion="true"] .check-spin { animation: none; }
@media (prefers-reduced-motion: reduce) { .check-spin { animation: none; } .btn-check { transition: none; } }
</style>
