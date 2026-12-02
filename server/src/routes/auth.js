var express = require('express');
var router = express.Router();
var crypto = require('crypto');
var db = require('../utils/db');
var jwtUtil = require('../utils/jwt');
var pwdUtil = require('../utils/password');
var config = require('../config');
var auth = require('../middleware/auth');
var authMiddleware = require('../middleware/auth').requireAuth;
var time = require('../utils/time');
var constants = require('../utils/constants');

// 时序安全的字符串比较（防止时序侧信道攻击）
function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var bufA = Buffer.from(a);
  var bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Helper: build user_info object (never include password_hash)
function buildUserInfo(row) {
  return {
    user_id: row.user_id,
    net_name: row.net_name,
    real_name: row.real_name,
    gender: row.gender,
    status: row.status,
    is_admin: row.is_admin,
    is_class_admin: constants.isClassAdmin(row.user_id),
    role: row.role || 'user',
    officer_permissions: row.officer_permissions || '[]',
    officer_title: row.officer_title || '',
    info: constants.safeJsonParse(row.info_json),
    created_at: time.toISOString(row.created_at),
    last_login: time.toISOString(row.last_login),
    ban_expires_at: row.ban_expires_at || null,
    ban_reason: row.ban_reason || null
  };
}

// Helper: generate JWT payload
function buildTokenPayload(row) {
  return {
    user_id: row.user_id,
    net_name: row.net_name,
    real_name: row.real_name,
    is_admin: row.is_admin,
    is_class_admin: constants.isClassAdmin(row.user_id),
    role: row.role || 'user',
    officer_permissions: row.officer_permissions || '[]',
    officer_title: row.officer_title || '',
    gender: row.gender
  };
}

// 认证 cookie 的名字与属性统一在 middleware/auth.js 维护
// （设置 / 清除必须同一份属性，否则浏览器删不掉，留下幽灵 cookie）。
// 这里做个别名，避免多处调用点各写一遍。
var setAuthCookie = auth.setAuthCookie;

// POST /api/auth/register
router.post('/register', function(req, res) {
  try {
    var net_name = req.body.net_name;
    var real_name = req.body.real_name;
    var password = req.body.password;
    var confirm_password = req.body.confirm_password;

    // 1. Validate all fields present
    if (!net_name || !real_name || !password || !confirm_password) {
      return res.json({ code: 400, message: '请填写所有必填字段', data: null });
    }

    // 2. Check passwords match
    if (password !== confirm_password) {
      return res.json({ code: 400, message: '两次输入的密码不一致', data: null });
    }

    // 3. Check password strength
    var strengthResult = pwdUtil.checkPasswordStrength(password);
    if (!strengthResult.valid) {
      return res.json({ code: 400, message: strengthResult.message, data: null });
    }

    // 4. Check real_name in pre_records table
    var preRecord = db.prepare('SELECT * FROM pre_records WHERE real_name = ?').get(real_name);
    if (!preRecord) {
      return res.json({ code: 400, message: '该姓名不在预注册名单中', data: null });
    }

    // 5. Get user_id and gender from pre_records
    var assigned_user_id = preRecord.user_id;
    var assigned_gender = preRecord.gender;

    // 6. Check real_name not already registered
    var existingByRealName = db.prepare('SELECT user_id FROM users WHERE real_name = ?').get(real_name);
    if (existingByRealName) {
      return res.json({ code: 409, message: '该姓名已注册', data: null });
    }

    // 7. Check net_name not already taken
    var existingByNetName = db.prepare('SELECT user_id FROM users WHERE net_name = ?').get(net_name);
    if (existingByNetName) {
      return res.json({ code: 409, message: '该网名已被使用', data: null });
    }

    // 7b. Check user_id not already registered (defensive: catches stale pre_records)
    var existingByUid = db.prepare('SELECT real_name FROM users WHERE user_id = ?').get(assigned_user_id);
    if (existingByUid) {
      console.error('[Register] user_id collision: ' + assigned_user_id + ' assigned to ' + real_name + ' but already used by ' + existingByUid.real_name);
      return res.json({ code: 409, message: '该用户ID已被占用，请联系管理员处理', data: null });
    }

    // 8. Hash password and insert into users table
    var password_hash = pwdUtil.hashPassword(password);
    var is_admin = config.adminUserIds.indexOf(assigned_user_id) !== -1 ? 1 : 0;

    db.prepare(
      'INSERT INTO users (net_name, real_name, user_id, gender, password_hash, status, is_admin, info_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(net_name, real_name, assigned_user_id, assigned_gender, password_hash, 'active', is_admin, '{}');

    // 该学号若以前被删除过会留有墓碑，不清掉的话对端收到旧墓碑会把刚注册的号又删掉
    try {
      db.prepare('DELETE FROM sync_tombstones WHERE data_type = ? AND record_id = ?').run('users', assigned_user_id);
    } catch (tErr) { console.warn('[Register] 清理用户墓碑失败:', tErr.message); }

    db.prepare('UPDATE users SET updated_at = datetime(\'now\') WHERE user_id = ?').run(assigned_user_id);

    // 9. Generate JWT token
    var userRow = db.prepare('SELECT * FROM users WHERE user_id = ?').get(assigned_user_id);
    var tokenPayload = buildTokenPayload(userRow);
    var token = jwtUtil.generateToken(tokenPayload);

    // Set cookie
    setAuthCookie(res, token);

    // 10. Return user_info and token
    var user_info = buildUserInfo(userRow);

    constants.relayEvent('user_registered', {
      user_id: assigned_user_id,
      net_name: net_name,
      real_name: real_name,
      gender: assigned_gender,
      is_admin: is_admin,
      info_json: '{}',
      wechat: '',
      qq: '',
      phone: '',
      address: '',
      signature: '',
      privacy_settings: '{}',
      created_at: time.nowISO()
    });

    return res.json({ code: 200, message: '注册成功', data: { user_info: user_info, token: token } });
  } catch (err) {
    console.error('Register error:', err);
    return res.json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// POST /api/auth/login
router.post('/login', function(req, res) {
  try {
    var account = req.body.account;
    var password = req.body.password;

    // Validate fields
    if (!account || !password) {
      return res.json({ code: 400, message: '请输入账号和密码', data: null });
    }

    // 1. 查找候选用户（账号 / 学号 / 网名 / 姓名都可能匹配到多行）
    //    跨班登录会把对端用户写入本地 users 表，若与本班用户重名会命中多行；
    //    单行 .get() 无排序，可能返回对端行导致本地用户「密码错误」登不进来。
    //    因此取全部候选，按「学号精确 > 有本地密码 > 建号顺序」排序后逐个校验密码。
    var candidates = db.prepare(
      'SELECT * FROM users WHERE user_id = ? OR real_name = ? OR net_name = ?'
    ).all(account, account, account);

    if (candidates.length === 0) {
      return tryRelayLogin(account, password, res);
    }

    candidates.sort(function(a, b) {
      var aExact = a.user_id === account ? 0 : 1;
      var bExact = b.user_id === account ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      var aHasPwd = a.password_hash ? 0 : 1;
      var bHasPwd = b.password_hash ? 0 : 1;
      if (aHasPwd !== bHasPwd) return aHasPwd - bHasPwd;
      return (a.id || 0) - (b.id || 0);
    });

    var user = null;
    for (var ci = 0; ci < candidates.length; ci++) {
      if (!candidates[ci].password_hash) continue;
      // 逐行保护：单行 password_hash 损坏（历史数据/同步异常）不能让整个登录接口 500
      var okPwd = false;
      try {
        okPwd = pwdUtil.verifyPassword(password, candidates[ci].password_hash);
      } catch (pwdErr) {
        console.warn('[Login] 密码校验异常，跳过该候选：user_id=' + candidates[ci].user_id + ' err=' + pwdErr.message);
        continue;
      }
      if (okPwd) {
        user = candidates[ci];
        break;
      }
    }

    if (!user) {
      // 本地无一行密码匹配。若存在「无本地密码」的候选（跨班同步行），交给中继验证；
      // 否则说明是本班账号密码错 —— 多个同名候选时给出明确指引
      var hasNoPwdRow = false;
      for (var ni = 0; ni < candidates.length; ni++) {
        if (!candidates[ni].password_hash) { hasNoPwdRow = true; break; }
      }
      if (hasNoPwdRow) {
        // 本地确实有这个人（跨班同步过来的行）只是没密码 → 属于跨班账号，
        // 对端不可达时要如实报「对方服务器不可达」，不能说密码错。
        return tryRelayLogin(account, password, res, { crossClass: true });
      }
      var isAmbiguous = candidates.length > 1 && candidates[0].user_id !== account;
      return res.json({
        code: 401,
        message: isAmbiguous ? '密码错误（匹配到多个同名账号，建议用学号登录）' : '账号或密码错误',
        data: null
      });
    }

    // 3. Check user status (not disabled)
    if (user.status === 'disabled') {
      return res.json({ code: 403, message: '该账号已被禁用', data: null, ban_expires_at: user.ban_expires_at || null, ban_reason: user.ban_reason || null });
    }

    // 4. Update last_login
    db.prepare('UPDATE users SET last_login = datetime(\'now\'), updated_at = datetime(\'now\') WHERE user_id = ?').run(user.user_id);

    // 登录事件仅本地广播，不中继（各服务器独立管理登录状态）
    try {
      var relayBus = require('../utils/relay-bus');
      relayBus.emitLocal('user_login', {
        user_id: user.user_id,
        last_login: new Date().toISOString()
      });
    } catch (e) {}

    var tokenPayload = buildTokenPayload(user);
    var token = jwtUtil.generateToken(tokenPayload);

    // Set cookie
    setAuthCookie(res, token);

    // 6. Return user_info and token
    var user_info = buildUserInfo(user);
    // 出站 Webhook：登录事件（外部系统可做在线状态 / 考勤同步）
    require('../integrations/emit').emit('user.signed_in', {
      user_id: user.user_id,
      net_name: user.net_name || '',
      at: new Date().toISOString()
    });
    return res.json({ code: 200, message: '登录成功', data: { user_info: user_info, token: token } });
  } catch (err) {
    console.error('Login error:', err);
    return res.json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// POST /api/auth/refresh-token
router.post('/refresh-token', function(req, res) {
  try {
    // 1. Verify current token（走统一入口：Authorization 头优先，避免陈旧 cookie 覆盖）
    var token = constants.extractToken(req);
    if (!token) {
      return res.json({ code: 401, message: '未登录', data: null });
    }

    var result = jwtUtil.verifyToken(token);
    if (!result.valid) {
      return res.json({ code: 401, message: '登录已过期，请重新登录', data: null });
    }

    var decoded = result.data;

    // Verify user still exists and is not disabled
    var user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(decoded.user_id);
    if (!user) {
      return res.json({ code: 401, message: '用户不存在', data: null });
    }
    if (user.status === 'disabled') {
      return res.json({ code: 403, message: '该账号已被禁用', data: null, ban_expires_at: user.ban_expires_at || null, ban_reason: user.ban_reason || null });
    }

    // 2. Generate new token with same user info
    var tokenPayload = buildTokenPayload(user);
    var newToken = jwtUtil.generateToken(tokenPayload);

    // Set cookie
    setAuthCookie(res, newToken);

    // 3. Return token and user_info
    var user_info = buildUserInfo(user);
    return res.json({ code: 200, message: '令牌刷新成功', data: { token: newToken, user_info: user_info } });
  } catch (err) {
    console.error('Refresh token error:', err);
    return res.json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// GET /api/auth/check-status
router.get('/check-status', auth.requireAuth, function(req, res) {
  try {
    // 1. Token already verified by requireAuth middleware, req.user is set
    // 2. 用户行直接复用 requireAuth 的查询结果（req.dbUser），不再重复 SELECT。
    //    这是 100 台设备每 2~6 秒一次的最高频端点，双查询在这里是纯浪费。
    var user = req.dbUser || db.prepare('SELECT * FROM users WHERE user_id = ?').get(req.user.user_id);
    if (!user) {
      return res.json({ code: 401, message: '用户不存在', data: null });
    }
    if (user.status === 'disabled') {
      return res.json({ code: 403, message: '该账号已被禁用', data: null, ban_expires_at: user.ban_expires_at || null, ban_reason: user.ban_reason || null });
    }

    // 3. Return user_info and current token（同样走统一入口：头优先）
    var token = constants.extractToken(req);
    var user_info = buildUserInfo(user);
    if (user.is_admin !== req.user.is_admin || user.net_name !== req.user.net_name) {
      var tokenPayload = buildTokenPayload(user);
      token = jwtUtil.generateToken(tokenPayload);
      setAuthCookie(res, token);
    }
    return res.json({ code: 200, message: 'ok', data: { user_info: user_info, token: token } });
  } catch (err) {
    console.error('Check status error:', err);
    return res.json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// POST /api/auth/logout
router.post('/logout', function(req, res) {
  // 出站 Webhook：登出事件。这里不强制鉴权（登出必须永远成功），
  // 只做 best-effort 解析 token，拿不到 user_id 就不发事件。
  try {
    var authHeader = req.headers.authorization || '';
    if (authHeader.indexOf('Bearer ') === 0) {
      var payload = jwtUtil.verifyToken(authHeader.slice(7));
      if (payload && payload.user_id) {
        require('../integrations/emit').emit('user.signed_out', {
          user_id: payload.user_id,
          at: new Date().toISOString()
        });
      }
    }
  } catch (e) {
    // token 过期 / 伪造都不影响登出本身
  }
  // 用与设置时完全相同的属性清除（少一个 Path 就会删不掉 → 幽灵 cookie）
  auth.clearAuthCookie(res);
  return res.json({ code: 200, message: '已退出登录', data: null });
});

router.get('/ban-info', authMiddleware, function(req, res) {
  var userId = req.query.user_id;
  if (!userId) {
    return res.status(400).json({ code: 400, message: '缺少用户ID' });
  }
  var user = db.prepare('SELECT status, ban_expires_at, ban_reason, net_name FROM users WHERE user_id = ?').get(userId);
  if (!user) {
    return res.status(404).json({ code: 404, message: '用户不存在' });
  }
  if (user.status !== 'disabled') {
    return res.json({ code: 200, message: 'ok', data: { banned: false } });
  }
  if (user.ban_expires_at) {
    var expiresAt = new Date(user.ban_expires_at + 'Z');
    if (expiresAt <= new Date()) {
      db.prepare('UPDATE users SET status = \'active\', ban_expires_at = NULL, ban_reason = NULL WHERE user_id = ?').run(userId);
      auth.invalidateUserAuthCache(userId);
      return res.json({ code: 200, message: 'ok', data: { banned: false } });
    }
  }
  res.json({ code: 200, message: 'ok', data: { banned: true, ban_expires_at: user.ban_expires_at, ban_reason: user.ban_reason, net_name: user.net_name } });
});

// POST /api/auth/relay-verify - Internal endpoint for relay-based password verification
router.post('/relay-verify', function(req, res) {
  var relaySecret = req.headers['x-relay-secret'];
  // config.relay.secret 为空时拒绝访问（避免空字符串导致认证被绕过）
  if (!config.relay.secret || !safeCompare(relaySecret || '', config.relay.secret)) {
    return res.status(403).json({ code: 403, message: 'Forbidden' });
  }
  var account = req.body.account;
  var password = req.body.password;
  if (!account || !password) {
    return res.json({ code: 400, message: 'Missing fields', data: null });
  }
  var user = db.prepare(
    'SELECT * FROM users WHERE real_name = ? OR user_id = ? OR net_name = ?'
  ).get(account, account, account);
  if (!user || !user.password_hash) {
    return res.json({ code: 404, message: 'User not found', data: null });
  }
  if (!pwdUtil.verifyPassword(password, user.password_hash)) {
    return res.json({ code: 401, message: 'Wrong password', data: null });
  }
  return res.json({
    code: 200,
    message: 'ok',
    data: {
      user_id: user.user_id,
      net_name: user.net_name,
      real_name: user.real_name,
      gender: user.gender,
      // 必须返回 password_hash：tryRelayLogin 在 INSERT/UPDATE 时需要此字段
      // （NOT NULL 约束；undefined 会被 better-sqlite3 绑定为 NULL 导致约束失败）
      password_hash: user.password_hash,
      is_admin: user.is_admin,
      status: user.status
    }
  });
});

// 唯一名冲突消解：real_name / net_name 均有 UNIQUE 约束，共用工具实现
// 跨班登录写入对端用户时若与本班用户同名，冲突时追加班级标记（如「张伟(18班)」）
var resolveUniqueName = require('../utils/unique-name').resolveUniqueName;
var looksLikeGbkMojibake = require('../utils/mojibake-guard').looksLikeGbkMojibake;

function tryRelayLogin(account, password, res, opts) {
  // crossClass=true：本地存在该用户但没有密码（跨班同步行），必须靠对端验证。
  // 这种情况下「对端不可达」和「密码错误」表现完全不同，必须分开报——
  // 否则用户只会以为自己记错密码（2026-10-31：8i 离线 6h，8 班账号全部登不上，
  // 前端却一律提示「账号或密码错误」，排查绕了很大一圈）。
  var crossClass = !!(opts && opts.crossClass);
  // 登录校验走 authServers：与「谁主动连谁」的中继拓扑解耦（中枢节点 servers 为空，
  // 但仍要能验证叶子节点上的账号）。authServers 缺失时回退 servers。
  var RELAY_SERVERS = config.relay.authServers || config.relay.servers;
  if (!RELAY_SERVERS || RELAY_SERVERS.length === 0) {
    return res.json({ code: 401, message: '账号或密码错误', data: null });
  }

  var http = require('http');
  var https = require('https');
  var completed = false;
  var answered = false;      // 至少一个对端给出了明确答复（密码错 / 账号不存在）
  var answeredCode = 0;

  function attemptRelayVerify(relayUrl, callback) {
    var targetUrl = relayUrl.replace(/\/relay$/, '').replace(/ws:\/\//, 'http://').replace(/wss:\/\//, 'https://');
    var verifyUrl = targetUrl + '/api/auth/relay-verify';
    var urlObj;
    try { urlObj = new URL(verifyUrl); } catch (e) { return callback(null, { reachable: false, code: 0 }); }

    var postData = JSON.stringify({ account: account, password: password });
    var options = {
      hostname: urlObj.hostname,
      port: urlObj.port,
      path: urlObj.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
        'X-Relay-Secret': config.relay.secret
      },
      timeout: 5000
    };

    var client = urlObj.protocol === 'https:' ? https : http;
    var req = client.request(options, function(resp) {
      var body = '';
      resp.on('data', function(chunk) { body += chunk; });
      resp.on('end', function() {
        try {
          var result = JSON.parse(body);
          if (result.code === 200 && result.data) {
            callback(result.data, { reachable: true, code: 200 });
          } else {
            // 401/404 是「对端明确说凭证不对」，必须与「网络不通」区分开：
            // 否则用户输错密码会看到「对方班级服务器不可达」，排查方向完全跑偏。
            var code = Number(result.code) || resp.statusCode || 0;
            if (code !== 401 && code !== 404 && code !== 400) {
              console.warn('[Relay Login] 对端答复异常 ' + verifyUrl + ' code=' + code);
            }
            callback(null, { reachable: code === 401 || code === 404 || code === 400, code: code });
          }
        } catch (e) {
          callback(null, { reachable: false, code: resp.statusCode || 0 });
        }
      });
    });
    req.on('error', function(err) {
      console.warn('[Relay Login] 对端不可达: ' + verifyUrl + ' ' + ((err && err.code) || (err && err.message) || ''));
      callback(null, { reachable: false, code: 0 });
    });
    req.on('timeout', function() { console.warn('[Relay Login] 对端超时: ' + verifyUrl); req.destroy(); callback(null, { reachable: false, code: 0 }); });
    req.write(postData);
    req.end();
  }

  var pending = RELAY_SERVERS.length;
  for (var i = 0; i < RELAY_SERVERS.length; i++) {
    (function(relayUrl) {
      attemptRelayVerify(relayUrl, function(userData, meta) {
        if (completed) return;
        pending--;
        if (meta && meta.reachable) { answered = true; answeredCode = meta.code; }
        if (userData) {
          completed = true;
          // 防御：对端返回数据不完整时立即返回明确错误，避免异步回调抛错导致响应挂起
          if (!userData.user_id) {
            console.warn('[Relay Login] 对端返回缺少 user_id，已拒绝');
            return res.json({ code: 502, message: '中继登录响应异常，请联系管理员', data: null });
          }
          // 防御：旧版中继服务器未返回 password_hash 时无法落库（NOT NULL 约束）
          if (!userData.password_hash) {
            console.warn('[Relay Login] 中继服务器未返回 password_hash，请升级对端版本；user_id=' + userData.user_id);
            return res.json({ code: 500, message: '中继登录暂不可用，请联系管理员升级中继服务器', data: null });
          }
          // 落库与签发全程保护：异步回调用 {，任何异常都必须回响应，否则前端挂起等超时
          var userRow;
          try {
            var existingUser = db.prepare('SELECT user_id, net_name, real_name FROM users WHERE user_id = ?').get(userData.user_id);
            // real_name / net_name 均有 UNIQUE 约束：冲突时追加班级标记，避免写入失败
            var safeNetName = resolveUniqueName(db, userData.net_name, userData.user_id, 'net_name', '用户');
            var safeRealName = resolveUniqueName(db, userData.real_name, userData.user_id, 'real_name', '跨班用户');
            // 编码防御（2026-12 linxi_ai 事故）：对端返回的 GBK 乱码名字不覆盖本库；
            // 已有用户保留本地名字只更新密码，新用户用 user_id 兜底，管理员可后续改名。
            var badNetName = looksLikeGbkMojibake(userData.net_name);
            var badRealName = looksLikeGbkMojibake(userData.real_name);
            if (badNetName || badRealName) {
              console.warn('[Relay Login] 对端名字疑似 GBK 乱码，已拦截: user=' + userData.user_id + ' net=' + badNetName + ' real=' + badRealName);
            }
            if (!existingUser) {
              var insertNetName = badNetName ? userData.user_id : safeNetName;
              var insertRealName = badRealName ? userData.user_id : safeRealName;
              db.prepare(
                'INSERT INTO users (user_id, net_name, real_name, gender, password_hash, status, is_admin, info_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))'
              ).run(userData.user_id, insertNetName, insertRealName, userData.gender || '', userData.password_hash, userData.status || 'active', userData.is_admin || 0, '{}');
            } else {
              if (badNetName) safeNetName = existingUser.net_name;
              if (badRealName) safeRealName = existingUser.real_name;
              db.prepare('UPDATE users SET password_hash = ?, net_name = ?, real_name = ? WHERE user_id = ?')
                .run(userData.password_hash, safeNetName, safeRealName, userData.user_id);
            }
            userRow = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userData.user_id);
          } catch (relayDbErr) {
            console.error('[Relay Login] 落库失败:', relayDbErr.message);
            return res.json({ code: 500, message: '中继登录写入失败，请稍后重试', data: null });
          }
          if (userRow) {
            db.prepare('UPDATE users SET last_login = datetime(\'now\') WHERE user_id = ?').run(userRow.user_id);
            var tokenPayload = buildTokenPayload(userRow);
            var token = jwtUtil.generateToken(tokenPayload);
            setAuthCookie(res, token);
            var user_info = buildUserInfo(userRow);
            // 标记跨班登录：前端据此提示「已登录他班账号」，避免用户误以为是自己账号
            user_info.cross_class = true;
            return res.json({ code: 200, message: '登录成功', data: { user_info: user_info, token: token, cross_class: true } });
          }
          return res.json({ code: 401, message: '账号或密码错误', data: null });
        }
        if (pending === 0 && !completed) {
          completed = true;
          if (answered) {
            // 对端明确答复（账号不存在 / 密码错误）——不是网络问题，不能报「不可达」
            console.warn('[Relay Login] 对端拒绝（code=' + answeredCode + '）: account=' + account);
            return res.json({ code: 401, message: '账号或密码错误', data: null });
          }
          if (crossClass) {
            console.warn('[Relay Login] 跨班账号验证失败（对端不可达）: account=' + account);
            return res.json({
              code: 503,
              message: '这是跨班账号，需要连接对方班级服务器验证，但对方班级服务器当前不可达。请稍后再试，或联系班管检查对方班级的网络。',
              data: null
            });
          }
          return res.json({ code: 401, message: '账号或密码错误', data: null });
        }
      });
    })(RELAY_SERVERS[i]);
  }
}

module.exports = router;
