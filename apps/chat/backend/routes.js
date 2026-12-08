var express = require('express');
var router = express.Router();
var db = require('../../../server/src/utils/db');
var auth = require('../../../server/src/middleware/auth');
var time = require('../../../server/src/utils/time');
var constants = require('../../../server/src/utils/constants');
var relaySync = require('../../../server/src/utils/relay-sync');
var chatServer = null;

function getChatServer() {
  if (!chatServer) {
    try { chatServer = require('../../../server/src/ws/chat-server'); } catch (e) { console.error('[Chat] Operation failed:', e.message); }
  }
  return chatServer;
}

router.use(auth.requireAuth);

function verifyGroupMember(groupId, userId) {
  var group = db.prepare(
    'SELECT id, name, creator_id, members_json, announcement, announcement_at FROM groups WHERE id = ?'
  ).get(groupId);
  if (!group) {
    return { error: true, code: 404, message: '群组不存在' };
  }
  var members = [];
  try { members = JSON.parse(group.members_json); } catch (e) { console.error('[Chat] Operation failed:', e.message); }
  if (members.indexOf(userId) === -1) {
    return { error: true, code: 403, message: '您不是该群组成员' };
  }
  return { error: false, group: group, members: members };
}

// ===== 群公告（支持多条）公共读取逻辑 =====
// 新版前端读 announcements 数组；旧版客户端仍读 groups.announcement（最新一条），
// 两者由服务端的 syncLegacyAnnouncement 保持一致。
function getAnnouncementRows(groupId) {
  var rows = db.prepare(
    'SELECT id, group_id, content, created_by, created_by_name, created_at, updated_at ' +
    'FROM group_announcements WHERE group_id = ? ORDER BY id DESC LIMIT 50'
  ).all(groupId);
  return rows.map(function(a) {
    var user = a.created_by ? db.prepare('SELECT real_name, net_name FROM users WHERE user_id = ?').get(a.created_by) : null;
    return {
      id: a.id,
      group_id: a.group_id,
      content: a.content,
      created_by: a.created_by,
      author_name: a.created_by_name || (user && (user.real_name || user.net_name)) || a.created_by,
      created_at: time.toISOString(a.created_at),
      updated_at: a.updated_at ? time.toISOString(a.updated_at) : null
    };
  });
}

// ===== 群完整能力：资料快照 / 用户 KV =====
function getGroupProfile(groupId) {
  var group = db.prepare(
    'SELECT id, creator_id, join_policy, mute_all, description FROM groups WHERE id = ?'
  ).get(groupId);
  if (!group) return null;
  var admins = db.prepare('SELECT user_id FROM group_admins WHERE group_id = ?').all(groupId).map(function(r) {
    var u = db.prepare('SELECT real_name, net_name FROM users WHERE user_id = ?').get(r.user_id);
    return { user_id: r.user_id, user_name: (u && (u.net_name || u.real_name)) || r.user_id };
  });
  return {
    group_id: groupId,
    creator_id: group.creator_id,
    join_policy: group.join_policy || 'auto',
    mute_all: !!group.mute_all,
    description: group.description || '',
    admins: admins
  };
}

function isManagerOf(groupId, userId) {
  var group = db.prepare('SELECT creator_id FROM groups WHERE id = ?').get(groupId);
  if (!group) return false;
  if (group.creator_id === userId) return true;
  return !!db.prepare('SELECT 1 FROM group_admins WHERE group_id = ? AND user_id = ?').get(groupId, userId);
}

function getUserKv(userId, key) {
  var row = db.prepare('SELECT value FROM user_kv_store WHERE user_id = ? AND key = ?').get(userId, key);
  return row ? row.value : '';
}

function setUserKv(userId, key, value) {
  var existing = db.prepare('SELECT id FROM user_kv_store WHERE user_id = ? AND key = ?').get(userId, key);
  if (existing) {
    db.prepare("UPDATE user_kv_store SET value = ?, updated_at = datetime('now') WHERE id = ?").run(value, existing.id);
  } else {
    db.prepare("INSERT INTO user_kv_store (user_id, key, value, updated_at) VALUES (?, ?, ?, datetime('now'))").run(userId, key, value);
  }
}

function isWithinTwoMinutes(createdAt) {
  var msgTime = new Date(time.toISOString(createdAt)).getTime();
  var now = Date.now();
  return (now - msgTime) <= 120000;
}

router.get('/messages', function(req, res) {
  try {
    var limit = parseInt(req.query.limit) || 50;
    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;
    var beforeId = req.query.before_id ? parseInt(req.query.before_id) : null;
    var rows;
    // sender_name 用 COALESCE(u.net_name, m.sender_name)：老消息可能存了 user_id 当名字
    // （poll 通道时期写入的脏数据，见 chat-server 写入侧注释），以用户当前名字覆盖显示
    if (beforeId) {
      rows = db.prepare(
        'SELECT m.id, m.sender_id, COALESCE(u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.recalled, m.created_at ' +
        'FROM chat_messages m LEFT JOIN users u ON u.user_id = m.sender_id WHERE m.room_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?'
      ).all('public', beforeId, limit);
    } else {
      rows = db.prepare(
        'SELECT m.id, m.sender_id, COALESCE(u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.recalled, m.created_at ' +
        'FROM chat_messages m LEFT JOIN users u ON u.user_id = m.sender_id WHERE m.room_id = ? ORDER BY m.id DESC LIMIT ?'
      ).all('public', limit);
    }
    var messages = [];
    for (var i = rows.length - 1; i >= 0; i--) {
      var extraData = {};
      try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) { console.error('[Chat] Operation failed:', e.message); }
      messages.push({
        id: rows[i].id,
        sender_id: rows[i].sender_id,
        sender_name: rows[i].sender_name,
        content: rows[i].content,
        type: rows[i].type,
        recalled: rows[i].recalled || 0,
        reply_to: extraData.reply_to || null,
        created_at: time.toISOString(rows[i].created_at)
      });
    }
    var hasMore = rows.length >= limit;
    res.json({ code: 200, message: 'ok', data: messages, has_more: hasMore });
  } catch (err) {
    console.error('Get chat messages error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: [] });
  }
});

router.get('/contacts', function(req, res) {
  try {
    var rows = db.prepare(
      'SELECT user_id, net_name, real_name, gender, status, role, officer_title FROM users WHERE user_id != ? ORDER BY net_name'
    ).all(req.user.user_id);
    var userIds = [];
    for (var i = 0; i < rows.length; i++) {
      userIds.push(rows[i].user_id);
    }
    var lastMsgMap = {};
    if (userIds.length > 0) {
      try {
        var lastMsgRows = db.prepare(
          'SELECT pm1.sender_id, pm1.receiver_id, pm1.content, pm1.type, pm1.recalled, pm1.created_at ' +
          'FROM private_messages pm1 ' +
          'INNER JOIN ( ' +
          '  SELECT CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END AS other_id, MAX(id) AS max_id ' +
          '  FROM private_messages ' +
          '  WHERE sender_id = ? OR receiver_id = ? ' +
          '  GROUP BY other_id ' +
          ') pm2 ON pm1.id = pm2.max_id'
        ).all(req.user.user_id, req.user.user_id, req.user.user_id);
        for (var j = 0; j < lastMsgRows.length; j++) {
          var row = lastMsgRows[j];
          var otherId = row.sender_id === req.user.user_id ? row.receiver_id : row.sender_id;
          lastMsgMap[otherId] = row;
        }
      } catch (e) {
        console.error('Get last messages error:', e);
      }
    }
    var contacts = [];
    var seenIds = {};
    for (var k = 0; k < rows.length; k++) {
      var contact = {
        user_id: rows[k].user_id,
        net_name: rows[k].net_name,
        real_name: rows[k].real_name,
        gender: rows[k].gender,
        status: rows[k].status
      };
      var lastMsg = lastMsgMap[rows[k].user_id];
      if (lastMsg) {
        contact.last_message = lastMsg.recalled ? '[消息已撤回]' : lastMsg.content;
        contact.last_message_type = lastMsg.type;
        contact.last_message_sender_id = lastMsg.sender_id;
        contact.last_message_at = time.toISOString(lastMsg.created_at);
      }
      contacts.push(contact);
      seenIds[rows[k].user_id] = true;
    }

    // 补充"跨班/跨服务器"联系人：本机 users 表只含本服务器用户，
    // 但中继过来的私聊消息会入库。若只按 users 表返回，会出现
    // "消息在库里、联系人在列表里找不到"的情况（对方离线后会话入口直接消失）。
    // 因此把有过私聊往来的、不在本机 users 表里的 user_id 一并返回，标记 remote: true。
    try {
      for (var otherId in lastMsgMap) {
        if (seenIds[otherId]) continue;
        var rim = lastMsgMap[otherId];
        var remoteContact = {
          user_id: otherId,
          net_name: otherId,        // 名称后续由 remote_users_sync / 消息体补全
          real_name: '',
          gender: '',
          status: '',
          remote: true
        };
        remoteContact.last_message = rim.recalled ? '[消息已撤回]' : rim.content;
        remoteContact.last_message_type = rim.type;
        remoteContact.last_message_sender_id = rim.sender_id;
        remoteContact.last_message_at = time.toISOString(rim.created_at);
        contacts.push(remoteContact);
        seenIds[otherId] = true;
      }
    } catch (e) {
      console.error('Merge remote contacts error:', e);
    }

    res.json({ code: 200, message: 'ok', data: contacts });
  } catch (err) {
    console.error('Get contacts error:', err);
    res.json({ code: 200, message: 'ok', data: [] });
  }
});

// GET /api/chat/users/search?keyword=xxx
// 邀请入群 / 建群时按「真实姓名、学号、昵称」搜人，不再局限于已有联系人。
// 只走本地 users 表（跨班用户由中继同步过来），最多返回 30 条，避免全表拉取。
router.get('/users/search', function(req, res) {
  try {
    var kw = String(req.query.keyword || req.query.q || '').trim().substring(0, 30);
    if (!kw) {
      return res.json({ code: 200, message: 'ok', data: { users: [] } });
    }
    var escaped = kw.replace(/[\\%_]/g, '\\$&');
    var pattern = '%' + escaped + '%';
    var rows = db.prepare(
      'SELECT user_id, net_name, real_name, gender, status FROM users ' +
      "WHERE IFNULL(status, '') <> 'disabled' " +
      "AND (user_id LIKE ? ESCAPE '\\' OR net_name LIKE ? ESCAPE '\\' OR real_name LIKE ? ESCAPE '\\') " +
      "ORDER BY (user_id = ?) DESC, (real_name LIKE ? ESCAPE '\\') DESC, user_id ASC LIMIT 30"
    ).all(pattern, pattern, pattern, kw, pattern);
    var users = rows.map(function(u) {
      return {
        user_id: u.user_id,
        net_name: u.net_name || '',
        real_name: u.real_name || '',
        gender: u.gender || '',
        status: u.status || '',
        class_label: /^\d{6}$/.test(u.user_id) ? u.user_id.substring(2, 4) + '班' : ''
      };
    });
    res.json({ code: 200, message: 'ok', data: { users: users } });
  } catch (err) {
    console.error('[Chat] Search users error:', err);
    res.json({ code: 200, message: 'ok', data: { users: [] } });
  }
});

router.get('/groups', function(req, res) {
  try {
    var allGroups = db.prepare(
      'SELECT id, name, creator_id, members_json, announcement, announcement_at, created_at, join_policy, mute_all, description FROM groups'
    ).all();
    var userGroupIds = [];
    var groupMemberMap = {};
    for (var i = 0; i < allGroups.length; i++) {
      var members = [];
      try { members = JSON.parse(allGroups[i].members_json); } catch (e) { console.error('[Chat] Operation failed:', e.message); }
      if (members.indexOf(req.user.user_id) !== -1) {
        userGroupIds.push(allGroups[i].id);
        groupMemberMap[allGroups[i].id] = members;
      }
    }
    var lastGroupMsgMap = {};
    if (userGroupIds.length > 0) {
      try {
        var placeholders = userGroupIds.map(function() { return '?'; }).join(',');
        var lastGroupMsgSql =
          'SELECT gm1.group_id, gm1.content, gm1.type, gm1.sender_id, ' +
          'COALESCE(NULLIF(kv.value, \'\'), gm1.sender_name) AS sender_name, gm1.recalled, gm1.created_at ' +
          'FROM group_messages gm1 ' +
          'LEFT JOIN user_kv_store kv ON kv.user_id = gm1.sender_id AND kv.key = (\'group_nick_\' || gm1.group_id) ' +
          'INNER JOIN ( ' +
          '  SELECT group_id, MAX(id) AS max_id FROM group_messages WHERE group_id IN (' + placeholders + ') GROUP BY group_id ' +
          ') gm2 ON gm1.id = gm2.max_id';
        var stmt = db.prepare(lastGroupMsgSql);
        var lastGroupMsgRows = stmt.all.apply(stmt, userGroupIds);
        for (var j = 0; j < lastGroupMsgRows.length; j++) {
          lastGroupMsgMap[lastGroupMsgRows[j].group_id] = lastGroupMsgRows[j];
        }
      } catch (e) {
        console.error('Get last group messages error:', e);
      }
    }
    var CLASS_GROUP_IDS = db.prepare("SELECT id FROM groups WHERE id LIKE 'class_%'").all().map(function(r) { return r.id; });
    function getUserClassId(userId) {
      // 6位格式 YYCCNN
      if (userId.length === 6 && /^\d{6}$/.test(userId)) {
        var yy = userId.substring(0, 2);
        var cc = userId.substring(2, 4);
        var nn = userId.substring(4, 6);
        if (nn === '00') return 'class_' + cc; // YYCC00 = 班管
        return cc; // YYCCNN = 普通学生
      }
      // 兼容旧格式
      if (userId.indexOf('08') === 0) return '08';
      if (userId.indexOf('18') === 0) return '18';
      if (constants.isAdmin(userId)) return 'all';
      return '';
    }
    function canUserSeeGroup(userId, groupId) {
      var cls = getUserClassId(userId);
      if (cls === 'all') return true;
      // 仅对班级群（class_ 前缀）做班级归属限制
      if (groupId.indexOf('class_') === 0) {
        if (typeof cls === 'string' && cls.indexOf('class_') === 0) {
          return cls === groupId;        // 班管只能看自己班
        }
        if (typeof cls === 'string' && cls.indexOf('cohort_') === 0) {
          return true;                   // 年级长可看所有班级群
        }
        var groupClass = groupId.substring('class_'.length);
        return cls === groupClass;       // 学生只能看自己班
      }
      // 非班级群（用户创建的群聊）：所有人可见
      return true;
    }
    var userGroups = [];
    for (var k = 0; k < allGroups.length; k++) {
      var gMembers = groupMemberMap[allGroups[k].id];
      if (!gMembers) continue;
      if (!canUserSeeGroup(req.user.user_id, allGroups[k].id)) continue;
      // 群公告：一次性带出全部条目，前端进入群聊/点设置时无需再逐群请求
      var groupAnnouncements = getAnnouncementRows(allGroups[k].id);
      var groupObj = {
        group_id: allGroups[k].id,
        group_name: allGroups[k].name,
        creator_id: allGroups[k].creator_id,
        member_count: gMembers.length,
        announcement: allGroups[k].announcement,
        announcement_at: allGroups[k].announcement_at ? time.toISOString(allGroups[k].announcement_at) : null,
        announcements: groupAnnouncements,
        announcement_count: groupAnnouncements.length,
        join_policy: allGroups[k].join_policy || 'auto',
        mute_all: !!allGroups[k].mute_all,
        description: allGroups[k].description || '',
        created_at: time.toISOString(allGroups[k].created_at),
        is_class_group: CLASS_GROUP_IDS.indexOf(allGroups[k].id) !== -1
      };
      var lastGroupMsg = lastGroupMsgMap[allGroups[k].id];
      if (lastGroupMsg) {
        groupObj.last_message = lastGroupMsg.recalled ? '[消息已撤回]' : lastGroupMsg.content;
        groupObj.last_message_type = lastGroupMsg.type;
        groupObj.last_message_sender = lastGroupMsg.sender_name;
        groupObj.last_message_sender_id = lastGroupMsg.sender_id;
        groupObj.last_message_at = time.toISOString(lastGroupMsg.created_at);
      }
      userGroups.push(groupObj);
    }
    res.json({ code: 200, message: 'ok', data: userGroups });
  } catch (err) {
    console.error('Get groups error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: [] });
  }
});

router.post('/groups', function(req, res) {
  try {
    var groupName = req.body.group_name;
    if (!groupName || !groupName.trim()) {
      return res.status(400).json({ code: 400, message: '群组名称不能为空', data: null });
    }
    var memberIds = req.body.member_ids || [];
    if (!Array.isArray(memberIds)) {
      return res.status(400).json({ code: 400, message: 'member_ids 格式不正确', data: null });
    }
    // 轻量格式校验：member_id 为 6 位数字（YYCCNN 格式）
    // 不校验本地 users 表存在性——多服务器中继模式下 CC 用户可能尚未同步到本地
    for (var i = 0; i < memberIds.length; i++) {
      var mid = memberIds[i];
      if (typeof mid !== 'string' || mid.length !== 6 || !/^\d{6}$/.test(mid)) {
        return res.status(400).json({ code: 400, message: '成员ID格式不正确: ' + mid, data: null });
      }
    }
    var members = [req.user.user_id];
    for (var i = 0; i < memberIds.length; i++) {
      if (memberIds[i] !== req.user.user_id && members.indexOf(memberIds[i]) === -1) {
        members.push(memberIds[i]);
      }
    }
    if (members.length < 2) {
      return res.status(400).json({ code: 400, message: '群组至少需要2名成员', data: null });
    }
    var groupId = 'group_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    db.prepare(
      'INSERT INTO groups (id, name, creator_id, members_json) VALUES (?, ?, ?, ?)'
    ).run(groupId, groupName.trim(), req.user.user_id, JSON.stringify(members));
    res.json({
      code: 200,
      message: '群组创建成功',
      data: {
        group_id: groupId,
        group_name: groupName.trim(),
        creator_id: req.user.user_id,
        member_count: members.length,
        created_at: time.nowISO()
      }
    });
  } catch (err) {
    console.error('Create group error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.get('/groups/:groupId/messages', function(req, res) {
  try {
    var groupId = req.params.groupId;
    var result = verifyGroupMember(groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }

    var limit = parseInt(req.query.limit) || 50;
    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;
    var beforeId = req.query.before_id ? parseInt(req.query.before_id) : null;
    var rows;
    if (beforeId) {
      rows = db.prepare(
        'SELECT m.id, m.sender_id, COALESCE(NULLIF(kv.value, \'\'), u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.recalled, m.created_at ' +
        'FROM group_messages m LEFT JOIN users u ON u.user_id = m.sender_id ' +
        'LEFT JOIN user_kv_store kv ON kv.user_id = m.sender_id AND kv.key = (\'group_nick_\' || m.group_id) ' +
        'WHERE m.group_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT ?'
      ).all(groupId, beforeId, limit + 1);
    } else {
      var offset = parseInt(req.query.offset) || 0;
      if (offset < 0) offset = 0;
      rows = db.prepare(
        'SELECT m.id, m.sender_id, COALESCE(NULLIF(kv.value, \'\'), u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.recalled, m.created_at ' +
        'FROM group_messages m LEFT JOIN users u ON u.user_id = m.sender_id ' +
        'LEFT JOIN user_kv_store kv ON kv.user_id = m.sender_id AND kv.key = (\'group_nick_\' || m.group_id) ' +
        'WHERE m.group_id = ? ORDER BY m.id DESC LIMIT ? OFFSET ?'
      ).all(groupId, limit + 1, offset);
    }

    var hasMore = rows.length > limit;
    if (hasMore) {
      rows = rows.slice(0, limit);
    }

    var messages = [];
    for (var i = rows.length - 1; i >= 0; i--) {
      var extraData = {};
      try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) { console.error('[Chat] Operation failed:', e.message); }
      messages.push({
        id: rows[i].id,
        sender_id: rows[i].sender_id,
        sender_name: rows[i].sender_name,
        content: rows[i].content,
        type: rows[i].type,
        recalled: rows[i].recalled,
        reply_to: extraData.reply_to || null,
        created_at: time.toISOString(rows[i].created_at)
      });
    }

    res.json({ code: 200, message: 'ok', data: { messages: messages, has_more: hasMore } });
  } catch (err) {
    console.error('Get group messages error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.get('/groups/:groupId/members', function(req, res) {
  try {
    var groupId = req.params.groupId;
    var result = verifyGroupMember(groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }

    var memberIds = result.members;
    var members = [];
    for (var i = 0; i < memberIds.length; i++) {
      var user = db.prepare(
        'SELECT user_id, net_name, real_name, gender FROM users WHERE user_id = ?'
      ).get(memberIds[i]);
      if (user) {
        user.is_admin = !!db.prepare('SELECT 1 FROM group_admins WHERE group_id = ? AND user_id = ?').get(groupId, memberIds[i]);
        user.group_nickname = getUserKv(memberIds[i], 'group_nick_' + groupId);
        members.push(user);
      }
    }

    res.json({
      code: 200,
      message: 'ok',
      data: {
        members: members,
        creator_id: result.group.creator_id
      }
    });
  } catch (err) {
    console.error('Get group members error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// GET /api/chat/groups/:groupId/announcements - 群公告列表（最新在前）
router.get('/groups/:groupId/announcements', function(req, res) {
  try {
    var result = verifyGroupMember(req.params.groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }
    res.json({ code: 200, message: 'ok', data: { announcements: getAnnouncementRows(req.params.groupId) } });
  } catch (err) {
    console.error('Get group announcements error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// 群资料：入群方式 / 全员禁言 / 简介 / 管理员名单
router.get('/groups/:groupId/profile', function(req, res) {
  try {
    var result = verifyGroupMember(req.params.groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }
    res.json({ code: 200, message: 'ok', data: { profile: getGroupProfile(req.params.groupId) } });
  } catch (err) {
    console.error('Get group profile error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// 入群申请列表（仅群主 / 管理员）
router.get('/groups/:groupId/join-requests', function(req, res) {
  try {
    var result = verifyGroupMember(req.params.groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }
    if (!isManagerOf(req.params.groupId, req.user.user_id)) {
      return res.status(403).json({ code: 403, message: '只有群主或管理员可以查看入群申请', data: null });
    }
    var rows = db.prepare(
      "SELECT id, user_id, invited_by, status, created_at FROM group_join_requests " +
      "WHERE group_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 50"
    ).all(req.params.groupId);
    var requests = rows.map(function(r) {
      var u = db.prepare('SELECT real_name, net_name FROM users WHERE user_id = ?').get(r.user_id);
      return {
        id: r.id,
        user_id: r.user_id,
        user_name: (u && (u.net_name || u.real_name)) || r.user_id,
        real_name: (u && u.real_name) || '',
        invited_by: r.invited_by || '',
        created_at: time.toISOString(r.created_at)
      };
    });
    res.json({ code: 200, message: 'ok', data: { requests: requests } });
  } catch (err) {
    console.error('Get join requests error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// 公告确认回执：谁已确认 / 谁未确认
router.get('/groups/:groupId/announcement-readers', function(req, res) {
  try {
    var result = verifyGroupMember(req.params.groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }
    var group = db.prepare('SELECT members_json FROM groups WHERE id = ?').get(req.params.groupId);
    var members = [];
    try { members = JSON.parse(group.members_json || '[]'); } catch (e) {}
    var acked = {};
    var rows = db.prepare("SELECT user_id, value FROM user_kv_store WHERE key = ?").all('announcement_ack_' + req.params.groupId);
    for (var i = 0; i < rows.length; i++) {
      if (members.indexOf(rows[i].user_id) !== -1) acked[rows[i].user_id] = rows[i].value;
    }
    var acknowledged = [];
    var unacknowledged = [];
    for (var j = 0; j < members.length; j++) {
      var uid = members[j];
      var u = db.prepare('SELECT real_name, net_name FROM users WHERE user_id = ?').get(uid);
      var item = { user_id: uid, user_name: (u && (u.net_name || u.real_name)) || uid, at: acked[uid] || null };
      if (acked[uid]) acknowledged.push(item);
      else unacknowledged.push(item);
    }
    res.json({
      code: 200, message: 'ok',
      data: { total: members.length, acknowledged: acknowledged, unacknowledged: unacknowledged }
    });
  } catch (err) {
    console.error('Get announcement readers error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// 我在本群的昵称（群成员列表与消息展示优先使用）
router.get('/groups/:groupId/group-nickname', function(req, res) {
  try {
    var result = verifyGroupMember(req.params.groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }
    var group = db.prepare('SELECT members_json FROM groups WHERE id = ?').get(req.params.groupId);
    var members = [];
    try { members = JSON.parse(group.members_json || '[]'); } catch (e) {}
    var nicks = {};
    for (var i = 0; i < members.length; i++) {
      var nick = getUserKv(members[i], 'group_nick_' + req.params.groupId);
      if (nick) nicks[members[i]] = nick;
    }
    res.json({
      code: 200, message: 'ok',
      data: { nickname: getUserKv(req.user.user_id, 'group_nick_' + req.params.groupId), members: nicks }
    });
  } catch (err) {
    console.error('Get group nickname error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.post('/groups/:groupId/group-nickname', function(req, res) {
  try {
    var result = verifyGroupMember(req.params.groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }
    var nick = String(req.body.nickname || '').trim().substring(0, 20);
    setUserKv(req.user.user_id, 'group_nick_' + req.params.groupId, nick);
    res.json({ code: 200, message: 'ok', data: { nickname: nick } });
  } catch (err) {
    console.error('Set group nickname error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.get('/groups/:groupId/announcement', function(req, res) {
  try {
    var groupId = req.params.groupId;
    var result = verifyGroupMember(groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }

    res.json({
      code: 200,
      message: 'ok',
      data: {
        announcement: result.group.announcement,
        announcement_at: result.group.announcement_at ? time.toISOString(result.group.announcement_at) : null,
        announced_by: result.group.creator_id
      }
    });
  } catch (err) {
    console.error('Get group announcement error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.get('/private/:userId', function(req, res) {
  try {
    var targetUserId = req.params.userId;
    var limit = parseInt(req.query.limit) || 50;
    if (limit < 1) limit = 1;
    if (limit > 100) limit = 100;
    var beforeId = req.query.before_id ? parseInt(req.query.before_id) : null;
    var rows;
    // ⚠️ private_messages 表没有 sender_name 列，必须 LEFT JOIN users 补名字：
    //    否则历史消息气泡头像拿到空名字 → 文字回落成 '?'（对方没设头像时暴露）。
    //    跨班用户不在本机 users 表 → sender_name 为空，由前端 peerName 兜底。
    if (beforeId) {
      rows = db.prepare(
        'SELECT m.id, m.sender_id, m.receiver_id, m.content, m.type, m.extra_json, m.read, m.recalled, m.created_at, COALESCE(u.net_name, u.real_name, \'\') AS sender_name ' +
        'FROM private_messages m LEFT JOIN users u ON u.user_id = m.sender_id ' +
        'WHERE ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?)) AND m.id < ? ' +
        'ORDER BY m.id DESC LIMIT ?'
      ).all(req.user.user_id, targetUserId, targetUserId, req.user.user_id, beforeId, limit);
    } else {
      rows = db.prepare(
        'SELECT m.id, m.sender_id, m.receiver_id, m.content, m.type, m.extra_json, m.read, m.recalled, m.created_at, COALESCE(u.net_name, u.real_name, \'\') AS sender_name ' +
        'FROM private_messages m LEFT JOIN users u ON u.user_id = m.sender_id ' +
        'WHERE (m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?) ' +
        'ORDER BY m.id DESC LIMIT ?'
      ).all(req.user.user_id, targetUserId, targetUserId, req.user.user_id, limit);
    }
    var messages = [];
    for (var i = rows.length - 1; i >= 0; i--) {
      var extraData = {};
      try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) { console.error('[Chat] Operation failed:', e.message); }
      messages.push({
        id: rows[i].id,
        sender_id: rows[i].sender_id,
        receiver_id: rows[i].receiver_id,
        sender_name: rows[i].sender_name || '',
        content: rows[i].content,
        type: rows[i].type,
        read: rows[i].read,
        recalled: rows[i].recalled || 0,
        reply_to: extraData.reply_to || null,
        created_at: time.toISOString(rows[i].created_at)
      });
    }
    var hasMore = rows.length >= limit;
    res.json({ code: 200, message: 'ok', data: messages, has_more: hasMore });
  } catch (err) {
    console.error('Get private messages error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: [] });
  }
});

router.get('/unread-private', function(req, res) {
  try {
    var rows = db.prepare(
      'SELECT sender_id, COUNT(*) as count, MAX(content) as last_content, MAX(created_at) as last_at ' +
      'FROM private_messages WHERE receiver_id = ? AND read = 0 GROUP BY sender_id ORDER BY last_at DESC'
    ).all(req.user.user_id);
    var result = [];
    for (var i = 0; i < rows.length; i++) {
      var sender = db.prepare('SELECT user_id, net_name FROM users WHERE user_id = ?').get(rows[i].sender_id);
      result.push({
        sender_id: rows[i].sender_id,
        sender_name: sender ? sender.net_name : rows[i].sender_id,
        unread_count: rows[i].count,
        last_content: rows[i].last_content || '',
        last_at: time.toISOString(rows[i].last_at)
      });
    }
    res.json({ code: 200, message: 'ok', data: result });
  } catch (err) {
    console.error('Get unread private error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: [] });
  }
});

router.post('/messages/:messageId/recall', function(req, res) {
  try {
    var messageId = req.params.messageId;
    var msg = db.prepare(
      'SELECT id, sender_id, created_at FROM chat_messages WHERE id = ?'
    ).get(messageId);
    if (!msg) {
      return res.status(404).json({ code: 404, message: '消息不存在', data: null });
    }
    if (msg.sender_id !== req.user.user_id) {
      return res.status(403).json({ code: 403, message: '只能撤回自己发送的消息', data: null });
    }
    if (!isWithinTwoMinutes(msg.created_at)) {
      return res.status(400).json({ code: 400, message: '消息已超过2分钟，无法撤回', data: null });
    }
    db.prepare(
      'UPDATE chat_messages SET recalled = 1 WHERE id = ? AND sender_id = ?'
    ).run(messageId, req.user.user_id);
    var ws = getChatServer();
    if (ws && ws.broadcast) {
      ws.broadcast({
        type: 'message_recalled',
        message_type: 'public',
        message_id: messageId,
        recalled_by: req.user.user_id
      });
    }
    res.json({ code: 200, message: '消息已撤回', data: null });
  } catch (err) {
    console.error('Recall chat message error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.post('/private/:messageId/recall', function(req, res) {
  try {
    var messageId = req.params.messageId;
    var msg = db.prepare(
      'SELECT id, sender_id, receiver_id, created_at FROM private_messages WHERE id = ?'
    ).get(messageId);
    if (!msg) {
      return res.status(404).json({ code: 404, message: '消息不存在', data: null });
    }
    if (msg.sender_id !== req.user.user_id && msg.receiver_id !== req.user.user_id) {
      return res.status(403).json({ code: 403, message: '无权操作此消息', data: null });
    }
    if (msg.sender_id !== req.user.user_id) {
      return res.status(403).json({ code: 403, message: '只能撤回自己发送的消息', data: null });
    }
    if (!isWithinTwoMinutes(msg.created_at)) {
      return res.status(400).json({ code: 400, message: '消息已超过2分钟，无法撤回', data: null });
    }
    db.prepare(
      'UPDATE private_messages SET recalled = 1 WHERE id = ? AND sender_id = ?'
    ).run(messageId, req.user.user_id);
    var ws = getChatServer();
    if (ws && ws.sendToClient) {
      ws.sendToClient(msg.receiver_id, {
        type: 'message_recalled',
        message_type: 'private',
        chat_id: msg.sender_id,
        message_id: messageId,
        recalled_by: req.user.user_id
      });
      ws.sendToClient(req.user.user_id, {
        type: 'message_recalled',
        message_type: 'private',
        chat_id: msg.receiver_id,
        message_id: messageId,
        recalled_by: req.user.user_id
      });
    }
    res.json({ code: 200, message: '消息已撤回', data: null });
  } catch (err) {
    console.error('Recall private message error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.post('/groups/:groupId/recall/:messageId', function(req, res) {
  try {
    var groupId = req.params.groupId;
    var messageId = req.params.messageId;
    var result = verifyGroupMember(groupId, req.user.user_id);
    if (result.error) {
      return res.status(result.code).json({ code: result.code, message: result.message, data: null });
    }

    var msg = db.prepare(
      'SELECT id, sender_id, created_at FROM group_messages WHERE id = ? AND group_id = ?'
    ).get(messageId, groupId);
    if (!msg) {
      return res.status(404).json({ code: 404, message: '消息不存在', data: null });
    }
    if (msg.sender_id !== req.user.user_id) {
      return res.status(403).json({ code: 403, message: '只能撤回自己发送的消息', data: null });
    }
    if (!isWithinTwoMinutes(msg.created_at)) {
      return res.status(400).json({ code: 400, message: '消息已超过2分钟，无法撤回', data: null });
    }
    db.prepare(
      'UPDATE group_messages SET recalled = 1 WHERE id = ? AND sender_id = ?'
    ).run(messageId, req.user.user_id);
    var ws = getChatServer();
    if (ws && ws.broadcast) {
      ws.broadcast({
        type: 'message_recalled',
        message_type: 'group',
        group_id: groupId,
        message_id: messageId,
        recalled_by: req.user.user_id
      });
    }
    res.json({ code: 200, message: '消息已撤回', data: null });
  } catch (err) {
    console.error('Recall group message error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

router.delete('/messages/public', auth.requireAdmin, function(req, res) {
  var userId = req.user.user_id;
  try {
    var count = db.prepare('SELECT COUNT(*) as cnt FROM chat_messages WHERE room_id = ?').get('public').cnt;
    db.prepare('DELETE FROM chat_messages WHERE room_id = ?').run('public');
    res.json({ code: 200, message: '公共聊天记录已清除，共删除 ' + count + ' 条消息' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '清除失败' });
  }
});

router.delete('/messages/private/:userId', auth.requireAuth, function(req, res) {
  var targetUserId = req.params.userId;
  var currentUserId = req.user.user_id;
  // 只能删除自己参与的对话
  try {
    var count = db.prepare('SELECT COUNT(*) as cnt FROM private_messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)').get(currentUserId, targetUserId, targetUserId, currentUserId).cnt;
    db.prepare('DELETE FROM private_messages WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)').run(currentUserId, targetUserId, targetUserId, currentUserId);
    relaySync.recordTombstone('private_messages', currentUserId + '_' + targetUserId);
    res.json({ code: 200, message: '私聊记录已清除，共删除 ' + count + ' 条消息' });
  } catch (e) {
    console.error('[Chat] Operation failed:', e.message);
    res.status(500).json({ code: 500, message: '清除失败' });
  }
});

router.delete('/messages/group/:groupId', auth.requireAdmin, function(req, res) {
  var groupId = req.params.groupId;
  try {
    var count = db.prepare('SELECT COUNT(*) as cnt FROM group_messages WHERE group_id = ?').get(groupId).cnt;
    db.prepare('DELETE FROM group_messages WHERE group_id = ?').run(groupId);
    relaySync.recordTombstone('group_messages', groupId);
    res.json({ code: 200, message: '群聊记录已清除，共删除 ' + count + ' 条消息' });
  } catch (e) {
    res.status(500).json({ code: 500, message: '清除失败' });
  }
});

// 确认群公告
router.post('/groups/:groupId/acknowledge-announcement', auth.requireAuth, function(req, res) {
  var userId = req.user.user_id;
  var groupId = req.params.groupId;
  // 回执只能由群成员提交：否则任意登录账号都能给任意 groupId 写入确认状态，
  // 还会让公告确认列表出现不存在的「已确认成员」。
  var check = verifyGroupMember(groupId, userId);
  if (check.error) {
    return res.status(check.code).json({ code: check.code, message: check.message, data: null });
  }
  try {
    var existing = db.prepare('SELECT id FROM user_kv_store WHERE user_id = ? AND key = ?').get(userId, 'announcement_ack_' + groupId);
    if (existing) {
      db.prepare('UPDATE user_kv_store SET value = ?, updated_at = datetime(\'now\') WHERE id = ?').run(String(Date.now()), existing.id);
    } else {
      db.prepare('INSERT INTO user_kv_store (user_id, key, value, updated_at) VALUES (?, ?, ?, datetime(\'now\'))').run(userId, 'announcement_ack_' + groupId, String(Date.now()));
    }
    res.json({ code: 200, message: 'ok' });
  } catch (e) {
    console.error('[Chat] Acknowledge announcement error:', e.message);
    res.status(500).json({ code: 500, message: '操作失败' });
  }
});

// 获取群公告确认状态
router.get('/groups/:groupId/announcement-status', auth.requireAuth, function(req, res) {
  var userId = req.user.user_id;
  var groupId = req.params.groupId;
  var check = verifyGroupMember(groupId, userId);
  if (check.error) {
    return res.status(check.code).json({ code: check.code, message: check.message, data: null });
  }
  try {
    var row = db.prepare('SELECT value FROM user_kv_store WHERE user_id = ? AND key = ?').get(userId, 'announcement_ack_' + groupId);
    var group = db.prepare('SELECT announcement_at FROM groups WHERE id = ?').get(groupId);
    res.json({
      code: 200,
      data: {
        acknowledged_at: row ? row.value : null,
        announcement_at: group ? group.announcement_at : null
      }
    });
  } catch (e) {
    console.error('[Chat] Get announcement status error:', e.message);
    res.status(500).json({ code: 500, message: '操作失败' });
  }
});

// ===== HTTP 长轮询回退（用于不支持 WebSocket 的设备）=====

function getUserClassIdForPoll(userId) {
  if (userId.length === 6 && /^\d{6}$/.test(userId)) {
    var yy = userId.substring(0, 2);
    var cc = userId.substring(2, 4);
    var nn = userId.substring(4, 6);
    if (nn === '00') return 'class_' + cc;
    return cc;
  }
  if (userId.indexOf('08') === 0) return '08';
  if (userId.indexOf('18') === 0) return '18';
  if (constants.isAdmin(userId)) return 'all';
  return '';
}

function canUserSeeGroupForPoll(userId, groupId) {
  var cls = getUserClassIdForPoll(userId);
  if (cls === 'all') return true;
  if (groupId.indexOf('class_') === 0) {
    if (typeof cls === 'string' && cls.indexOf('class_') === 0) {
      return cls === groupId;
    }
    if (typeof cls === 'string' && cls.indexOf('cohort_') === 0) {
      return true;
    }
    var groupClass = groupId.substring('class_'.length);
    return cls === groupClass;
  }
  return true;
}

// 确保用户已注册为 poller（幂等）。
// ⚠️ 为什么需要自动补注册（2026-09-11「发消息刷新后消失」根因）：
//   服务端 TTL 清理（5 分钟无 poll）或重启会把 poller 移除；平板息屏/切后台超过
//   5 分钟后回来，客户端只会无限重试 poll GET（401），从不主动重新 register ——
//   期间所有 poll/send 全部 401 被拒，消息静默丢失，用户刷新页面才恢复。
//   token 已通过 requireAuth（身份可信），直接补注册即可恢复通道，旧客户端无需升级。
function ensurePoller(userId) {
  var cs = getChatServer();
  if (!cs || !cs.registerPoller || !cs.isPoller) return cs;
  if (!cs.isPoller(userId)) {
    var userRow = db.prepare('SELECT user_id, net_name, real_name, gender FROM users WHERE user_id = ?').get(userId);
    var userInfo = userRow ? {
      user_id: userRow.user_id,
      net_name: userRow.net_name,
      real_name: userRow.real_name,
      gender: userRow.gender,
      status: 'online'
    } : {
      user_id: userId,
      net_name: userId,
      real_name: userId,
      gender: '',
      status: 'online'
    };
    cs.registerPoller(userId, userInfo);
    console.log('[Poll] Auto re-registered stale poller:', userId);
  }
  return cs;
}

// POST /api/chat/poll/register
// 注册为 HTTP 长轮询客户端，返回初始状态（connected 等价载荷）
router.post('/poll/register', function(req, res) {
  try {
    var userId = req.user.user_id;
    var cs = getChatServer();
    if (!cs || !cs.registerPoller) {
      return res.status(503).json({ code: 503, message: '聊天服务不可用', data: null });
    }
    // 先捕获 register 时间作为 poll since 基准，避免遗漏 register 与响应之间入队的事件
    var registerTime = Date.now();
    // 拉取用户信息
    var userRow = db.prepare('SELECT user_id, net_name, real_name, gender FROM users WHERE user_id = ?').get(userId);
    var userInfo = userRow ? {
      user_id: userRow.user_id,
      net_name: userRow.net_name,
      real_name: userRow.real_name,
      gender: userRow.gender,
      status: 'online'
    } : {
      user_id: userId,
      net_name: userId,
      real_name: userId,
      gender: '',
      status: 'online'
    };
    cs.registerPoller(userId, userInfo);
    // 拉取最近 50 条公共消息
    var history = [];
    try {
      var rows = db.prepare(
        'SELECT id, sender_id, sender_name, content, type, extra_json, recalled, created_at FROM chat_messages WHERE room_id = ? ORDER BY id DESC LIMIT ?'
      ).all('public', 50);
      for (var i = rows.length - 1; i >= 0; i--) {
        var extraData = {};
        try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) {}
        history.push({
          id: rows[i].id,
          type: rows[i].type,
          content: rows[i].content,
          sender_id: rows[i].sender_id,
          sender_name: rows[i].sender_name,
          recalled: rows[i].recalled || 0,
          reply_to: extraData.reply_to || null,
          created_at: time.toISOString(rows[i].created_at)
        });
      }
    } catch (e) {}
    // 拉取用户可见群组
    var userGroups = [];
    try {
      var allGroups = db.prepare('SELECT id, name, creator_id, members_json, announcement, announcement_at, created_at FROM groups').all();
      for (var g = 0; g < allGroups.length; g++) {
        if (!canUserSeeGroupForPoll(userId, allGroups[g].id)) continue;
        var members = [];
        try { members = JSON.parse(allGroups[g].members_json); } catch (e) {}
        if (members.indexOf(userId) !== -1) {
          userGroups.push({
            group_id: allGroups[g].id,
            group_name: allGroups[g].name,
            creator_id: allGroups[g].creator_id,
            member_count: members.length,
            members: members,
            announcement: allGroups[g].announcement || '',
            announcement_at: allGroups[g].announcement_at ? time.toISOString(allGroups[g].announcement_at) : null,
            announcements: getAnnouncementRows(allGroups[g].id),
            created_at: time.toISOString(allGroups[g].created_at)
          });
        }
      }
    } catch (e) {}
    // 在线用户列表
    var onlineUsersList = [];
    if (cs.getOnlineUsers) {
      onlineUsersList = cs.getOnlineUsers();
    }
    var remoteUsersList = [];
    if (cs.getRemoteOnlineUsers) {
      var remoteMap = cs.getRemoteOnlineUsers();
      var rkeys = Object.keys(remoteMap);
      for (var r = 0; r < rkeys.length; r++) {
        remoteUsersList.push(remoteMap[rkeys[r]]);
      }
    }
    res.json({
      code: 200,
      message: 'ok',
      data: {
        type: 'connected',
        user_id: userId,
        users: onlineUsersList,
        remote_users: remoteUsersList,
        history: history,
        groups: userGroups,
        transport: 'poll',
        server_time: registerTime
      }
    });
  } catch (err) {
    console.error('[Poll] Register error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// GET /api/chat/poll?since=<ms>
// 拉取 since 之后的事件。最多阻塞 25 秒（长轮询），若无事件立即返回空数组。
router.get('/poll', function(req, res) {
  try {
    var userId = req.user.user_id;
    var cs = getChatServer();
    if (!cs || !cs.consumePollEvents) {
      return res.status(503).json({ code: 503, message: '聊天服务不可用', data: null });
    }
    // 自动补注册：poller 可能因 TTL 清理/服务端重启被移除，token 有效即补注册，
    // 否则客户端（不会主动重新 register）将永久 401，发送静默丢失。
    cs = ensurePoller(userId);
    if (!cs.isPoller || !cs.isPoller(userId)) {
      return res.status(401).json({ code: 401, message: '尚未注册为 poller，请先调用 /poll/register', data: null });
    }
    var since = parseInt(req.query.since) || 0;
    var sinceSeq = parseInt(req.query.since_seq) || 0;
    var startTime = Date.now();
    var LONG_POLL_TIMEOUT_MS = 25000;
    // 客户端断开后立即停止等待循环（否则每台掉线设备都会在服务端空转 25s）
    var aborted = false;
    req.on('close', function() { aborted = true; });
    function tryFetch() {
      if (aborted) return;
      var events = cs.consumePollEvents(userId, since, sinceSeq);
      if (events.length > 0 || Date.now() - startTime >= LONG_POLL_TIMEOUT_MS) {
        if (aborted) return;
        // last_seq 取本次返回事件的最大 seq；无事件时回传 sinceSeq 原值，
        // 客户端据此推进游标，不会跳过「入队早于响应」的事件。
        var lastSeq = sinceSeq;
        if (events.length > 0 && events[events.length - 1].seq) {
          lastSeq = events[events.length - 1].seq;
        }
        res.json({
          code: 200,
          message: 'ok',
          data: {
            events: events,
            last_seq: lastSeq,
            // 服务端当前 seq 水位：客户端检测到 cur_seq < 本地持久游标时
            // 判定服务端 seq 回退（旧版计数器型服务端重启），重置游标防永久漏投
            cur_seq: cs.getCurrentPollSeq ? cs.getCurrentPollSeq() : lastSeq,
            server_time: Date.now()
          }
        });
      } else {
        setTimeout(tryFetch, 1000);
      }
    }
    tryFetch();
  } catch (err) {
    console.error('[Poll] Fetch error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// POST /api/chat/poll/send
// 通过 HTTP 发送消息（复用 WS handler）
router.post('/poll/send', function(req, res) {
  try {
    var userId = req.user.user_id;
    var cs = getChatServer();
    if (!cs || !cs.handleHttpMessage) {
      return res.status(503).json({ code: 503, message: '聊天服务不可用', data: null });
    }
    // 自动补注册（同 poll GET）：否则平板息屏超 5 分钟后发送全部 401 静默丢失
    cs = ensurePoller(userId);
    if (!cs.isPoller || !cs.isPoller(userId)) {
      return res.status(401).json({ code: 401, message: '尚未注册为 poller，请先调用 /poll/register', data: null });
    }
    var payload = req.body || {};
    if (!payload.type) {
      return res.status(400).json({ code: 400, message: '缺少 type 字段', data: null });
    }
    var responses = cs.handleHttpMessage(userId, payload);
    res.json({
      code: 200,
      message: 'ok',
      data: {
        responses: responses,
        server_time: Date.now()
      }
    });
  } catch (err) {
    console.error('[Poll] Send error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误', data: null });
  }
});

// POST /api/chat/poll/unregister
// 注销 poller
router.post('/poll/unregister', function(req, res) {
  try {
    var userId = req.user.user_id;
    var cs = getChatServer();
    if (cs && cs.unregisterPoller) {
      cs.unregisterPoller(userId);
    }
    res.json({ code: 200, message: 'ok' });
  } catch (err) {
    console.error('[Poll] Unregister error:', err);
    res.status(500).json({ code: 500, message: '服务器内部错误' });
  }
});

module.exports = router;
