/**
 * 统一富文本渲染工具模块
 *
 * 集中处理聊天消息和 AI 消息中的富文本渲染逻辑，包括：
 * - 媒体类型检测（图片/视频/音频）
 * - 媒体 URL 替换为内联 HTML 元素
 * - 普通 URL 转换为可点击链接
 * - HTML 转义与安全清理
 * - 搜索关键词高亮
 *
 * 该模块从 ChatBubble.vue 和 AIChat.vue 中提取重复逻辑，
 * 确保所有富文本内容经过统一的安全过滤，消除 XSS 风险。
 */

// ========== 媒体类型检测 ==========

var IMG_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp'];
var VID_EXTS = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.3gp'];
var AUD_EXTS = ['.mp3', '.m4a', '.aac', '.wav', '.ogg', '.opus'];

/**
 * 检测 URL 指向的媒体类型
 * 优先根据文件名中的类型标记（__audio / __video / __image）判断，
 * 回退到文件扩展名，最后兜底 photos 目录视为图片。
 *
 * @param {string} url - 媒体文件 URL
 * @returns {'image'|'video'|'audio'|'other'} 媒体类型
 */
function detectMediaType(url) {
  if (typeof url !== 'string') return 'other';
  var lower = url.toLowerCase();
  // 优先文件名中的类型标记（__audio / __video / __image）
  if (lower.indexOf('__audio') > -1) return 'audio';
  if (lower.indexOf('__video') > -1) return 'video';
  if (lower.indexOf('__image') > -1) return 'image';
  // 回退到扩展名
  for (var e = 0; e < VID_EXTS.length; e++) { if (lower.indexOf(VID_EXTS[e]) > -1) return 'video'; }
  for (var e = 0; e < AUD_EXTS.length; e++) { if (lower.indexOf(AUD_EXTS[e]) > -1) return 'audio'; }
  for (var e = 0; e < IMG_EXTS.length; e++) { if (lower.indexOf(IMG_EXTS[e]) > -1) return 'image'; }
  // 兜底：photos 目录视为图片
  if (lower.indexOf('/photos/') > -1) return 'image';
  return 'other';
}

// ========== HTML 转义与安全清理 ==========

/**
 * HTML 转义：将 & < > " 替换为实体，防止注入
 * @param {string} text - 原始文本
 * @returns {string} 转义后的文本
 */
function escapeHtml(text) {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 安全清理 HTML：优先使用 DOMPurify，不可用时回退到基础转义
 * @param {string} html - 待清理的 HTML 字符串
 * @returns {string} 安全的 HTML 字符串
 */
function sanitizeHtml(html) {
  if (typeof window !== 'undefined' && window.DOMPurify) {
    return window.DOMPurify.sanitize(html);
  }
  // 回退：DOMPurify 不可用时仅保留基础转义
  return escapeHtml(html);
}

// ========== 搜索高亮 ==========

/**
 * 对 HTML 内容中的搜索词添加高亮标记
 * 注意：应在媒体/URL 占位符还原之后调用，避免破坏占位符
 * @param {string} html - 已转义的 HTML 内容
 * @param {string} term - 搜索关键词
 * @returns {string} 带高亮标记的 HTML
 */
function applyHighlight(html, term) {
  if (!term || !html) return html;
  var escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  var regex = new RegExp('(' + escaped + ')', 'gi');
  return html.replace(regex, '<mark class="search-highlight">$1</mark>');
}

/**
 * @提及高亮（聊天专用）。必须在 HTML 转义之后、媒体占位符还原之前调用，
 * 这样 @全体成员 / @张三 会被包成可着色的 chip，而链接、图片不受影响。
 * @param {string} html - 已转义的 HTML 文本
 * @returns {string} HTML
 */
function applyMentionHighlight(html) {
  if (!html) return html;
  return html.replace(/(@[^\s@<&]+)/g, '<span class="chat-mention">$1</span>');
}

// ========== 媒体 HTML 生成 ==========

// 视频扩展名 → MIME 类型映射表
var VIDEO_MIME_MAP = {
  '.mp4': 'video/mp4',
  '.mov': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.3gp': 'video/3gpp'
};

/**
 * 根据 URL 中的扩展名返回对应的视频 MIME 类型
 * 用于 <source type="..."> 声明，让浏览器尝试解码 mov 等非 mp4 容器
 * @param {string} url - 视频 URL
 * @returns {string} MIME 类型，默认 video/mp4
 */
function getVideoMime(url) {
  if (!url || typeof url !== 'string') return 'video/mp4';
  var lower = url.toLowerCase();
  for (var ext in VIDEO_MIME_MAP) {
    if (lower.indexOf(ext) > -1) return VIDEO_MIME_MAP[ext];
  }
  return 'video/mp4';
}

/**
 * 媒体 URL 的登录凭据后缀（?token=…）
 * 跨站 iframe（阅读器全屏直嵌本站）里 <img>/<video>/<a> 不带 SameSite=Lax cookie，
 * 云盘文件只能靠 URL 里的 token 认证（服务端 extractToken 支持查询参数）。
 * token 轮换后旧 token 失效：media-auth 的 error 兜底会就地换新 token 重试。
 */
function mediaAuthSuffix(url) {
  try {
    var t = localStorage.getItem('token') || '';
    if (!t) return '';
    return (url.indexOf('?') > -1 ? '&' : '?') + 'token=' + encodeURIComponent(t);
  } catch (e) {
    return '';
  }
}

/**
 * 根据媒体类型生成对应的内联 HTML 元素
 * @param {string} url - 已转义的媒体 URL
 * @param {'image'|'video'|'audio'} type - 媒体类型
 * @returns {string} 媒体 HTML 字符串
 */
function generateMediaHtml(url, type) {
  if (type === 'image') {
    // 内联缩略图附加缩放参数，加快加载：
    //   /api/cloud/files/... → sharp 缩放（云端文件）
    //   /resources/...       → image-thumb 缩放（历史消息，原图常有 4MB）
    // 预览层用的是 data-media-url（不带参数），所以点开看到的仍是原图。
    var src = url;
    if (url.indexOf('?w=') === -1 && url.indexOf('?download=1') === -1) {
      if (url.indexOf('/api/cloud/files/') > -1 || url.indexOf('/resources/') === 0) {
        src = url + '?w=800';
      }
    }
    src += mediaAuthSuffix(src);
    // 内联 SVG 占位图：文件已删除
    var deletedSvg = '<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22200%22>' +
      '<rect fill=%22%23e8e8e8%22 width=%22200%22 height=%22200%22 rx=%228%22/>' +
      '<rect fill=%22%23d0d0d0%22 x=%2270%22 y=%2260%22 width=%2260%22 height=%2250%22 rx=%226%22/>' +
      '<polygon fill=%22%23d0d0d0%22 points=%2270,60 85,30 135,30 150,60%22/>' +
      '<text x=%22100%22 y=%22140%22 text-anchor=%22middle%22 fill=%22%23999%22 font-size=%2213%22 font-family=%22sans-serif%22>文件已删除</text>' +
      '</svg>';
    var deletedPlaceholder = 'data:image/svg+xml,' + deletedSvg;
    // 失败重试（跨班图片的关键兜底）：
    // 跨班文件的字节靠后台回源，首次请求常常「还没到」→ 404。旧实现一失败就
    // 把 src 永久换成占位图，于是「文件已删除」一旦出现就再也回不来 —— 即使几秒后
    // 字节已到位，用户不刷新页面永远看不到图。这里改为有限次重试（带 cache-buster
    // 绕开被缓存的 404），全部失败后才降级成占位图。
    // ⚠️ 重试基于**当前 src**（保留 token/_r 等既有参数）而不是裸 data-media-url：
    //    跨站 iframe 场景 src 里带着 token，回到裸 URL 会丢凭据 → 必 401 →
    //    降级「文件已删除」；media-auth 的捕获层兜底会先补 token，此处跟随即可。
    // ⚠️ 2026-12-07 修：原实现在 _i.src 上累加 `_r`，每重试一次就变成一条**全新 URL**
    //    （_r 越叠越长），服务端永远命中不了缓存，每次都重新跨机回源，8i 失联时
    //    一条畸形图就是 20 秒。改为以 data-ci-base（首屏那次 src）为固定基准 +
    //    单个新 _r，重试仍能绕开 404 缓存，但不会无限增生新资源。
    var retryScript =
      'var _i=this,_n=parseInt(_i.getAttribute(\'data-ci-retry\')||\'0\',10),' +
      '_b=_i.getAttribute(\'data-ci-base\')||_i.src;' +
      'if(_i.src.indexOf(\'data:image/svg+xml\')===-1){' +
        'if(_n<3){' +
          '_i.setAttribute(\'data-ci-retry\',String(_n+1));' +
          'setTimeout(function(){' +
            '_i.src=_b+(_b.indexOf(\'?\')>-1?\'&\':\'?\')+\'_r=\'+Date.now();' +
          '},[600,1500,3000][_n]);' +
        '}else{' +
          '_i.src=\'' + deletedPlaceholder + '\';' +
          '_i.classList.add(\'msg-image-deleted\');' +
        '}' +
      '}';
    return '<img class="msg-image msg-media" data-media-url="' + url + '" data-media-type="image" data-ci-base="' + src + '" src="' + src + '" alt="图片" loading="lazy" decoding="async" width="240" height="180" ' +
      'onerror="' + retryScript + '" />';
  }
  if (type === 'video') {
    return '<div class="msg-media-wrapper msg-video-wrapper msg-media" data-media-url="' + url + '" data-media-type="video">' +
      '<video class="msg-video" data-media-url="' + url + '" data-media-type="video" src="' + url + mediaAuthSuffix(url) + '" preload="metadata" playsinline webkit-playsinline muted></video>' +
      '<div class="msg-media-play"><i class="fa-solid fa-play"></i></div>' +
      '</div>';
  }
  if (type === 'file') {
    // 普通附件卡片：点击直接下载。
    // 刻意不加 msg-media class —— ChatBubble 的点击委托会把所有 .msg-media 送进
    // 全屏媒体预览并 preventDefault，附件走了那条路就永远下载不了。
    var extLabel = '';
    var dot = url.lastIndexOf('.');
    if (dot > -1 && url.length - dot <= 6) extLabel = url.substring(dot + 1).toUpperCase();
    return '<a class="msg-file-card" data-media-url="' + url + '" data-media-type="file" ' +
      'href="' + url + '?download=1' + mediaAuthSuffix(url + '?download=1') + '" target="_blank" rel="noopener" download>' +
      '<i class="fa-solid fa-paperclip"></i>' +
      '<span class="msg-file-ext">' + (extLabel ? escapeHtml(extLabel) : '文件') + '</span>' +
      '<span class="msg-file-hint">点击下载</span>' +
      '</a>';
  }
  if (type === 'audio') {
    // 微信式语音条 UI（播放按钮 + 波形 + 时长 + 进度）
    var voiceBars = '';
    for (var b = 0; b < 8; b++) {
      voiceBars += '<span></span>';
    }
    return '<div class="msg-voice-bar msg-media" data-media-url="' + url + '" data-media-type="audio" data-voice-init="0">' +
      '<div class="voice-play-btn"><i class="fa-solid fa-play"></i></div>' +
      '<div class="voice-wave">' +
        '<div class="voice-wave-bars">' + voiceBars + '</div>' +
        '<div class="voice-progress"></div>' +
      '</div>' +
      '<div class="voice-duration">--"</div>' +
    '</div>';
  }
  return '';
}

// ========== 统一渲染接口 ==========

/**
 * 渲染富文本内容（聊天消息专用）
 *
 * 处理流程：
 * 1. 提取媒体 URL → 占位符
 * 2. 提取普通 URL → 占位符
 * 3. HTML 转义剩余文本
 * 4. 应用搜索高亮（如启用）
 * 5. 还原媒体占位符为 HTML 元素
 * 6. 还原 URL 占位符为可点击链接
 *
 * @param {string} content - 原始消息内容
 * @param {Object} [options] - 渲染选项
 * @param {string} [options.highlightTerm=''] - 搜索高亮关键词
 * @param {boolean} [options.enableMedia=true] - 是否处理媒体 URL
 * @param {boolean} [options.linksAsText=false] - 是否将链接渲染为纯文本（无超能岛浏览器权限时使用）
 * @returns {string} 渲染后的 HTML
 */
function renderRichText(content, options) {
  if (!content || typeof content !== 'string') return '';
  options = options || {};
  var highlightTerm = options.highlightTerm || '';
  var enableMedia = options.enableMedia !== false;
  var linksAsText = options.linksAsText === true;

  // Step 0: 处理云盘媒体标签
  //   [cloud-img:hash.ext] / [cloud-video:hash.ext] / [cloud-audio:hash.ext] / [cloud-file:hash.ext]
  // cloud-file 是普通附件（zip/docx/xlsx/pdf…）：它不是图片，早期被一律打成 cloud-img，
  // 于是渲染成 <img src="….zip?w=800"> → 必然 404 → 显示「文件已删除」。
  var cloudTagItems = [];
  var text = content;
  text = text.replace(/\[cloud-(img|video|audio|file):([a-f0-9]{64}(?:\.\w+)?)\]/g, function(match, tag, identifier) {
    var url = '/api/cloud/files/' + identifier;
    var type = tag === 'img' ? 'image' : tag === 'video' ? 'video' : tag === 'audio' ? 'audio' : 'file';
    var idx = cloudTagItems.length;
    cloudTagItems.push({ url: url, type: type });
    return '%%CLOUDTAG' + idx + '%%';
  });

  // Step 1: 提取媒体 URL 并替换为占位符
  var mediaItems = []; // { url, type, placeholder }
  if (enableMedia) {
    text = text.replace(/(\/api\/cloud\/files\/[^\s<>"]+|\/resources\/[^\s<>"]+)/g, function(url) {
      var type = detectMediaType(url);
      if (type === 'image' || type === 'video' || type === 'audio') {
        var idx = mediaItems.length;
        mediaItems.push({ url: url, type: type });
        return '%%MEDIA' + idx + '%%';
      }
      return url;
    });
  }

  // Step 2: 提取普通 URL 并替换为占位符
  var urls = [];
  text = text.replace(/(https?:\/\/[^\s<>"]+)/g, function(url) {
    urls.push(url);
    return '%%URL' + (urls.length - 1) + '%%';
  });

  // Step 3: HTML 转义
  var html = escapeHtml(text);

  // Step 3.5: @提及高亮（聊天气泡启用；其它富文本默认关闭）
  if (options.mentions === true) {
    html = applyMentionHighlight(html);
  }

  // Step 4: 应用搜索高亮
  if (highlightTerm) {
    html = applyHighlight(html, highlightTerm);
  }

  // Step 4.5: 还原云盘标签占位符为媒体元素
  for (var ci = 0; ci < cloudTagItems.length; ci++) {
    var ctPlaceholder = '%%CLOUDTAG' + ci + '%%';
    var ctItem = cloudTagItems[ci];
    var ctEscapedUrl = escapeHtml(ctItem.url);
    var ctMediaHtml = generateMediaHtml(ctEscapedUrl, ctItem.type);
    html = html.replace(ctPlaceholder, ctMediaHtml);
  }

  // Step 5: 还原媒体占位符为 HTML 元素
  for (var i = 0; i < mediaItems.length; i++) {
    var placeholder = '%%MEDIA' + i + '%%';
    var item = mediaItems[i];
    var escapedUrl = escapeHtml(item.url);
    var mediaHtml = generateMediaHtml(escapedUrl, item.type);
    html = html.replace(placeholder, mediaHtml);
  }

  // Step 6: 还原普通 URL 为可点击链接（或纯文本）
  for (var j = 0; j < urls.length; j++) {
    var urlPlaceholder = '%%URL' + j + '%%';
    var url = urls[j];
    var escapedUrl = escapeHtml(url);
    var urlHtml;
    if (linksAsText) {
      // 无超能岛浏览器权限：显示为纯文本，不可点击
      urlHtml = '<span class="msg-link-text">' + escapedUrl + '</span>';
    } else {
      urlHtml = '<a href="' + escapedUrl + '" class="msg-link" data-external="true">' + escapedUrl + '</a>';
    }
    html = html.replace(urlPlaceholder, urlHtml);
  }

  return html;
}

/**
 * 渲染用户消息的轻量 Markdown（AIChat 专用）
 * 处理行内代码和加粗，换行转为 <br>
 * @param {string} content - 原始用户消息
 * @returns {string} 渲染后的 HTML
 */
function renderUserMarkdown(content) {
  if (!content) return '';
  var escaped = escapeHtml(content).replace(/\n/g, '<br>');
  escaped = escaped.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return escaped;
}

export default {
  detectMediaType: detectMediaType,
  escapeHtml: escapeHtml,
  sanitizeHtml: sanitizeHtml,
  applyHighlight: applyHighlight,
  applyMentionHighlight: applyMentionHighlight,
  generateMediaHtml: generateMediaHtml,
  getVideoMime: getVideoMime,
  renderRichText: renderRichText,
  renderUserMarkdown: renderUserMarkdown
};
