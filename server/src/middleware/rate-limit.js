var rateLimitStore = {};
var storeSize = 0;

// 限流键：优先按「请求携带的凭据」而不是 IP。
//
// 为什么必须这样：100 台设备严格同网时，出口 IP 可能只有一个（校园 NAT / 反向代理 /
// frp 隧道），按 IP 计数会让「100 台各 10 次/分」被合并成「一个 IP 1000 次/分」，
// 十几台设备同时在线就触发 429 —— 表现是全班的页面一起报「请求过于频繁」。
// 用 token 计数后，每人仍各有完整配额；未登录请求（登录/注册本身）才回落 IP。
//
// 只做「取尾部」不做验签：这里只需要一个稳定的分区键，验签在 requireAuth 里做。
// 取 JWT 签名的尾部足以区分 token（同一用户换新 token 会得到新键，等价于刷新配额）。
function identityKey(req) {
  var token = '';
  var authHeader = req.headers && req.headers.authorization;
  if (authHeader) token = String(authHeader).replace(/^Bearer\s+/i, '');
  if (!token && req.headers && req.headers.cookie) {
    var m = /(?:^|;\s*)token=([^;]+)/.exec(req.headers.cookie);
    if (m) {
      try { token = decodeURIComponent(m[1]); } catch (e) { token = m[1]; }
    }
  }
  if (token) return 't:' + token.slice(-32);
  var ip = req.ip || (req.socket && req.socket.remoteAddress) || 'unknown';
  return 'ip:' + ip;
}

function cleanupStore() {
  var now = Date.now();
  var keys = Object.keys(rateLimitStore);
  for (var i = 0; i < keys.length; i++) {
    if (now - rateLimitStore[keys[i]].windowStart > rateLimitStore[keys[i]].windowMs) {
      delete rateLimitStore[keys[i]];
      storeSize--;
    }
  }
}

// 模块级定时器只挂一次：热重载 / 多入口 require 会重复叠加清理任务。
// unref 让它不阻止进程退出（探针、CLI 尤其需要）。
var CLEANUP_TIMER_KEY = '__ci_rate_limit_cleanup_timer__';
if (!global[CLEANUP_TIMER_KEY]) {
  var cleanupTimer = setInterval(cleanupStore, 60000);
  if (cleanupTimer.unref) cleanupTimer.unref();
  global[CLEANUP_TIMER_KEY] = cleanupTimer;
}

var STORE_MAX = 20000;

function createRateLimiter(options) {
  var maxRequests = options.max || 100;
  var windowMs = options.windowMs || 60000;
  var message = options.message || '请求过于频繁，请稍后再试';
  // 逃生口：某些路径挂在同一个 use() 前缀下，但语义完全不同（典型是
  // /api/xueyuan/mesh/command —— 机器对机器通道，按 IP 计会和整班学生抢配额）。
  // 让它在这里放行，由更外层更贴切的限流器接管。
  var skip = typeof options.skip === 'function' ? options.skip : null;

  return function(req, res, next) {
    // CORS 预检不消耗配额
    if (req.method === 'OPTIONS') return next();
    if (skip && skip(req)) return next();

    var key = identityKey(req) + ':' + (options.keyGenerator ? options.keyGenerator(req) : req.path);
    var now = Date.now();

    if (!rateLimitStore[key] || now - rateLimitStore[key].windowStart > windowMs) {
      // 上限保护：异常流量（伪造 token 刷键）下也不让内存无界增长
      if (!rateLimitStore[key] && storeSize >= STORE_MAX) {
        var first = Object.keys(rateLimitStore)[0];
        if (first !== undefined) {
          delete rateLimitStore[first];
          storeSize--;
        }
      }
      if (!rateLimitStore[key]) storeSize++;
      rateLimitStore[key] = { count: 1, windowStart: now, windowMs: windowMs };
      return next();
    }

    rateLimitStore[key].count++;
    if (rateLimitStore[key].count > maxRequests) {
      res.setHeader('Retry-After', Math.ceil(windowMs / 1000));
      return res.status(429).json({ code: 429, message: message });
    }

    next();
  };
}

module.exports = { createRateLimiter: createRateLimiter, identityKey: identityKey };
