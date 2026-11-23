<template>
  <!--
    AppShell —— 应用统一容器
    ============================================================
    职责（对应 docs/ecosystem-design.md §3.1、§2 原则 1）：
      1. 令牌注入：把 :root 上生效的 --ci-* 令牌复制到本容器根节点，
         使第三方应用「零代码」获得主题跟随（含深色模式）
      2. 导航栏：为应用提供统一的 iOS 导航栏（可配置隐藏）
      3. 生命周期：挂载/卸载/挂起/恢复，配合 ResourceAuditor 回收资源
      4. 异常边界：渲染异常降级为「错误页 + 返回桌面」，避免整页白屏

    用法（第三方应用无需关心，由 MarketRuntime 内部使用）：
      <AppShell :app-name="name" :title="title" :show-navbar="true">
        <div ref="host"></div>
      </AppShell>
  -->
  <div class="app-shell" :class="{ 'app-shell--board': isBoardSurface, 'app-shell--edge': useFloatingNavigation }" :data-app-name="appName" :data-shell-mode="shellMode">
    <!-- 统一导航栏（可隐藏）：复用全局 AppNavBar，消除「标题居中 vs 左对齐」双导航栏分叉 -->
    <AppNavBar
      v-if="showNavbar"
      class="app-shell-nav"
      :title="title"
      :show-back="true"
      :floating="useFloatingNavigation"
      :managed-back="true"
      @back="onNavBarBack"
    >
      <template #actions>
        <slot name="nav-right"></slot>
      </template>
      <template #center-extra>
        <slot name="nav-center"></slot>
      </template>
    </AppNavBar>

    <!-- 内容区 -->
    <div class="app-shell-body">
      <!-- 装载中：骨架屏（iPadOS 语义——展示「内容即将出现」的轮廓，而不是转圈等待）。
           延迟 90ms 才淡入：绝大多数应用在 100ms 内就绪，避免骨架闪一下反而更吵。 -->
      <div v-if="state === 'loading'" class="app-shell-skeleton" role="status" aria-busy="true" aria-label="正在打开应用">
        <div class="sk-group">
          <div class="sk-line" style="width: 34%"></div>
          <div class="sk-block sk-block--tall"></div>
        </div>
        <div class="sk-group">
          <div class="sk-line" style="width: 24%"></div>
          <div class="sk-block"></div>
          <div class="sk-block"></div>
          <div class="sk-block"></div>
        </div>
      </div>

      <!-- 错误态 -->
      <div v-else-if="state === 'error'" class="app-shell-state" role="alert">
        <i class="fa-solid fa-circle-exclamation app-shell-error-icon"></i>
        <h2>应用暂时无法打开</h2>
        <p>{{ errorMessage }}</p>
        <div class="app-shell-actions">
          <button type="button" @click="$emit('retry')">重试</button>
          <button type="button" class="app-shell-secondary" @click="goDesktop">返回桌面</button>
        </div>
      </div>

      <!-- 正常：应用宿主节点 -->
      <div
        v-show="state !== 'loading' && state !== 'error'"
        class="app-shell-host"
      >
        <slot></slot>
      </div>
    </div>
  </div>
</template>

<script>
import { getTokenInjector } from '@/core/token-injector';
import AppNavBar from '@/components/AppNavBar.vue';

export default {
  name: 'AppShell',
  components: {
    AppNavBar: AppNavBar
  },
  props: {
    // 应用名（用于数据属性与 storage 命名空间）
    appName: { type: String, required: true },
    // 导航栏标题
    title: { type: String, default: '' },
    // 是否显示系统导航栏（第三方可用 manifest.layout.navbar 控制）
    showNavbar: { type: Boolean, default: true },
    // 容器模式：'fullscreen' 全屏 | 'inset' 内嵌留边
    shellMode: { type: String, default: 'fullscreen' },
    // 当前状态：'loading' | 'active' | 'error'
    state: { type: String, default: 'active' },
    // 错误信息
    errorMessage: { type: String, default: '应用启动失败，请重试。' }
  },
  data: function() {
    return {
      _injector: null,
      _unsubscribeTheme: null
    };
  },
  computed: {
    useFloatingNavigation: function() {
      return this.showNavbar && ['pet', 'shiguang'].indexOf(this.appName) === -1;
    },
    isBoardSurface: function() {
      return this.showNavbar && ['chess', 'gomoku', 'weiqi'].indexOf(this.appName) !== -1;
    }
  },
  mounted: function() {
    this.initTokenInjection();
  },
  beforeDestroy: function() {
    this.destroyTokenInjection();
  },
  watch: {
    // 应用切换时重新注入（不同应用可能有不同的 layout 覆盖）
    appName: function() {
      this.destroyTokenInjection();
      this.initTokenInjection();
    }
  },
  methods: {
    // 初始化令牌注入：这是第三方「零代码主题跟随」的实现点
    initTokenInjection: function() {
      var self = this;
      var el = self.$el;
      if (!el) return;

      var injector = getTokenInjector();
      self._injector = injector;

      // 1. 立即注入一次（同步，避免闪烁：先注令牌再渲染内容）
      injector.inject(el);

      // 2. 订阅主题变化，主题切换时重新注入
      var themeEngine = self.$root && self.$root.$themeEngine;
      if (!themeEngine && typeof window !== 'undefined' && window.__getThemeEngine) {
        try { themeEngine = window.__getThemeEngine(); } catch (e) { themeEngine = null; }
      }
      if (themeEngine && typeof themeEngine.subscribe === 'function') {
        self._unsubscribeTheme = themeEngine.subscribe(function() {
          // 主题变化时，等下一帧再注入（此时 :root 已更新）
          self.$nextTick(function() {
            if (self._injector && self.$el && !self._isDestroyed) {
              self._injector.inject(self.$el);
            }
          });
        });
      }
    },

    destroyTokenInjection: function() {
      if (typeof this._unsubscribeTheme === 'function') {
        try { this._unsubscribeTheme(); } catch (e) {}
        this._unsubscribeTheme = null;
      }
      // 清理注入到本容器的内联令牌，避免残留影响后续应用
      if (this._injector && this.$el) {
        this._injector.clean(this.$el);
      }
    },

    goBack: function() {
      this.$emit('back');
      // 应用返回语义 = 回桌面（模态模型）：不依赖 history 栈——
      // go(-1) 在历史上一条是其他应用路由时会把用户"跳进别的应用"。
      // 应用内部的子导航返回由应用自身经 @back 拦截处理。
      this.$router.push({ name: 'Desktop' });
    },

    // AppNavBar 的返回回调：沿用 goBack 的完整行为（含 back 事件）
    onNavBarBack: function() {
      this.goBack();
    },

    goDesktop: function() {
      this.$router.push({ name: 'Desktop' });
    }
  }
};
</script>

<style scoped>
.app-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  /* 容器背景使用令牌，随主题变化 */
  background: var(--bg-color, #f2f2f7);
  color: var(--text-primary, #000);
  font-family: var(--font-family);
}

/* 导航栏必须压在悬浮层之上。
   市场悬浮层宿主给容器的是 z-index 9400（见 core/market-overlay-host 契约），
   桌宠这类悬浮 UI 游走到顶部时会整片盖住导航栏 —— 实测：桌宠停在左上角后
   elementFromPoint(返回按钮中心) 命中的是 .ci-pet-body，应用彻底退不出去。
   取值夹在悬浮层（容器 9400 / 子层 9500）与 SuperIsland(10000)/Modal(10001) 之间。 */
.app-shell > .app-shell-nav {
  position: relative;
  z-index: 9600;
}
.app-shell.app-shell--edge > .app-shell-nav { position: absolute; }

/* 内容区 */
.app-shell-body {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
}

.app-shell-host {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.app-shell-host > * {
  height: 100%;
  min-height: 0;
}

/* 状态页 */
/* ===== 加载骨架（iPadOS：内容轮廓，不是转圈） =====
   注意基线 Chrome 80：flex gap 不支持（Chrome 84+），间距一律用 margin。 */
.app-shell-skeleton {
  padding: 22px 20px;
  opacity: 0;
  animation: skAppear 160ms var(--ease-decelerate, ease-out) 90ms forwards;
}
.sk-group + .sk-group {
  margin-top: 22px;
}
.sk-group > * + * {
  margin-top: 10px;
}
.sk-line,
.sk-block {
  position: relative;
  overflow: hidden;
  background: var(--fill-quaternary, rgba(120, 120, 128, 0.12));
  border-radius: var(--radius-sm, 8px);
}
.sk-line {
  height: 12px;
}
.sk-block {
  height: 64px;
  border-radius: var(--radius-md, 12px);
}
.sk-block--tall {
  height: 132px;
}
/* 微光走伪元素 translateX（合成层），不用 background-position（会整块重绘） */
.sk-line::after,
.sk-block::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 34%;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.22), transparent);
  transform: translateX(-120%);
  animation: skShimmer 1.15s var(--ease-standard, ease) infinite;
}
@keyframes skAppear {
  to { opacity: 1; }
}
@keyframes skShimmer {
  to { transform: translateX(320%); }
}
@media (prefers-reduced-motion: reduce) {
  .app-shell-skeleton { animation: none; opacity: 1; }
  .sk-line::after,
  .sk-block::after { animation: none; }
}
[data-no-motion="true"] .app-shell-skeleton { animation: none; opacity: 1; }
[data-no-motion="true"] .sk-line::after,
[data-no-motion="true"] .sk-block::after { animation: none; }

.app-shell-state {
  display: flex;
  box-sizing: border-box;
  min-height: 100%;
  max-height: 100%;
  overflow-y: auto;
  padding: 24px 20px;
  align-items: center;
  justify-content: flex-start;
  flex-direction: column;
  color: var(--ci-secondary-text);
  text-align: center;
  -webkit-overflow-scrolling: touch;
}

.app-shell-state > * + * { margin-top: 12px; }
.app-shell-state > * { flex-shrink: 0; }

.app-shell-state h2 {
  color: var(--text-primary);
  font-size: 22px;
  line-height: 28px;
  margin: 12px 0 0;
}

.app-shell-state p {
  max-width: 32em;
  margin: 12px 0 0;
  font-size: 15px;
  line-height: 24px;
  overflow-wrap: break-word;
}

.app-shell-error-icon {
  margin-top: auto;
  color: var(--danger-color);
  font-size: 28px;
}

.app-shell-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  margin-top: 8px;
  margin-bottom: auto;
}

.app-shell-actions > button { margin: 4px; }

.app-shell-actions button {
  box-sizing: border-box;
  min-width: 44px;
  min-height: 44px;
  border: 0;
  border-radius: var(--ci-radius-control);
  padding: 10px 16px;
  color: #fff;
  background: var(--ci-action-fill);
  cursor: pointer;
  font-family: var(--font-family);
  font-size: 15px;
  line-height: 24px;
  font-weight: 600;
}

.app-shell-actions button:focus { outline: 2px solid var(--ci-link-text); outline-offset: 2px; }
.app-shell-actions button:active { opacity: .72; }

.app-shell-actions .app-shell-secondary {
  color: var(--text-primary);
  background: var(--ci-sidebar-selected);
}

.app-shell-spinner {
  width: 30px;
  height: 30px;
  border: 3px solid var(--separator-color, rgba(0, 0, 0, 0.1));
  border-top-color: var(--primary-color, #007aff);
  border-radius: 50%;
  animation: app-shell-spin 0.8s linear infinite;
}

@keyframes app-shell-spin {
  to { transform: rotate(360deg); }
}
</style>
