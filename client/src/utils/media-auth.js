// 跨站 iframe 下媒体资源的凭据兜底（配合服务端 extractToken 的 ?token= 支持）
//
// 背景：阅读器（spark.changyan.com）用全屏 iframe 直嵌本站时，本站相对它就是
// 「跨站」。登录 cookie 是 SameSite=Lax，跨站 iframe 里的 <img>/<video>/<audio>
// 请求浏览器一律不带 cookie —— 而 /api/cloud/files、头像这类资源只能靠 cookie
// 认证（它们带不了 Authorization 头），于是全部 401：表现为「页面和接口都正常，
// 图片视频全挂」。XHR 走 Authorization 头不受影响，这正是
// server/src/middleware/auth.js 里「XHR 一切正常、图片全部加载失败」注释预警的场景。
//
// 方案：资源加载失败时自动补 ?token=（localStorage 里的登录 token）重试一次。
// 服务端 extractToken 早已支持查询参数（utils/constants.js），零服务端改动；
// 在 document 层集中捕获 error 事件即可覆盖所有拼 URL 的调用点，无需逐个改造。
// 覆盖 /api/ 与 /resources/（botmedia 等鉴权静态路由）两类本站鉴权路径；
// 外站资源、已带 token 的地址、无 token 可用的，都不重试；
// 终止条件就是「src 已含 token 仍失败」（withToken 原样返回），天然防死循环。
//
// 修复成功时在捕获阶段吞掉这次 error（stopPropagation）：
// 组件的 @error 回调（社区/个人页封面降级成渐变、音乐封面隐藏、聊天图片
// 占位图）挂在元素自身，属于冒泡阶段，本来会先于重试成功就把 UI 判死。
// 捕获阶段先改 src 再吞事件，等于「这次失败不算数」，只有带 token 仍失败
// 的二次错误才会传到组件，降级逻辑依旧兜底。

function currentToken() {
  try { return localStorage.getItem('token') || ''; } catch (e) { return ''; }
}

// 供预览层/语音播放等「非 <img> 元素」的媒体消费点在源头补凭据：
// new Audio() / new Image() 创建的元素不在文档树里，error 事件到不了
// document 捕获层，兜底对它们无效，必须在构造 URL 时就带上 token。
export function withToken(url) {
  // /api/ 与 /resources/ 都有鉴权（botmedia 挂在 /resources/ 下），都需要补 token
  if (!url) return url;
  if (url.indexOf('/api/') === -1 && url.indexOf('/resources/') === -1) return url;
  try {
    var u = new URL(url, location.href);
    if (u.origin !== location.origin) return url;   // 外站资源不掺和
    var t = currentToken();
    if (u.searchParams.has('token')) {
      // 已带 token 仍失败 = token 过期/轮换：就地换成当前 token 再试一次
      if (!t || u.searchParams.get('token') === t) return url;
      u.searchParams.set('token', t);
      return u.pathname + u.search + u.hash;
    }
    if (!t) return url;
    u.searchParams.set('token', t);
    return u.pathname + u.search + u.hash;
  } catch (e) {
    return url;
  }
}

function retry(el) {
  var src = el.currentSrc || el.getAttribute('src') || '';
  if (!src) return false;
  var next = withToken(src);
  if (next === src) return false;   // 无需补 token（含已带 token 仍失败的，到此终止，不死循环）
  if (el.tagName && el.tagName.toLowerCase() === 'source') {
    el.setAttribute('src', next);
    var media = el.parentNode;
    if (media && typeof media.load === 'function') {
      try { media.load(); } catch (e) { /* 已卸载的媒体元素忽略 */ }
    }
    return true;
  }
  el.setAttribute('src', next);
  return true;
}

var installed = false;
export function installMediaAuth() {
  if (installed) return;
  installed = true;
  // error 事件不冒泡，必须在捕获阶段于 document 层统一监听
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || !t.tagName) return;
    var tag = t.tagName.toLowerCase();
    if (tag !== 'img' && tag !== 'video' && tag !== 'audio' && tag !== 'source') return;
    // 仅在「确实换上了带 token 的新地址」时吞掉 error：
    // 组件的失败降级留给带 token 后仍失败的那次
    if (retry(t)) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
}

installMediaAuth();
