var express = require('express');
var router = express.Router();
var os = require('os');
var fs = require('fs');
var path = require('path');
var db = require('../utils/db');
var auth = require('../middleware/auth');
var time = require('../utils/time');
var constants = require('../utils/constants');
var marketService = require('../core/market-service');
var manifestLoader = require('../core/manifest-loader');

// 获取管理员的班级号（班管返回CC，班干也返回对应班级）
function getUserAdminClass(userId) {
  return constants.getAdminClass(userId);
}

// 检查管理员是否能操作指定用户（班管只能操作本班用户，班干通过前缀匹配）
function canAdminManageUser(adminUserId, targetUserId) {
  // 开发者账号 / 机器人管理员拥有全部管理权限：这类账号没有班号，不参与班级比对
  if (constants.isSystemAdmin(adminUserId)) return true;
  var adminClass = getUserAdminClass(adminUserId);
  if (!adminClass) {
    // 班干或其他授权用户：通过 user_id 班级前缀判断
    if (adminUserId && adminUserId.length >= 4 && targetUserId && targetUserId.length >= 4) {
      return adminUserId.substring(2, 4) === targetUserId.substring(2, 4);
    }
    return false;
  }
  // 班管只能操作本班用户
  if (targetUserId && targetUserId.length >= 4) {
    return targetUserId.substring(2, 4) === adminClass;
  }
  return false;
}

// All admin routes require auth + admin

// 策略 id -> 名称映射（用户列表展示用；表不存在时返回空映射）
function buildAiPolicyLabelMap() {
  var map = {};
  try {
    var rows = db.prepare('SELECT id, label FROM ai_policies').all();
    for (var i = 0; i < rows.length; i++) map[rows[i].id] = rows[i].label;
  } catch (e) {}
  return map;
}

router.use(auth.requireAuth);
router.use(auth.requireAdmin);

// Helper: log admin action
function logAction(adminId, action, target, detail) {
  try {
    var stmt = db.prepare("INSERT INTO admin_logs (admin_id, action, target, detail, created_at) VALUES (?, ?, ?, ?, datetime('now'))");
    stmt.run(adminId, action, target || '', detail || '');
    // 自动清除超过1000条的旧日志
    try {
      var count = db.prepare('SELECT COUNT(*) as total FROM admin_logs').get().total;
      if (count > 1000) {
        db.prepare('DELETE FROM admin_logs WHERE id IN (SELECT id FROM admin_logs ORDER BY created_at ASC LIMIT ?)').run(count - 1000);
      }
    } catch (e) {
      // ignore cleanup errors
    }
  } catch (e) {
    console.error('Failed to log admin action:', e.message);
  }
}

/**
 * 推送账号状态变更（封禁/解封）到目标设备。
 *
 * 双通道投递，保证「及时」与「必达」兼得：
 *   1. 实时通道：沿用既有的 account_banned 消息，在线设备秒级生效；
 *   2. 信箱通道：同时写入 device_commands，设备离线时也不会丢 ——
 *      上线/重连后补拉执行。这正是修复「有些设备收到不及时」的关键：
 *      此前只走通道 1，设备若在推送瞬间处于 WS 重连窗口或 X5 poll 未注册，
 *      sendToClient() 会静默丢弃且永不补发。
 *
 * 两条通道语义幂等（都是「把状态设为 X」），设备收到两份也不会出问题。
 */
function pushAccountStatus(userIds, status, reason, banExpiresAt, operatorId) {
  var ids = Array.isArray(userIds) ? userIds : [userIds];
  var clean = [];
  for (var i = 0; i < ids.length; i++) {
    var u = String(ids[i] || '').trim();
    if (u && clean.indexOf(u) === -1) clean.push(u);
  }
  if (clean.length === 0) return;

  // 通道 2：信箱（含跨服务器中继 + 尽力实时推送）
  try {
    var deviceCommands = require('../services/device-commands');
    deviceCommands.dispatch(clean, 'account_status', {
      status: status,
      reason: status === 'disabled' ? (reason || '') : '',
      ban_expires_at: status === 'disabled' ? (banExpiresAt || null) : null
    }, { createdBy: operatorId || '' });
  } catch (e) {
    console.error('[Admin] account status command enqueue failed:', e.message);
  }

  // 通道 1：既有实时消息（在线设备立即生效，兼容旧客户端）
  try {
    var chatServer = require('../ws/chat-server');
    for (var k = 0; k < clean.length; k++) {
      chatServer.sendToClient(clean[k], {
        type: 'account_banned',
        status: status,
        reason: status === 'disabled' ? (reason || '') : '',
        ban_expires_at: status === 'disabled' ? (banExpiresAt || null) : null
      });
    }
  } catch (e) {
    console.error('[Admin] account status live push failed:', e.message);
  }
}

// GET /api/admin/users - User list with pagination and search
router.get('/users', auth.requirePermission('manage_users'), function(req, res) {
  var page = parseInt(req.query.page) || 1;
  var limit = parseInt(req.query.limit) || 20;
  var search = req.query.search || '';
  var status = req.query.status || '';
  var classFilter = req.query.class || ''; // 班级过滤
  var adminUserId = req.user ? req.user.user_id : '';

  if (page < 1) page = 1;
  if (limit < 1) limit = 20;
  if (limit > 10000) limit = 10000;

  var offset = (page - 1) * limit;
  var whereClause = 'WHERE 1=1';
  var params = [];

  // 班级管理员只能看本班用户
  var adminClass = getUserAdminClass(adminUserId);
  if (adminClass) {
    // 班管：只看本班用户 (YYCCXX 格式，CC = adminClass)
    whereClause += ' AND u.user_id LIKE ?';
    params.push('__' + adminClass + '%');
  } else if (req.user && req.user.role === 'officer') {
    // 班干：通过 user_id 班级前缀过滤本班（YYCCNN 取第 3-4 位为班号）
    var officerClass = req.user.user_id.substring(2, 4);
    whereClause += ' AND u.user_id LIKE ?';
    params.push('__' + officerClass + '%');
  } else if (classFilter) {
    // 超管/其他：可按班级筛选查看
    whereClause += ' AND u.user_id LIKE ?';
    params.push('__' + classFilter + '%');
  }

  if (search) {
    whereClause += ' AND (u.net_name LIKE ? OR u.real_name LIKE ? OR u.user_id LIKE ?)';
    params.push('%' + search + '%', '%' + search + '%', '%' + search + '%');
  }

  if (status) {
    whereClause += ' AND u.status = ?';
    params.push(status);
  }

  // 修复 LIKE 参数中的占位符
  var cohortPrefix = (process.env.COHORT || '25');
  var fixedParams = params.map(function(p) {
    if (typeof p === 'string' && p.indexOf('__') === 0) {
      return cohortPrefix + p.substring(2);
    }
    return p;
  });

  var countStmt = db.prepare('SELECT COUNT(*) as total FROM users u ' + whereClause);
  var countResult = countStmt.get.apply(countStmt, fixedParams);
  var total = countResult.total;

  var dataStmt = db.prepare(
    'SELECT u.id, u.net_name, u.real_name, u.user_id, u.gender, u.status, u.is_admin, u.role, u.officer_title, u.officer_permissions, u.ban_expires_at, u.ban_reason, u.info_json, u.created_at, u.last_login, ' +
    'COALESCE(s.ai_settings_json, \'{}\') as ai_settings_json ' +
    'FROM users u LEFT JOIN user_settings s ON u.user_id = s.user_id ' +
    whereClause + ' ORDER BY u.created_at DESC LIMIT ? OFFSET ?'
  );
  var dataParams = fixedParams.concat([limit, offset]);
  var users = dataStmt.all.apply(dataStmt, dataParams);
  var aiPolicyLabelMap = buildAiPolicyLabelMap();

  for (var i = 0; i < users.length; i++) {
    if (users[i].created_at) users[i].created_at = time.toISOString(users[i].created_at);
    if (users[i].last_login) users[i].last_login = time.toISOString(users[i].last_login);
    if (users[i].ban_expires_at) users[i].ban_expires_at = time.toISOString(users[i].ban_expires_at);
    users[i].is_admin = users[i].is_admin ? true : false;
    users[i].is_class_admin = constants.isClassAdmin(String(users[i].user_id));
    try {
      users[i].info = JSON.parse(users[i].info_json || '{}');
    } catch (infoErr) {
      users[i].info = {}; // 单条损坏不阻断整个用户列表
    }
    delete users[i].info_json;
    try {
      var aiSettings = JSON.parse(users[i].ai_settings_json || '{}');
      users[i].ai_model = aiSettings.model || '';
      users[i].ai_policy = aiSettings.policy_id || '';
      users[i].ai_policy_label = aiPolicyLabelMap[users[i].ai_policy] || '';
    } catch (e) {
      users[i].ai_model = '';
      users[i].ai_policy = '';
      users[i].ai_policy_label = '';
    }
    delete users[i].ai_settings_json;
    // 统一解析 officer_permissions 为数组
    try {
      users[i].officer_permissions = JSON.parse(users[i].officer_permissions || '[]');
    } catch (e) {
      users[i].officer_permissions = [];
    }
  }

  res.json({
    code: 200,
    message: 'ok',
    data: {
      users: users,
      total: total,
      page: page,
      limit: limit
    }
  });
});

// PATCH /api/admin/users/:id/status - Enable/disable user
router.patch('/users/:id/status', auth.requirePermission('manage_users'), function(req, res) {
  var userId = req.params.id;
  var newStatus = req.body.status;
  var reason = req.body.reason || '';
  var duration = req.body.duration || 0;
  var adminUserId = req.user ? req.user.user_id : '';

  if (!newStatus || (newStatus !== 'active' && newStatus !== 'disabled')) {
    return res.status(400).json({ code: 400, message: '无效的状态值' });
  }

  // 班管权限检查
  var targetUser = db.prepare('SELECT is_admin, role, user_id FROM users WHERE id = ?').get(userId);
  if (!targetUser) return res.status(404).json({ code: 404, message: '用户不存在' });
  if (!canAdminManageUser(adminUserId, targetUser.user_id)) {
    return res.status(403).json({ code: 403, message: '无权操作其他班级用户' });
  }

  // 班管无法被封禁
  if (newStatus === 'disabled') {
    if (targetUser && constants.isClassAdmin(String(targetUser.user_id))) {
      return res.status(403).json({ code: 403, message: '无法封禁班管' });
    }
  }

  var banExpiresAt = null;
  if (newStatus === 'disabled' && duration > 0) {
    banExpiresAt = new Date(Date.now() + duration * 60000).toISOString().replace('T', ' ').substring(0, 19);
  }

  var stmt;
  if (newStatus === 'disabled') {
    stmt = db.prepare('UPDATE users SET status = ?, ban_expires_at = ?, ban_reason = ?, updated_at = datetime(\'now\') WHERE id = ?');
    stmt.run(newStatus, banExpiresAt, reason, userId);
  } else {
    stmt = db.prepare('UPDATE users SET status = ?, ban_expires_at = NULL, ban_reason = NULL, updated_at = datetime(\'now\') WHERE id = ?');
    stmt.run(newStatus, userId);
  }
  // 鉴权缓存立即失效：否则该用户最多 5s 内仍能以旧状态访问（封禁不生效的错觉）
  auth.invalidateUserAuthCache(targetUser.user_id);

  var result = stmt;
  if (!result) {
    return res.status(404).json({ code: 404, message: '用户不存在' });
  }

  var targetUser = db.prepare('SELECT user_id FROM users WHERE id = ?').get(userId);

  try {
    var relayBus = require('../utils/relay-bus');
    // 管理操作需同步到远程服务器，确保跨服务器用户状态一致
    relayBus.emit('admin_user_status_changed', {
      user_id: targetUser.user_id,
      status: newStatus,
      reason: reason,
      ban_expires_at: banExpiresAt
    });
  } catch (e) { console.error('[Admin] Broadcast event failed:', e.message); }

  // 推送到目标设备：实时通道 + 指令信箱（离线设备上线后自动补执行）
  if (targetUser) {
    pushAccountStatus(
      [targetUser.user_id],
      newStatus,
      reason,
      banExpiresAt,
      req.user ? req.user.user_id : ''
    );
  }

  logAction(req.user.user_id, newStatus === 'disabled' ? 'disable_user' : 'enable_user', targetUser ? targetUser.user_id : userId, reason || (newStatus === 'disabled' ? 'Banned for ' + (duration > 0 ? duration + ' minutes' : 'permanently') : 'Manually enabled'));

  res.json({ code: 200, message: '状态更新成功' });
});

// POST /api/admin/users/batch-status - 一键批量启用/封禁本班用户（排除班管）
// 仅供班管与拥有 manage_users 权限的班干调用，作用范围限定为本班用户
router.post('/users/batch-status', auth.requirePermission('manage_users'), function(req, res) {
  var newStatus = req.body.status;
  var reason = req.body.reason || '批量操作';
  var duration = req.body.duration || 0;
  var adminUserId = req.user ? req.user.user_id : '';

  if (!newStatus || (newStatus !== 'active' && newStatus !== 'disabled')) {
    return res.status(400).json({ code: 400, message: '无效的状态值' });
  }

  // 确定操作范围：班管按 adminClass，班干按 user_id 班级前缀
  var adminClass = getUserAdminClass(adminUserId);
  var targetClass = adminClass;
  if (!targetClass && req.user && req.user.role === 'officer') {
    targetClass = req.user.user_id.substring(2, 4);
  }
  if (!targetClass) {
    return res.status(403).json({ code: 403, message: '无法确定操作班级范围' });
  }

  // 查询本班所有用户（user_id 格式 YYCCNN，前缀 = 届号 + 班号）
  var cohortPrefix = (process.env.COHORT || '25');
  var likePattern = cohortPrefix + targetClass + '%';
  var users = db.prepare(
    'SELECT id, user_id, net_name, real_name, status FROM users WHERE user_id LIKE ?'
  ).all(likePattern);

  // 排除班管（班管不可被封禁/启用）
  var targets = [];
  for (var i = 0; i < users.length; i++) {
    if (!constants.isClassAdmin(String(users[i].user_id))) {
      targets.push(users[i]);
    }
  }

  if (targets.length === 0) {
    return res.json({ code: 200, message: '没有可操作的用户', data: { affected: 0, status: newStatus } });
  }

  // 计算封禁到期时间
  var banExpiresAt = null;
  if (newStatus === 'disabled' && duration > 0) {
    banExpiresAt = new Date(Date.now() + duration * 60000).toISOString().replace('T', ' ').substring(0, 19);
  }

  // 预编译更新语句（批量复用）
  var updateStmt;
  if (newStatus === 'disabled') {
    updateStmt = db.prepare('UPDATE users SET status = ?, ban_expires_at = ?, ban_reason = ?, updated_at = datetime(\'now\') WHERE id = ?');
  } else {
    updateStmt = db.prepare('UPDATE users SET status = ?, ban_expires_at = NULL, ban_reason = NULL, updated_at = datetime(\'now\') WHERE id = ?');
  }

  // 懒加载 WebSocket 与中继总线（容错）
  var chatServer = null;
  try { chatServer = require('../ws/chat-server'); } catch (e) {}
  var relayBus = null;
  try { relayBus = require('../utils/relay-bus'); } catch (e) {}

  var affected = 0;
  for (var j = 0; j < targets.length; j++) {
    var t = targets[j];
    if (newStatus === 'disabled') {
      updateStmt.run(newStatus, banExpiresAt, reason, t.id);
    } else {
      updateStmt.run(newStatus, t.id);
    }
    auth.invalidateUserAuthCache(t.user_id);
    affected++;

    // 实时通知 + 指令信箱（离线设备上线后自动补执行）
    pushAccountStatus(
      [t.user_id],
      newStatus,
      reason,
      banExpiresAt,
      req.user ? req.user.user_id : ''
    );

    // 同步到远程服务器，确保跨服务器用户状态一致
    if (relayBus) {
      try {
        relayBus.emit('admin_user_status_changed', {
          user_id: t.user_id,
          status: newStatus,
          reason: newStatus === 'disabled' ? reason : '',
          ban_expires_at: newStatus === 'disabled' ? banExpiresAt : null
        });
      } catch (e) {}
    }
  }

  logAction(
    req.user.user_id,
    newStatus === 'disabled' ? 'batch_disable_users' : 'batch_enable_users',
    targetClass + '班',
    '批量' + (newStatus === 'disabled' ? '封禁' : '启用') + ' ' + affected + ' 人（排除班管）' + (newStatus === 'disabled' ? '，原因：' + reason : '')
  );

  res.json({ code: 200, message: '批量操作成功', data: { affected: affected, status: newStatus } });
});

// POST /api/admin/users/bulk-status - 按显式名单批量改状态（仅系统管理员）
// 与 /users/batch-status 的区别：作用范围由调用方给出的 user_ids 决定，不做班级限定，
// 因此可表达「全体」这类跨班批量动作（林晞代理的 all / all_except_<用户> 走这里）。
// 硬性护栏（与单用户 PATCH 语义一致，且绝不放开）：
//   - 只允许 isSystemAdmin 调用（班管/班干即便有 manage_users 也只能用按班版本）；
//   - 始终跳过 is_admin=1 的账号（含机器人自己）——避免把管理员锁在门外；
//   - 封禁时始终跳过班管（constants.isClassAdmin）。
// 单请求内串行 UPDATE + 逐条 WS 广播，避免上百次串行 PATCH 把调用方超时打爆。
router.post('/users/bulk-status', auth.requirePermission('manage_users'), function(req, res) {
  var callerId = req.user ? req.user.user_id : '';
  if (!constants.isSystemAdmin(callerId)) {
    return res.status(403).json({ code: 403, message: '仅系统管理员可按名单批量操作' });
  }

  var newStatus = req.body.status;
  if (!newStatus || (newStatus !== 'active' && newStatus !== 'disabled')) {
    return res.status(400).json({ code: 400, message: '无效的状态值' });
  }
  // 空原因保持空串，与单用户 PATCH /users/:id/status 的语义一致
  // （relay 的 user_ban 在管理员没给原因时传的就是空串）。别沿用旧按班版本的
  // '批量操作' 兜底 —— 那会把「无原因」写成一句假原因，覆盖掉用户原本的字段。
  var reason = req.body.reason || '';
  var duration = req.body.duration || 0;
  var rawIds = Array.isArray(req.body.user_ids) ? req.body.user_ids : [];
  if (!rawIds.length) {
    return res.status(400).json({ code: 400, message: '缺少 user_ids' });
  }
  if (rawIds.length > 500) {
    return res.status(400).json({ code: 400, message: '一次最多 500 个用户' });
  }

  var banExpiresAt = null;
  if (newStatus === 'disabled' && duration > 0) {
    banExpiresAt = new Date(Date.now() + duration * 60000).toISOString().replace('T', ' ').substring(0, 19);
  }

  var updateStmt;
  if (newStatus === 'disabled') {
    updateStmt = db.prepare('UPDATE users SET status = ?, ban_expires_at = ?, ban_reason = ?, updated_at = datetime(\'now\') WHERE id = ?');
  } else {
    updateStmt = db.prepare('UPDATE users SET status = ?, ban_expires_at = NULL, ban_reason = NULL, updated_at = datetime(\'now\') WHERE id = ?');
  }

  var chatServer = null;
  try { chatServer = require('../ws/chat-server'); } catch (e) {}
  var relayBus = null;
  try { relayBus = require('../utils/relay-bus'); } catch (e) {}

  var selectStmt = db.prepare('SELECT id, user_id, is_admin FROM users WHERE user_id = ?');
  var affected = 0;
  var failed = [];
  var okIds = [];

  for (var i = 0; i < rawIds.length; i++) {
    var uid = String(rawIds[i] == null ? '' : rawIds[i]).trim();
    if (!uid) { failed.push({ target: '', message: '空学号' }); continue; }

    var row = selectStmt.get(uid);
    if (!row) { failed.push({ target: uid, message: '用户不存在' }); continue; }
    if (row.is_admin === 1) { failed.push({ target: uid, message: '管理员账号不可批量改状态' }); continue; }
    if (newStatus === 'disabled' && constants.isClassAdmin(String(row.user_id))) {
      failed.push({ target: uid, message: '无法封禁班管' }); continue;
    }

    if (newStatus === 'disabled') {
      updateStmt.run(newStatus, banExpiresAt, reason, row.id);
    } else {
      updateStmt.run(newStatus, row.id);
    }
    auth.invalidateUserAuthCache(row.user_id);
    affected++;
    okIds.push(row.user_id);

    // 实时通知 + 指令信箱（离线设备上线后自动补执行）
    pushAccountStatus(
      [row.user_id],
      newStatus,
      reason,
      banExpiresAt,
      req.user ? req.user.user_id : ''
    );
    if (relayBus) {
      try {
        relayBus.emit('admin_user_status_changed', {
          user_id: row.user_id,
          status: newStatus,
          reason: newStatus === 'disabled' ? reason : '',
          ban_expires_at: newStatus === 'disabled' ? banExpiresAt : null
        });
      } catch (e) {}
    }
  }

  logAction(
    callerId,
    newStatus === 'disabled' ? 'bulk_disable_users' : 'bulk_enable_users',
    // 审计目标带上具体学号（超 30 人只记前 30 + 省略计数），否则「批量封了谁」事后无从追溯
    okIds.slice(0, 30).join(',') + (okIds.length > 30 ? ' 等 ' + okIds.length + ' 人' : ''),
    '按名单批量' + (newStatus === 'disabled' ? '封禁' : '启用') + ' ' + affected + '/' + rawIds.length +
      ' 人' + (newStatus === 'disabled' ? '，原因：' + reason + (banExpiresAt ? '，至 ' + banExpiresAt : '（永久）') : '')
  );

  res.json({
    code: 200,
    message: '批量状态更新完成',
    data: { affected: affected, total: rawIds.length, failed: failed }
  });
});

router.get('/users/:id/ban-info', function(req, res) {
  var userId = req.params.id;
  var user = db.prepare('SELECT status, ban_expires_at, ban_reason FROM users WHERE id = ?').get(userId);
  if (!user) {
    return res.status(404).json({ code: 404, message: '用户不存在' });
  }
  res.json({ code: 200, message: 'ok', data: user });
});

router.patch('/users/:id', function(req, res) {
  var userId = req.params.id;
  var updates = req.body;
  var adminUserId = req.user ? req.user.user_id : '';

  // 班管权限检查
  var targetUser = db.prepare('SELECT user_id FROM users WHERE id = ?').get(userId);
  if (!targetUser) return res.status(404).json({ code: 404, message: '用户不存在' });
  if (!canAdminManageUser(adminUserId, targetUser.user_id)) {
    return res.status(403).json({ code: 403, message: '无权操作其他班级用户' });
  }

  var fields = [];
  var values = [];

  var allowedFields = ['net_name', 'real_name', 'gender'];
  for (var i = 0; i < allowedFields.length; i++) {
    var field = allowedFields[i];
    if (updates[field] !== undefined) {
      fields.push(field + ' = ?');
      values.push(updates[field]);
    }
  }

  if (updates.is_admin !== undefined) {
    if (!constants.isClassAdmin(req.user.user_id) && req.user.is_admin !== 1) {
      return res.status(403).json({ code: 403, message: '无权修改管理员角色' });
    }
    fields.push('is_admin = ?');
    values.push(updates.is_admin ? 1 : 0);
    if (!updates.is_admin) {
      fields.push('role = ?');
      values.push('user');
      fields.push('officer_permissions = ?');
      values.push('[]');
      fields.push('officer_title = ?');
      values.push('');
    }
  }

  if (req.body.info !== undefined) {
    var infoToSave = req.body.info;
    // 仅班管可修改超能岛浏览器权限（防御纵深）
    if (!constants.isClassAdmin(req.user.user_id)) {
      var currentRow = db.prepare('SELECT info_json FROM users WHERE id = ?').get(userId);
      var currentInfo = {};
      try { currentInfo = JSON.parse((currentRow && currentRow.info_json) || '{}'); } catch (e) {}
      infoToSave = Object.assign({}, infoToSave, { browser_enabled: currentInfo.browser_enabled });
    }
    fields.push('info_json = ?');
    values.push(JSON.stringify(infoToSave));
  }

  if (fields.length === 0) {
    return res.status(400).json({ code: 400, message: '无有效更新字段' });
  }

  fields.push('updated_at = datetime(\'now\')');
  values.push(userId);

  var stmt = db.prepare('UPDATE users SET ' + fields.join(', ') + ' WHERE id = ?');
  var result = stmt.run.apply(stmt, values);

  if (result.changes === 0) {
    return res.status(404).json({ code: 404, message: '用户不存在' });
  }

  var targetUser = db.prepare('SELECT user_id FROM users WHERE id = ?').get(userId);
  if (targetUser) {
    auth.invalidateUserAuthCache(targetUser.user_id);
    try {
      var relayBus = require('../utils/relay-bus');
      var updatedUser = db.prepare('SELECT * FROM users WHERE user_id = ?').get(targetUser.user_id);
      relayBus.emit('user_profile_updated', {
        user_id: targetUser.user_id,
        net_name: updatedUser ? updatedUser.net_name : updates.net_name,
        real_name: updatedUser ? updatedUser.real_name : updates.real_name,
        gender: updatedUser ? updatedUser.gender : updates.gender,
        info_json: updatedUser ? updatedUser.info_json : undefined,
        wechat: updatedUser ? updatedUser.wechat : undefined,
        qq: updatedUser ? updatedUser.qq : undefined,
        phone: updatedUser ? updatedUser.phone : undefined,
        address: updatedUser ? updatedUser.address : undefined,
        signature: updatedUser ? updatedUser.signature : undefined,
        privacy_settings: updatedUser ? updatedUser.privacy_settings : undefined
      });
    } catch (e) { console.error('[Admin] Broadcast event failed:', e.message); }
    if (updates.is_admin !== undefined) {
      try {
        var relayBus2 = require('../utils/relay-bus');
        // 只同步「是不是管理员」，不要伪造账号状态。
        // 旧实现把 status 写成 admin_promoted / admin_demoted，对端会照原样落库，
        // 用户因此不再是 active —— 钱包选人看不到、转账报「没找到这个学号」，
        // 连跨班收款都会被判「不是有效用户」（2026-11-05 班管转不了账的根因）。
        relayBus2.emit('admin_user_status_changed', {
          user_id: targetUser.user_id,
          is_admin: !!updates.is_admin
        });
      } catch (e) { console.error('[Admin] Broadcast event failed:', e.message); }
    }
  }

  logAction(req.user.user_id, 'edit_user', targetUser ? targetUser.user_id : userId, JSON.stringify(updates));

  res.json({ code: 200, message: '用户信息已更新' });
});

// POST /users/:id/reset-password —— 管理员重置用户密码
// 不传 password 时自动生成 8 位临时密码（避开易混字符），返回给管理员转告学生。
// 背景：学生忘记密码时此前无任何找回手段，是「登不上去」的最常见原因。
router.post('/users/:id/reset-password', auth.requirePermission('manage_users'), function(req, res) {
  var userId = req.params.id;
  var pwdUtil = require('../utils/password');
  var target = db.prepare('SELECT user_id, real_name, net_name FROM users WHERE id = ?').get(userId);
  if (!target) return res.status(404).json({ code: 404, message: '用户不存在' });
  if (!canAdminManageUser(req.user.user_id, target.user_id)) {
    return res.status(403).json({ code: 403, message: '无权操作其他班级用户' });
  }

  var newPassword = String(req.body.password || '').trim();
  var generated = false;
  if (!newPassword) {
    var crypto = require('crypto');
    var upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    var lower = 'abcdefghijkmnpqrstuvwxyz';
    var digit = '23456789';
    var all = upper + lower + digit;
    // 首位保证字母，含大小写与数字，长度 10 位
    newPassword = upper[crypto.randomInt(upper.length)] + lower[crypto.randomInt(lower.length)] + digit[crypto.randomInt(digit.length)];
    for (var i = 3; i < 10; i++) newPassword += all[crypto.randomInt(all.length)];
    generated = true;
  }

  var strength = pwdUtil.checkPasswordStrength(newPassword);
  if (!strength.valid) {
    return res.status(400).json({ code: 400, message: strength.message });
  }

  db.prepare('UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?')
    .run(pwdUtil.hashPassword(newPassword), userId);

  logAction(req.user.user_id, 'reset_password', target.user_id, generated ? '重置密码（自动生成）' : '重置密码（管理员指定）');
  console.log('[Admin] 重置密码: ' + target.user_id + ' by ' + req.user.user_id + (generated ? ' (generated)' : ''));

  return res.json({
    code: 200,
    message: '密码已重置',
    data: {
      user_id: target.user_id,
      real_name: target.real_name,
      net_name: target.net_name,
      temp_password: newPassword,
      generated: generated
    }
  });
});

// DELETE /api/admin/users/:id - Delete user
router.delete('/users/:id', auth.requirePermission('manage_users'), function(req, res) {
  var userId = req.params.id;
  var adminUserId = req.user ? req.user.user_id : '';

  // Get user info before deletion for logging
  var getStmt = db.prepare('SELECT user_id, net_name, real_name, is_admin FROM users WHERE id = ?');
  var user = getStmt.get(userId);

  if (!user) return res.status(404).json({ code: 404, message: '用户不存在' });

  // 班管权限检查
  if (!canAdminManageUser(adminUserId, user.user_id)) {
    return res.status(403).json({ code: 403, message: '无权操作其他班级用户' });
  }

  // 班管无法被删除
  if (constants.isClassAdmin(String(user.user_id))) {
    return res.status(403).json({ code: 403, message: '无法删除班管' });
  }

  // Delete user
  var deleteStmt = db.prepare('DELETE FROM users WHERE id = ?');
  deleteStmt.run(userId);

  // 本地同样要清干净附属行：与 relay-handlers 的 user_deleted 处理保持一致。
  // 此前只删 users 行，user_settings/user_experience 成孤儿，还会被中继同步
  // 用旧 updated_at 带回到对端，表现为「删了又出现」。
  ['user_settings', 'user_experience', 'community_likes', 'community_bookmarks'].forEach(function (t) {
    try { db.prepare('DELETE FROM ' + t + ' WHERE user_id = ?').run(user.user_id); } catch (e) {}
  });

  // 记录墓碑，确保追赶同步时传播删除操作
  try {
    var relaySync = require('../utils/relay-sync');
    relaySync.recordTombstone('users', user.user_id);
  } catch (e) {}

  // 删除操作需同步到远程服务器
  try {
    var relayBus = require('../utils/relay-bus');
    relayBus.emit('user_deleted', {
      user_id: user.user_id
    });
  } catch (e) { console.error('[Admin] Broadcast event failed:', e.message); }

  logAction(req.user.user_id, 'delete_user', user.user_id, 'Deleted user: ' + user.net_name + ' (' + user.real_name + ')');

  res.json({ code: 200, message: '用户已删除' });
});

var VALID_OFFICER_PERMISSIONS = [
  'manage_broadcast',
  'manage_resources',
  'view_logs',
  'manage_chat',
  'manage_community',
  'manage_users',
  'manage_announcements',
  'manage_app_control',
  'manage_big_text'
];

router.get('/officers', function(req, res) {
  try {
    var officers = db.prepare(
      'SELECT user_id, net_name, real_name, role, officer_permissions, officer_title, created_at FROM users WHERE role = ?'
    ).all('officer');
    for (var i = 0; i < officers.length; i++) {
      try {
        officers[i].officer_permissions = JSON.parse(officers[i].officer_permissions || '[]');
      } catch (e) {
        officers[i].officer_permissions = [];
      }
    }
    res.json({ code: 200, message: 'ok', data: officers });
  } catch (e) {
    res.status(500).json({ code: 500, message: '获取班干列表失败' });
  }
});

router.post('/officers', function(req, res) {
  if (!constants.isClassAdmin(req.user.user_id) && req.user.is_admin !== 1) {
    return res.status(403).json({ code: 403, message: '无权操作' });
  }
  var userId = req.body.user_id;
  var permissions = req.body.permissions || [];
  var title = req.body.title || '';
  if (!userId) {
    return res.status(400).json({ code: 400, message: '缺少用户ID' });
  }
  // 班管只能操作本班用户
  if (!canAdminManageUser(req.user.user_id, userId)) {
    return res.status(403).json({ code: 403, message: '无权操作其他班级用户' });
  }
  var filteredPerms = permissions.filter(function(p) {
    return VALID_OFFICER_PERMISSIONS.indexOf(p) !== -1;
  });
  try {
    var user = db.prepare('SELECT user_id, is_admin FROM users WHERE user_id = ?').get(userId);
    if (!user) {
      return res.status(404).json({ code: 404, message: '用户不存在' });
    }
    if (user.is_admin === 1) {
      return res.status(400).json({ code: 400, message: '管理员不能设为班干' });
    }
    db.prepare('UPDATE users SET role = ?, officer_permissions = ?, officer_title = ? WHERE user_id = ?')
      .run('officer', JSON.stringify(filteredPerms), title, userId);
    auth.invalidateUserAuthCache(userId);
    logAction(req.user.user_id, 'set_officer', userId, 'Title: ' + title + ', Permissions: ' + filteredPerms.join(','));
    try {
      var cs = require('../ws/chat-server');
      cs.sendToClient(userId, { type: 'officer_permissions_changed', user_id: userId, role: 'officer', permissions: filteredPerms, title: title });
    } catch (e2) {}
    res.json({ code: 200, message: '班干设置成功' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '设置班干失败' });
  }
});

router.delete('/officers/:userId', function(req, res) {
  if (!constants.isClassAdmin(req.user.user_id) && req.user.is_admin !== 1) {
    return res.status(403).json({ code: 403, message: '无权操作' });
  }
  var userId = req.params.userId;
  // 班管只能操作本班用户
  if (!canAdminManageUser(req.user.user_id, userId)) {
    return res.status(403).json({ code: 403, message: '无权操作其他班级用户' });
  }
  try {
    db.prepare('UPDATE users SET role = ?, officer_permissions = ?, officer_title = ? WHERE user_id = ?')
      .run('user', '[]', '', userId);
    auth.invalidateUserAuthCache(userId);
    logAction(req.user.user_id, 'remove_officer', userId, '');
    try {
      var cs2 = require('../ws/chat-server');
      cs2.sendToClient(userId, { type: 'officer_permissions_changed', user_id: userId, role: 'user', permissions: [], title: '' });
    } catch (e3) {}
    res.json({ code: 200, message: '班干已移除' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '移除班干失败' });
  }
});

router.patch('/officers/:userId/permissions', function(req, res) {
  if (!constants.isClassAdmin(req.user.user_id) && req.user.is_admin !== 1) {
    return res.status(403).json({ code: 403, message: '无权操作' });
  }
  var userId = req.params.userId;
  // 班管只能操作本班用户
  if (!canAdminManageUser(req.user.user_id, userId)) {
    return res.status(403).json({ code: 403, message: '无权操作其他班级用户' });
  }
  var permissions = req.body.permissions || [];
  var title = req.body.title;
  var filteredPerms = permissions.filter(function(p) {
    return VALID_OFFICER_PERMISSIONS.indexOf(p) !== -1;
  });
  try {
    if (title !== undefined) {
      db.prepare('UPDATE users SET officer_permissions = ?, officer_title = ? WHERE user_id = ?')
        .run(JSON.stringify(filteredPerms), title, userId);
    } else {
      db.prepare('UPDATE users SET officer_permissions = ? WHERE user_id = ?')
        .run(JSON.stringify(filteredPerms), userId);
    }
    auth.invalidateUserAuthCache(userId);
    logAction(req.user.user_id, 'update_officer_perms', userId, 'Title: ' + (title || '') + ', Permissions: ' + filteredPerms.join(','));
    try {
      var cs3 = require('../ws/chat-server');
      cs3.sendToClient(userId, { type: 'officer_permissions_changed', user_id: userId, role: 'officer', permissions: filteredPerms, title: title !== undefined ? title : undefined });
    } catch (e4) {}
    res.json({ code: 200, message: '权限更新成功' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '权限更新失败' });
  }
});

router.get('/available-officers', function(req, res) {
  try {
    var sql = 'SELECT user_id, net_name, real_name FROM users WHERE role != ? AND is_admin = 0 AND status = ?';
    var sqlParams = ['officer', 'active'];
    // 班管/班干只能看本班用户
    var adminClass = getUserAdminClass(req.user.user_id);
    if (adminClass) {
      sql += ' AND user_id LIKE ?';
      sqlParams.push('__' + adminClass + '%');
    } else if (req.user && req.user.role === 'officer') {
      var officerClass = req.user.user_id.substring(2, 4);
      sql += ' AND user_id LIKE ?';
      sqlParams.push('__' + officerClass + '%');
    }
    // cohortPrefix 修复：将 __CC% 转为 YYCC%
    var cohortPrefix = (process.env.COHORT || '25');
    sqlParams = sqlParams.map(function(p) {
      if (typeof p === 'string' && p.indexOf('__') === 0) return cohortPrefix + p.substring(2);
      return p;
    });
    var stmt = db.prepare(sql);
    var users = stmt.all.apply(stmt, sqlParams);
    res.json({ code: 200, message: 'ok', data: users });
  } catch (e) {
    res.status(500).json({ code: 500, message: '获取用户列表失败' });
  }
});

// ======== Announcements ========

// 公告变更实时推送：在线设备立即刷新浮窗/公告页，不必等下次进桌面或手动刷新。
// 只走本地 WS/长轮询（公告按班独立，无需跨机中继）。
function pushAnnouncementsChanged(action, id) {
  try {
    require('../ws/chat-server').broadcast({
      type: 'announcements_changed',
      action: action,
      id: id ? Number(id) : null,
      at: new Date().toISOString()
    });
  } catch (e) {
    console.error('[Admin] announcement live push failed:', e.message);
  }
}

// ── 快页注册表（2026-11-23 改动态发现）──
// 页面实体 = Resources/quickpages/ 下的子文件夹（含 HTML 即为页面），
// 班管在资源管控放文件即出现在选择列表，零配置；共享实现见
// server/src/utils/quickpage-registry.js。公告存引用：
// quickpages JSON 数组（新，支持一公告多活动）+ quickpage 首个 name 镜像（兼容旧客户端）。
var quickpageRegistry = require('../utils/quickpage-registry');

// 兼容两种入参：quickpages 数组（新版多活动）与 quickpage 单名（旧客户端）。
// 任何未知 name → null（调用方返回 400）；返回去重后的数组（可为空 = 不关联）。
function normalizeQuickpageRefs(req) {
  var raw = req.body.quickpages;
  var list = [];
  if (Array.isArray(raw)) {
    for (var i = 0; i < raw.length; i++) {
      var n = typeof raw[i] === 'string' ? raw[i].trim() : '';
      if (n && list.indexOf(n) === -1) list.push(n);
    }
  } else {
    var single = typeof req.body.quickpage === 'string' ? req.body.quickpage.trim() : '';
    if (single) list.push(single);
  }
  for (var j = 0; j < list.length; j++) {
    if (!quickpageRegistry.quickpageExists(list[j])) return null;
  }
  return list;
}

// ── 跨班同步（2026-11-24）──
// 把公告转发给 xy_peer 登记表里的对端班：POST 对端 /api/interclass/announcements/ingest。
// 鉴权走班际通道的 HMAC 载荷签名（canonical = ts|ref|from_server，RELAY_SECRET 做密钥），
// 与 cross-pay 同款——裸密钥头会被 Cluss（独立项目、持有同款 RELAY_SECRET）伪造公告。
// 编辑 / 取消跨班 / 删除也走同一条通道：action=upsert 覆盖内容与受众，action=delete
// 撤掉对端副本——否则「重新选人」只改本班，旧收件人在对端会一直看到。
// 签名 canonical 保持三字段不变（老对端验签不受影响）；action/受众与正文同属载荷。
// 返回逐班投递报告 [{server_id, ok, error}]，每个对端 6s 超时。
function relayAnnouncementToPeers(payload) {
  var peersSvc = require('../services/peers');
  var cfg = require('../config');
  var secret = (cfg.relay && cfg.relay.secret) || '';
  var peerList = peersSvc.list();
  if (!peerList.length) return Promise.resolve([{ server_id: '-', ok: false, error: '没有已登记的对端班' }]);
  if (!secret) return Promise.resolve([{ server_id: '-', ok: false, error: '未配置 RELAY_SECRET' }]);
  var ts = Date.now();
  var signed = {
    ts: ts,
    ref: payload.ref,
    from_server: payload.from_server,
    action: payload.action === 'delete' ? 'delete' : 'upsert',
    title: payload.title,
    content: payload.content,
    type: payload.type,
    quickpages: payload.quickpages,
    deadline: payload.deadline,
    author_name: payload.author_name,
    // 受众随公告一起下发：对端按自己的本地真实账号过滤名单，
    // audience=all 才全班可见——选人发送不会在对端变成全班广播。
    audience: payload.audience === 'users' ? 'users' : 'all',
    audience_ids: payload.audience_ids || '[]',
    sig: require('crypto').createHmac('sha256', secret)
      .update([String(ts), String(payload.ref || ''), String(payload.from_server || '')].join('|'))
      .digest('hex')
  };
  var data = JSON.stringify(signed);
  var calls = peerList.map(function(p) {
    return new Promise(function(resolve) {
      try {
        var isHttps = p.base_url.indexOf('https:') === 0;
        var u = new URL(p.base_url + '/api/interclass/announcements/ingest');
        var rq = (isHttps ? require('https') : require('http')).request({
          hostname: u.hostname,
          port: u.port || (isHttps ? 443 : 80),
          path: u.pathname,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(data)
          },
          timeout: 6000
        }, function(rs) {
          var buf = '';
          rs.on('data', function(c) { buf += c; });
          rs.on('end', function() {
            resolve({ server_id: p.server_id, ok: rs.statusCode === 200, error: rs.statusCode === 200 ? '' : ('HTTP ' + rs.statusCode) });
          });
        });
        rq.on('timeout', function() { rq.destroy(); resolve({ server_id: p.server_id, ok: false, error: '超时' }); });
        rq.on('error', function(e) { resolve({ server_id: p.server_id, ok: false, error: e.message }); });
        rq.write(data);
        rq.end();
      } catch (e) {
        resolve({ server_id: p.server_id, ok: false, error: e.message });
      }
    });
  });
  return Promise.all(calls);
}

router.get('/announcements', function(req, res) {
  try {
    // read_count 子查询：打读表计数（已读回执，2026-11-24）
    var announcements = db.prepare("SELECT a.*, (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id = a.id) AS read_count FROM announcements a WHERE IFNULL(a.status, 'published') != 'x' ORDER BY a.pinned DESC, a.created_at DESC LIMIT 100").all();
    var totalUsers = db.prepare('SELECT COUNT(*) c FROM users').get().c;
    for (var i = 0; i < announcements.length; i++) {
      if (announcements[i].created_at) announcements[i].created_at = time.toISOString(announcements[i].created_at);
    }
    res.json({ code: 200, message: 'ok', data: announcements, meta: { total_users: totalUsers } });
  } catch (e) {
    res.status(500).json({ code: 500, message: '获取公告失败' });
  }
});

// ── 已读名单（2026-11-24）──
// 定向公告按 audience_ids 名单算未读；全班公告按 users 全表（含镜像/机器人账号，
// 总数是近似值——先按现状出数，出现明显虚高再做账号白名单）。
router.get('/announcements/:id/reads', auth.requirePermission('manage_announcements'), function(req, res) {
  var id = req.params.id;
  var a = db.prepare('SELECT id, audience, audience_ids FROM announcements WHERE id = ?').get(id);
  if (!a) return res.status(404).json({ code: 404, message: '公告不存在' });
  var readers = db.prepare("SELECT r.user_id, r.read_at, COALESCE(NULLIF(u.net_name,''), NULLIF(u.real_name,''), u.user_id) AS name FROM announcement_reads r LEFT JOIN users u ON u.user_id = r.user_id WHERE r.announcement_id = ? ORDER BY r.read_at DESC").all(id);
  var readMap = {};
  for (var i = 0; i < readers.length; i++) readMap[readers[i].user_id] = true;
  var nameOf = function(uid) {
    var u = db.prepare("SELECT COALESCE(NULLIF(net_name,''), NULLIF(real_name,''), user_id) AS name FROM users WHERE user_id = ?").get(uid);
    return u ? u.name : uid;
  };
  var total = 0;
  var unread = [];
  if (a.audience === 'users') {
    var audienceIds = [];
    try { audienceIds = JSON.parse(a.audience_ids || '[]'); } catch (e) {}
    if (!Array.isArray(audienceIds)) audienceIds = [];
    total = audienceIds.length;
    for (var j = 0; j < audienceIds.length; j++) {
      if (!readMap[audienceIds[j]]) unread.push({ user_id: audienceIds[j], name: nameOf(audienceIds[j]) });
    }
  } else {
    var all = db.prepare("SELECT user_id, COALESCE(NULLIF(net_name,''), NULLIF(real_name,''), user_id) AS name FROM users").all();
    total = all.length;
    for (var k = 0; k < all.length; k++) {
      if (!readMap[all[k].user_id]) unread.push({ user_id: all[k].user_id, name: all[k].name });
    }
  }
  res.json({ code: 200, data: { total: total, read_count: readers.length, readers: readers, unread: unread } });
});

// 公告受众名单（2026-11-24）：与 /users 管理列表解耦的只读接口。
// 只返回选人必需的 user_id / 姓名 / 班级，不暴露封禁、AI 策略、登录时间等管理字段。
// scope=all 允许跨班挑选（仅班管/系统管理员）；班干始终只能看本班。
router.get('/announcements/audience-users', auth.requirePermission('manage_announcements'), function(req, res) {
  var privileged = constants.isSystemAdmin(req.user.user_id) ||
    req.user.is_admin === 1 || req.user.is_class_admin === true;
  var scope = (req.query.scope === 'all' && privileged) ? 'all' : 'own';
  var adminClass = getUserAdminClass(req.user.user_id);
  if (scope === 'own' && !adminClass && req.user.role === 'officer') {
    adminClass = String(req.user.user_id || '').substring(2, 4);
  }
  // 只取标准学号（YYCCNN），排除 999999 / 机器人 / 非班级账号
  var where = "WHERE u.user_id GLOB '[0-9][0-9][0-9][0-9][0-9][0-9]'" +
    " AND substr(u.user_id, 3, 2) NOT IN ('90', '99')";
  var params = [];
  if (scope === 'own' && adminClass) {
    where += ' AND substr(u.user_id, 3, 2) = ?';
    params.push(adminClass);
  }
  try {
    var stmt = db.prepare(
      "SELECT u.user_id, u.real_name, COALESCE(NULLIF(u.net_name, ''), NULLIF(u.real_name, ''), u.user_id) AS name " +
      "FROM users u " + where + " ORDER BY u.user_id ASC"
    );
    var rows = stmt.all.apply(stmt, params);
    var classMap = {};
    var users = rows.map(function(r) {
      var cid = String(r.user_id).substring(2, 4);
      if (!classMap[cid]) classMap[cid] = { id: cid, label: cid + ' 班', count: 0 };
      classMap[cid].count++;
      return {
        user_id: String(r.user_id),
        name: r.name,
        real_name: r.real_name || '',
        class_id: cid,
        class_label: cid + ' 班'
      };
    });
    var classes = Object.keys(classMap).sort().map(function(k) { return classMap[k]; });
    res.json({ code: 200, data: { users: users, classes: classes, total: users.length, scope: scope } });
  } catch (e) {
    res.status(500).json({ code: 500, message: '受众名单加载失败' });
  }
});

router.post('/announcements', auth.requirePermission('manage_announcements'), function(req, res) {
  var title = req.body.title;
  var content = req.body.content;
  var type = req.body.type || 'notice';
  if (['notice', 'homework', 'activity'].indexOf(type) === -1) type = 'notice';
  var quickpageList = normalizeQuickpageRefs(req);
  if (quickpageList === null) return res.status(400).json({ code: 400, message: '关联的快页不存在' });
  // 活动类（单发活动）：必须关联至少一个页面；标题缺省用首个页面标题；正文可空（纯卡片推送）
  if (type === 'activity' && !quickpageList.length) {
    return res.status(400).json({ code: 400, message: '活动类公告必须关联活动页' });
  }
  if (!title || !title.trim()) {
    if (type !== 'activity') return res.status(400).json({ code: 400, message: '标题不能为空' });
    title = quickpageRegistry.quickpageRegistryTitle(quickpageList[0] || '');
  }
  if (type !== 'activity' && (!content || !content.trim())) {
    return res.status(400).json({ code: 400, message: '内容不能为空' });
  }
  content = (content || '').trim();
  // ── 受众与截止（2026-11-24）──
  var audience = (req.body.audience === 'users') ? 'users' : 'all';
  var audienceIds = [];
  if (Array.isArray(req.body.audience_ids)) {
    for (var ai = 0; ai < req.body.audience_ids.length; ai++) {
      var uid = typeof req.body.audience_ids[ai] === 'string' ? req.body.audience_ids[ai].trim().slice(0, 32) : '';
      if (uid && audienceIds.indexOf(uid) === -1) audienceIds.push(uid);
    }
  }
  if (audience === 'users' && !audienceIds.length) {
    return res.status(400).json({ code: 400, message: '指定人员发送至少选择一位同学' });
  }
  var deadline = typeof req.body.deadline === 'string' ? req.body.deadline.trim().slice(0, 32) : '';
  if (deadline && isNaN(new Date(deadline).getTime())) {
    return res.status(400).json({ code: 400, message: '截止时间格式不正确' });
  }
  // ── 定时发布（2026-11-24）──
  // publish_at 填未来时间 → status='scheduled'（学生不可见，扫描器到点翻转）；
  // 留空/过去时间 → 立即发布。
  var publishAt = typeof req.body.publish_at === 'string' ? req.body.publish_at.trim().slice(0, 32) : '';
  var status = 'published';
  if (publishAt) {
    var paTs = new Date(publishAt).getTime();
    if (isNaN(paTs)) return res.status(400).json({ code: 400, message: '发布时间格式不正确' });
    if (paTs > Date.now()) status = 'scheduled';
    else publishAt = '';
  }
  var crossClass = req.body.cross_class === true ? 1 : 0;
  var authorName = req.user.net_name || req.user.real_name || '';
  try {
    var result = db.prepare(
      "INSERT INTO announcements (title, content, type, author_id, author_name, pinned, quickpage, quickpages, audience, audience_ids, deadline, status, publish_at, cross_class, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))"
    ).run(title.trim(), content, type, req.user.user_id, authorName, quickpageList[0] || '', JSON.stringify(quickpageList), audience, JSON.stringify(audienceIds), deadline, status, publishAt, crossClass);
    logAction(req.user.user_id, 'create_announcement', String(result.lastInsertRowid), type + ': ' + title.trim());
    // 出站 Webhook：外部系统（大屏 / 班级门户）可订阅公告事件
    require('../integrations/emit').emit('announcement.published', {
      id: result.lastInsertRowid,
      title: title.trim(),
      type: type,
      author_id: req.user.user_id || ''
    });
    // 跨班同步：立即发布的公告转发给 xy_peer 登记表里的对端班；
    // 定时发布的由扫描器到点中继（cross_class 已入库）。
    var relayReport = [];
    if (crossClass && status === 'published') {
      relayReport = relayAnnouncementToPeers({
        action: 'upsert',
        title: title.trim(), content: content, type: type,
        quickpages: JSON.stringify(quickpageList), deadline: deadline,
        audience: audience, audience_ids: JSON.stringify(audienceIds),
        author_name: authorName, from_server: require('../services/peers').serverId(),
        ref: String(result.lastInsertRowid)
      });
    }
    var relayPromise = (relayReport && typeof relayReport.then === 'function') ? relayReport : Promise.resolve(relayReport || []);
    relayPromise.then(function(relay) {
      pushAnnouncementsChanged('created', result.lastInsertRowid);
      var failed = relay.filter(function(r) { return !r.ok; });
      var msg = status === 'scheduled' ? '公告已定时，将于 ' + publishAt.replace('T', ' ') + ' 自动发布' : '公告发布成功';
      if (relay.length) {
        msg += failed.length
          ? '；跨班同步失败：' + failed.map(function(f) { return f.server_id + '(' + f.error + ')'; }).join('、')
          : '；已同步到 ' + relay.length + ' 个对端班';
      }
      res.json({ code: 200, message: msg, data: { id: result.lastInsertRowid, relay: relay } });
    });
  } catch (e) {
    res.status(500).json({ code: 500, message: '发布公告失败' });
  }
});

router.patch('/announcements/:id/pin', auth.requirePermission('manage_announcements'), function(req, res) {
  var id = req.params.id;
  var pinned = req.body.pinned ? 1 : 0;
  try {
    db.prepare('UPDATE announcements SET pinned = ? WHERE id = ?').run(pinned, id);
    logAction(req.user.user_id, 'pin_announcement', String(id), pinned ? 'pin' : 'unpin');
    pushAnnouncementsChanged('pinned', id);
    res.json({ code: 200, message: pinned ? '已置顶' : '已取消置顶' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '操作失败' });
  }
});

router.delete('/announcements/:id', auth.requirePermission('manage_announcements'), function(req, res) {
  var id = req.params.id;
  try {
    var existing = db.prepare('SELECT id, title, cross_class FROM announcements WHERE id = ?').get(id);
    db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
    // 已读回执跟着公告一起清掉，避免打读表残留（按公告 id 自然失效）
    db.prepare('DELETE FROM announcement_reads WHERE announcement_id = ?').run(id);
    logAction(req.user.user_id, 'delete_announcement', String(id), '');
    // 跨班公告删除也要让对端撤下副本，否则对端会一直留着一份「已删除」的公告
    var relayReport = [];
    if (existing && existing.cross_class) {
      relayReport = relayAnnouncementToPeers({
        action: 'delete', ref: String(id), title: existing.title || '', content: '',
        from_server: require('../services/peers').serverId()
      });
    }
    var relayPromise = (relayReport && typeof relayReport.then === 'function') ? relayReport : Promise.resolve(relayReport || []);
    relayPromise.then(function(relay) {
      pushAnnouncementsChanged('deleted', id);
      var failed = (relay || []).filter(function(r) { return !r.ok; });
      var msg = '公告已删除';
      if (relay && relay.length) {
        msg += failed.length
          ? '；跨班撤回失败：' + failed.map(function(f) { return f.server_id + '(' + f.error + ')'; }).join('、')
          : '；已同步撤回 ' + relay.length + ' 个对端班';
      }
      res.json({ code: 200, message: msg, data: { relay: relay || [] } });
    });
  } catch (e) {
    res.status(500).json({ code: 500, message: '删除失败' });
  }
});

router.put('/announcements/:id', auth.requirePermission('manage_announcements'), function(req, res) {
  var id = req.params.id;
  var title = req.body.title;
  var content = req.body.content;
  var type = req.body.type;
  if (type && ['notice', 'homework', 'activity'].indexOf(type) === -1) type = 'notice';
  var quickpageList = normalizeQuickpageRefs(req);
  if (quickpageList === null) return res.status(400).json({ code: 400, message: '关联的快页不存在' });
  try {
    var existing = db.prepare('SELECT id, type, audience, audience_ids, deadline, status, publish_at, cross_class FROM announcements WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ code: 404, message: '公告不存在' });
    // 最终类型：未传 type 时沿用存量类型（活动类编辑同样允许正文为空、标题兜底）
    var finalType = type || existing.type || 'notice';
    if (finalType === 'activity' && !quickpageList.length) {
      return res.status(400).json({ code: 400, message: '活动类公告必须关联活动页' });
    }
    if (!title || !title.trim()) {
      if (finalType !== 'activity') return res.status(400).json({ code: 400, message: '标题不能为空' });
      title = quickpageRegistry.quickpageRegistryTitle(quickpageList[0] || '');
    }
    if (finalType !== 'activity' && (!content || !content.trim())) {
      return res.status(400).json({ code: 400, message: '内容不能为空' });
    }
    content = (content || '').trim();
    // 受众与截止：未传字段沿用存量（PUT 全量编辑的客户端总会传；兼容旧调用方）
    var audience = (typeof req.body.audience === 'string') ? (req.body.audience === 'users' ? 'users' : 'all') : (existing.audience || 'all');
    var audienceIds;
    if (Array.isArray(req.body.audience_ids)) {
      audienceIds = [];
      for (var ai = 0; ai < req.body.audience_ids.length; ai++) {
        var uid = typeof req.body.audience_ids[ai] === 'string' ? req.body.audience_ids[ai].trim().slice(0, 32) : '';
        if (uid && audienceIds.indexOf(uid) === -1) audienceIds.push(uid);
      }
    } else {
      try { audienceIds = JSON.parse(existing.audience_ids || '[]'); } catch (e) { audienceIds = []; }
      if (!Array.isArray(audienceIds)) audienceIds = [];
    }
    if (audience === 'users' && !audienceIds.length) {
      return res.status(400).json({ code: 400, message: '指定人员发送至少选择一位同学' });
    }
    var deadline = (typeof req.body.deadline === 'string') ? req.body.deadline.trim().slice(0, 32) : (existing.deadline || '');
    if (deadline && isNaN(new Date(deadline).getTime())) {
      return res.status(400).json({ code: 400, message: '截止时间格式不正确' });
    }
    // ── 定时发布调整（2026-11-24）──
    // 仅定时中的公告可改发布时间：传 publish_at=新时间 → 重排；传空串 → 立即发布；
    // 已发布公告不接受该字段（已在外的内容不因编辑回炉）。
    var effStatus = existing.status || 'published';
    var effPublishAt = existing.publish_at || '';
    if (typeof req.body.publish_at === 'string' && effStatus === 'scheduled') {
      var pa = req.body.publish_at.trim();
      if (pa) {
        var paTs = new Date(pa.replace('T', ' ')).getTime();
        if (isNaN(paTs)) return res.status(400).json({ code: 400, message: '发布时间格式不正确' });
        effPublishAt = pa;
        if (paTs <= Date.now()) { effStatus = 'published'; effPublishAt = ''; }
      } else {
        effStatus = 'published';
        effPublishAt = '';
      }
    }
    // ── 跨班开关（2026-11-25）──
    // 编辑弹窗现在也能勾/取消跨班；未传字段沿用存量（兼容旧调用方）
    var crossClass = (typeof req.body.cross_class === 'boolean')
      ? (req.body.cross_class ? 1 : 0)
      : (existing.cross_class ? 1 : 0);
    if (type) {
      db.prepare('UPDATE announcements SET title = ?, content = ?, type = ?, quickpage = ?, quickpages = ?, audience = ?, audience_ids = ?, deadline = ?, status = ?, publish_at = ?, cross_class = ? WHERE id = ?').run(title.trim(), content, type, quickpageList[0] || '', JSON.stringify(quickpageList), audience, JSON.stringify(audienceIds), deadline, effStatus, effPublishAt, crossClass, id);
    } else {
      db.prepare('UPDATE announcements SET title = ?, content = ?, quickpage = ?, quickpages = ?, audience = ?, audience_ids = ?, deadline = ?, status = ?, publish_at = ?, cross_class = ? WHERE id = ?').run(title.trim(), content, quickpageList[0] || '', JSON.stringify(quickpageList), audience, JSON.stringify(audienceIds), deadline, effStatus, effPublishAt, crossClass, id);
    }
    // 受众收窄后清掉不在新名单里的已读回执：否则「已读 x/y」会多出旧收件人，
    // 且他们那次已读记录对应的是旧版公告内容，留着只会误导。
    if (audience === 'users' && audienceIds.length) {
      try {
        var marks = audienceIds.map(function() { return '?'; }).join(',');
        var delStmt = db.prepare('DELETE FROM announcement_reads WHERE announcement_id = ? AND user_id NOT IN (' + marks + ')');
        delStmt.run.apply(delStmt, [id].concat(audienceIds));
      } catch (e) { /* 已读清理失败不影响公告保存 */ }
    }
    logAction(req.user.user_id, 'edit_announcement', String(id), title.trim());
    // ── 跨班同步（2026-11-25）──
    // 编辑后必须把新内容/新受众推给对端：只改本班的话，被移出名单的旧收件人在
    // 对端仍然看得到。取消跨班 = 让对端撤下副本；定时中的公告不发（到点由扫描器发）。
    var relayReport = [];
    if (effStatus === 'published') {
      if (crossClass) {
        relayReport = relayAnnouncementToPeers({
          action: 'upsert',
          title: title.trim(), content: content, type: finalType,
          quickpages: JSON.stringify(quickpageList), deadline: deadline,
          audience: audience, audience_ids: JSON.stringify(audienceIds),
          author_name: req.user.net_name || req.user.real_name || '',
          from_server: require('../services/peers').serverId(),
          ref: String(id)
        });
      } else if (existing.cross_class) {
        relayReport = relayAnnouncementToPeers({
          action: 'delete', ref: String(id), title: title.trim(), content: '',
          from_server: require('../services/peers').serverId()
        });
      }
    }
    var relayPromise = (relayReport && typeof relayReport.then === 'function') ? relayReport : Promise.resolve(relayReport || []);
    relayPromise.then(function(relay) {
      pushAnnouncementsChanged('updated', id);
      var failed = (relay || []).filter(function(r) { return !r.ok; });
      var msg = '公告已更新';
      if (relay && relay.length) {
        msg += failed.length
          ? '；跨班同步失败：' + failed.map(function(f) { return f.server_id + '(' + f.error + ')'; }).join('、')
          : '；已同步到 ' + relay.length + ' 个对端班';
      }
      res.json({ code: 200, message: msg, data: { relay: relay || [] } });
    });
  } catch (e) {
    res.status(500).json({ code: 500, message: '更新失败' });
  }
});

// POST /api/admin/broadcasts - Send broadcast
router.post('/broadcasts', auth.requirePermission('manage_broadcast'), function(req, res) {
  var content = req.body.content;
  var priority = req.body.priority || 'normal';

  if (!content || !content.trim()) {
    return res.status(400).json({ code: 400, message: '广播内容不能为空' });
  }

  if (['normal', 'important', 'urgent'].indexOf(priority) === -1) {
    priority = 'normal';
  }

  // 广播表有 (content, created_at) 唯一索引（迁移 005）。管理员在同一秒内重复提交
  // 相同内容时应静默去重，而不是抛约束错误。
  var stmt = db.prepare("INSERT OR IGNORE INTO broadcasts (content, priority, created_at) VALUES (?, ?, datetime('now'))");
  var result = stmt.run(content.trim(), priority);

  var adminUser = db.prepare('SELECT net_name FROM users WHERE user_id = ?').get(req.user.user_id);
  var senderName = adminUser ? adminUser.net_name : '管理员';

  var newBroadcast = {
    id: result.lastInsertRowid,
    content: content.trim(),
    priority: priority,
    sender_name: senderName,
    created_at: time.nowISO()
  };

  try {
    var chatServer = require('../ws/chat-server');
    chatServer.broadcastToIsland({
      type: 'broadcast',
      id: result.lastInsertRowid,
      content: content.trim(),
      priority: priority
    });
  } catch (e) {
    console.error('Failed to push broadcast to Super Island:', e.message);
  }

  logAction(req.user.user_id, 'send_broadcast', String(result.lastInsertRowid), 'Priority: ' + priority);

  res.json({ code: 200, message: '广播发送成功', data: newBroadcast });
});

// GET /api/admin/broadcasts - List broadcasts
router.get('/broadcasts', function(req, res) {
  var stmt = db.prepare('SELECT * FROM broadcasts ORDER BY created_at DESC LIMIT 100');
  var broadcasts = stmt.all();
  var adminUser = db.prepare('SELECT net_name FROM users WHERE user_id = ?').get(req.user.user_id);
  var senderName = adminUser ? adminUser.net_name : '管理员';
  for (var i = 0; i < broadcasts.length; i++) {
    if (!broadcasts[i].sender_name) {
      broadcasts[i].sender_name = senderName;
    }
    if (broadcasts[i].created_at) broadcasts[i].created_at = time.toISOString(broadcasts[i].created_at);
  }
  res.json({ code: 200, message: 'ok', data: broadcasts });
});

router.post('/clear-chat', function(req, res) {
  if (!constants.isClassAdmin(req.user.user_id) && req.user.is_admin !== 1) {
    return res.status(403).json({ code: 403, message: '无权清除聊天记录' });
  }

  var room = req.body.room || 'public';
  try {
    if (room === 'public') {
      var count = db.prepare('SELECT COUNT(*) as cnt FROM chat_messages WHERE room_id = ?').get('public').cnt;
      db.prepare('DELETE FROM chat_messages WHERE room_id = ?').run('public');
      var relaySync = require('../utils/relay-sync');
      relaySync.updateWatermark('chat_messages', 0);
      logAction(req.user.user_id, 'clear_public_chat', 'public', 'Cleared ' + count + ' messages');
      try {
        var chatServer = require('../ws/chat-server');
        chatServer.broadcast({ type: 'chat_cleared', room_id: 'public' });
      } catch (e) { console.error('[Admin] Relay event failed:', e.message); }
      res.json({ code: 200, message: '公共聊天记录已清除，共删除 ' + count + ' 条消息' });
    } else {
      var groupId = room;
      var group = db.prepare('SELECT id, name FROM groups WHERE id = ?').get(groupId);
      if (!group) {
        return res.status(404).json({ code: 404, message: '群组不存在' });
      }
      var count = db.prepare('SELECT COUNT(*) as cnt FROM group_messages WHERE group_id = ?').get(groupId).cnt;
      db.prepare('DELETE FROM group_messages WHERE group_id = ?').run(groupId);
      logAction(req.user.user_id, 'clear_group_chat', String(groupId), 'Cleared ' + count + ' messages from group: ' + group.name);
      try {
        var chatServer = require('../ws/chat-server');
        chatServer.broadcast({ type: 'chat_cleared', room_id: 'group_' + groupId });
      } catch (e) { console.error('[Admin] Relay event failed:', e.message); }
      res.json({ code: 200, message: '群组聊天记录已清除，共删除 ' + count + ' 条消息' });
    }
  } catch (e) {
    console.error('Clear chat error:', e.message);
    res.status(500).json({ code: 500, message: '清除聊天记录失败' });
  }
});

router.get('/groups', function(req, res) {
  try {
    var groups = db.prepare('SELECT id, name, creator_id, created_at FROM groups ORDER BY created_at DESC').all();
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].created_at) groups[i].created_at = time.toISOString(groups[i].created_at);
    }
    res.json({ code: 200, message: 'ok', data: groups });
  } catch (e) {
    res.json({ code: 200, message: 'ok', data: [] });
  }
});

// 读取磁盘占用百分比（所有逻辑盘合计）。异步 + 30 秒缓存。
//
// 为什么必须异步：前端每 5 秒轮询一次 /server-stats；同步 execSync('wmic ...')
// 实测 103~138ms，管理页开着期间主线程就被反复卡住（与 market-process 那次
// 事故同一类错误）。磁盘占用不会秒级变化，缓存 30 秒把开销摊薄。
//
// wmic 在 Windows 11 24H2 起被微软移除，失败时回退 PowerShell。
var _diskCache = { at: 0, percent: 0 };
var DISK_CACHE_MS = 30000;

function parseWmicDisk(out) {
  var totalSize = 0;
  var freeSize = 0;
  var instances = String(out || '').split(/\r?\r?\n\s*\r?\n/);
  for (var di = 0; di < instances.length; di++) {
    var inst = instances[di].trim();
    if (!inst) continue;
    var freeMatch = inst.match(/FreeSpace=(\d+)/);
    var sizeMatch = inst.match(/Size=(\d+)/);
    if (freeMatch) freeSize += parseInt(freeMatch[1], 10);
    if (sizeMatch) totalSize += parseInt(sizeMatch[1], 10);
  }
  if (!(totalSize > 0)) return null;
  return Math.round(((totalSize - freeSize) / totalSize) * 100);
}

function parsePsDisk(out) {
  var parts = String(out || '').trim().split(/\s+/);
  var totalSize = parseInt(parts[0], 10) || 0;
  var freeSize = parseInt(parts[1], 10) || 0;
  if (!(totalSize > 0)) return null;
  return Math.round(((totalSize - freeSize) / totalSize) * 100);
}

function parseDfDisk(out) {
  var parts = String(out || '').trim().split(/\s+/);
  var totalK = parseInt(parts[0], 10) || 0;
  var usedK = parseInt(parts[1], 10) || 0;
  if (!(totalK > 0)) return null;
  return Math.round((usedK / totalK) * 100);
}

function readDiskPercent(cb) {
  var now = Date.now();
  if (_diskCache.at && now - _diskCache.at < DISK_CACHE_MS) return cb(_diskCache.percent);

  var execFile = require('child_process').execFile;
  var opts = { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 };
  function finish(percent) {
    if (percent === null || percent === undefined) return cb(_diskCache.percent || 0);
    _diskCache = { at: Date.now(), percent: percent };
    cb(percent);
  }

  if (process.platform !== 'win32') {
    return execFile('sh', ['-c', "df -k / | tail -1 | awk '{print $2,$3,$4}'"], opts, function(err, stdout) {
      finish(err ? null : parseDfDisk(stdout));
    });
  }

  execFile('wmic', ['logicaldisk', 'get', 'size,freespace', '/format:value'], opts, function(err, stdout) {
    var p = err ? null : parseWmicDisk(stdout);
    if (p !== null) return finish(p);
    var ps = '$d = Get-CimInstance Win32_LogicalDisk; ' +
      '$t = ($d | Measure-Object -Property Size -Sum).Sum; ' +
      '$f = ($d | Measure-Object -Property FreeSpace -Sum).Sum; ' +
      'Write-Output ($t.ToString() + " " + $f.ToString())';
    execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], opts, function(err2, stdout2) {
      finish(err2 ? null : parsePsDisk(stdout2));
    });
  });
}

// GET /api/admin/server-stats - Server performance stats
router.get('/server-stats', auth.requirePermission('view_logs'), function(req, res) {
  readDiskPercent(function(diskPercent) {
    res.json({ code: 200, message: 'ok', data: buildServerStats(diskPercent) });
  });
});

function buildServerStats(diskPercent) {
  var totalMem = os.totalmem();
  var freeMem = os.freemem();
  var usedMem = totalMem - freeMem;
  var cpus = os.cpus();

  var cpuPercent = 0;
  var loadAvg = os.loadavg();
  if (cpus.length > 0 && loadAvg[0] > 0) {
    cpuPercent = Math.min(100, Math.round((loadAvg[0] / cpus.length) * 100));
  } else {
    var usage = process.cpuUsage();
    var totalUsage = usage.user + usage.system;
    cpuPercent = Math.min(100, Math.round(totalUsage / 10000));
  }

  var totalUsers = 0;
  var lastLogin = null;
  try {
    totalUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
    var lastRow = db.prepare('SELECT last_login FROM users WHERE last_login IS NOT NULL ORDER BY last_login DESC LIMIT 1').get();
    if (lastRow && lastRow.last_login) {
      lastLogin = time.toISOString(lastRow.last_login);
    }
  } catch (e) { console.error('[Admin] Relay event failed:', e.message); }

  var groupCount = 0;
  try {
    groupCount = db.prepare('SELECT COUNT(*) as cnt FROM groups').get().cnt;
  } catch (e) { console.error('[Admin] Relay event failed:', e.message); }

  var stats = {
    cpu: {
      cores: cpus.length,
      model: cpus[0] ? cpus[0].model : 'Unknown',
      usage: cpuPercent,
      loadAvg: loadAvg
    },
    memory: {
      total: totalMem,
      free: freeMem,
      used: usedMem,
      usagePercent: Math.round((usedMem / totalMem) * 100)
    },
    disk: {
      usagePercent: diskPercent
    },
    uptime: os.uptime(),
    platform: os.platform(),
    nodeVersion: process.version,
    total_users: totalUsers,
    last_user_login: lastLogin || '-',
    group_count: groupCount,
    version: '1.0.0',
    connections: {
      http: 0,
      websocket: 0
    },
    timestamp: new Date().toISOString()
  };

  try {
    var chatServer = require('../ws/chat-server');
    if (chatServer.getOnlineCount) {
      stats.connections.websocket = chatServer.getOnlineCount();
    }
  } catch (e) { console.error('[Admin] Relay event failed:', e.message); }

  return stats;
}

// GET /api/admin/logs - Admin operation logs
router.get('/logs', auth.requirePermission('view_logs'), function(req, res) {
  var page = parseInt(req.query.page) || 1;
  var limit = parseInt(req.query.limit) || 20;
  var offset = (page - 1) * limit;

  var countStmt = db.prepare('SELECT COUNT(*) as total FROM admin_logs');
  var total = countStmt.get().total;

  var stmt = db.prepare('SELECT * FROM admin_logs ORDER BY created_at DESC LIMIT ? OFFSET ?');
  var logs = stmt.all(limit, offset);

  for (var i = 0; i < logs.length; i++) {
    if (logs[i].created_at) logs[i].created_at = time.toISOString(logs[i].created_at);
  }

  res.json({
    code: 200,
    message: 'ok',
    data: {
      logs: logs,
      total: total,
      page: page,
      limit: limit
    }
  });
});

// GET /api/admin/relay-status - Relay connection status
router.get('/relay-status', function(req, res) {
  var chatServer = require('../ws/chat-server');
  var mode = 'single';
  try {
    var modeRow = db.prepare('SELECT value FROM system_settings WHERE key = ?').get('server_mode');
    if (modeRow) mode = modeRow.value;
  } catch (e) {}

  var status = {
    mode: mode,
    relay_enabled: chatServer.getRelayEnabled(),
    server_id: process.env.RELAY_SERVER_ID || '',
    configured_peers: (function () {
      var cfg = require('../config');
      return (cfg.relay && (cfg.relay.authServers || cfg.relay.servers)) || [];
    })(),
    connected_peers: (function() {
      try {
        var peers = chatServer.getRelayPeers();
        return peers.map(function(p) {
          return {
            server_id: p.serverId || 'unknown',
            state: p.ws ? p.ws.readyState : -1
          };
        });
      } catch (e) {
        return [];
      }
    })(),
    remote_online_count: 0,
    sync_status: null
  };

  try {
    var remoteUsers = chatServer.getRemoteOnlineUsers();
    status.remote_online_count = Object.keys(remoteUsers).length;
  } catch (e) { console.error('[Admin] Relay event failed:', e.message); }

  try {
    var relaySync = require('../utils/relay-sync');
    status.sync_status = relaySync.getSyncStatus();
  } catch (e) { console.error('[Admin] Relay event failed:', e.message); }

  res.json({ code: 200, message: 'ok', data: status });
});

// GET /api/admin/server-mode - 获取服务器模式
router.get('/server-mode', function(req, res) {
  try {
    var row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get('server_mode');
    var mode = row ? row.value : 'single';
    var chatServer = require('../ws/chat-server');
    res.json({ code: 200, data: { mode: mode, relay_enabled: chatServer.getRelayEnabled() } });
  } catch (e) {
    res.status(500).json({ code: 500, message: '获取服务器模式失败' });
  }
});

// POST /api/admin/server-mode - 设置服务器模式
router.post('/server-mode', function(req, res) {
  var mode = req.body.mode;
  if (mode !== 'single' && mode !== 'multi') {
    return res.status(400).json({ code: 400, message: '无效的模式，仅支持 single 或 multi' });
  }
  try {
    db.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))").run('server_mode', mode);
    var chatServer = require('../ws/chat-server');
    chatServer.setRelayEnabled(mode === 'multi');
    logAction(req.user.user_id, 'set_server_mode', 'server_mode', mode);
    res.json({ code: 200, message: mode === 'single' ? '已切换为单服务器模式' : '已切换为多服务器模式' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '设置服务器模式失败' });
  }
});

// POST /api/admin/relay-disconnect - 手动断开中继
router.post('/relay-disconnect', function(req, res) {
  try {
    var chatServer = require('../ws/chat-server');
    chatServer.disconnectRelay();
    logAction(req.user.user_id, 'relay_disconnect', '', 'Manually disconnected relay');
    res.json({ code: 200, message: '已断开所有中继连接' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '断开中继失败' });
  }
});

// POST /api/admin/relay-connect - 手动连接中继
router.post('/relay-connect', function(req, res) {
  try {
    var chatServer = require('../ws/chat-server');
    if (!chatServer.getRelayEnabled()) {
      return res.status(400).json({ code: 400, message: '当前为单服务器模式，请先切换为多服务器模式' });
    }
    chatServer.connectRelay();
    logAction(req.user.user_id, 'relay_connect', '', 'Manually connected relay');
    res.json({ code: 200, message: '正在连接中继服务器...' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '连接中继失败' });
  }
});

// POST /api/admin/trigger-sync - Manually trigger catchup sync
router.post('/trigger-sync', function(req, res) {
  try {
    var chatServer = require('../ws/chat-server');
    var relaySync = require('../utils/relay-sync');
    var peers = chatServer.getRelayPeers();
    if (!peers || peers.length === 0) {
      return res.json({ code: 200, message: '没有已连接的联动服务器' });
    }
    var mySyncState = relaySync.getSyncState();
    var catchupRequest = JSON.stringify({
      type: 'relay_catchup_request',
      server_id: process.env.RELAY_SERVER_ID || '',
      sync_state: mySyncState
    });
    var sentCount = 0;
    for (var i = 0; i < peers.length; i++) {
      try {
        var WebSocket = require('ws');
        if (peers[i].ws && peers[i].ws.readyState === WebSocket.OPEN) {
          peers[i].ws.send(catchupRequest);
          sentCount++;
        }
      } catch (e) { console.error('[Admin] Relay event failed:', e.message); }
    }
    res.json({ code: 200, message: '同步请求已发送到 ' + sentCount + ' 个服务器' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '触发同步失败' });
  }
});

router.get('/consistency-check', auth.requireAdmin, function(req, res) {
  var result = {};
  try {
    result.chat_count = db.prepare('SELECT COUNT(*) as cnt FROM chat_messages').get().cnt;
    result.pm_count = db.prepare('SELECT COUNT(*) as cnt FROM private_messages').get().cnt;
    result.gm_count = db.prepare('SELECT COUNT(*) as cnt FROM group_messages').get().cnt;
    result.post_count = db.prepare('SELECT COUNT(*) as cnt FROM community_posts').get().cnt;
    result.comment_count = db.prepare('SELECT COUNT(*) as cnt FROM community_comments').get().cnt;
    result.like_count = db.prepare('SELECT COUNT(*) as cnt FROM community_likes').get().cnt;
    result.reaction_count = db.prepare('SELECT COUNT(*) as cnt FROM message_reactions').get().cnt;
    result.bookmark_count = db.prepare('SELECT COUNT(*) as cnt FROM community_bookmarks').get().cnt;
    result.user_count = db.prepare('SELECT COUNT(*) as cnt FROM users').get().cnt;
    result.group_count = db.prepare('SELECT COUNT(*) as cnt FROM groups').get().cnt;
    result.exp_log_count = db.prepare('SELECT COUNT(*) as cnt FROM exp_log').get().cnt;
    result.broadcast_count = db.prepare('SELECT COUNT(*) as cnt FROM broadcasts').get().cnt;
    result.tombstone_count = db.prepare('SELECT COUNT(*) as cnt FROM sync_tombstones').get().cnt;
    result.watermarks = db.prepare('SELECT data_type, watermark, updated_at FROM sync_watermarks ORDER BY data_type').all();
  } catch (e) {
    return res.json({ code: 500, message: e.message });
  }
  res.json({ code: 200, message: 'ok', data: result });
});

router.get('/syncthing-status', function(req, res) {
  var config = require('../config');
  var syncthingConfig = config.syncthing;

  if (!syncthingConfig.apiKey) {
    return res.json({ code: 200, message: 'ok', data: { configured: false, message: 'Syncthing API Key 未配置' } });
  }

  var axios = require('axios');
  var baseUrl = 'http://' + syncthingConfig.host + ':' + syncthingConfig.port;

  var headers = { 'X-API-Key': syncthingConfig.apiKey };

  Promise.all([
    axios.get(baseUrl + '/rest/system/status', { headers: headers, timeout: 5000 }).catch(function(e) { return { data: null, error: e.message }; }),
    axios.get(baseUrl + '/rest/config', { headers: headers, timeout: 5000 }).catch(function(e) { return { data: null, error: e.message }; }),
    axios.get(baseUrl + '/rest/folder/status', { headers: headers, timeout: 5000 }).catch(function(e) { return { data: null, error: e.message }; })
  ]).then(function(results) {
    var systemStatus = results[0].data;
    var folderConfig = results[1].data;
    var folderStatus = results[2].data;

    var folders = [];
    if (folderConfig && folderConfig.folders) {
      var statusMap = {};
      if (folderStatus) {
        for (var k = 0; k < folderStatus.length; k++) {
          statusMap[folderStatus[k].id] = folderStatus[k];
        }
      }
      for (var i = 0; i < folderConfig.folders.length; i++) {
        var f = folderConfig.folders[i];
        var st = statusMap[f.id] || {};
        folders.push({
          id: f.id,
          label: f.label,
          path: f.path,
          state: st.state || 'unknown',
          globalFiles: st.globalFiles || 0,
          localFiles: st.localFiles || 0,
          needFiles: st.needFiles || 0,
          needBytes: st.needBytes || 0,
          lastScan: st.lastScan || null
        });
      }
    }

    var data = {
      configured: true,
      myID: systemStatus ? systemStatus.myID : null,
      version: systemStatus ? systemStatus.version : null,
      uptime: systemStatus ? systemStatus.uptime : 0,
      folders: folders,
      errors: []
    };

    if (!systemStatus) data.errors.push('无法获取系统状态');
    if (!folderConfig) data.errors.push('无法获取文件夹配置');

    res.json({ code: 200, message: 'ok', data: data });
  }).catch(function(e) {
    res.json({ code: 200, message: 'ok', data: { configured: true, error: '连接 Syncthing 失败: ' + e.message } });
  });
});

router.get('/tailscale-status', function(req, res) {
  var config = require('../config');
  var tailscaleConfig = config.tailscale;

  if (!tailscaleConfig.enabled) {
    return res.json({ code: 200, message: 'ok', data: { enabled: false, message: 'Tailscale 集成未启用' } });
  }

  var execSync = require('child_process').execSync;
  var result = { enabled: true, self: {}, peers: [], relay_ip: tailscaleConfig.relayIp };

  try {
    var output = execSync(tailscaleConfig.statusCommand, { encoding: 'utf-8', timeout: 5000, windowsHide: true });
    var status = JSON.parse(output);

    if (status.Self) {
      result.self = {
        hostname: status.Self.HostName || '',
        dnsName: status.Self.DNSName || '',
        tailscaleIPs: status.Self.TailscaleIPs || [],
        os: status.Self.OS || '',
        online: status.Self.Online || false
      };
    }

    if (status.Peer) {
      var peerKeys = Object.keys(status.Peer);
      for (var i = 0; i < peerKeys.length; i++) {
        var peer = status.Peer[peerKeys[i]];
        result.peers.push({
          hostname: peer.HostName || '',
          dnsName: peer.DNSName || '',
          tailscaleIPs: peer.TailscaleIPs || [],
          os: peer.OS || '',
          online: peer.Online || false,
          lastSeen: peer.LastSeen || null,
          relay: peer.Relay || ''
        });
      }
    }
  } catch (e) {
    result.error = '获取 Tailscale 状态失败: ' + e.message;
  }

  try {
    var ipOutput = execSync('tailscale ip -4 2>/dev/null || echo ""', { encoding: 'utf-8', timeout: 3000, windowsHide: true }).trim();
    if (ipOutput) result.self.tailscaleIPs = result.self.tailscaleIPs || [];
    if (ipOutput && result.self.tailscaleIPs.indexOf(ipOutput) === -1) {
      result.self.tailscaleIPs.unshift(ipOutput);
    }
  } catch (e) { console.error('[Admin] Relay event failed:', e.message); }

  res.json({ code: 200, message: 'ok', data: result });
});

router.get('/resource-settings', auth.requirePermission('manage_resources'), function(req, res) {
  try {
    var row = db.prepare('SELECT resource_settings_json FROM user_settings WHERE user_id = ?').get('__system__');
    var settings = {};
    if (row && row.resource_settings_json) {
      settings = JSON.parse(row.resource_settings_json);
    }
    // 兼容旧版 media_visible：如果存在旧字段，迁移为两个独立字段
    if (typeof settings.media_visible !== 'undefined' && typeof settings.video_visible === 'undefined' && typeof settings.music_visible === 'undefined') {
      settings.video_visible = settings.media_visible;
      settings.music_visible = settings.media_visible;
      delete settings.media_visible;
    }
    res.json({
      code: 200,
      message: 'ok',
      data: {
        video_visible: settings.video_visible !== false,
        music_visible: settings.music_visible !== false
      }
    });
  } catch (e) {
    res.json({ code: 200, message: 'ok', data: { video_visible: true, music_visible: true } });
  }
});

router.post('/resource-settings', auth.requirePermission('manage_resources'), function(req, res) {
  try {
    var videoVisible = req.body.video_visible;
    var musicVisible = req.body.music_visible;
    // 兼容旧版 media_visible 参数
    if (typeof videoVisible === 'undefined' && typeof musicVisible === 'undefined' && typeof req.body.media_visible !== 'undefined') {
      videoVisible = req.body.media_visible;
      musicVisible = req.body.media_visible;
    }
    if (typeof videoVisible === 'undefined' && typeof musicVisible === 'undefined') {
      return res.status(400).json({ code: 400, message: '缺少参数' });
    }
    var row = db.prepare('SELECT resource_settings_json FROM user_settings WHERE user_id = ?').get('__system__');
    var settings = {};
    if (row && row.resource_settings_json) {
      settings = JSON.parse(row.resource_settings_json);
    }
    // 清除旧字段
    delete settings.media_visible;
    if (typeof videoVisible !== 'undefined') {
      settings.video_visible = !!videoVisible;
    }
    if (typeof musicVisible !== 'undefined') {
      settings.music_visible = !!musicVisible;
    }
    var existing = db.prepare('SELECT 1 FROM user_settings WHERE user_id = ?').get('__system__');
    if (existing) {
      db.prepare('UPDATE user_settings SET resource_settings_json = ?, updated_at = datetime(\'now\') WHERE user_id = ?').run(JSON.stringify(settings), '__system__');
    } else {
      db.prepare('INSERT INTO user_settings (user_id, resource_settings_json, updated_at) VALUES (?, ?, datetime(\'now\'))').run('__system__', JSON.stringify(settings));
    }
    res.json({ code: 200, message: 'ok', data: { video_visible: settings.video_visible, music_visible: settings.music_visible } });
  } catch (e) {
    res.status(500).json({ code: 500, message: '保存失败' });
  }
});

// GET /api/admin/chat-stats - Chat statistics and online users
router.get('/chat-stats', auth.requirePermission('manage_chat'), function(req, res) {
  try {
    var chatServer = require('../ws/chat-server');
    var onlineUsers = chatServer.getOnlineUsers ? chatServer.getOnlineUsers() : [];
    var onlineCount = onlineUsers.length;
    var totalUsers = db.prepare('SELECT COUNT(*) as cnt FROM users WHERE status = ?').get('active').cnt;
    var groupCount = 0;
    try { groupCount = db.prepare('SELECT COUNT(*) as cnt FROM groups').get().cnt; } catch (e) {}
    var recentMessages = 0;
    try {
      var row = db.prepare("SELECT COUNT(*) as cnt FROM group_messages WHERE created_at > datetime('now', '-24 hours')").get();
      recentMessages = row ? row.cnt : 0;
    } catch (e) {}
    var groups = [];
    try {
      groups = db.prepare('SELECT g.group_id, g.group_name, g.creator_id, g.created_at, (SELECT COUNT(*) FROM group_members WHERE group_id = g.group_id) as member_count FROM groups g ORDER BY g.created_at DESC LIMIT 100').all();
    } catch (e) {}
    res.json({
      code: 200,
      message: 'ok',
      data: {
        online_count: onlineCount,
        total_users: totalUsers,
        group_count: groupCount,
        recent_messages_24h: recentMessages,
        online_users: onlineUsers,
        groups: groups
      }
    });
  } catch (e) {
    res.json({ code: 200, message: 'ok', data: { online_count: 0, total_users: 0, group_count: 0, recent_messages_24h: 0, online_users: [], groups: [] } });
  }
});

// DELETE /api/admin/chat/messages/:messageId - Delete a chat message
router.delete('/chat/messages/:messageId', auth.requirePermission('manage_chat'), function(req, res) {
  var messageId = req.params.messageId;
  if (!messageId) return res.status(400).json({ code: 400, message: '缺少消息ID' });
  try {
    var msg = db.prepare('SELECT * FROM group_messages WHERE message_id = ?').get(messageId);
    if (!msg) return res.status(404).json({ code: 404, message: '消息不存在' });
    // 权限边界明确区分：班管只能删除本班用户发送的消息（对班成员在跨班群里的
    // 消息由其本班班管管理）。999999 开发者账号不受限。
    var delAdminClass = getUserAdminClass(req.user.user_id);
    if (delAdminClass) {
      var delSenderClass = msg.sender_id ? String(msg.sender_id).substring(2, 4) : '';
      if (delSenderClass !== delAdminClass) {
        return res.status(403).json({ code: 403, message: '只能删除本班用户发送的消息' });
      }
    }
    db.prepare('DELETE FROM group_messages WHERE message_id = ?').run(messageId);
    try {
      var chatServer = require('../ws/chat-server');
      chatServer.broadcastToIsland({
        type: 'message_deleted',
        message_id: messageId,
        group_id: msg.group_id,
        deleted_by: req.user.user_id
      });
    } catch (e) {}
    logAction(req.user.user_id, 'delete_chat_message', messageId, 'Group: ' + msg.group_id);
    res.json({ code: 200, message: '消息已删除' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '删除失败' });
  }
});

// GET /api/admin/chat/groups/:groupId/messages - Get group messages for admin
router.get('/chat/groups/:groupId/messages', auth.requirePermission('manage_chat'), function(req, res) {
  var groupId = req.params.groupId;
  var limit = parseInt(req.query.limit) || 50;
  var before = req.query.before || '';
  if (limit > 200) limit = 200;
  try {
    var msgs;
    if (before) {
      msgs = db.prepare('SELECT * FROM group_messages WHERE group_id = ? AND created_at < (SELECT created_at FROM group_messages WHERE message_id = ?) ORDER BY created_at DESC LIMIT ?').all(groupId, before, limit);
    } else {
      msgs = db.prepare('SELECT * FROM group_messages WHERE group_id = ? ORDER BY created_at DESC LIMIT ?').all(groupId, limit);
    }
    for (var i = 0; i < msgs.length; i++) {
      if (msgs[i].created_at) msgs[i].created_at = time.toISOString(msgs[i].created_at);
    }
    msgs.reverse();
    res.json({ code: 200, message: 'ok', data: { messages: msgs } });
  } catch (e) {
    res.json({ code: 200, message: 'ok', data: { messages: [] } });
  }
});

function isClassAdminUser(req) {
  if (!req.user) return false;
  return constants.isClassAdmin(req.user.user_id) || constants.isSystemAdmin(req.user.user_id);
}

var _pm2Module = null;
function getPm2() {
  if (_pm2Module) return _pm2Module;
  try {
    _pm2Module = require('pm2');
    return _pm2Module;
  } catch (e) {
    return null;
  }
}

function pm2Connect(callback) {
  var pm2 = getPm2();
  if (!pm2) return callback(new Error('PM2 module not installed'));
  pm2.connect(function(err) {
    if (err) {
      try { pm2.disconnect(); } catch (e) {}
      return callback(new Error('PM2 daemon not running. Start PM2 first: pm2 start ecosystem.config.js'));
    }
    callback(null, pm2);
  });
}

router.get('/pm2/status', function(req, res) {
  if (!isClassAdminUser(req)) return res.status(403).json({ code: 403, message: '仅班管可操作' });
  pm2Connect(function(err, pm2) {
    if (err) return res.status(500).json({ code: 500, message: err.message });
    pm2.list(function(err2, list) {
      pm2.disconnect();
      if (err2) return res.status(500).json({ code: 500, message: err2.message });
      var processes = list.map(function(p) {
        return {
          pid: p.pid,
          name: p.name,
          pm_id: p.pm_id,
          status: p.pm2_env.status,
          mode: p.pm2_env.exec_mode,
          restarts: p.pm2_env.restart_time,
          uptime: p.pm2_env.pm_uptime,
          cpu: p.monit ? p.monit.cpu : 0,
          memory: p.monit ? p.monit.memory : 0,
          memory_limit: p.pm2_env.max_memory_restart || null,
          node_version: p.pm2_env.node_version || null,
          script: p.pm2_env.pm_exec_path || null,
          cwd: p.pm2_env.pm_cwd || null,
          error_file: p.pm2_env.pm_err_log_path || null,
          out_file: p.pm2_env.pm_out_log_path || null
        };
      });
      res.json({ code: 200, message: 'ok', data: { processes: processes, timestamp: new Date().toISOString() } });
    });
  });
});

router.post('/pm2/restart', function(req, res) {
  if (!isClassAdminUser(req)) return res.status(403).json({ code: 403, message: '仅班管可操作' });
  // Audit BEFORE the action, never in the pm2 callback: restarting this app
  // kills the very process serving the request, so a callback-based write
  // races the SIGINT and can be lost -> the restart becomes untraceable.
  logAction(req.user.user_id, 'pm2_restart', 'classintra-server', 'Restart requested via admin panel');
  pm2Connect(function(err, pm2) {
    if (err) return res.status(500).json({ code: 500, message: err.message });
    pm2.restart('classintra-server', function(err2, proc) {
      pm2.disconnect();
      if (err2) return res.status(500).json({ code: 500, message: err2.message });
      res.json({ code: 200, message: 'Restarted', data: { name: 'classintra-server' } });
    });
  });
});

router.post('/pm2/stop', function(req, res) {
  if (!isClassAdminUser(req)) return res.status(403).json({ code: 403, message: '仅班管可操作' });
  // Audit BEFORE the action, never in the pm2 callback: stopping this app
  // kills the very process serving the request (SIGINT arrives first), so a
  // callback-based write is usually lost -> "who stopped the site" becomes
  // untraceable. Happened on 2026-09-30 16:28: stop executed, admin_logs empty.
  logAction(req.user.user_id, 'pm2_stop', 'classintra-server', 'Stop requested via admin panel');
  pm2Connect(function(err, pm2) {
    if (err) return res.status(500).json({ code: 500, message: err.message });
    pm2.stop('classintra-server', function(err2, proc) {
      pm2.disconnect();
      if (err2) return res.status(500).json({ code: 500, message: err2.message });
      res.json({ code: 200, message: 'Stopped', data: { name: 'classintra-server' } });
    });
  });
});

router.post('/pm2/start', function(req, res) {
  if (!isClassAdminUser(req)) return res.status(403).json({ code: 403, message: '仅班管可操作' });
  pm2Connect(function(err, pm2) {
    if (err) return res.status(500).json({ code: 500, message: err.message });
    pm2.start('classintra-server', function(err2, proc) {
      pm2.disconnect();
      if (err2) return res.status(500).json({ code: 500, message: err2.message });
      logAction(req.user.user_id, 'pm2_start', 'classintra-server', 'Started via admin panel');
      res.json({ code: 200, message: 'Started', data: { name: 'classintra-server' } });
    });
  });
});

router.post('/pm2/flush-logs', function(req, res) {
  if (!isClassAdminUser(req)) return res.status(403).json({ code: 403, message: '仅班管可操作' });
  pm2Connect(function(err, pm2) {
    if (err) return res.status(500).json({ code: 500, message: err.message });
    pm2.flush('classintra-server', function(err2) {
      pm2.disconnect();
      if (err2) return res.status(500).json({ code: 500, message: err2.message });
      logAction(req.user.user_id, 'pm2_flush', 'classintra-server', 'Flushed logs via admin panel');
      res.json({ code: 200, message: 'Logs flushed' });
    });
  });
});

router.get('/pm2/logs', function(req, res) {
  if (!isClassAdminUser(req)) return res.status(403).json({ code: 403, message: '仅班管可操作' });
  var lines = parseInt(req.query.lines) || 100;
  var logDir = path.resolve(__dirname, '../../logs');
  var result = { out: [], error: [] };
  try {
    var outFile = path.join(logDir, 'server-out.log');
    var outContent = fs.readFileSync(outFile, 'utf8');
    var outLines = outContent.trim().split('\n');
    result.out = outLines.slice(-lines);
  } catch (e) { result.outError = e.message; }
  try {
    var errFile = path.join(logDir, 'server-error.log');
    var errContent = fs.readFileSync(errFile, 'utf8');
    var errLines = errContent.trim().split('\n');
    result.error = errLines.slice(-lines);
  } catch (e) { result.errorError = e.message; }
  res.json({ code: 200, message: 'ok', data: result });
});

router.get('/pm2/describe', function(req, res) {
  if (!isClassAdminUser(req)) return res.status(403).json({ code: 403, message: '仅班管可操作' });
  pm2Connect(function(err, pm2) {
    if (err) return res.status(500).json({ code: 500, message: err.message });
    pm2.describe('classintra-server', function(err2, desc) {
      pm2.disconnect();
      if (err2) return res.status(500).json({ code: 500, message: err2.message });
      var d = desc && desc[0] ? desc[0] : null;
      if (!d) return res.json({ code: 200, message: 'ok', data: null });
      var info = {
        pid: d.pid,
        name: d.name,
        status: d.pm2_env ? d.pm2_env.status : 'unknown',
        mode: d.pm2_env ? d.pm2_env.exec_mode : 'unknown',
        restarts: d.pm2_env ? d.pm2_env.restart_time : 0,
        uptime: d.pm2_env ? d.pm2_env.pm_uptime : null,
        cpu: d.monit ? d.monit.cpu : 0,
        memory: d.monit ? d.monit.memory : 0,
        unstable_restarts: d.pm2_env ? d.pm2_env.unstable_restarts : 0,
        created_at: d.pm2_env ? d.pm2_env.created_at : null,
        script: d.pm2_env ? d.pm2_env.pm_exec_path : null,
        cwd: d.pm2_env ? d.pm2_env.pm_cwd : null,
        node_args: d.pm2_env ? d.pm2_env.node_args : [],
        // 不返回 pm2_env.env：其中含 JWT_SECRET 等敏感环境变量，班管（学生账号）可访问此接口
        error_file: d.pm2_env ? d.pm2_env.pm_err_log_path : null,
        out_file: d.pm2_env ? d.pm2_env.pm_out_log_path : null
      };
      res.json({ code: 200, message: 'ok', data: info });
    });
  });
});

// AI 模型管理仅限班管（不是班干）
function requireClassAdmin(req, res, next) {
  if (!req.user || !constants.isClassAdmin(req.user.user_id)) {
    return res.status(403).json({ code: 403, message: '仅班管可管理AI设置' });
  }
  next();
}

router.get('/ai-settings', requireClassAdmin, function(req, res) {
  var page = parseInt(req.query.page) || 1;
  var limit = parseInt(req.query.limit) || 50;
  var search = req.query.search || '';
  var offset = (page - 1) * limit;

  var whereClause = 'WHERE 1=1';
  var params = [];
  if (search) {
    whereClause += ' AND (u.net_name LIKE ? OR u.real_name LIKE ? OR u.user_id LIKE ?)';
    params.push('%' + search + '%', '%' + search + '%', '%' + search + '%');
  }

  var countStmt = db.prepare('SELECT COUNT(*) as total FROM users u ' + whereClause);
  var countResult = countStmt.get.apply(countStmt, params);
  var total = countResult.total;

  var dataStmt = db.prepare(
    'SELECT u.id, u.net_name, u.real_name, u.user_id, u.status, ' +
    'COALESCE(s.ai_settings_json, \'{}\') as ai_settings_json ' +
    'FROM users u LEFT JOIN user_settings s ON u.user_id = s.user_id ' +
    whereClause + ' ORDER BY u.created_at DESC LIMIT ? OFFSET ?'
  );
  var dataParams = params.concat([limit, offset]);
  var users = dataStmt.all.apply(dataStmt, dataParams);
  var aiPolicyLabelMap = buildAiPolicyLabelMap();

  for (var i = 0; i < users.length; i++) {
    try {
      var aiSettings = JSON.parse(users[i].ai_settings_json || '{}');
      users[i].ai_model = aiSettings.model || '';
      users[i].ai_policy = aiSettings.policy_id || '';
      users[i].ai_policy_label = aiPolicyLabelMap[users[i].ai_policy] || '';
    } catch (e) {
      users[i].ai_model = '';
      users[i].ai_policy = '';
      users[i].ai_policy_label = '';
    }
    delete users[i].ai_settings_json;
    delete users[i].deepseek_enabled;
  }

  res.json({ code: 200, message: 'ok', data: { users: users, total: total, page: page, limit: limit } });
});

// 旧 DeepSeek 单独开关已废弃。ai-chat 应用已于 2026-10-24 下线删除，
// AI 使用策略（ai_policies）随之下线；ai_settings_json 现仅承载超能岛浏览器开关。

// POST /api/admin/ai-settings/batch-browser - 批量开启/关闭超能岛浏览器权限
router.post('/ai-settings/batch-browser', requireClassAdmin, function(req, res) {
  var userIds = req.body.user_ids || [];
  var enabled = req.body.enabled ? true : false;

  if (!userIds.length) {
    return res.status(400).json({ code: 400, message: '请选择用户' });
  }

  for (var i = 0; i < userIds.length; i++) {
    var uid = userIds[i];
    var user = db.prepare('SELECT user_id, info_json FROM users WHERE user_id = ?').get(uid);
    if (user) {
      var info = {};
      try { info = JSON.parse(user.info_json || '{}'); } catch (e) { info = {}; }
      info.browser_enabled = enabled;
      db.prepare('UPDATE users SET info_json = ?, updated_at = datetime(\'now\') WHERE user_id = ?')
        .run(JSON.stringify(info), uid);

      // 通过 WebSocket 广播用户资料更新，客户端实时同步
      try {
        var relayBusBrowser = require('../utils/relay-bus');
        relayBusBrowser.emit('user_profile_updated', {
          user_id: uid,
          info_json: JSON.stringify(info)
        });
      } catch (e) { console.error('[Admin] Browser batch broadcast failed:', e.message); }
    }
  }

  logAction(req.user.user_id, 'batch_toggle_browser', userIds.join(','), 'browser_enabled=' + enabled);
  res.json({ code: 200, message: 'ok' });
});

// ======== 天气提醒设置 ========

// GET /api/admin/weather-alert/settings - 获取所有天气提醒时间设置
router.get('/weather-alert/settings', function(req, res) {
  try {
    var schedules = db.prepare('SELECT * FROM weather_alert_settings ORDER BY schedule_time ASC').all();
    for (var i = 0; i < schedules.length; i++) {
      schedules[i].enabled = schedules[i].enabled ? true : false;
      if (schedules[i].created_at) schedules[i].created_at = time.toISOString(schedules[i].created_at);
    }
    res.json({ code: 200, data: { schedules: schedules } });
  } catch (e) {
    res.status(500).json({ code: 500, message: '获取天气提醒设置失败' });
  }
});

// POST /api/admin/weather-alert/settings - 添加新的提醒时间
router.post('/weather-alert/settings', function(req, res) {
  var scheduleTime = req.body.schedule_time;
  if (!scheduleTime) {
    return res.status(400).json({ code: 400, message: '缺少提醒时间' });
  }
  // 验证 HH:MM 格式
  if (!/^\d{2}:\d{2}$/.test(scheduleTime)) {
    return res.status(400).json({ code: 400, message: '时间格式错误，应为 HH:MM' });
  }
  var parts = scheduleTime.split(':');
  var hour = parseInt(parts[0]);
  var minute = parseInt(parts[1]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return res.status(400).json({ code: 400, message: '时间范围无效' });
  }
  // 不允许重复时间
  var existing = db.prepare('SELECT id FROM weather_alert_settings WHERE schedule_time = ?').get(scheduleTime);
  if (existing) {
    return res.status(400).json({ code: 400, message: '该提醒时间已存在' });
  }
  try {
    var result = db.prepare("INSERT INTO weather_alert_settings (schedule_time, enabled, created_at) VALUES (?, 1, datetime('now'))").run(scheduleTime);
    var row = db.prepare('SELECT * FROM weather_alert_settings WHERE id = ?').get(result.lastInsertRowid);
    row.enabled = row.enabled ? true : false;
    if (row.created_at) row.created_at = time.toISOString(row.created_at);
    logAction(req.user.user_id, 'add_weather_alert', String(result.lastInsertRowid), 'Schedule: ' + scheduleTime);
    res.json({ code: 200, message: '添加成功', data: row });
  } catch (e) {
    res.status(500).json({ code: 500, message: '添加天气提醒失败' });
  }
});

// DELETE /api/admin/weather-alert/settings/:id - 删除指定提醒时间
router.delete('/weather-alert/settings/:id', function(req, res) {
  var id = req.params.id;
  try {
    var row = db.prepare('SELECT * FROM weather_alert_settings WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ code: 404, message: '提醒设置不存在' });
    }
    db.prepare('DELETE FROM weather_alert_settings WHERE id = ?').run(id);
    logAction(req.user.user_id, 'delete_weather_alert', String(id), 'Schedule: ' + row.schedule_time);
    res.json({ code: 200, message: '删除成功' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '删除天气提醒失败' });
  }
});

// PATCH /api/admin/weather-alert/settings/:id - 更新提醒时间
router.patch('/weather-alert/settings/:id', function(req, res) {
  var id = req.params.id;
  var scheduleTime = req.body.schedule_time;
  var enabled = req.body.enabled;

  var row = db.prepare('SELECT * FROM weather_alert_settings WHERE id = ?').get(id);
  if (!row) {
    return res.status(404).json({ code: 404, message: '提醒设置不存在' });
  }

  var fields = [];
  var values = [];

  if (scheduleTime !== undefined) {
    if (!/^\d{2}:\d{2}$/.test(scheduleTime)) {
      return res.status(400).json({ code: 400, message: '时间格式错误，应为 HH:MM' });
    }
    var parts = scheduleTime.split(':');
    var hour = parseInt(parts[0]);
    var minute = parseInt(parts[1]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
      return res.status(400).json({ code: 400, message: '时间范围无效' });
    }
    // 检查重复（排除自身）
    var dup = db.prepare('SELECT id FROM weather_alert_settings WHERE schedule_time = ? AND id != ?').get(scheduleTime, id);
    if (dup) {
      return res.status(400).json({ code: 400, message: '该提醒时间已存在' });
    }
    fields.push('schedule_time = ?');
    values.push(scheduleTime);
  }

  if (enabled !== undefined) {
    fields.push('enabled = ?');
    values.push(enabled ? 1 : 0);
  }

  if (fields.length === 0) {
    return res.status(400).json({ code: 400, message: '无有效更新字段' });
  }

  values.push(id);
  var updateStmt = db.prepare('UPDATE weather_alert_settings SET ' + fields.join(', ') + ' WHERE id = ?');
  updateStmt.run.apply(updateStmt, values);

  var updated = db.prepare('SELECT * FROM weather_alert_settings WHERE id = ?').get(id);
  updated.enabled = updated.enabled ? true : false;
  if (updated.created_at) updated.created_at = time.toISOString(updated.created_at);
  logAction(req.user.user_id, 'update_weather_alert', String(id), 'Schedule: ' + (scheduleTime || row.schedule_time));
  res.json({ code: 200, message: '更新成功', data: updated });
});

// GET /api/admin/weather-alert/check - 手动触发天气检查
router.get('/weather-alert/check', function(req, res) {
  // 模块化边界：weather 为可选业务模块，经 optional-module 存在性加载，缺失时降级而非抛错
  var optionalModule = require('../core/optional-module');
  var weatherRoute = optionalModule.load('weather');
  if (!weatherRoute || typeof weatherRoute.checkWeatherAlert !== 'function') {
    return res.status(404).json({ code: 404, message: '天气模块未安装或不可用（apps/weather 缺失）' });
  }
  weatherRoute.checkWeatherAlert().then(function(result) {
    res.json({
      code: 200,
      data: {
        has_rain: result.has_rain,
        rain_text: result.rain_text,
        has_warning: result.has_warning,
        warnings: result.warnings,
        current_weather: result.current
      }
    });
  }).catch(function(err) {
    res.status(500).json({ code: 500, message: '天气检查失败: ' + err.message });
  });
});

// POST /api/admin/weather-alert/broadcast - 手动广播天气提醒
router.post('/weather-alert/broadcast', function(req, res) {
  var alertType = req.body.alert_type || 'both';
  var rainText = req.body.rain_text || '';
  var warnings = req.body.warnings || [];

  if (['rain', 'warning', 'both'].indexOf(alertType) === -1) {
    return res.status(400).json({ code: 400, message: '无效的提醒类型' });
  }

  try {
    var relayBus = require('../utils/relay-bus');
    // 天气预警仅广播本地，不中继到其他服务器
    relayBus.emitLocal('weather_alert', {
      alert_type: alertType,
      rain_text: rainText,
      warnings: warnings,
      timestamp: new Date().toISOString()
    });
    logAction(req.user.user_id, 'broadcast_weather_alert', '', 'Type: ' + alertType);
    res.json({ code: 200, message: '天气提醒已广播' });
  } catch (e) {
    console.error('[Admin] Weather alert broadcast failed:', e.message);
    res.status(500).json({ code: 500, message: '广播天气提醒失败' });
  }
});

// ===== 应用管控 =====
// 管理员/班干控制每个桌面应用的启用与禁用，禁用的应用不在用户桌面显示

// 桌面应用元数据
//
// **名单必须动态生成**。桌面上的图标来自前端 core/app-registry.js 扫描
// apps/*/manifest.json；这里过去是一份手抄的常量数组。两份名单一旦漂移，
// 症状就是「桌面能看到图标、管控面板里却没有它 —— 查不到也管不了」。
// Cluss 和「应用市场」正是掉在这个缝里：manifest 里有，名单里抄漏了。
// 现在名单与「能否禁用」都回到 manifest 这一份唯一的真相源。
//
// 仍然手写的只有展示用的配色与 Font Awesome 兜底图标，原因：manifest 的 icon 是
// **图片路径**（给桌面显示真图标用），而 APP_CONTROL_META 给的是 FA 类名
// （<i :class="app.icon">）。两套图标体系并存是有意的：管控卡片优先渲染 manifest
// 的真实图标（iconUrl），拿不到图片时才退回 FA 图标，所以新增应用时这里可以不登记。
//
// ⚠️ 2026-10-22：此前管控面板只渲染 FA 图标，与桌面看到的品牌图标完全不一致
// （用户反馈「图标不是应用实际图标」）。现由 resolveAppIconUrl() 把 manifest.icon
// 统一翻译成可访问 URL 一并下发，前端优先用 iconUrl。

var APP_CONTROL_META = {
  chat:       { icon: 'fa-solid fa-comments', color: '#007AFF' },
  community:  { icon: 'fa-solid fa-people-group', color: '#FF9500' },
  resource:   { icon: 'fa-solid fa-folder', color: '#5856D6' },
  weather:    { icon: 'fa-solid fa-cloud-sun-rain', color: '#5AC8FA' },
  music:      { icon: 'fa-solid fa-music', color: '#FF2D55' },
  settings:   { icon: 'fa-solid fa-gear', color: '#8E8E93' },
  timetable:  { icon: 'fa-solid fa-table-list', color: '#FF3B30' },
  calendar:   { icon: 'fa-solid fa-calendar-days', color: '#FF3B30' },
  countdown:  { icon: 'fa-solid fa-hourglass-half', color: '#FF9500' },
  admin:      { icon: 'fa-solid fa-shield-halved', color: '#FF3B30' },
  calculator: { icon: 'fa-solid fa-calculator', color: '#5856D6' },
  cluss:      { icon: 'fa-solid fa-graduation-cap', color: '#2F6BDD' },
  market:     { icon: 'fa-solid fa-store', color: '#5856D6' }
  // 超能岛浏览器不通过应用管控管理，改为 per-user browser_enabled（Admin → 用户列表 → 编辑用户）
};

// 新应用忘了登记 meta 时的兜底：不报错，只是图标是个灰方块
var APP_META_FALLBACK = { icon: 'fa-solid fa-cube', color: '#8E8E93' };

// 把 manifest.icon 翻译成浏览器可直接请求的 URL。
// 规则与前端 core/app-registry.js 保持一致，两处必须同口径，否则「桌面图标正常、
// 管控面板空白」：
//   '/resources/public/icons/Chat.png' → 原样使用（绝对路径）
//   './icon.png'                       → '/apps-static/<name>/icon.png'（图标随应用目录走）
//   'http(s)://...'                     → 原样使用（远端图标）
// 拿不到可用地址时返回 ''，前端退回 FA 兜底。
function resolveAppIconUrl(m) {
  if (!m || !m.name) return '';
  var icon = typeof m.icon === 'string' ? m.icon.trim() : '';
  if (!icon) return '';
  if (icon.indexOf('http://') === 0 || icon.indexOf('https://') === 0) return icon;
  if (icon.charAt(0) === '/') return icon;
  if (icon.indexOf('./') === 0) {
    var rest = icon.replace(/^\.\//, '');
    var base = m._sourceType === 'market' ? '/market-static/' : '/apps-static/';
    return base + m.name + '/' + rest;
  }
  // 裸文件名（'icon.png'）：manifest-schema 允许，按应用目录解析
  if (icon.indexOf('/') === -1 && icon.indexOf('\\') === -1) {
    var base2 = m._sourceType === 'market' ? '/market-static/' : '/apps-static/';
    return base2 + m.name + '/' + icon;
  }
  return '';
}

function loadDesktopApps() {
  try {
    return manifestLoader.loadManifests()
      .filter(function(m) {
        return m._sourceType === 'app' && (m.category || 'desktop') === 'desktop';
      })
      .sort(function(a, b) { return (a.order || 99) - (b.order || 99); })
      .map(function(m) {
        var meta = APP_CONTROL_META[m.name] || APP_META_FALLBACK;
        return {
          name: m.name,
          label: m.label || m.name,
          icon: meta.icon,
          iconUrl: resolveAppIconUrl(m),
          color: m.color || meta.color,
          // 「不可禁用」同样回到 manifest 的 canDisable：
          // settings / admin / market 都写了 false，此前语义又被抄了一份到 protected
          protected: m.canDisable === false
        };
      });
  } catch (e) {
    console.error('[Admin] 读取应用 manifest 失败，应用管控退回静态名单:', e.message);
    return Object.keys(APP_CONTROL_META).map(function(name) {
      return {
        name: name, label: name,
        icon: APP_CONTROL_META[name].icon,
        iconUrl: '',
        color: APP_CONTROL_META[name].color,
        protected: false
      };
    });
  }
}

var DESKTOP_APPS = loadDesktopApps();

// GET /api/admin/app-control - 获取所有应用及启用状态
router.get('/app-control', auth.requirePermission('manage_app_control'), function(req, res) {
  try {
    var rows = db.prepare('SELECT app_name, enabled, updated_by, updated_at FROM app_control').all();
    var statusMap = {};
    for (var i = 0; i < rows.length; i++) {
      statusMap[rows[i].app_name] = {
        enabled: rows[i].enabled ? true : false,
        updated_by: rows[i].updated_by || '',
        updated_at: rows[i].updated_at || ''
      };
    }
    var apps = DESKTOP_APPS.map(function(app) {
      var status = statusMap[app.name] || { enabled: true, updated_by: '', updated_at: '' };
      return {
        name: app.name,
        label: app.label,
        icon: app.icon,
        iconUrl: app.iconUrl || '',
        color: app.color,
        enabled: status.enabled,
        protected: !!app.protected,
        source: 'builtin',
        updated_by: status.updated_by,
        updated_at: status.updated_at
      };
    });
    var installedMarketApps = marketService.listInstalled();
    for (var mi = 0; mi < installedMarketApps.length; mi++) {
      var marketApp = installedMarketApps[mi];
      var marketStatus = statusMap[marketApp.name] || {
        enabled: marketApp.enabled !== false,
        updated_by: '',
        updated_at: ''
      };
      apps.push({
        name: marketApp.name,
        label: marketApp.label,
        // 市场应用的 icon 在 listInstalled() 里已翻译成 URL（/market-static/... 或
        // /api/market/asset?...），不能当 Font Awesome 类名用 —— 直接作为 iconUrl，
        // icon 留一个通用兜底类名，避免前端拿 URL 去当 class。
        icon: 'fa-solid fa-cube',
        iconUrl: (typeof marketApp.icon === 'string' && (marketApp.icon.charAt(0) === '/' || marketApp.icon.indexOf('http') === 0)) ? marketApp.icon : '',
        color: marketApp.color,
        version: marketApp.version,
        route: marketApp.route,
        enabled: marketStatus.enabled,
        protected: false,
        source: marketApp.source || 'market',
        installedAt: marketApp.installedAt,
        updated_by: marketStatus.updated_by,
        updated_at: marketStatus.updated_at
      });
    }
    res.json({ code: 200, data: { apps: apps } });
  } catch (e) {
    console.error('[Admin] Get app-control failed:', e.message);
    res.status(500).json({ code: 500, message: '获取应用管控状态失败' });
  }
});

// PUT /api/admin/app-control/:appName - 更新应用启用状态
router.put('/app-control/:appName', auth.requirePermission('manage_app_control'), function(req, res) {
  var appName = req.params.appName;
  // 验证应用名合法
  var validApp = null;
  for (var i = 0; i < DESKTOP_APPS.length; i++) {
    if (DESKTOP_APPS[i].name === appName) { validApp = DESKTOP_APPS[i]; break; }
  }
  if (!validApp) {
    var installedMarketApps = marketService.listInstalled();
    for (var mi = 0; mi < installedMarketApps.length; mi++) {
      if (installedMarketApps[mi].name === appName) {
        validApp = installedMarketApps[mi];
        break;
      }
    }
  }
  if (!validApp) {
    return res.status(400).json({ code: 400, message: '无效的应用名称' });
  }
  // protected 应用不允许禁用（settings 永远可用；admin 仅管理员/班干可见，禁用会锁死管理入口）
  if (validApp.protected && !req.body.enabled) {
    return res.status(400).json({ code: 400, message: validApp.label + '应用不允许禁用' });
  }
  var enabled = req.body.enabled ? 1 : 0;
  try {
    db.prepare("INSERT INTO app_control (app_name, enabled, updated_by, updated_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT(app_name) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
      .run(appName, enabled, req.user.user_id || '');
    logAction(req.user.user_id, enabled ? 'enable_app' : 'disable_app', appName, validApp.label);
    try {
      var chatServer = require('../ws/chat-server');
      chatServer.broadcast({
        type: 'market_app_control_changed',
        appName: appName,
        enabled: enabled === 1,
        updatedBy: req.user.user_id || ''
      });
    } catch (broadcastError) {}
    // 出站 Webhook：应用启停对外可见（外部门户据此收起 / 恢复入口）
    require('../integrations/emit').emit(enabled === 1 ? 'app.enabled' : 'app.disabled', {
      name: appName,
      label: validApp.label || appName,
      source: validApp.source || 'builtin',
      operator: req.user.user_id || ''
    });
    // 启停联动定时任务：停用即撤掉任务，启用时按 manifest 重新注册
    try {
      var scheduler = require('../core/app-scheduler');
      if (enabled === 1) scheduler.syncApp(appName);
      else scheduler.unregister(appName);
    } catch (schedError) {
      console.warn('[Admin] 定时任务同步失败:', schedError.message);
    }
    // 独立端口型市场应用：启停联动子进程（停用杀进程，启用拉起）
    try {
      // ⚠️ 不要再写 `var marketService = require(...)`：`var` 会提升到函数作用域，
      // 把顶层那个 marketService 遮蔽成 undefined，导致上面查找第三方应用时
      // marketService.listInstalled() 直接 500（第三方禁用失效的根因）。
      marketService.refreshProcessState(appName, enabled === 1);
    } catch (procError) {
      console.warn('[Admin] 进程型应用启停联动失败:', procError.message);
    }
    res.json({ code: 200, message: enabled ? '应用已启用' : '应用已禁用', data: { app_name: appName, enabled: enabled ? true : false } });
  } catch (e) {
    console.error('[Admin] Update app-control failed:', e.message);
    res.status(500).json({ code: 500, message: '更新应用状态失败' });
  }
});

// ===== 系统功能开关 =====

// GET /api/admin/lock-screen - 获取锁屏功能开关状态
router.get('/lock-screen', auth.requirePermission('manage_app_control'), function(req, res) {
  try {
    var row = db.prepare("SELECT value FROM system_settings WHERE key = 'lock_screen'").get();
    var enabled = row ? row.value !== '0' : true;
    res.json({ code: 200, data: { enabled: enabled } });
  } catch (e) {
    console.error('[Admin] Get lock-screen failed:', e.message);
    res.status(500).json({ code: 500, message: '获取锁屏开关状态失败' });
  }
});

// PUT /api/admin/lock-screen - 更新锁屏功能开关
router.put('/lock-screen', auth.requirePermission('manage_app_control'), function(req, res) {
  var enabled = req.body.enabled ? '1' : '0';
  try {
    db.prepare("INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('lock_screen', ?, datetime('now'))").run(enabled);
    logAction(req.user.user_id, 'set_lock_screen', 'lock_screen', enabled);
    // 广播给在线客户端，实时生效（无需刷新）
    var chatServer = require('../ws/chat-server');
    chatServer.broadcast({ type: 'lock_screen_changed', enabled: enabled === '1' });
    res.json({ code: 200, message: enabled === '1' ? '锁屏功能已开启' : '锁屏功能已关闭', data: { enabled: enabled === '1' } });
  } catch (e) {
    console.error('[Admin] Update lock-screen failed:', e.message);
    res.status(500).json({ code: 500, message: '更新锁屏开关失败' });
  }
});

// GET /api/admin/experimental-features - 获取实验性功能开关（管理员配置）
router.get('/experimental-features', auth.requirePermission('manage_app_control'), function(req, res) {
  try {
    res.json({ code: 200, data: { features: require('../core/experimental-features').readRaw(db) } });
  } catch (e) {
    console.error('[Admin] Get experimental features failed:', e.message);
    res.status(500).json({ code: 500, message: '获取实验性功能设置失败' });
  }
});

// PUT /api/admin/experimental-features - 更新实验性功能开关（全局生效）
router.put('/experimental-features', auth.requirePermission('manage_app_control'), function(req, res) {
  try {
    var features = require('../core/experimental-features').save(db, req.body && req.body.features);
    logAction(req.user.user_id, 'set_experimental_features', 'experimental_features', JSON.stringify(features));
    // 广播给在线客户端，实时生效（无需刷新）
    var chatServer = require('../ws/chat-server');
    chatServer.broadcast({ type: 'experimental_features_changed', features: features });
    res.json({ code: 200, message: '实验性功能设置已保存', data: { features: features } });
  } catch (e) {
    console.error('[Admin] Update experimental features failed:', e.message);
    res.status(500).json({ code: 500, message: '保存实验性功能设置失败' });
  }
});

// ===== 远程管理代理 =====
// 班管通过中继通道管理本班在其他服务器上的数据

// POST /api/admin/remote-action - 发送远程管理命令
router.post('/remote-action', auth.requirePermission('manage_users'), function(req, res) {
  var adminUserId = req.user ? req.user.user_id : '';

  // 权限边界明确区分（2026-09-11 用户要求）：班管（YYCC00）只能管理本班用户，
  // 本班管理在本机完成即可（数据经中继自动同步到对端镜像），不存在"班管跨班
  // 管理"的合法场景。跨班远程管理通道仅保留给开发者账号 999999 作运维用途。
  if (adminUserId !== '999999') {
    return res.status(403).json({ code: 403, message: '远程管理仅限开发者账号；班管只能管理本班用户' });
  }

  var action = req.body.action;     // 'ban', 'unban', 'edit', 'delete', 'list'
  var targetUserId = req.body.targetUserId || '';
  var params = req.body.params || {};

  if (!action) return res.status(400).json({ code: 400, message: '缺少 action 参数' });

  try {
    var chatServer = require('../ws/chat-server');
    var crypto = require('crypto');
    var requestId = 'ra_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
    var timestamp = Date.now();

    // 生成请求签名，防止伪造
    var signPayload = adminUserId + ':' + action + ':' + targetUserId + ':' + timestamp + ':' + requestId;
    var relaySecret = process.env.RELAY_SECRET || '';
    var signature = relaySecret ? crypto.createHmac('sha256', relaySecret).update(signPayload).digest('hex') : '';

    // 通过中继通道发送远程管理命令
    var relayBus = require('../utils/relay-bus');
    relayBus.relayOnly('remote_admin_action', {
      request_id: requestId,
      admin_user_id: adminUserId,
      action: action,
      target_user_id: targetUserId,
      params: params,
      timestamp: timestamp,
      signature: signature
    });

    res.json({ code: 200, message: '远程管理命令已发送', request_id: requestId });
  } catch (e) {
    res.status(500).json({ code: 500, message: '发送远程命令失败: ' + e.message });
  }
});

// GET /api/admin/remote-servers - 获取已连接的远程服务器列表
router.get('/remote-servers', function(req, res) {
  var adminUserId = req.user ? req.user.user_id : '';
  // 跨班管理仅限开发者账号（999999）。权限边界明确区分：班管（YYCC00）的
  // 管理范围 = 本班用户（本机管理 + 中继自动同步），不存在跨班管理场景。
  if (adminUserId !== '999999') {
    return res.status(403).json({ code: 403, message: '无跨班管理权限' });
  }

  try {
    var chatServer = require('../ws/chat-server');
    var peers = chatServer.getRelayPeers();
    var serverList = peers.map(function(p) {
      return {
        server_id: p.serverId,
        connected: true,
        online_users: (p.onlineUserCount || 0)
      };
    });
    res.json({ code: 200, data: { servers: serverList } });
  } catch (e) {
    res.status(500).json({ code: 500, message: '获取远程服务器列表失败' });
  }
});

// 回传远程动作执行结果给发起方（发起端经 /remote-response/:requestId 轮询获取）。
// 此前只有 list 回传，ban/unban/edit/delete 执行成功或被拒绝都无反馈，
// 发起的管理员只能看到「已发送」，无法确认命令是否生效。
function sendRemoteAdminResult(data, ok, message) {
  try {
    var relayBus = require('../utils/relay-bus');
    relayBus.relayOnly('remote_admin_response', {
      request_id: data.request_id,
      action: data.action,
      target_user_id: data.target_user_id,
      ok: ok === true,
      message: message || ''
    });
  } catch (e) { /* 回传失败不影响本地执行 */ }
}

// 注册远程管理命令处理器
try {
  var chatServerForHandler = require('../ws/chat-server');
  chatServerForHandler.onRelayEvent('remote_admin_action', function(data) {
    // 收到来自其他服务器的远程管理命令，在本服务器执行
    var action = data.action;
    var targetUserId = data.target_user_id;
    var params = data.params || {};
    var adminUserId = data.admin_user_id;

    // 验证请求签名，防止伪造
    var relaySecret = process.env.RELAY_SECRET || '';
    if (!relaySecret) {
      console.warn('[RemoteAdmin] RELAY_SECRET not configured, rejecting remote action');
      return;
    }
    if (data.signature) {
      var crypto = require('crypto');
      var signPayload = adminUserId + ':' + action + ':' + targetUserId + ':' + data.timestamp + ':' + data.request_id;
      var expectedSig = crypto.createHmac('sha256', relaySecret).update(signPayload).digest('hex');
      if (data.signature !== expectedSig) {
        console.warn('[RemoteAdmin] Signature verification failed for request: ' + data.request_id);
        return;
      }
      // 检查时间戳，防止重放攻击（5分钟有效期）
      if (data.timestamp && Date.now() - data.timestamp > 300000) {
        console.warn('[RemoteAdmin] Request expired: ' + data.request_id);
        sendRemoteAdminResult(data, false, '请求已过期，请重试');
        return;
      }
    } else {
      console.warn('[RemoteAdmin] Missing signature for request: ' + data.request_id);
      return;
    }

    // 权限边界明确区分：跨班远程管理仅限开发者账号（999999）发起。
    // 班管的管理范围 = 本班用户（本机管理 + 中继同步），拒绝一切班管发起的跨班命令。
    if (adminUserId !== '999999') {
      console.warn('[RemoteAdmin] Non-developer remote action rejected: ' + adminUserId);
      sendRemoteAdminResult(data, false, '远程管理仅限开发者账号，班管只能管理本班用户');
      return;
    }

    console.log('[RemoteAdmin] Executing remote action: ' + action + ' on user ' + targetUserId + ' from admin ' + adminUserId);

    if (action === 'ban' || action === 'unban') {
      var newStatus = action === 'ban' ? 'disabled' : 'active';
      // 班管无法被封禁（远程操作同样保护）
      if (action === 'ban' && constants.isClassAdmin(targetUserId)) {
        console.warn('[RemoteAdmin] Cannot ban class admin: ' + targetUserId);
        return;
      }
      var targetUser = db.prepare('SELECT user_id FROM users WHERE user_id = ?').get(targetUserId);
      if (targetUser) {
        db.prepare('UPDATE users SET status = ?, ban_reason = ?, ban_expires_at = ? WHERE user_id = ?').run(
          newStatus, params.reason || '', params.ban_expires_at || null, targetUserId
        );
        auth.invalidateUserAuthCache(targetUserId);
        var relayBusLocal = require('../utils/relay-bus');
        relayBusLocal.emit('admin_user_status_changed', {
          user_id: targetUserId,
          status: newStatus,
          reason: params.reason || '',
          ban_expires_at: params.ban_expires_at || null
        });
      }
    } else if (action === 'edit') {
      var fields = [];
      var values = [];
      ['net_name', 'real_name', 'gender'].forEach(function(f) {
        if (params[f] !== undefined) { fields.push(f + ' = ?'); values.push(params[f]); }
      });
      if (fields.length > 0) {
        values.push(targetUserId);
        db.prepare('UPDATE users SET ' + fields.join(', ') + ' WHERE user_id = ?').run(values);
        auth.invalidateUserAuthCache(targetUserId);
        var relayBusEdit = require('../utils/relay-bus');
        var editUpdatedUser = db.prepare('SELECT * FROM users WHERE user_id = ?').get(targetUserId);
        relayBusEdit.emitLocal('user_profile_updated', {
          user_id: targetUserId,
          net_name: editUpdatedUser ? editUpdatedUser.net_name : params.net_name,
          real_name: editUpdatedUser ? editUpdatedUser.real_name : params.real_name,
          gender: editUpdatedUser ? editUpdatedUser.gender : params.gender,
          info_json: editUpdatedUser ? editUpdatedUser.info_json : undefined,
          wechat: editUpdatedUser ? editUpdatedUser.wechat : undefined,
          qq: editUpdatedUser ? editUpdatedUser.qq : undefined,
          phone: editUpdatedUser ? editUpdatedUser.phone : undefined,
          address: editUpdatedUser ? editUpdatedUser.address : undefined,
          signature: editUpdatedUser ? editUpdatedUser.signature : undefined,
          privacy_settings: editUpdatedUser ? editUpdatedUser.privacy_settings : undefined
        });
      }
    } else if (action === 'delete') {
      var delUser = db.prepare('SELECT user_id FROM users WHERE user_id = ?').get(targetUserId);
      if (delUser && !constants.isClassAdmin(targetUserId)) {
        db.prepare('DELETE FROM user_experience WHERE user_id = ?').run(targetUserId);
        db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(targetUserId);
        db.prepare('DELETE FROM community_likes WHERE user_id = ?').run(targetUserId);
        db.prepare('DELETE FROM community_bookmarks WHERE user_id = ?').run(targetUserId);
        db.prepare('DELETE FROM users WHERE user_id = ?').run(targetUserId);
        auth.invalidateUserAuthCache(targetUserId);
        try {
          var relaySync = require('../utils/relay-sync');
          relaySync.recordTombstone('users', targetUserId);
        } catch (e) {}
        var relayBusDel = require('../utils/relay-bus');
        relayBusDel.emit('user_deleted', {
          user_id: targetUserId
        });
      }
    } else if (action === 'list') {
      // 远程查询用户列表 - 通过中继返回结果
      var classFilter = params.class || '';
      var whereClause = 'WHERE 1=1';
      var qParams = [];
      if (classFilter) {
        var cohortPrefix = (process.env.COHORT || '25');
        whereClause += ' AND user_id LIKE ?';
        qParams.push(cohortPrefix + classFilter + '%');
      }
      var stmt = db.prepare('SELECT user_id, net_name, real_name, gender, status, is_admin FROM users ' + whereClause + ' LIMIT 100');
      var users = stmt.all.apply(stmt, qParams);
      var relayBusList = require('../utils/relay-bus');
      relayBusList.relayOnly('remote_admin_response', {
        request_id: data.request_id,
        action: 'list',
        users: users
      });
    }
  });

  // 注册远程响应处理器
  chatServerForHandler.onRelayEvent('remote_admin_response', function(data) {
    console.log('[RemoteAdmin] Received response for request: ' + data.request_id + ' action: ' + data.action);
    // 响应通过中继事件系统传递，前端通过轮询获取
    // 存储到临时变量供 API 查询
    if (!global._remoteAdminResponses) global._remoteAdminResponses = {};
    global._remoteAdminResponses[data.request_id] = {
      data: data,
      timestamp: Date.now()
    };
    // 清理超过60秒的响应
    var now = Date.now();
    Object.keys(global._remoteAdminResponses).forEach(function(key) {
      if (now - global._remoteAdminResponses[key].timestamp > 60000) {
        delete global._remoteAdminResponses[key];
      }
    });
  });
} catch (e) {
  console.error('[RemoteAdmin] Failed to register handler:', e.message);
}

// GET /api/admin/remote-response/:requestId - 查询远程管理响应
router.get('/remote-response/:requestId', function(req, res) {
  var requestId = req.params.requestId;
  var responses = global._remoteAdminResponses || {};
  var response = responses[requestId];
  if (response) {
    res.json({ code: 200, data: response.data });
    delete responses[requestId];
  } else {
    res.json({ code: 202, message: '等待响应' });
  }
});

// ── 定时发布扫描器（2026-11-24）──
// 每分钟把到点的 scheduled 公告翻转为 published 并广播；cross_class 的在此刻
// 中继到对端班。app.js 与 app-https.js 都加载本模块 → 两个进程各有一个扫描器，
// UPDATE 带 status='scheduled' 条件保证只有一个进程真正翻转（广播至多重复一次，
// 各进程广播给各自的 WS 连接，无实际重复触达）。
setInterval(function() {
  try {
    var rows = db.prepare("SELECT id, title, type, content, author_name, quickpages, deadline, cross_class, publish_at, audience, audience_ids FROM announcements WHERE status = 'scheduled' AND publish_at != ''").all();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var due = new Date(String(r.publish_at).replace('T', ' ')).getTime();
      if (isNaN(due) || due > Date.now()) continue;
      var upd = db.prepare("UPDATE announcements SET status = 'published', publish_at = '' WHERE id = ? AND status = 'scheduled'").run(r.id);
      if (!upd.changes) continue; // 另一个进程已翻转
      logAction('system', 'scheduled_announcement_published', String(r.id), r.title);
      if (r.cross_class) {
        // ref 统一用公告 id：编辑/删除时用同一个 ref 才能对上对端已摄取的副本
        relayAnnouncementToPeers({
          action: 'upsert',
          title: r.title, content: r.content || '', type: r.type || 'notice',
          quickpages: r.quickpages || '[]', deadline: r.deadline || '',
          audience: r.audience || 'all', audience_ids: r.audience_ids || '[]',
          author_name: r.author_name || '', from_server: require('../services/peers').serverId(),
          ref: String(r.id)
        }).then(function(rep) {
          var failed = rep.filter(function(x) { return !x.ok; });
          if (failed.length) console.error('[announcements] 定时跨班同步失败:', JSON.stringify(failed));
        });
      }
      try {
        require('../ws/chat-server').broadcast({
          type: 'announcements_changed', action: 'created',
          id: Number(r.id), at: new Date().toISOString()
        });
      } catch (e) {}
    }
  } catch (e) {
    console.error('[announcements] 定时发布扫描失败:', e.message);
  }
}, 60 * 1000);

module.exports = router;
