import axios from 'axios';
import store from '@/store';
import router from '@/router';

var api = axios.create({
  baseURL: '/api',
  timeout: 10000,
  withCredentials: true
});

api.interceptors.request.use(function(config) {
  // 断网时只放行心跳请求，其他请求直接拒绝
  if (!store.state.network.online && config.url && config.url.indexOf('/auth/check-status') === -1) {
    return Promise.reject({ __offline: true, message: '网络不可用' });
  }
  var token = store.state.auth.token;
  if (token) {
    config.headers.Authorization = 'Bearer ' + token;
  }
  // 这些是「用户会主动下拉刷新」的列表/会话类接口：每次必须换 URL 绕开任何中间缓存。
  // ⚠️ 不要把 /user/settings 放进来：它是配置读取，首屏有 4 个组件各拉一次，
  //    原先靠 _t 时间戳让 5 次请求变成 5 个不同 URL（缓存/合并全部失效，白跑 4 轮往返）。
  //    服务端 API 已全局 no-store，_t 本来就拦不到任何缓存，只剩副作用。
  var noCachePaths = ['/auth/', '/chat/', '/community/posts', '/community/search', '/community/my/', '/community/bookmarks', '/community/ranking', '/community/reactions', '/music/'];
  var needsNoCache = false;
  if (config.method === 'get') {
    for (var i = 0; i < noCachePaths.length; i++) {
      if (config.url && config.url.indexOf(noCachePaths[i]) !== -1) {
        needsNoCache = true;
        break;
      }
    }
  }
  if (needsNoCache || config.method !== 'get') {
    config.headers['Cache-Control'] = 'no-cache, no-store';
    config.headers['Pragma'] = 'no-cache';
  }
  if (needsNoCache && config.method === 'get') {
    config.params = config.params || {};
    config.params._t = Date.now();
  }
  return config;
});

var _isLoggingOut = false;
var _networkFailCount = 0;
var _NETWORK_FAIL_THRESHOLD = 5;

// ---------------------------------------------------------------------------
// GET 去重：in-flight 合并 + 1.2s 微缓存
//
// 为什么值得单开一层：HTTP/1.1 下浏览器对同一域只有 6 条连接，首屏 24 个 XHR
// 只能排成 4 波，校园 Wi-Fi 的 RTT 才是真正的成本（实测首屏 24 个请求里只有
// 13 个是唯一的：settings 5 次、app-control 3 次、version 2 次、installed 2 次）。
// 这些重复不是「有人写错了」，而是各模块各自用局部 Promise 变量自保 —— 跨模块
// 谁也不认识谁。放在这里做，一处生效、组件零改动。
//
// 语义边界（必须守住，否则会变成「数据不新鲜」的 bug 源）：
//   · 只有 GET；任何写操作成功 → 整个缓存作废（epoch 递增，在途结果不回填）
//   · 失败不缓存（超时/5xx 后重试拿到的仍是真实结果）
//   · 心跳/续签/长轮询显式跳过：它们命中旧值会误判在线状态、漏消息
//   · 需要绝对新鲜的调用方传 { noDedupe: true } 即可绕过
// ---------------------------------------------------------------------------
var GET_CACHE_TTL = 1200;                 // 覆盖首屏组件集中挂载的窗口，不影响轮询（周期 > 2s）
var _getCache = Object.create(null);      // key -> { at, pending, promise }
var _getEpoch = 0;

var _NO_DEDUPE_URLS = [
  '/auth/check-status',   // 心跳：它的意义就是问「现在还在线吗」
  '/auth/refresh-token',
  '/chat/poll',           // 长轮询游标必须逐次真实推进
  '/realtime/',
  '/relay/'
];

function _normParams(params) {
  if (!params) return '';
  var keys = Object.keys(params).sort();
  var parts = [];
  for (var i = 0; i < keys.length; i++) {
    var v = params[keys[i]];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'object') {
      try { v = JSON.stringify(v); } catch (e) { v = String(v); }
    }
    parts.push(keys[i] + '=' + v);
  }
  return parts.join('&');
}

function _shouldDedupe(url, config) {
  if (!url || typeof url !== 'string') return false;
  if (config && config.noDedupe === true) return false;
  for (var i = 0; i < _NO_DEDUPE_URLS.length; i++) {
    if (url.indexOf(_NO_DEDUPE_URLS[i]) !== -1) return false;
  }
  return true;
}

// 缓存键里刻意不带 auth token：同一会话内 token 轮换不该让缓存穿透，
// 而跨用户切换（登出/换号）由写操作 bust + 页面整载天然隔开。
function _gcGetCache(now) {
  var keys = Object.keys(_getCache);
  if (keys.length < 120) return;
  for (var i = 0; i < keys.length; i++) {
    var entry = _getCache[keys[i]];
    if (entry && !entry.pending && now - entry.at >= GET_CACHE_TTL) delete _getCache[keys[i]];
  }
}

var _rawGet = api.get.bind(api);

api.get = function(url, config) {
  if (!_shouldDedupe(url, config)) return _rawGet(url, config);

  var key = (config && config.baseURL ? config.baseURL : '') + url + '|' + _normParams(config && config.params);
  var now = Date.now();
  var hit = _getCache[key];

  // 在途合并优先于 TTL：同一 tick 里 5 个组件抢同一个接口，只该有一次真实往返
  if (hit && (hit.pending || now - hit.at < GET_CACHE_TTL)) return hit.promise;

  _gcGetCache(now);

  var epoch = _getEpoch;
  var entry = { at: now, pending: true, promise: null };
  entry.promise = _rawGet(url, config).then(function(response) {
    entry.pending = false;
    entry.at = Date.now();
    // 期间发生过写操作：这份响应可能已被更新，回填会喂出旧值
    if (epoch !== _getEpoch && _getCache[key] === entry) delete _getCache[key];
    return response;
  }, function(error) {
    entry.pending = false;
    if (_getCache[key] === entry) delete _getCache[key];
    throw error;
  });
  _getCache[key] = entry;
  return entry.promise;
};

// 写操作成功后调用：所有 GET 结论作废
function bustGetCache() {
  _getEpoch++;
  _getCache = Object.create(null);
}
api.bustGetCache = bustGetCache;


// ---------------------------------------------------------------------------
// 401 静默自救（用户体验优先）
//
// 原则：**不要因为一次本可恢复的 401，就把人踢回登录页。**
// 被踢走意味着他正在填的表单、正在看的页面、正在写的内容全丢；而多数情况下
// 他的登录态其实是好的 —— 典型是浏览器里残留的旧 cookie 盖住了有效凭据，
// 或者 token 刚过期而本可以顺手续一次。
//
// 做法：拿到 401 时先用当前 token 静默换一个新 token（refresh-token），
// 成功就**原样重发**刚才那次请求 —— 用户完全无感；失败才按老规矩登出 + 跳登录页，
// 并且给一句明确的原因（而不是让他莫名其妙地"瞬移"到登录页）。
// ---------------------------------------------------------------------------
var _refreshPromise = null;         // 并发 401 共用同一次刷新，避免刷新风暴
var _AUTH_RETRY_FLAG = '__authRetried';

// 这些端点自身不参与自救：登录/注册/登出/刷新，避免把错误状态搅混、或递归刷新
var _NO_RETRY_URLS = ['/auth/login', '/auth/register', '/auth/logout', '/auth/refresh-token'];

function isNoRetryUrl(url) {
  if (typeof url !== 'string') return false;
  for (var i = 0; i < _NO_RETRY_URLS.length; i++) {
    if (url.indexOf(_NO_RETRY_URLS[i]) !== -1) return true;
  }
  return false;
}

// 用当前 token 静默续签；成功返回新 token，失败 reject
function silentRefresh() {
  if (_refreshPromise) return _refreshPromise;
  var token = store.state.auth.token;
  if (!token) return Promise.reject(new Error('no token'));

  // 用**裸 axios**（不经过本实例的拦截器）：避免 401 → 刷新 → 再 401 的递归
  _refreshPromise = axios.post('/api/auth/refresh-token', null, {
    headers: { Authorization: 'Bearer ' + token },
    timeout: 10000
  }).then(function(resp) {
    var body = resp.data || {};
    if (body.code !== 200 || !body.data || !body.data.token) {
      throw new Error((body && body.message) || '续签失败');
    }
    store.commit('auth/SET_TOKEN', body.data.token);
    if (body.data.user_info) store.commit('auth/SET_USER', body.data.user_info);
    return body.data.token;
  });

  function done() { _refreshPromise = null; }
  _refreshPromise.then(done, done);
  return _refreshPromise;
}

// 真正要登出时才走这里：清会话 + 跳登录页 + 说明原因
function forceLogout(reason) {
  if (_isLoggingOut) return;
  _isLoggingOut = true;
  if (reason) {
    try {
      // 只支持 success / error / info 三种样式（App.vue 的 .global-toast.*）
      store.commit('toast/SHOW_TOAST', { message: reason, type: 'error', duration: 4000 });
    } catch (e) { /* toast 失败不能影响登出 */ }
  }
  store.dispatch('auth/logout');
  router.push({ name: 'Login' });
  setTimeout(function() { _isLoggingOut = false; }, 1000);
}

api.interceptors.response.use(
  function(response) {
    // 写操作落地 → 读缓存作废。放在拦截器里而不是各组件里，是因为「改完必须看到新值」
    // 这条不变量不能靠调用方自觉（漏一处就是「点了保存没变化」的幽灵 bug）。
    var method = response.config && response.config.method;
    if (method && method !== 'get') bustGetCache();
    // 请求成功，重置失败计数并标记在线
    _networkFailCount = 0;
    if (!store.state.network.online) {
      store.commit('network/SET_ONLINE', true);
    }
    return response;
  },
  function(error) {
    // 断网拦截的请求，静默拒绝
    if (error.__offline) {
      return Promise.reject(error);
    }
    // 网络错误（无响应）时累计失败次数，连续5次才触发保护
    if (!error.response) {
      _networkFailCount++;
      if (_networkFailCount >= _NETWORK_FAIL_THRESHOLD && store.state.network.online) {
        store.commit('network/SET_ONLINE', false);
        // 同步隐藏所有内容
        document.documentElement.classList.add('offline-secure');
        document.title = '';
      }
    } else {
      // 有响应，服务器在线，重置计数
      _networkFailCount = 0;
    }

    // ------------------------------------------------------------------
    // 业务错误透出（400 等）
    //
    // 后端所有失败响应都是 { code, message, data }：真正的「未设置支付密码」
    // 「可用学元不足（…另有 X 学元被冻结）」「今日转出额度只剩 …」全在
    // response.data 里；而 axios 只把 err.message 写成
    // "Request failed with status code 400"。
    // 不在拦截器里提上来，页面就只能显示一个光秃秃的 400 —— 用户根本不知道
    // 是密码没设、余额不够还是额度用完（2026-11-05 生产反馈）。
    // 保持 Promise.reject 语义不变，只是给同一个 error 补上业务信息。
    // ------------------------------------------------------------------
    var bizBody = error.response && error.response.data;
    if (bizBody && typeof bizBody === 'object' && typeof bizBody.message === 'string' && bizBody.message) {
      error.business = bizBody;
      error.bizData = bizBody.data || null;
      error.bizCode = bizBody.code;
      error.payPin = (bizBody.data && bizBody.data.pay_pin) || null;
      error.message = bizBody.message;
    }

    // 403「该账号已被禁用」：**任何**接口都可能返回它（浏览途中被封最常见）。
    // 之前只有 /auth/check-status 的响应对它做了处理，其它页面会被 axios 当普通错误吞掉，
    // 于是用户看到的不是「你被封禁了」，而是「这个人没发过帖子」这种假空态。
    // 这里统一广播一次，由 App.vue 落到账号状态并跳转封禁页。
    if (error.response && error.response.status === 403) {
      var banBody = error.response.data;
      if (banBody && Number(banBody.code) === 403 && /已被禁用/.test(String(banBody.message || ''))) {
        try {
          window.dispatchEvent(new CustomEvent('classintra-account-disabled', {
            detail: { reason: banBody.ban_reason || '', expiresAt: banBody.ban_expires_at || null }
          }));
        } catch (e) { /* 页面自身的错误态会兜底 */ }
      }
    }

    if (error.response && error.response.status === 401) {
      // 公开页面（登录/注册/封禁页）不跳转，避免心跳检测把未登录用户踢出注册页
      var publicRoutes = ['Login', 'Register', 'Banned'];
      var currentRouteName = router.currentRoute && router.currentRoute.name;
      var onPublicRoute = publicRoutes.indexOf(currentRouteName) !== -1;
      var cfg = error.config || {};

      // ① 先尝试静默续签 + 原样重发：成功则用户无感
      if (!onPublicRoute && !isNoRetryUrl(cfg.url) && !cfg[_AUTH_RETRY_FLAG] && store.state.auth.token) {
        cfg[_AUTH_RETRY_FLAG] = true;   // 每个请求只自救一次，防止无限重试
        return silentRefresh().then(function() {
          return api(cfg);              // 拦截器会用新 token 重新装上 Authorization
        }).catch(function() {
          // ② 续签也失败 → 这次是真的要重新登录了，给出明确原因再跳
          forceLogout('登录状态已失效，请重新登录');
          return Promise.reject(error);
        });
      }

      // 不该自救（或已经试过）→ 按老规矩处理
      if (!onPublicRoute) forceLogout('登录状态已失效，请重新登录');
    }
    return Promise.reject(error);
  }
);

export default api;
