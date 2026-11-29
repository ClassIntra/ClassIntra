// botmedia 跨机回源（AstrBot 生图/生视频等站内媒体）
//
// 背景：AstrBot 生成的媒体只落在「生成它的那台 CI」的 Resources/cloud/botmedia 下；
// 中继只同步消息文本与云盘文件（preFetchCloudFiles 只认 /api/cloud/files/<hash>），
// 不含 botmedia 二进制 → 另一班的 CI 上该文件不存在，客户端拿到相对 URL 后 404，
// 表现就是「一个班用 AstrBot 生图，另一个班看不见」。
// 这里在静态命中失败后向对端 CI 拉取一次并写回本地，后续请求直接命中静态。
//
// ⚠️ 9001（app.js）与 9443（app-https.js）两个入口共用本模块 —— botmedia 的
//    回源能力此前只挂在 9001，平板走局域网 https 入口时永远 404。
//    两个入口都调 register(app)，别再把实现复制回入口文件。

var fs = require('fs');
var path = require('path');
var httpMod = require('http');
var httpsMod = require('https');
var config = require('../config');

var _botMediaInflight = {};

// 回源请求的凭据：对端 /resources/cloud 段已加 requireAuth（2026-11-22 加固），
// 裸 fetch 一律 401 —— 表现为「文件明明在对面节点，这边却永远 404」。
// 用本机私钥签一个服务 token 即可通过对端验签（各节点共享同一密钥对）。
var _peerMediaToken = '';
function peerMediaToken() {
  if (_peerMediaToken) return _peerMediaToken;
  try {
    _peerMediaToken = require('../utils/jwt').generateToken({ user_id: '__peer_media__', net_name: 'peer-media' });
  } catch (e) {
    console.warn('[BotMedia] 服务 token 签发失败，回源将无凭据:', e.message);
    _peerMediaToken = '';
  }
  return _peerMediaToken;
}

function botMediaPeerBases() {
  var bases = [];
  var env = String(process.env.PEER_MEDIA_BASES || process.env.AB_PEER_STATIC_BASE || '').trim();
  if (env) {
    env.split(',').forEach(function(x) {
      x = x.trim().replace(/\/+$/, '');
      if (x) bases.push(x);
    });
  }
  if (!bases.length) {
    // 未显式配置时，复用中继的 RELAY_SERVERS（ws://host:port/relay）推导对端 HTTP 地址
    var servers = (config.relay && config.relay.servers) || [];
    servers.forEach(function(wsUrl) {
      try {
        var u = new URL(wsUrl);
        var b = 'http://' + u.hostname + ':' + (config.port || 9001);
        if (bases.indexOf(b) === -1) bases.push(b);
      } catch (e) { /* 忽略非法 URL */ }
    });
  }
  return bases;
}

// 回源内容防线：落盘前确认拿到的确实是媒体字节。
// 对端若把 SPA 回退页（200 text/html）当媒体吐出来，绝不能写进 botmedia ——
// 那份脏文件会被 Syncthing 同步回对端，覆盖掉唯一真身（31 个视频/音频毁于此）。
function looksLikeHtml(buf) {
  var head = buf.slice(0, 64).toString('utf8').replace(/^\uFEFF/, '').trim().toLowerCase();
  return head.charAt(0) === '<' || head.indexOf('<!doctype html') === 0;
}

function fetchPeerMedia(url, dest, cb) {
  var mod = url.indexOf('https://') === 0 ? httpsMod : httpMod;
  var aborted = false;
  // botmedia 主体是几十上百 MB 的视频，整包攒在内存里再 writeFileSync ——
  // 一个 200MB 回源就是 200MB 堆峰值。改为流式写 .part 临时文件，完整后原子改名。
  var tmp = dest + '.part';
  var ws = null;
  function fail(err) {
    if (aborted) return;
    aborted = true;
    try { if (ws) ws.destroy(); } catch (e) {}
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (e2) {}
    cb(err);
  }
  // 对端 /resources/cloud/botmedia 段已加护栏：虚拟账号 __peer_media__ 过不了
  // requireAuth 的「账号不存在」检查。附共享中继密钥走 peer 专用放行分支
  // （与 /api/cloud/peer-fetch 同一信任模型），Bearer 头保留给旧入口兼容。
  var relaySecret = (config.relay && config.relay.secret) || '';
  var req = mod.get(url, {
    timeout: 20000,
    headers: {
      Authorization: 'Bearer ' + peerMediaToken(),
      'X-Relay-Secret': relaySecret
    }
  }, function(resp) {
    if (resp.statusCode !== 200) { resp.resume(); return fail(new Error('HTTP ' + resp.statusCode)); }
    var ctype = String(resp.headers['content-type'] || '');
    if (/text\/html|application\/json/i.test(ctype)) {
      resp.resume();
      return fail(new Error('peer returned ' + ctype + ', not media'));
    }
    var firstChunk = true;
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      ws = fs.createWriteStream(tmp);
    } catch (e) { resp.resume(); return fail(e); }
    ws.on('error', function(e) { resp.destroy(); fail(e); });
    ws.on('finish', function() {
      if (aborted) return;
      // 原子改名：半截 .part 绝不会被当成可用文件（也避免 Syncthing 把半截同步出去）
      fs.rename(tmp, dest, function(e) {
        if (e) return fail(e);
        cb(null);
      });
    });
    resp.on('data', function(c) {
      if (aborted) return;
      // 首块就嗅探：有的历史脏文件 content-type 仍是 video/mp4，只能靠字节认
      if (firstChunk && looksLikeHtml(c)) {
        firstChunk = false;
        resp.destroy();
        return fail(new Error('peer returned html for a media path'));
      }
      firstChunk = false;
      ws.write(c);
    });
    resp.on('end', function() { if (!aborted) ws.end(); });
  });
  req.on('error', function(e) { fail(e); });
  req.on('timeout', function() { req.destroy(new Error('timeout')); });
}

// 回源成功后必须自己把字节发出去：本中间件挂在 /resources 静态之后，
// 再 next() 不会回头重跑静态，请求会掉进 SPA fallback 拿到 index.html ——
// 表现就是「文件明明回源成功，浏览器却拿到 HTML，视频/图片照样加载失败」。
function serveMedia(req, res, dest) {
  try {
    var stat = fs.statSync(dest);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=86400, stale-if-error=86400');
    res.removeHeader('Pragma');
    res.removeHeader('Expires');
    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', stat.size);
      return res.status(200).end();
    }
    // sendFile 按扩展名设 Content-Type，并原生支持 Range（视频拖动进度条必需）
    return res.sendFile(dest);
  } catch (e) {
    return res.status(500).json({ code: 500, message: '媒体读取失败' });
  }
}

// 挂载在静态之后：只有静态没命中（=本地缺文件）才会走到这里
function botMediaFallback(prefix, remotePrefix) {
  return function(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path.indexOf(prefix) !== 0) return next();
    var rel = req.path.substring(prefix.length);
    // 安全：只接受不含穿越的相对路径
    if (!rel || rel.indexOf('..') !== -1 || rel.indexOf('\\') !== -1 || rel.charAt(0) === '/') return next();
    var dest = path.join(config.resourcesDir, 'cloud', 'botmedia', rel);
    if (fs.existsSync(dest)) return next();
    var bases = botMediaPeerBases();
    if (!bases.length) return next();

    // 同一文件的并发请求合并成一次回源，完成后各自把字节发给自己的响应
    var waiter = { req: req, res: res, next: next };
    if (_botMediaInflight[rel]) {
      _botMediaInflight[rel].push(waiter);
      return;
    }
    _botMediaInflight[rel] = [waiter];
    function settle(ok) {
      var waiters = _botMediaInflight[rel] || [];
      delete _botMediaInflight[rel];
      waiters.forEach(function(w) {
        try {
          if (ok && fs.existsSync(dest)) serveMedia(w.req, w.res, dest);
          else w.next();
        } catch (e) {
          try { w.next(); } catch (e2) { /* 响应已结束 */ }
        }
      });
    }
    var idx = 0;
    (function tryNext() {
      if (idx >= bases.length) return settle(false);
      var base = bases[idx++];
      fetchPeerMedia(base + remotePrefix + rel, dest, function(err) {
        if (err) return tryNext();
        console.log('[BotMedia] 跨机回源成功: ' + rel + ' ← ' + base);
        settle(true);
      });
    })();
  };
}

// 两个入口都要调：旧式 /resources/botmedia/* 与现行 /resources/cloud/botmedia/*
// 两条 URL 前缀都兜（历史消息里两种都存在）。
function register(app) {
  app.use('/resources/botmedia', botMediaFallback('/', '/resources/botmedia/'));
  app.use('/resources', botMediaFallback('/cloud/botmedia/', '/resources/cloud/botmedia/'));
}

module.exports = {
  register: register,
  botMediaFallback: botMediaFallback,
  fetchPeerMedia: fetchPeerMedia,
  peerMediaToken: peerMediaToken
};
