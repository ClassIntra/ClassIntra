import Vue from 'vue';
import VueRouter from 'vue-router';
import api from '@/utils/api';
import { appRoutes, ROUTE_APP_MAP } from '@/core/router-aggregator';
import { loadManifests } from '@/core/manifest-loader';
import { setEdition } from '@/core/edition';
import { marketRegistry } from '@/core/market-registry';
import MarketRuntime from '@/components/MarketRuntime.vue';

Vue.use(VueRouter);

// ROUTE_APP_MAP 现由 @/core/router-aggregator 从 apps/*/manifest.json 聚合产生
// browser 路由不通过 manifest 注册（写死在下方路由表）
// 注：超能岛浏览器不通过应用管控，改为 per-user browser_enabled 控制
ROUTE_APP_MAP['/browser'] = 'browser';
// 应用管控数据缓存（null=未加载，对象=已加载的完整 /system/app-control 响应 data）
// 缓存完整对象而非仅 enabled_apps：路由守卫要 enabled_apps、App 要 lock_screen、
// Desktop 要 enabled_apps —— 三者共用同一次请求，避免冷启动对同一接口重复往返。
var appControlCache = null;
var appControlLoading = null;

// 公告活动页（快页）判定：站内 /resources/quickpages/ 下的页面。
// 这类页面是公告正文的一部分，不是「上网入口」——超能岛浏览器的 browser_enabled
// 管的是能不能自由浏览外网，不该连带把公告里的活动一起挡掉（关闭该开关的同学
// 点活动页会被弹回桌面，活动等于完全用不了）。
// 只认站内路径：外部站点即使 URL 里带 resources/quickpages 也放不进来，
// 避免有人拿 /browser?url=外部站点 伪装成活动页绕过开关。
function isQuickpageUrl(rawUrl) {
  var raw = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!raw) return false;
  try {
    var resolved = new URL(raw, window.location.origin + '/');
    if (resolved.origin !== window.location.origin) return false;
    return /^\/resources\/quickpages\//i.test(resolved.pathname);
  } catch (e) {
    return false;
  }
}

// 后端不可达时的降级：fail-closed，只放行「不可停用」的基础应用。
//
// 原实现放行全部本地 manifest 应用（fail-open），存在一个真实绕过：
// 只要 /system/app-control 请求失败（弱网/后端抖动），社区等被管理员停用的
// 应用会被误判为启用，从主页帖子深链 /community?post=id 就能进社区。
// 现在改为：拿不到真相时，只信任 canDisable===false 的常开应用
// （profile/settings/admin/market/integration 等），受管控应用一律按「未启用」处理。
// browser 走 per-user browser_enabled 单独控制，与 app_control 无关，照常保留。
function deriveFallbackApps() {
  var fallback = loadManifests()
    .filter(function(m) { return m && m.canDisable === false; })
    .map(function(m) { return m.name; })
    .filter(function(n) { return !!n; });
  if (fallback.indexOf('browser') === -1) {
    fallback.push('browser');
  }
  return fallback;
}

// 获取应用管控数据（带缓存 + 并发去重）
// opts.force = true 时先清缓存强制重取（回到前台兜底刷新等场景）
function getAppControl(opts) {
  var force = !!(opts && opts.force);
  if (force) {
    appControlCache = null;
    appControlLoading = null;
  }
  if (appControlCache !== null) {
    // 降级名单带短 TTL（10s）：过期后重新向后端取真相，
    // 让「后端恢复」自动收敛，而不是等市场事件才刷新。
    if (!appControlCache._degraded || (Date.now() - (appControlCache._at || 0) < 10000)) {
      return Promise.resolve(appControlCache);
    }
    appControlCache = null;
  }
  if (appControlLoading) {
    return appControlLoading;
  }
  appControlLoading = api.get('/system/app-control').then(function(response) {
    var data = (response.data && response.data.data) || {};
    if (!Array.isArray(data.enabled_apps)) {
      data.enabled_apps = [];
    }
    // 版本轨道随管控数据同一下发（单次请求三用途：enabled_apps / lock_screen / edition）
    setEdition(data.edition);
    appControlCache = data;
    appControlLoading = null;
    // 返回本地引用，避免下游 .then 执行期间缓存被清空（如 Desktop 拉完即失效）
    return data;
  }).catch(function() {
    var data = { enabled_apps: deriveFallbackApps(), _degraded: true, _at: Date.now() };
    // 降级路径按 standard 处理（spec §4：宁多勿少，edu 闸门宁可少放开）
    setEdition();
    // fail-closed 名单只做短缓存：标记 _degraded，下次 getAppControl 时
    // 若已过期就重新请求后端，避免一次弱网把「只放行常开应用」固化太久。
    appControlCache = data;
    appControlLoading = null;
    return data;
  });
  return appControlLoading;
}

// 获取启用应用列表（兼容旧调用方：路由守卫等）
function getEnabledApps() {
  return getAppControl().then(function(data) {
    return data.enabled_apps || [];
  });
}

// 清除应用管控缓存（管理员修改后可调用以刷新）
function clearAppControlCache() {
  appControlCache = null;
  appControlLoading = null;
}

var routes = [
  {
    path: '/login',
    name: 'Login',
    component: function() { return import('@/views/Login.vue'); }
  },
  {
    path: '/register',
    name: 'Register',
    component: function() { return import('@/views/Register.vue'); }
  },
  {
    path: '/banned',
    name: 'Banned',
    component: function() { return import('@/views/Banned.vue'); }
  },
  {
    path: '/',
    name: 'Desktop',
    component: function() { return import('@/views/Desktop.vue'); },
    meta: { requiresAuth: true }
  },
  {
    path: '/announcements',
    name: 'Announcements',
    component: function() { return import('@/views/Announcements.vue'); },
    meta: { requiresAuth: true }
  },
  {
    path: '/browser',
    name: 'Browser',
    component: function() { return import('@/views/Browser.vue'); },
    meta: { requiresAuth: true }
  },
  // 运行时检查器：内核/市场应用/事件总线的实时只读诊断（管理员）。
  // 生产也可用（平板真机排障），数据全部来自内核现成接口
  {
    path: '/dev/runtime',
    name: 'DevRuntime',
    component: function() { return import('@/views/DevRuntime.vue'); },
    meta: { requiresAuth: true, requiresAdmin: true }
  }
].concat(import.meta.env.DEV ? [
  // 性能诊断页：仅开发模式注册，不进入生产构建
  // 生产环境需临时排查时，用「加 ?perf=1 参数」或改为完整构建后访问 /dev/perf
  {
    path: '/dev/perf',
    name: 'DevPerf',
    component: function() { return import('@/views/DevPerf.vue'); },
    meta: { requiresAuth: false }
  }
] : []).concat(appRoutes).concat([
  {
    path: '*',
    // 未匹配的路径常见于「未登录时打开市场应用深链」：市场路由要登录同步后才注册，
    // 此时 /gomoku?room=A12 会落到这里。直接交给登录页并保留原目标，
    // 登录后回跳才是完整地址（若先绕到桌面，目标会被覆盖成 /?room=A12）。
    redirect: function(to) {
      var token = null;
      try { token = localStorage.getItem('token'); } catch (e) {}
      if (!token) {
        try {
          var back = to.fullPath;
          if (back && back.charAt(0) === '/' && back.indexOf('//') !== 0) {
            localStorage.setItem('ci:redirect-after-login', back);
          }
        } catch (e) {}
        return { name: 'Login' };
      }
      return '/';
    }
  }
]);

var router = new VueRouter({
  mode: 'history',
  routes: routes
});

router.beforeEach(function(to, from, next) {
  var token = localStorage.getItem('token');
  var user = (function() { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch(e) { localStorage.removeItem('user'); return null; } })();

  if (user && user.status === 'disabled' && to.name !== 'Banned') {
    next({ name: 'Banned' });
    return;
  }

  if (to.name === 'Banned') {
    next();
    return;
  }

  if (to.meta.requiresAuth && !token) {
    // 保存回跳目标：外部链接直达应用（如 /gomoku?room=A12）时若未登录会先到登录页，
    // 登录成功后必须回到原目标，否则「点链接进房间」这个场景会退化成「登录后到桌面」。
    // 只接受站内相对路径（不以 // 开头），避免被构造成开放重定向。
    try {
      var back = to.fullPath;
      if (back && back.charAt(0) === '/' && back.indexOf('//') !== 0) {
        localStorage.setItem('ci:redirect-after-login', back);
      }
    } catch (e) {}
    next({ name: 'Login' });
    return;
  }

  if (unloadedMarketRoutes[to.path]) {
    next({ name: 'Desktop' });
    return;
  }

  // 应用管控：检查目标路由对应的应用是否启用
  // 只对登录用户生效（游客访问 requiresAuth:false 的应用，如音乐）；应用管控不再依赖 requiresAuth 标记
  var appName = ROUTE_APP_MAP[to.path];
  if (appName && token) {
    // 开发预览应用：不落 app_control（内存态、随挂载存在），清单在即放行。
    // 挂载/注销由 devkit preview 管理，走这里的应用管控会把预览一律弹回桌面。
    var routeApp = marketRegistry.getInstalled(appName);
    if (routeApp && routeApp._preview) {
      proceedWithAdminCheck(to, next);
      return;
    }
    // 管理员/班干不受应用管控限制（确保能管理）
    var isAdminUser = user && (user.is_admin === 1 || user.is_admin === true || user.is_class_admin === true || user.role === 'officer');
    if (isAdminUser && !to.meta.market) {
      proceedWithAdminCheck(to, next);
      return;
    }
    // 超能岛浏览器：不通过应用管控，改为检查 per-user 的 browser_enabled 字段
    // browser_enabled 在 Admin → 用户列表 → 编辑用户 → 超能岛浏览器 中配置
    if (appName === 'browser') {
      var browserEnabled = user && user.info && user.info.browser_enabled;
      if (browserEnabled) {
        proceedWithAdminCheck(to, next);
      } else if (isQuickpageUrl(to.query && to.query.url)) {
        // 公告活动页例外：活动是公告的一部分，与「能否自由上网」无关。
        // 放行后由 Browser.vue 隐藏地址栏（hideAddressBar 对无权限账号恒为真），
        // 外壳退化为只读活动页容器，不构成可自由输入的浏览器。
        proceedWithAdminCheck(to, next);
      } else {
        next({ name: 'Desktop' });
      }
      return;
    }
    getEnabledApps().then(function(enabledApps) {
      if (enabledApps.indexOf(appName) === -1) {
        // 应用被禁用，重定向到桌面
        next({ name: 'Desktop' });
      } else {
        proceedWithAdminCheck(to, next);
      }
    });
    return;
  }

  proceedWithAdminCheck(to, next);
});

// 处理 requiresAdmin / requiresClassAdmin 路由的权限检查（从原 beforeEach 抽取）
// requiresClassAdmin = 仅班管（is_class_admin，user_id 末尾 00）或系统管理员可进；
// 不含班干 officer——应用中心等管理入口仅班管可见（2026-09-22 需求）
function proceedWithAdminCheck(to, next) {
  if (to.meta.requiresAdmin || to.meta.requiresClassAdmin) {
    var requireClassAdmin = to.meta.requiresClassAdmin;
    var token = localStorage.getItem('token');
    var user = (function() { try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch(e) { return null; } })();
    var allowed = function(u) {
      if (!u) return false;
      if (requireClassAdmin) {
        return u.is_class_admin === true || u.is_admin === 1 || u.is_admin === true;
      }
      return u.is_admin === 1 || u.is_admin === true || u.is_class_admin === true || u.role === 'officer';
    };
    if (allowed(user)) {
      next();
    } else if (token) {
      api.get('/auth/check-status').then(function(response) {
        var data = response.data;
        if (data.code === 200 && data.data && data.data.user_info) {
          var userInfo = data.data.user_info;
          localStorage.setItem('user', JSON.stringify(userInfo));
          try { router.app.$store.commit('auth/SET_USER', userInfo); } catch (e) {}
          if (allowed(userInfo)) {
            next();
          } else {
            next({ name: 'Desktop' });
          }
        } else {
          next({ name: 'Desktop' });
        }
      }).catch(function() {
        next({ name: 'Desktop' });
      });
    } else {
      next({ name: 'Desktop' });
    }
  } else {
    next();
  }
}

// 导出缓存清除函数，供管理页面调用
router.clearAppControlCache = clearAppControlCache;
// 导出应用管控数据获取（带缓存 + 并发去重），供 App.vue / Desktop.vue 复用同一次请求
router.getAppControl = getAppControl;
var marketRoutes = {};
var unloadedMarketRoutes = {};
router.registerMarketApps = function(apps) {
  var nextRoutes = {};
  (Array.isArray(apps) ? apps : []).forEach(function(app) {
    if (!app || !app.name || !app.route) return;
    nextRoutes[app.name] = app;
    delete unloadedMarketRoutes[app.route];
    var existing = marketRoutes[app.name];
    if (existing && existing.route === app.route) {
      existing.app = app;
      return;
    }
    if (ROUTE_APP_MAP[app.route] && ROUTE_APP_MAP[app.route] !== app.name) return;
    ROUTE_APP_MAP[app.route] = app.name;
    marketRoutes[app.name] = { route: app.route };
    router.addRoutes([{
      path: app.route,
      name: 'Market_' + app.name,
      component: MarketRuntime,
      props: { appName: app.name },
      meta: { requiresAuth: true, appName: app.name, market: true }
    }]);
  });
  Object.keys(marketRoutes).forEach(function(name) {
    if (!nextRoutes[name]) {
      var route = marketRoutes[name].route;
      unloadedMarketRoutes[route] = true;
      delete ROUTE_APP_MAP[route];
      delete marketRoutes[name];
    }
  });
};

export default router;
