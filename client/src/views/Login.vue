<template>
  <div class="login-page" :class="{ 'page-enter': entered }">
    <!-- 壁纸层：登录页即「系统锁屏」，固定使用内置壁纸（不镜像用户自选壁纸） -->
    <div class="auth-wallpaper" :style="wallpaperStyle" aria-hidden="true"></div>
    <div class="auth-scrim" aria-hidden="true"></div>

    <!-- 横屏：左品牌区 + 右表单区；窄屏自动回落为居中面板 -->
    <div class="auth-layout">
      <div class="brand-pane" aria-hidden="true">
        <div class="brand-block">
          <img class="brand-mark" :src="brandMarkWhite" alt="" />
          <div class="brand-rule"></div>
          <h1 class="brand-name">ClassIntra</h1>
          <p class="brand-tagline">智慧校园平台</p>
        </div>
        <p class="brand-foot">ClassIntra WebOS</p>
      </div>

      <div class="form-pane">
        <div class="auth-panel">
          <!-- 窄屏回落：面板内小型品牌头（分屏时隐藏，品牌由左侧展示） -->
          <div class="panel-brand" aria-hidden="true">
            <img class="panel-brand-mark" :src="brandMarkWhite" alt="" />
          </div>
          <div class="panel-head">
            <h2 class="panel-title">欢迎回来</h2>
            <p class="panel-subtitle">{{ greeting }}，登录你的 ClassIntra 账号</p>
          </div>
          <form class="login-form" @submit.prevent="handleLogin">
            <div v-if="isLoggedIn && currentUserLabel" class="switch-hint">
              <i class="fa-solid fa-right-left"></i>
              <span>当前已登录：<strong>{{ currentUserLabel }}</strong>，登录其他账号将自动切换</span>
            </div>
            <div class="form-group">
              <div class="input-wrap" :class="{ 'input-error': accountError, 'input-focused': accountFocused }">
                <i class="fa-solid fa-user input-icon" aria-hidden="true"></i>
                <input
                  v-model="account"
                  type="text"
                  class="form-input"
                  placeholder="用户名 / ID / 网名"
                  autocomplete="username"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  aria-label="账号"
                  @input="accountError = false"
                  @focus="accountFocused = true"
                  @blur="accountFocused = false"
                />
              </div>
            </div>
            <div class="form-group">
              <div class="input-wrap" :class="{ 'input-error': passwordError, 'input-focused': passwordFocused }">
                <i class="fa-solid fa-lock input-icon" aria-hidden="true"></i>
                <input
                  v-model="password"
                  :type="showPassword ? 'text' : 'password'"
                  class="form-input"
                  placeholder="密码"
                  autocomplete="current-password"
                  enterkeyhint="go"
                  aria-label="密码"
                  @input="passwordError = false"
                  @focus="passwordFocused = true; checkCapsLock($event)"
                  @blur="passwordFocused = false; capsLockOn = false"
                  @keydown="checkCapsLock($event)"
                  @keyup="checkCapsLock($event)"
                />
                <button
                  type="button"
                  class="password-toggle"
                  @click="showPassword = !showPassword"
                  :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                >
                  <i :class="showPassword ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye'" aria-hidden="true"></i>
                </button>
              </div>
              <!-- 大写锁定提醒：学生输错密码时最常见的隐形原因，轻轻提示一句就够了 -->
              <p v-if="capsLockOn" class="caps-lock-hint" role="status">大写锁定已开启</p>
            </div>
            <transition name="error-fade">
              <div v-if="errorMsg" class="error-message" role="alert">
                <i class="fa-solid fa-circle-exclamation error-icon" aria-hidden="true"></i>
                <span class="error-text">{{ errorMsg }}</span>
              </div>
            </transition>
            <button type="submit" class="btn-primary" :disabled="loading">
              <span v-if="loading" class="btn-loading"></span>
              <span v-else>登 录</span>
            </button>
          </form>
          <div class="login-footer">
            <span class="footer-text">还没有账号？</span>
            <router-link to="/register" class="footer-link">立即注册</router-link>
            <span v-if="isLoggedIn" class="footer-divider">·</span>
            <router-link v-if="isLoggedIn" to="/" class="footer-link">返回桌面</router-link>
            <span class="footer-divider">·</span>
            <a href="javascript:void(0)" class="footer-link" @click="showQuickUpload = true">快捷上传</a>
          </div>
        </div>
      </div>
    </div>

    <!-- 快捷上传（登录码）弹窗：iPadOS Sheet 风格（底部滑入 + 圆角顶部） -->
    <transition name="sheet-fade">
      <div v-if="showQuickUpload" class="sheet-overlay" role="dialog" aria-modal="true" aria-label="快捷上传" @click.self="closeQuickUpload">
        <div class="sheet-card">
          <div class="sheet-grabber" aria-hidden="true"></div>
          <button class="sheet-close" @click="closeQuickUpload" aria-label="关闭">
            <i class="fa-solid fa-xmark" aria-hidden="true"></i>
          </button>
          <div class="sheet-header">
            <div class="sheet-icon-wrap">
              <i class="fa-solid fa-cloud-arrow-up sheet-icon" aria-hidden="true"></i>
            </div>
            <h3 class="sheet-title">快捷上传</h3>
            <p class="sheet-desc">请输入已登录用户云盘页显示的上传码</p>
          </div>
          <form class="sheet-form" @submit.prevent="verifyCode">
            <div class="sheet-input-wrap">
              <input
                v-model="quickCode"
                aria-label="六位上传码"
                type="text"
                class="sheet-input"
                :class="{ 'input-error': quickError }"
                placeholder="请输入6位上传码"
                maxlength="6"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                @input="onCodeInput($event)"
              />
            </div>
            <transition name="error-fade">
              <div v-if="quickError" class="error-message" role="alert">
                <i class="fa-solid fa-circle-exclamation error-icon" aria-hidden="true"></i>
                <span class="error-text">{{ quickError }}</span>
              </div>
            </transition>
            <button type="submit" class="sheet-submit" :disabled="quickLoading || quickCode.length !== 6">
              <span v-if="quickLoading" class="btn-loading"></span>
              <span v-else>验证并上传</span>
            </button>
          </form>
        </div>
      </div>
    </transition>
  </div>
</template>

<script>
import axios from 'axios';
import { AUTH_WALLPAPER } from '@/utils/wallpaper-bg';

// 品牌白色标识（品牌区保留白标，表单内按主题调整对比度）。
// 运行时字符串，避免打包器把绝对路径解析成模块路径。
var BRAND_MARK_WHITE = '/resources/public/brand/logo-mark-white.png';

export default {
  name: 'Login',
  data: function() {
    return {
      brandMarkWhite: BRAND_MARK_WHITE,
      account: '',
      password: '',
      errorMsg: '',
      loading: false,
      accountError: false,
      passwordError: false,
      accountFocused: false,
      passwordFocused: false,
      entered: false,
      showPassword: false,
      capsLockOn: false,
      // 快捷上传相关
      showQuickUpload: false,
      quickCode: '',
      quickError: '',
      quickLoading: false
    };
  },
  computed: {
    // 一句随时间变化的问候：早上/中午/下午/晚上，让每天第一次打开有一点点温度。
    greeting: function() {
      var h = new Date().getHours();
      if (h < 11) return '早上好';
      if (h < 13) return '中午好';
      if (h < 18) return '下午好';
      return '晚上好';
    },
    // 固定内置壁纸：不镜像桌面壁纸（部署方自添加的壁纸内容不出现在认证页）
    wallpaperStyle: function() {
      return { background: AUTH_WALLPAPER };
    },
    isLoggedIn: function() {
      return !!this.$store.state.auth.token;
    },
    currentUserLabel: function() {
      var u = this.$store.state.auth.user;
      if (!u) return '';
      var name = u.net_name || u.real_name || u.user_id || '';
      var cc = String(u.user_id || '').substring(2, 4);
      var classTag = /^\d{2}$/.test(cc) ? '（' + cc + '班）' : '';
      return name + classTag;
    }
  },
  mounted: function() {
    var self = this;
    // 记住上次登录账号（同设备切换账号时免重复输入）
    try {
      var last = localStorage.getItem('ci_last_account');
      if (last && !self.account) self.account = last;
    } catch (e) {}
    // 入场动画在下一帧触发，确保 CSS 过渡生效
    self.$nextTick(function() {
      requestAnimationFrame(function() {
        self.entered = true;
      });
      // 兜底：后台标签页 rAF 被节流时，定时器保证入场动画最终触发
      setTimeout(function() {
        self.entered = true;
      }, 400);
    });
  },
  methods: {
    checkCapsLock: function(e) {
      if (!e || typeof e.getModifierState !== 'function') return;
      this.capsLockOn = e.getModifierState('CapsLock');
    },
    onCodeInput: function(e) {
      // v-model 与 @input 顺序不保证，直接读 DOM 最新值，避免最后一个字符慢一拍
      var el = e && e.target;
      var raw = el && typeof el.value === 'string' ? el.value : (this.quickCode || '');
      var code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
      this.quickCode = code;
      if (el && el.value !== code) el.value = code;
      if (this.quickError) this.quickError = '';
    },
    closeQuickUpload: function() {
      this.showQuickUpload = false;
      this.quickCode = '';
      this.quickError = '';
      this.quickLoading = false;
    },
    verifyCode: function() {
      var self = this;
      if (self.quickCode.length !== 6) {
        self.quickError = '请输入6位上传码';
        return;
      }
      self.quickLoading = true;
      self.quickError = '';
      // 使用独立 axios 实例，避免触发 401 拦截器
      axios.post('/api/cloud/verify-code', { code: self.quickCode }).then(function(res) {
        self.quickLoading = false;
        var data = res.data;
        if (data.code === 200 && data.data && data.data.valid) {
          // 验证通过，跳转到免登录上传页
          self.$router.push({ path: '/guest-upload', query: { code: self.quickCode } });
        } else {
          self.quickError = (data.data && data.data.message) || '上传码无效';
        }
      }).catch(function() {
        self.quickLoading = false;
        self.quickError = '验证失败，请检查网络后重试';
      });
    },
    handleLogin: function() {
      var self = this;
      self.errorMsg = '';
      self.accountError = false;
      self.passwordError = false;
      if (!self.account.trim()) {
        self.accountError = true;
        self.errorMsg = '请输入用户名';
        return;
      }
      if (!self.password) {
        self.passwordError = true;
        self.errorMsg = '请输入密码';
        return;
      }
      self.loading = true;
      self.$store
        .dispatch('auth/login', {
          account: self.account.trim(),
          password: self.password
        })
        .then(function() {
          // 记住本次登录账号（下次自动填充）
          try { localStorage.setItem('ci_last_account', self.account.trim()); } catch (e) {}

          // 登录后回跳：存在未登录时想去的地址就回那里（外部链接直达应用带参数），否则桌面。
          // 只接受站内相对路径且不回跳登录页本身 —— 防开放重定向，也防死循环。
          var back = '';
          try {
            var saved = localStorage.getItem('ci:redirect-after-login') || '';
            localStorage.removeItem('ci:redirect-after-login');
            if (saved && saved.charAt(0) === '/' && saved.indexOf('//') !== 0 && saved.indexOf('/login') !== 0) {
              back = saved;
            }
          } catch (e) {}

          // router.push 单独捕获，避免 NavigationDuplicated 进入登录错误处理
          return self.$router.push(back || { name: 'Desktop' }).catch(function(navErr) {
            if (navErr && navErr.name !== 'NavigationDuplicated' && navErr.name !== 'NavigationAborted') {
              console.warn('[Login] Navigation after login failed:', navErr);
            }
            // 登录已成功，即使导航重复也不应显示错误消息
          });
        })
        .catch(function(err) {
          var data = err.response && err.response.data;
          self.errorMsg = (data && data.message) || '登录失败，请检查用户名和密码';
          if (self.errorMsg.indexOf('用户') > -1 || self.errorMsg.indexOf('账号') > -1) {
            self.accountError = true;
          } else if (self.errorMsg.indexOf('密码') > -1) {
            self.passwordError = true;
          }
        })
        .finally(function() {
          self.loading = false;
        });
    }
  }
};
</script>

<style scoped>
/* ============================================================
   登录页 = 系统锁屏（iOS 锁屏语言，与主题解耦）
   全屏系统壁纸 + 影院级压暗蒙版 + 实底表单面板 + 白色品牌区
   横屏（≥880px）左右分屏：左品牌展示 / 右表单面板；
   窄屏回落为居中面板（面板内自带小型品牌头）。
   Chrome 80 基线：不使用 gap / inset / :is() / aspect-ratio
   ============================================================ */

.login-page {
  /* 表单语义色随主题切换，品牌壁纸保持原样 */
  --auth-text: var(--text-primary);
  --auth-text-2: var(--ci-secondary-text);
  --auth-text-3: var(--ci-secondary-text);
  --auth-hairline: var(--ci-divider);
  --auth-panel: var(--card-bg);
  --auth-panel-strong: var(--card-bg);
  --auth-field: var(--bg-color);
  --auth-field-strong: var(--ci-sidebar-bg);
  --auth-danger-rgb: var(--danger-rgb);
  --auth-danger-text: var(--ci-danger-text, #b4232d);

  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  box-sizing: border-box;
  /* 壁纸未就绪时的兜底：深色底，避免闪白 */
  background: #0B1220;
  isolation: isolate;
  font-size: 16px;
  line-height: 24px;
}

/* ---------- 壁纸层（固定于视口） ---------- */
.auth-wallpaper {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 0;
  background-size: cover;
  background-position: center center;
  background-repeat: no-repeat;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.7s var(--ease-standard, ease);
  will-change: opacity;
}

.login-page.page-enter .auth-wallpaper {
  opacity: 1;
}

/* ---------- 蒙版：影院级压暗 ----------
   锁屏语言下文字直接压在壁纸上，需要比旧版更重的蒙版保证对比度；
   分屏时左（品牌文字）重右轻，靠 linear-gradient 分区。 */
.auth-scrim {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 1;
  pointer-events: none;
  background: linear-gradient(100deg, rgba(6, 10, 22, 0.52) 0%, rgba(6, 10, 22, 0.3) 48%, rgba(6, 10, 22, 0.46) 100%);
  opacity: 0;
  transition: opacity 0.7s var(--ease-standard, ease);
}

.login-page.page-enter .auth-scrim {
  opacity: 1;
}

/* ---------- 布局骨架 ---------- */
.auth-layout {
  position: relative;
  z-index: 2;
  width: 100%;
  height: 100%;
  display: flex;
  align-items: stretch;
  justify-content: center;
  box-sizing: border-box;
}

/* 窄屏默认：品牌区隐藏，表单区居中（内部显示小型品牌头） */
.brand-pane {
  display: none;
}

.form-pane {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 24px 20px;
  box-sizing: border-box;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

/* ---------- 表单面板：清晰实底 ---------- */
.auth-panel {
  width: 400px;
  max-width: 100%;
  padding: 30px 34px 24px;
  box-sizing: border-box;
  background: var(--auth-panel);
  border: 1px solid var(--auth-hairline);
  border-radius: var(--ci-radius-panel);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.18);
  color: var(--auth-text);
  /* 入场：从下方微升（不从不透明度 0 的 scale(0) 起步） */
  opacity: 0;
  transform: translateY(18px) scale(0.97);
  transition: opacity 0.5s var(--ease-decelerate, ease),
              transform 0.62s var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1)) 0.12s;
  margin: auto 0;
  flex-shrink: 0;
}

.login-page.page-enter .auth-panel {
  opacity: 1;
  transform: translateY(0) scale(1);
}

/* ---------- 面板内小型品牌头（仅窄屏显示） ---------- */
.panel-brand {
  display: flex;
  justify-content: center;
  margin-bottom: 14px;
}

.panel-brand-mark {
  width: 62px;
  height: 50px;
  object-fit: contain;
  filter: brightness(0.25);
}

/* 大小写提醒：不弹窗、不打断输入，只在密码框下轻轻出现一行小字 */
.caps-lock-hint {
  margin: 6px 2px 0;
  font-size: 12px;
  color: var(--warning-color, #ff9f0a);
}

/* ---------- 面板标题区 ---------- */
.panel-head {
  text-align: center;
  margin-bottom: 20px;
}

.panel-title {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  line-height: 32px;
  letter-spacing: 0;
  color: var(--auth-text);
}

.panel-subtitle {
  margin: 6px 0 0;
  font-size: 13px;
  font-weight: 400;
  color: var(--auth-text-3);
  line-height: 20px;
}

/* ---------- 切换账号提示 ---------- */
.switch-hint {
  display: flex;
  align-items: center;
  padding: 9px 12px;
  margin-bottom: 14px;
  border-radius: var(--ci-radius-row);
  background: var(--ci-sidebar-bg);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--auth-text-2);
  font-size: 13px;
  line-height: 20px;
  border-color: var(--ci-divider);
}

.switch-hint i {
  flex-shrink: 0;
  margin-right: 8px;
  font-size: 12px;
  opacity: 0.9;
}

.switch-hint strong {
  font-weight: 500;
  color: var(--auth-text);
}

/* ---------- 表单 ---------- */
.login-form {
  display: flex;
  flex-direction: column;
}

.form-group {
  width: 100%;
}

.form-group + .form-group {
  margin-top: 12px;
}

/* 输入框：锁屏深玻璃上的半透明填充，聚焦时主色环 */
.input-wrap {
  position: relative;
  display: flex;
  align-items: center;
  height: 52px;
  box-sizing: border-box;
  background: var(--auth-field);
  border: 1px solid var(--auth-hairline);
  border-radius: var(--ci-radius-row);
  transition: border-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              background-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              box-shadow var(--duration-fast, 0.15s) var(--ease-standard, ease);
  min-height: 46px;
}

.input-wrap.input-focused {
  border-color: var(--ci-link-text);
  background: var(--auth-field-strong);
  box-shadow: 0 0 0 2px rgba(var(--primary-rgb), 0.2);
}

.input-wrap.input-error {
  border-color: rgba(var(--auth-danger-rgb), 0.55);
  background: rgba(var(--auth-danger-rgb), 0.14);
  box-shadow: 0 0 0 3.5px rgba(var(--auth-danger-rgb), 0.2);
}

.input-icon {
  flex-shrink: 0;
  width: 22px;
  margin-left: 15px;
  font-size: 15px;
  text-align: center;
  color: var(--auth-text-3);
  transition: color var(--duration-fast, 0.15s) var(--ease-standard, ease);
  pointer-events: none;
}

.input-wrap.input-focused .input-icon {
  color: var(--auth-text-2);
}

.input-wrap.input-error .input-icon {
  color: var(--auth-danger-text);
}

.form-input {
  flex: 1;
  width: 100%;
  height: 100%;
  padding: 0 12px;
  border: none;
  background: transparent;
  box-shadow: none;
  border-radius: 0;
  font-size: 16px;
  color: var(--auth-text);
  /* 移动端浏览器默认会给输入框加内阴影，这里统一压掉 */
  -webkit-appearance: none;
  min-width: 0;
  line-height: 24px;
}

.form-input:focus { outline: none; }

.form-input::placeholder {
  color: var(--auth-text-3);
  opacity: 1;
}

/* 浏览器自动填充时压掉系统白底（锁屏深玻璃上尤其刺眼） */
.form-input:-webkit-autofill,
.form-input:-webkit-autofill:focus {
  -webkit-text-fill-color: var(--auth-text);
  -webkit-box-shadow: 0 0 0 40px var(--auth-field) inset;
  transition: background-color 9999s ease-out 0s;
}

.password-toggle {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  margin-right: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--auth-text-2);
  background: transparent;
  border: none;
  border-radius: var(--ci-radius-row);
  transition: background-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              color var(--duration-fast, 0.15s) var(--ease-standard, ease);
}

.password-toggle:hover {
  background: rgba(255, 255, 255, 0.12);
  color: var(--auth-text);
}

/* ---------- 错误提示 ---------- */
.error-message {
  display: flex;
  align-items: center;
  margin-top: 12px;
  padding: 10px 13px;
  background: rgba(var(--auth-danger-rgb), 0.16);
  border: 1px solid rgba(var(--auth-danger-rgb), 0.4);
  color: var(--auth-danger-text);
  border-radius: var(--radius-md);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.45;
}

.error-icon {
  flex-shrink: 0;
  margin-right: 8px;
  font-size: 14px;
}

.error-text {
  flex: 1;
}

/* ---------- 主按钮：系统主色（深底上自带发光感） ---------- */
.btn-primary {
  width: 100%;
  height: 50px;
  margin-top: 18px;
  border: none;
  border-radius: var(--ci-radius-control);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: none;
  transition: background-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              transform var(--duration-fast, 0.15s) var(--ease-standard, ease),
              box-shadow var(--duration-fast, 0.15s) var(--ease-standard, ease);
  min-height: 44px;
}

.btn-primary:hover {
  background: var(--primary-hover);
  transform: none;
  box-shadow: none;
}

.btn-primary:active {
  transform: scale(0.97);
  opacity: 0.92;
  box-shadow: 0 4px 12px rgba(var(--primary-rgb), 0.3);
}

.btn-primary:disabled {
  opacity: 0.45;
  transform: none;
  box-shadow: none;
}

/* 加载指示器：主色按钮上的白色 spinner，深浅主题一致 */
.btn-loading {
  width: 20px;
  height: 20px;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* ---------- 页脚 ---------- */
.login-footer {
  margin-top: 12px;
  text-align: center;
  font-size: 13px;
  line-height: 24px;
}

.footer-text {
  color: var(--auth-text-3);
}

.footer-divider {
  margin: 0 7px;
  color: var(--auth-text-3);
}

/* 锁屏语言下链接用白（主色蓝在深底会和环境抢） */
.footer-link {
  color: var(--ci-link-text);
  font-weight: 500;
  text-decoration: none;
  transition: color var(--duration-fast, 0.15s) var(--ease-standard, ease);
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  font-size: 15px;
}

.footer-link:hover {
  color: var(--auth-text);
}

.footer-link:active {
  opacity: 0.6;
}

/* 键盘可达性：独立规则，避免与逗号选择器列表在同一规则里（Chrome 80 不识别 :focus-visible 会整条失效） */

/* ---------- 错误条过渡：从左滑入 + 淡入 ---------- */
.error-fade-enter-active {
  transition: opacity var(--duration-fast, 0.15s) var(--ease-decelerate, ease),
              transform var(--duration-fast, 0.15s) var(--ease-decelerate, ease);
}

.error-fade-leave-active {
  transition: opacity var(--duration-fast, 0.15s) var(--ease-accelerate, ease),
              transform var(--duration-fast, 0.15s) var(--ease-accelerate, ease);
}

.error-fade-enter {
  opacity: 0;
  transform: translateX(-8px);
}

.error-fade-leave-to {
  opacity: 0;
  transform: translateX(8px);
}

/* ============================================================
   分屏布局：横屏且宽度足够时启用（左品牌展示 / 右表单）
   ============================================================ */
@media (min-width: 880px) and (orientation: landscape) {
  .brand-pane {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;
    flex: 1.15;
    min-width: 0;
    padding: 40px 24px 40px 7vw;
    box-sizing: border-box;
  }

  .brand-block {
    max-width: 420px;
  }

  /* 品牌元素入场编舞：依次从左侧轻微滑入 */
  .brand-mark,
  .brand-rule,
  .brand-name,
  .brand-tagline {
    opacity: 0;
    transform: translateX(-18px);
    transition: opacity 0.55s var(--ease-decelerate, ease),
                transform 0.62s var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1));
  }

  .brand-mark { transition-delay: 0.08s; }
  .brand-rule { transition-delay: 0.18s; }
  .brand-name { transition-delay: 0.26s; font-size: 28px; line-height: 36px; color: #fff; letter-spacing: 0; }
  .brand-tagline { transition-delay: 0.34s; font-size: 15px; line-height: 24px; color: rgba(255, 255, 255, 0.9); letter-spacing: 2px; }

  .login-page.page-enter .brand-mark,
  .login-page.page-enter .brand-rule,
  .login-page.page-enter .brand-name,
  .login-page.page-enter .brand-tagline {
    opacity: 1;
    transform: translateX(0);
  }

  .brand-mark {
    /* 品牌标识为横向构图（约 1.25:1），此处按新宽高比给足宽度，避免 contain 缩水 */
    width: 130px;
    height: 104px;
    object-fit: contain;
    filter: drop-shadow(0 0 28px rgba(255, 255, 255, 0.16)) drop-shadow(0 10px 32px rgba(0, 0, 0, 0.35));
  }

  .brand-rule {
    width: 40px;
    height: 3px;
    margin: 22px 0 20px;
    border-radius: var(--radius-pill);
    background: rgba(255, 255, 255, 0.4);
  }

  .brand-name {
    margin: 0;
    font-size: 28px;
    font-weight: 600;
    line-height: 36px;
    letter-spacing: 0;
    color: #fff;
    text-shadow: 0 2px 24px rgba(0, 0, 0, 0.35);
  }

  .brand-tagline {
    margin: 10px 0 0;
    font-size: 15px;
    font-weight: 400;
    letter-spacing: 2px;
    color: rgba(255, 255, 255, 0.9);
    line-height: 24px;
  }

  .brand-foot {
    position: absolute;
    bottom: 22px;
    left: 7vw;
    margin: 0;
    font-size: 13px;
    letter-spacing: 1.5px;
    color: rgba(255, 255, 255, 0.85);
    line-height: 20px;
  }

  /* 分屏时表单区固定宽度，面板垂直居中 */
  .form-pane {
    flex: 1;
    padding: 24px 20px;
    align-items: flex-start;
  }

  /* 分屏时品牌由左侧展示，面板内小型品牌头隐藏 */
  .panel-brand {
    display: none;
  }

  .auth-panel {
    width: 408px;
    border-radius: var(--ci-radius-panel);
  }

  .panel-head {
    text-align: left;
  }

  .panel-subtitle {
    margin-top: 5px;
    font-size: 13px;
    line-height: 20px;
  }
}

/* ============================================================
   快捷上传 Sheet：与登录卡同一套玻璃语言（系统弹层配方）
   ============================================================ */
.sheet-overlay {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 10000;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.4);
}

.sheet-card {
  position: relative;
  width: 100%;
  max-width: 420px;
  padding: 12px 26px 26px;
  box-sizing: border-box;
  background: var(--card-bg);
  border: 1px solid var(--glass-border);
  border-bottom: none;
  border-radius: var(--ci-radius-panel);
  box-shadow: 0 -18px 60px rgba(0, 0, 0, 0.28);
  color: var(--text-primary);
  transform-origin: bottom center;
  max-height: calc(100% - 24px);
  overflow-y: auto;
  border-color: var(--ci-divider);
}

@media (min-width: 600px) {
  .sheet-overlay {
    align-items: center;
    padding: 20px;
  }
  .sheet-card {
    border-bottom: 1px solid var(--glass-border);
    border-radius: var(--ci-radius-panel);
    transform-origin: center;
  }
}

.sheet-grabber {
  width: 36px;
  height: 5px;
  margin: 0 auto 12px;
  border-radius: var(--radius-pill);
  background: var(--separator-color);
}

.sheet-close {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 50%;
  background: var(--ci-sidebar-bg);
  color: var(--ci-secondary-text);
  font-size: 14px;
  transition: background-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              color var(--duration-fast, 0.15s) var(--ease-standard, ease);
}

.sheet-close:hover {
  background: rgba(120, 120, 128, 0.24);
  color: var(--text-primary);
}

.sheet-header {
  text-align: center;
  margin-bottom: 22px;
  padding: 20px 20px 0;
}

/* 图标底色走系统主色淡染（与系统「着色玻璃」CTA 思路一致） */
.sheet-icon-wrap {
  width: 60px;
  height: 60px;
  margin: 0 auto 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-lg);
  background: var(--primary-light);
  border: 1px solid rgba(var(--primary-rgb), 0.18);
}

.sheet-icon {
  font-size: 26px;
  color: var(--primary-color);
}

.sheet-title {
  margin: 0 0 6px 0;
  font-size: 22px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 28px;
}

.sheet-desc {
  margin: 0;
  font-size: 13px;
  color: var(--ci-secondary-text);
  line-height: 20px;
}

.sheet-form {
  display: flex;
  flex-direction: column;
}

.sheet-input-wrap {
  width: 100%;
}

.sheet-input {
  width: 100%;
  height: 56px;
  padding: 0 16px;
  box-sizing: border-box;
  border: 1px solid var(--auth-hairline);
  border-radius: var(--ci-radius-row);
  background: var(--bg-color);
  color: var(--text-primary);
  font-size: 24px;
  font-weight: 600;
  letter-spacing: 8px;
  /* 字距会向右多算一格，用 text-indent 抵消才能视觉居中 */
  text-indent: 8px;
  text-align: center;
  text-transform: uppercase;
  -webkit-appearance: none;
  transition: border-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              background-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              box-shadow var(--duration-fast, 0.15s) var(--ease-standard, ease);
  border-color: var(--ci-divider);
}

.sheet-input:focus { outline: none; }

.sheet-input::placeholder {
  color: var(--ci-secondary-text);
  font-size: 15px;
  font-weight: 400;
  letter-spacing: 1px;
  text-indent: 1px;
}

.sheet-input.input-error {
  border-color: rgba(var(--auth-danger-rgb), 0.55);
  background: rgba(var(--auth-danger-rgb), 0.14);
  box-shadow: 0 0 0 3.5px rgba(var(--auth-danger-rgb), 0.2);
}

/* ---------- Sheet 提交按钮：同主按钮配方 ---------- */
.sheet-submit {
  width: 100%;
  height: 52px;
  margin-top: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--ci-radius-control);
  background: var(--ci-action-fill);
  color: #fff;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.5px;
  box-shadow: 0 1px 3px rgba(var(--primary-rgb), 0.25);
  transition: background-color var(--duration-fast, 0.15s) var(--ease-standard, ease),
              transform var(--duration-fast, 0.15s) var(--ease-standard, ease),
              box-shadow var(--duration-fast, 0.15s) var(--ease-standard, ease);
}

.sheet-submit:hover {
  background: var(--primary-hover);
  box-shadow: 0 4px 12px rgba(var(--primary-rgb), 0.35);
}

.sheet-submit:active {
  transform: scale(0.97);
  opacity: 0.92;
}

.sheet-submit:disabled {
  opacity: 0.45;
  transform: none;
  box-shadow: none;
}

/* ---------- Sheet 过渡：从底部滑入 ---------- */
.sheet-fade-enter-active {
  transition: opacity var(--duration-normal, 0.22s) var(--ease-decelerate, ease);
}

.sheet-fade-leave-active {
  transition: opacity var(--duration-fast, 0.15s) var(--ease-accelerate, ease);
}

.sheet-fade-enter-active .sheet-card {
  transition: transform var(--duration-normal, 0.22s) var(--ease-spring, cubic-bezier(0.34, 1.56, 0.64, 1)),
              opacity var(--duration-normal, 0.22s) var(--ease-decelerate, ease);
}

.sheet-fade-leave-active .sheet-card {
  transition: transform var(--duration-fast, 0.15s) var(--ease-accelerate, ease),
              opacity var(--duration-fast, 0.15s) var(--ease-accelerate, ease);
}

.sheet-fade-enter,
.sheet-fade-leave-to {
  opacity: 0;
}

.sheet-fade-enter .sheet-card {
  opacity: 0;
  transform: translateY(100%);
}

.sheet-fade-leave-to .sheet-card {
  opacity: 0;
  transform: translateY(40%);
}

@media (min-width: 600px) {
  .sheet-fade-enter .sheet-card {
    transform: translateY(20px) scale(0.97);
  }
  .sheet-fade-leave-to .sheet-card {
    transform: translateY(-8px) scale(0.98);
  }
}

/* ============================================================
   矮屏横屏（1024×600 级别）：面板整体收紧
   ============================================================ */
@media (orientation: landscape) and (max-height: 700px) {
  .form-pane {
    padding: 24px 20px;
    align-items: flex-start;
  }
  .auth-panel {
    width: 396px;
    padding: 22px 30px 18px;
    border-radius: var(--ci-radius-panel);
  }
  .panel-brand {
    margin-bottom: 10px;
  }
  .panel-brand-mark {
    width: 52px;
    height: 42px;
  }
  .panel-head {
    margin-bottom: 14px;
  }
  .panel-title {
    font-size: 24px;
    line-height: 32px;
    letter-spacing: 0;
  }
  .input-wrap {
    height: 48px;
    min-height: 46px;
    border-radius: var(--ci-radius-row);
  }
  .btn-primary {
    height: 47px;
    margin-top: 14px;
    min-height: 44px;
    border-radius: var(--ci-radius-control);
    letter-spacing: 0;
    box-shadow: none;
  }
  .login-footer {
    margin-top: 12px;
    font-size: 13px;
    line-height: 24px;
  }
}

@media (orientation: landscape) and (max-height: 560px) {
  .auth-panel {
    padding: 16px 26px 14px;
    border-radius: var(--ci-radius-panel);
  }
  .panel-brand-mark {
    display: none;
  }
  .panel-brand {
    margin-bottom: 0;
  }
  .panel-head {
    margin-bottom: 10px;
  }
  .panel-subtitle {
    display: none;
    font-size: 13px;
    line-height: 20px;
  }
  .input-wrap {
    height: 44px;
    min-height: 46px;
    border-radius: var(--ci-radius-row);
  }
  .form-group + .form-group {
    margin-top: 10px;
  }
  .btn-primary {
    height: 44px;
    margin-top: 12px;
    min-height: 44px;
    border-radius: var(--ci-radius-control);
    letter-spacing: 0;
    box-shadow: none;
  }
  .login-footer {
    margin-top: 12px;
    font-size: 13px;
    line-height: 24px;
  }
}

/* ============================================================
   低性能设备：与 global.scss 的 [data-perf="low"] 同策略——
   实时模糊关闭，面板提到更实的深色表面以保可读性
   ============================================================ */
[data-perf="low"] .auth-panel {
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  background: var(--auth-panel-strong);
}

/* ============================================================
   触屏设备（无 hover）：按下态反馈代替会「粘住」的 hover 态
   ============================================================ */
@media (hover: none) {
  .btn-primary:hover,
  .sheet-submit:hover {
    background: var(--ci-action-fill);
    transform: none;
    box-shadow: 0 8px 24px rgba(var(--primary-rgb), 0.35);
  }
  .sheet-submit:hover {
    box-shadow: 0 1px 3px rgba(var(--primary-rgb), 0.25);
  }
  .footer-link:hover {
    color: var(--auth-text-2);
  }
  .password-toggle:hover {
    background: transparent;
    color: var(--auth-text-2);
  }
  .password-toggle:active {
    background: rgba(255, 255, 255, 0.12);
  }
  .sheet-close:hover {
    background: rgba(120, 120, 128, 0.14);
    color: var(--text-secondary);
  }
  .sheet-close:active {
    background: rgba(120, 120, 128, 0.24);
    color: var(--text-primary);
  }
}

/* ============================================================
   减弱动画：保留静态呈现，去掉运动
   ============================================================ */
@media (prefers-reduced-motion: reduce) {
  .auth-panel {
    transition: opacity var(--duration-fast, 0.15s) ease;
    transform: none !important;
    border-radius: var(--ci-radius-panel);
  }
  .brand-mark,
  .brand-rule,
  .brand-name,
  .brand-tagline {
    transition: opacity 0.2s linear;
    transform: none !important;
  }
  .auth-wallpaper,
  .auth-scrim {
    transition: opacity 0.2s linear;
  }
  .sheet-fade-enter-active .sheet-card,
  .sheet-fade-leave-active .sheet-card {
    transition-duration: var(--duration-fast, 0.15s);
    transform: none !important;
  }
  .btn-primary:active,
  .sheet-submit:active,
  .password-toggle:active,
  .sheet-close:active {
    transform: none !important;
  }
}
[data-theme="dark"] .panel-brand-mark { filter: brightness(0) invert(1); }
.login-page button:focus, .login-page a:focus { outline: 2px solid var(--ci-link-text); outline-offset: 2px; }
@media (max-width: 480px) { .auth-panel { padding: 24px 20px 16px; } .form-pane { padding: 16px; } }
[data-perf="low"] .auth-panel, [data-no-motion="true"] .auth-panel { transition: none; transform: none; }
@media (max-height: 400px) { .form-pane { padding-top: 12px; padding-bottom: 12px; } .auth-panel { margin-top: 0; } }
</style>
