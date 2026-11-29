// Chrome 80 flex gap 探测（必须在任何样式生效前给 <html> 打标）
// CSS.supports('gap','1px') 会误报：grid gap 自 Chrome 68 就支持，属性探测恒为 true。
// 只有真实布局里第二个 flex 子项被 gap 推开，才算 flex gap 可用；
// 否则加 .no-flex-gap，启用 vite PostCSS 额外生成的 margin 兜底。
(function() {
  try {
    var box = document.createElement('div');
    box.style.cssText = 'display:flex;gap:10px;position:absolute;left:-9999px;top:0;visibility:hidden';
    var a = document.createElement('div');
    var b = document.createElement('div');
    a.style.cssText = 'width:1px;height:1px;flex:0 0 1px';
    b.style.cssText = 'width:1px;height:1px;flex:0 0 1px';
    box.appendChild(a);
    box.appendChild(b);
    (document.body || document.documentElement).appendChild(box);
    var supported = b.getBoundingClientRect().left - a.getBoundingClientRect().left >= 10;
    box.parentNode.removeChild(box);
    if (!supported) document.documentElement.classList.add('no-flex-gap');
  } catch (e) { /* 探测失败保持原行为，不阻断启动 */ }
})();

// Polyfills for Chrome 78+ compatibility (Mermaid v11 requires ES2022 APIs)
(function() {
  // Object.hasOwn (ES2022, Chrome 93+)
  if (!Object.hasOwn) {
    Object.hasOwn = function(obj, prop) {
      return Object.prototype.hasOwnProperty.call(obj, prop);
    };
  }
  // String.prototype.replaceAll (ES2021, Chrome 85+)
  if (!String.prototype.replaceAll) {
    String.prototype.replaceAll = function(search, replacement) {
      if (typeof search === 'string') {
        return String(this).split(search).join(replacement);
      }
      if (Object.prototype.toString.call(search) === '[object RegExp]') {
        if (!search.global) throw new TypeError('replaceAll must be called with a global RegExp');
        return String(this).replace(search, replacement);
      }
      return String(this).split(String(search)).join(replacement);
    };
  }
  // Promise.any + AggregateError (ES2021, Chrome 85+)
  if (!Promise.any) {
    var AggregateErrorImpl = typeof AggregateError !== 'undefined' ? AggregateError : (function(errors, message) {
      var e = Error.call(this, message);
      this.errors = errors;
      this.message = message || '';
      this.name = 'AggregateError';
      if (Error.captureStackTrace) Error.captureStackTrace(this, AggregateErrorImpl);
      return this;
    });
    if (typeof AggregateError === 'undefined') {
      AggregateErrorImpl.prototype = Object.create(Error.prototype);
      AggregateErrorImpl.prototype.constructor = AggregateErrorImpl;
      window.AggregateError = AggregateErrorImpl;
      self.AggregateError = AggregateErrorImpl;
    }
    Promise.any = function(promises) {
      return new Promise(function(resolve, reject) {
        var errors = [];
        var remaining = 0;
        var list = Array.from(promises || []);
        if (list.length === 0) {
          reject(new AggregateErrorImpl([], 'All promises were rejected'));
          return;
        }
        remaining = list.length;
        for (var i = 0; i < list.length; i++) {
          (function(idx) {
            Promise.resolve(list[idx]).then(function(val) {
              resolve(val);
            }, function(err) {
              errors[idx] = err;
              remaining--;
              if (remaining === 0) {
                reject(new AggregateErrorImpl(errors, 'All promises were rejected'));
              }
            });
          })(i);
        }
      });
    };
  }
  // Array.prototype.at (ES2022, Chrome 92+)
  if (!Array.prototype.at) {
    Array.prototype.at = function(index) {
      var len = this.length;
      var relativeIndex = index < 0 ? len + index : index;
      if (relativeIndex < 0 || relativeIndex >= len) return undefined;
      return this[relativeIndex];
    };
  }
  // String.prototype.at (ES2022, Chrome 92+)
  if (!String.prototype.at) {
    String.prototype.at = function(index) {
      var len = this.length;
      var relativeIndex = index < 0 ? len + index : index;
      if (relativeIndex < 0 || relativeIndex >= len) return undefined;
      return this.charAt(relativeIndex);
    };
  }
})();

import '@/utils/storage-compat'; // 必须最先求值：赶在其它模块（如 store/auth）导入期访问 localStorage 之前
import '@/utils/media-auth'; // 跨站 iframe 媒体 401 兜底：捕获 error 后补 ?token= 重试
import Vue from 'vue';
import '@/utils/media-coordinator'; // 全局音视频互斥：任何一处播放自动暂停其他
import App from './App.vue';
import router from './router';
import store from './store';
import ModalDialog from './components/ModalDialog.vue';
import LoadingSkeleton from './components/LoadingSkeleton.vue';
import ErrorBoundary from './components/ErrorBoundary.vue';
import EmptyState from './components/EmptyState.vue';
import AppShell from './components/AppShell.vue';
import { globalErrorHandler } from '@shared/errors';
import { getServiceRegistry } from '@/core/service-registry';
import { getEventBus } from '@/core/event-bus';
import { getThemeEngine, loadThemeExtensions } from '@/core/theme-engine';
import { installSystemSymbols } from '@/utils/system-symbols';
import { opticalGlassDirective } from '@/utils/optical-glass';
import { floatingControlsDirective } from '@/utils/floating-controls';
import { installFocusModality } from '@/utils/focus-modality';
import profileSkin from '@/core/profile-skin';
import { installSearchSources } from '@/core/search-sources';
import { getHotkeyManager } from '@/core/hotkey-manager';
import { getSearchRegistry } from '@/core/search-registry';
import { getIntegrationManager } from '@/integrations';
import { getRuntimeKernel } from '@/core/runtime-kernel';
import { getPerfPolicy } from '@/core/perf-policy';
import { createContext, setHostVersion, getHostVersion } from '@/core/market-sdk';
import { report as reportMarketError } from '@/core/market-error-report';
import api from '@/utils/api';
import wsManager from '@/utils/websocket';
import realtime from '@/utils/realtime';
import { marketRegistry, define } from '@/core/market-registry';
import { registerOverlayDefinition, syncOverlays } from '@/core/market-overlay-host';
import { syncMarketWidgets } from '@/core/widget-aggregator';
import { syncMarketThemes } from '@/core/theme-market';
import { ROUTE_APP_MAP } from '@/core/router-aggregator';
import { scheduleDesktopWarmup, warmDesktopFirstScreenIcons, warmWallpaper } from '@/utils/desktop-preload';
import '@fortawesome/fontawesome-free/css/all.min.css';
import './styles/global.scss';
// iOS 27 组件库 vendored CSS(唯一样式来源,顺序即级联;见 styles/ios27-lib/)
import './styles/ios27-lib/tokens.css';
import './styles/ios27-lib/typography.css';
import './styles/ios27-lib/materials.css';
import './styles/ios27-lib/ios27.css';
import './styles/ios27-lib/animations.css';
import './styles/ios27-lib/components/Button.css';
import './styles/ios27-lib/components/ListRow.css';
import './styles/ios27-lib/components/ListSection.css';
import './styles/ios27-lib/components/SearchBar.css';
import './styles/ios27-lib/components/SegmentedControl.css';
import './styles/ios27-lib/components/Toolbar.css';
import './styles/ios27-lib/components/TabBar.css';
import './styles/ios27-lib/components/Alert.css';
import './styles/ios27-lib/components/Sheet.css';
import './styles/ios27-lib/components/Slider.css';
import './styles/ios27-lib/components/TextField.css';
import './styles/ios27-lib/components/Toggle.css';
import './styles/ios27-lib/components/ContextMenu.css';
import './styles/ios27-lib/components/Page.css';
// 集成层必须在库 CSS 之后(级联:滑块/降级/几何覆盖)
import './styles/ios27-integration.scss';
import './styles/_tablet-ui.scss';
import './styles/_system-ui.scss';
import './styles/_market-apps-ui.scss';
// 全站取消焦点框：必须最后导入，压制此前所有焦点环/输入光晕（见 _no-focus-ring.scss）
import './styles/_no-focus-ring.scss';

// 系统控件统一为同一套自绘线性符号；保留应用图片、品牌和内容素材。
installSystemSymbols();
installFocusModality(document);
Vue.directive('optical-glass', opticalGlassDirective);
Vue.directive('floating-controls', floatingControlsDirective);
Vue.config.productionTip = false;
Vue.config.errorHandler = function(err, vm, info) {
  console.error('[Vue Error]', info, err);
  // 归因：只有堆栈指向 /market-static/<当前应用>/ 时才记到第三方头上
  reportMarketError(err, { source: 'vue', info: info });
  globalErrorHandler.handle(err);
};

window.onerror = function(msg, url, line, col, error) {
  // 浏览器在 ResizeObserver 回调里改尺寸后会抛这条良性通知，谁都没做错事。
  // 它不该进 crash.log、不该通知订阅者、也不该在控制台伪装成真错误。
  var text = String(msg || '');
  if (text.indexOf('ResizeObserver loop') !== -1) return true;
  console.error('[Global Error]', msg, url, line, col, error);
  reportMarketError(error || msg, { source: 'window', url: url });
  globalErrorHandler.handle(error || msg);
};

window.addEventListener('unhandledrejection', function(event) {
  console.error('[Unhandled Rejection]', event.reason);
  reportMarketError(event.reason, { source: 'promise' });
  globalErrorHandler.handle(event.reason);
});

Vue.component('ModalDialog', ModalDialog);
Vue.component('LoadingSkeleton', LoadingSkeleton);
Vue.component('ErrorBoundary', ErrorBoundary);
Vue.component('AppShell', AppShell);
Vue.component('EmptyState', EmptyState);

var ModalPlugin = {
  install: function(VueConstructor) {
    VueConstructor.prototype.$modal = {
      _instance: null,
      _setInstance: function(instance) {
        this._instance = instance;
      },
      alert: function(options) {
        if (this._instance) return this._instance.alert(options);
        return Promise.resolve(true);
      },
      confirm: function(options) {
        if (this._instance) return this._instance.confirm(options);
        return Promise.resolve(false);
      },
      prompt: function(options) {
        if (this._instance) return this._instance.prompt(options);
        return Promise.resolve(null);
      }
    };
  }
};

Vue.use(ModalPlugin);

router.onError(function(error) {
  console.error('[Router] Navigation error:', error.message);
});

var originalPush = router.push;
router.push = function(location) {
  return originalPush.call(this, location).catch(function(err) {
    if (err && err.name !== 'NavigationDuplicated' && err.name !== 'NavigationAborted') {
      console.error('[Router] Push error:', err);
    }
    return Promise.reject(err);
  });
};

var originalReplace = router.replace;
router.replace = function(location) {
  return originalReplace.call(this, location).catch(function(err) {
    if (err && err.name !== 'NavigationDuplicated' && err.name !== 'NavigationAborted') {
      console.error('[Router] Replace error:', err);
    }
    return Promise.reject(err);
  });
};

// ============================================================
// 启动流程：分阶段编排（RuntimeKernel.boot）
// ============================================================
// 每个阶段可注册多个 handler。任一 handler 抛错只记录 + 派发事件，不阻断后续阶段，
// 从而把「一处失败导致整页白屏」降级为「该环节缺失但应用仍可用」。
// 阶段顺序见 client/src/core/runtime-kernel.js 的 BOOT_STAGES。
// ============================================================

var kernel = getRuntimeKernel();
var boot = kernel.boot;

// 收集第三方应用清理函数（供 MarketRegistry 卸载时调用）。
// 同一应用可能同时存在多个 context（页面 + 全局悬浮层 + 桌面小组件），
// 全部登记于此、应用整体卸载时统一释放；单个场景销毁时应通过
// context.__internal.dispose() 只释放自己的那一份。
var _contextDisposers = {};

// 内核诊断错误：打印一条汇总，便于排查
boot.onStageError(function(rec) {
  try {
    console.error('[Boot] 阶段 "' + rec.stage + '" 的 "' + rec.name + '" 失败（已降级继续）:', rec.error && rec.error.message);
  } catch (e) {}
});

// ---------- 阶段：services ----------
boot.onStage('services', 'serviceRegistry', function() {
  var serviceRegistry = getServiceRegistry();
  serviceRegistry.register('eventBus', function() { return getEventBus(); });
  serviceRegistry.register('store', function() { return store; });
  serviceRegistry.register('themeEngine', function() { return getThemeEngine(); });
  serviceRegistry.register('hotkey', function() { return getHotkeyManager(); });
  serviceRegistry.register('integration', function() { return getIntegrationManager(); });
  // 真正启动 postMessage 桥：此前只注册了服务，start() 从未调用，
  // 外部父页面按契约发 handshake:request 会永远超时（5s）。
  // 启动失败不影响主流程（白名单接口不可用时仅集成能力不可用）。
  getIntegrationManager().start().catch(function() {});
  serviceRegistry.register('search', function() { return getSearchRegistry(); });
  serviceRegistry.register('perfPolicy', function() { return getPerfPolicy(); });
  // 暴露到 Vue 原型，供组件通过 this.$services.resolve('xxx') 访问
  Vue.prototype.$services = serviceRegistry;
  // 统一 toast 门面：管理端等历史代码用 this.$toast.success/error/warn(...)，
  // 此前没有注册，调用被 `self.$toast && ...` 静默吞掉，表现为「点了没反应」。
  // 全部收敛到 store 的 toast 模块，与普通提示一致（可见、可关闭、4s 生命周期）。
  Vue.prototype.$toast = {
    success: function(message) {
      store.commit('toast/SHOW_TOAST', { message: String(message), type: 'success' });
    },
    error: function(message) {
      store.commit('toast/SHOW_TOAST', { message: String(message), type: 'error' });
    },
    warn: function(message) {
      store.commit('toast/SHOW_TOAST', { message: String(message), type: 'warning' });
    },
    info: function(message) {
      store.commit('toast/SHOW_TOAST', { message: String(message), type: 'info' });
    }
  };
  // 让 AppShell / 第三方可通过全局访问主题引擎（订阅主题变化）
  window.__getThemeEngine = function() { return getThemeEngine(); };

  // 个人主页装扮：恢复上次选择（令牌层见 core/profile-skin.js）。
  // 放在 services 阶段是因为此时主题已定、视图未挂载 —— 不会出现"先默认色再闪成装扮色"。
  try {
    profileSkin.restore();
    window.__profileSkin = profileSkin;
  } catch (e) {
    console.error('[main] 个人主页装扮恢复失败:', e);
  }

  // 性能策略：设备能力探测 + 毛玻璃降级（§5.5.3）
  // 在 services 阶段初始化，早于任何视图挂载，避免首屏先渲染再降级导致的闪变
  try {
    getPerfPolicy().init({ eventBus: getEventBus() });
    window.__getPerfPolicy = function() { return getPerfPolicy(); };
  } catch (e) {
    console.error('[main] PerfPolicy 初始化失败:', e);
  }

  // 注册四类模块到统一注册表（定位见 docs/ecosystem-design.md §1.5）
  kernel.modules.register('component', 'AppShell', { label: '应用统一容器', version: '1' });
});

// ---------- 阶段：sdk ----------
boot.onStage('sdk', 'sdkExpose', function() {
  // 设置 window.__router 供 SearchRegistry 的应用搜索使用
  window.__router = router;

  // 装配全局搜索的可搜内容（命令 + 社区帖子 + 班级资料）。
  // 必须放在 __router 赋值之后 —— 命令的 action 依赖它跳转。
  // 装配失败不影响启动：搜索是辅助功能，降级成「只能搜应用」也是可用的。
  try {
    installSearchSources();
  } catch (e) {
    console.error('[main] 搜索源装配失败:', e);
  }

  // 打开另一个应用（context.system.openApp）：先查市场应用，再查官方应用路由表。
  // 参数走 query（对目标应用可见、可分享、刷新不丢），复杂对象 JSON 序列化。
  function openAppByName(name, params) {
    if (!name) return Promise.reject(new Error('缺少应用名'));
    var route = '';
    try {
      var installed = marketRegistry.getInstalled(name);
      if (installed && installed.route) route = installed.route;
    } catch (e) {}
    if (!route) {
      var routes = Object.keys(ROUTE_APP_MAP);
      for (var i = 0; i < routes.length; i++) {
        if (ROUTE_APP_MAP[routes[i]] === name) { route = routes[i]; break; }
      }
    }
    if (!route) return Promise.reject(new Error('应用不存在或未启用: ' + name));

    var query = {};
    if (params && typeof params === 'object') {
      Object.keys(params).forEach(function(key) {
        var value = params[key];
        if (value === null || value === undefined) return;
        query[key] = (typeof value === 'object') ? JSON.stringify(value) : String(value);
      });
    }
    return router.push({ path: route, query: query }).then(function() {
      return true;
    }).catch(function(err) {
      // 已经在目标页（同路由同参数）不算失败
      return !!(err && err.name === 'NavigationDuplicated');
    });
  }

  var marketSdk = {
    version: '1',
    apps: {},

    define: function(definition) {
      var result = define(definition);
      marketSdk.apps[result.name] = result;
      // 注册到统一模块表（类型：app）
      try {
        kernel.modules.register('app', result.name, {
          label: (definition && (definition.label || definition.name)) || result.name,
          source: 'market',
          manifest: (definition && definition.manifest) || null
        });
      } catch (e) {}
      return result;
    },

    // 注册全局悬浮层定义：manifest 声明 frontend.overlay 的应用，其 overlay 脚本
    // 加载后调用（契约见 client/src/core/market-overlay-host.js）。挂载/摘除由宿主
    // 随市场清单同步，应用不自行管理生命周期。
    defineOverlay: function(definition) {
      return registerOverlayDefinition(definition);
    },

    // 构造第三方应用上下文（五大命名空间，见 client/src/core/market-sdk.js）
    createContext: function(appName, appManifest) {
      var themeEngine = getThemeEngine();
      var context = createContext(appName, {
        api: api,
        websocket: wsManager,
        realtime: realtime,
        router: router,
        store: store,
        themeEngine: themeEngine,
        eventBus: getEventBus(),
        modal: Vue.prototype.$modal,
        manifest: appManifest || null,
        appVersion: (appManifest && appManifest.version) || '0.0.0',
        // 跨应用打开（context.system.openApp）
        openApp: openAppByName,
        // 全局搜索注册表（context.system.registerSearchProvider）
        searchRegistry: getSearchRegistry(),
        // 可接收分享的应用清单（context.system.share 据此弹出宿主的分享面板）
        getShareTargets: function() {
          try {
            var apps = marketRegistry.getInstalledApps() || [];
            var list = [];
            for (var i = 0; i < apps.length; i++) {
              var a = apps[i];
              if (!a || a.enabled === false || !a.shareTarget) continue;
              list.push({
                name: a.name,
                label: a.label || a.name,
                icon: a.icon || '',
                color: a.color || '',
                title: (a.shareTarget && a.shareTarget.title) || ''
              });
            }
            return list;
          } catch (e) {
            return [];
          }
        },
        // 让 SDK 能拿到该应用的资源审计器（记录 storage 前缀）
        getAuditor: function(name) {
          return kernel.getAuditor(name);
        }
      });

      // 注销登记：应用卸载时统一释放（幂等，多 context 聚合）
      if (!Array.isArray(_contextDisposers[appName])) _contextDisposers[appName] = [];
      _contextDisposers[appName].push(function() {
        if (context && context.__internal && typeof context.__internal.dispose === 'function') {
          return context.__internal.dispose();
        }
        return 0;
      });

      // 同步注册到生命周期机（若尚未创建）
      if (!kernel.getMachine(appName)) {
        kernel.attachLifecycle(appName, {});
      }

      // 开发者调试出口：控制台执行
      //   localStorage.setItem('ci:devtools', '1')  // 打开
      //   localStorage.removeItem('ci:devtools')    // 关闭
      // 之后可在控制台直接摸当前应用的 context（调 store / compat / ui 验证行为）。
      // 默认关闭：不给普通用户多一个全局句柄。
      try {
        if (localStorage.getItem('ci:devtools') === '1') {
          window.__ciContexts = window.__ciContexts || {};
          window.__ciContexts[appName] = context;
          window.__ciLastContext = context;
          // 搜索注册表也一起暴露，便于验证 provider / 市场应用是否真的被收录
          window.__ciSearch = getSearchRegistry();
        }
      } catch (e) {}

      return context;
    },

    // 供运行时调用：释放指定应用的上下文（契约：先执行 onDestroy，再回收资源）。
    // 释放该应用名下登记的全部 context（页面/悬浮层/小组件）。
    disposeContext: function(appName) {
      var fns = _contextDisposers[appName];
      if (!Array.isArray(fns) || !fns.length) return 0;
      delete _contextDisposers[appName];
      var total = 0;
      fns.forEach(function(fn) {
        try { total += fn() || 0; } catch (e) {}
      });
      return total;
    },

    // 内核诊断（开发调试用；第三方不应依赖）
    diagnostics: function() {
      try { return kernel.diagnostics(); } catch (e) { return null; }
    },

    // 模块注册表摘要：应用/插件/主题/组件的数量
    moduleSummary: function() {
      try { return kernel.modules.summary(); } catch (e) { return {}; }
    },

    // 宿主版本（minHostVersion 挂载闸 / context.host 的数据源；启动期从 /system/version 登记）
    getHostVersion: function() { return getHostVersion(); }
  };

  window.ClassIntraMarket = marketSdk;
  window.ClassIntra = window.ClassIntraMarket; // 别名（文档中的 window.ClassIntra 写法）

  // 宿主版本登记（fire-and-forget）：context.host / market-registry 挂载闸依赖它。
  // update-checker 也会拉同一接口做升级检查——这里独立取一次，保证不依赖升级检查的触发时机。
  api.get('/system/version', { timeout: 8000 }).then(function(response) {
    var info = response && response.data && response.data.data;
    if (info && info.version) setHostVersion(info.version);
  }).catch(function() { /* 拉不到时 host.version 为空串，atLeast 按「未知」处理 */ });
});

// ---------- 阶段：sdk（扩展主题注册） ----------
// theme-extensions/*/ 此前从未被调用接线（死代码）；此处把扩展主题注册进引擎，
// 使 listThemes() 的选择 UI 能发现它们。失败不阻断启动（可选功能）。
boot.onStage('sdk', 'themeExtensions', function() {
  return loadThemeExtensions().catch(function(err) {
    console.warn('[Boot] 扩展主题加载失败（降级）:', err && err.message);
    return null;
  });
});

// ---------- 阶段：sdk（资源治理器） ----------
// 周期巡检市场应用的未回收计时器/监听器，超阈自动挂起（web 平台的
// "资源上限 + OOM 应对"类比）。阈值放宽，只拦截明确泄漏。
boot.onStage('sdk', 'resourceGovernor', function() {
  try {
    kernel.governor.start();
  } catch (e) {
    console.warn('[Boot] 资源治理器启动失败（降级）:', e && e.message);
  }
});

// ---------- 阶段：realtime ----------
boot.onStage('realtime', 'connect', function() {
  // 全局实时事件通道：第三方应用可直接订阅，不依赖 Chat 应用。
  if (localStorage.getItem('token')) {
    try { realtime.connect(); } catch (e) {
      // 实时通道失败不阻断启动：应用仍可挂载，只是收不到推送
      console.warn('[Boot] realtime 连接失败（降级为无实时）:', e && e.message);
    }
  }
});

// ---------- 阶段：market ----------
boot.onStage('market', 'refreshApps', function() {
  var initialPath = window.location.pathname + window.location.search + window.location.hash;
  // 未登录时 /market/installed 必 401，启动期直接跳过（返回空数组），
  // 登录成功后由 App.vue token watcher 补拉，避免 401 噪音与空市场。
  if (!localStorage.getItem('token')) {
    return Promise.resolve([]);
  }
  return marketRegistry.refresh().then(function(apps) {
    router.registerMarketApps(apps);
    // 全局悬浮层 + 市场小组件 + 市场主题随清单同步（不阻断启动：失败只影响各自能力）
    // 注：曾尝试把悬浮层延后到首帧后，实测只快 158ms 却让桌宠晚出现 1.5s（观感变差），已回滚。
    syncOverlays(apps);
    syncMarketWidgets(apps);
    syncMarketThemes().catch(function() {});
    // 市场应用图标也进缓存：市场清单落地后空闲预热，进桌面不出现字标占位
    scheduleDesktopWarmup(apps, 1200);
    if (initialPath !== '/' && router.currentRoute && router.currentRoute.path !== initialPath) {
      return router.replace(initialPath).catch(function() {});
    }
    return null;
  }).catch(function(err) {
    // 市场清单拉取失败不阻断启动：已安装应用的路由可能在本地缓存中
    console.warn('[Boot] 市场应用刷新失败（降级）:', err && err.message);
  });
});

// ---------- 阶段：mount ----------
boot.onStage('mount', 'mountApp', function() {
  new Vue({
    router: router,
    store: store,
    render: function(h) { return h(App); }
  }).$mount('#app');
});

// ---------- 桌面资源预热（不阻塞启动）----------
// 壁纸在启动屏阶段就开始并行拉取：<img>/背景图请求优先级低于脚本，不会抢 boot 带宽；
// 首屏图标按本地布局立即预热（只拉真正用到的），其余图标放到空闲时段（最多 1.5s 后）再补。
warmWallpaper();
warmDesktopFirstScreenIcons();
scheduleDesktopWarmup(null, 1500);

// ---------- 执行编排 ----------
boot.run().then(function(result) {
  // 启动可观测性：单行耗时摘要 + 完整报告挂 window（诊断用，非 API 承诺）
  try {
    window.__ciBootReport = {
      errors: result.errors.map(function(e) {
        return { stage: e.stage, name: e.name, message: e.error && e.error.message };
      }),
      duration: result.duration
    };
    var parts = Object.keys(result.duration).map(function(k) {
      return k + ' ' + result.duration[k] + 'ms';
    });
    console.log('[Boot] 启动完成（' + parts.join(' · ') + '）');
  } catch (e) {}
  // 一站式诊断聚合（开发者排障控制台入口，非 API 承诺）：
  // 启动报告 + 内核状态 + 市场模块 + 事件总线订阅归属 + 性能档位
  try {
    window.__ciDiagnostics = function() {
      var out = {
        boot: window.__ciBootReport || null,
        kernel: null,
        market: [],
        eventBus: null,
        perf: null
      };
      try { out.kernel = kernel.diagnostics(); } catch (e) {}
      try {
        out.market = marketRegistry.getInstalledApps().map(function(a) {
          return { name: a.name, version: a.version, overlay: !!a.overlayEntry };
        });
      } catch (e) {}
      try {
        var bus = getEventBus();
        if (typeof bus.ownerStats === 'function') out.eventBus = bus.ownerStats();
      } catch (e) {}
      try { out.perf = getPerfPolicy().getLevel(); } catch (e) {}
      return out;
    };
  } catch (e) {}
  if (result.errors.length > 0) {
    try {
      console.warn('[Boot] 启动完成，但有 ' + result.errors.length + ' 个降级项:',
        result.errors.map(function(e) { return e.stage + '/' + e.name; }).join(', '));
    } catch (e) {}
  }
  // 就绪回调（保持既有约定）
  if (typeof window.__onVueReady === 'function') {
    window.__onVueReady();
  }
}).catch(function(err) {
  // 编排器自身不应抛错；此处为兜底
  console.error('[Boot] 编排器异常:', err);
  try {
    new Vue({
      router: router,
      store: store,
      render: function(h) { return h(App); }
    }).$mount('#app');
    if (typeof window.__onVueReady === 'function') window.__onVueReady();
  } catch (e) {
    console.error('[Boot] 兜底挂载失败:', e);
  }
});
