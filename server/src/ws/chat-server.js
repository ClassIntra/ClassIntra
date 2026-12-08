// ============================================================================
// 镜像实例早退（TLS 镜像 / app-https.js）
//
// 同一台机器上会有两个进程加载本模块：
//   · app.js（PM2 classintra-server，9001/10001/10011）—— 主实例，**唯一**所有者
//   · app-https.js（PM2 classintra-https，443）—— 只负责把同一套 express 应用
//     套上层 TLS，让 https://<IP> 可访问；routes/admin.js 等会间接 require 本模块
//
// 若镜像实例也照常启动，后果不只是日志里几条 EADDRINUSE：
//   · 两个实例都会作为 relay 客户端去连 8i 节点，而 mesh 席位是唯一的
//     （RELAY_SERVER_ID 相同）→ 8i 侧反复 "removing existing peers with same ID"，
//     跨班同步的消息/名单在两边来回倒，数据错乱且难查；
//   · 两个实例各自持一份在线用户表与广播队列，同一个用户在两边看到的在线数不一致。
//
// 所以镜像实例必须降级成「只提供 API 空壳」：不监听端口、不连 relay、
// 不做任何后台轮询。由 app-https.js 在最早设 WS_MIRROR_MODE=true。
// ============================================================================
var WS_MIRROR_MODE = process.env.WS_MIRROR_MODE === 'true';
// 每条消息/每次中继都打一行日志，100 台设备时会把 pm2 日志刷成每秒数百行
// （磁盘 I/O + 日志检索都被淹没）。排障时用 CI_VERBOSE_WS=1 恢复逐条记录。
var WS_VERBOSE = process.env.CI_VERBOSE_WS === '1';

if (WS_MIRROR_MODE) {
  // 空实现：键名与下方 module.exports 保持一致，另外用 Proxy 兜底以后新增的方法，
  // 免得漏一个就让 admin 的某个接口 TypeError。
  var noop = function() {};
  var stub = {
    broadcast: noop,
    broadcastToIsland: noop,
    broadcastToClients: noop,
    sendToClient: noop,
    registerPoller: noop,
    unregisterPoller: noop,
    consumePollEvents: function() { return []; },
    getCurrentPollSeq: function() { return 0; },
    handleHttpMessage: noop,
    isPoller: function() { return false; },
    onRelayEvent: noop,
    relayCustomEvent: noop,
    connectRelay: noop,
    disconnectRelay: noop,
    getOnlineCount: function() { return 0; },
    getOnlineUsers: function() { return []; },
    getRemoteOnlineUsers: function() { return []; },
    getRelayPeers: function() { return []; },
    getRelayEnabled: function() { return false; },
    setRelayEnabled: noop
  };
  module.exports = new Proxy(stub, {
    get: function(target, prop) {
      if (typeof prop !== 'string') return undefined;
      if (prop in target) return target[prop];
      // 未列出的方法：按命名猜一个安全的默认值，绝不抛错
      return function() {
        if (/^get/.test(prop)) {
          if (/Count|Seq|Size|Length/.test(prop)) return 0;
          if (/Users|Peers|List|Items/.test(prop)) return [];
          if (/Enabled|Disabled/.test(prop)) return false;
          return null;
        }
        return undefined;
      };
    }
  });
  console.log('[WebSocket] 镜像实例（app-https）：跳过 WS/Relay 监听与 mesh 连接，席位归 9001 主实例');
  return;
}

var WebSocket = require('ws');
var crypto = require('crypto');
var db = require('../utils/db');
var exp = require('../utils/exp');
var jwtUtil = require('../utils/jwt');
var config = require('../config');
var time = require('../utils/time');
var relaySync = require('../utils/relay-sync');
var crashLogger = require('../utils/crash-logger');
var constants = require('../utils/constants');
var relayBus = require('../utils/relay-bus');
var realtimeBus = require('../utils/realtime-bus');
// 加载事件处理器注册
require('../utils/relay-handlers');

// 时序安全的字符串比较（防止时序侧信道攻击）
function safeCompare(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var bufA = Buffer.from(a);
  var bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

var PORT = parseInt(config.wsPort || process.env.WS_PORT || 10001, 10);
var RELAY_PORT = parseInt(config.relayPort || process.env.RELAY_PORT, 10) || 10011;

// HTTPS 模式支持
var https = require('https');
var fs = require('fs');
var path = require('path');
var useHttps = process.env.HTTPS_ENABLED === 'true';
var sslOptions = null;

if (useHttps) {
  try {
    var certsDir = path.join(__dirname, '../../certs');
    var certFiles = fs.readdirSync(certsDir).filter(function(f) { return f.endsWith('.pem'); });
    var certFile = certFiles.find(function(f) { return f.includes('-key.pem'); }) || certFiles[0];
    var keyFile = certFiles.find(function(f) { return f.includes('-key.pem'); }) || certFiles.find(function(f) { return !f.includes('-key.pem'); });

    sslOptions = {
      key: fs.readFileSync(path.join(certsDir, keyFile)),
      cert: fs.readFileSync(path.join(certsDir, certFile))
    };
    console.log('[WebSocket] HTTPS mode enabled, loading SSL certificates');
  } catch (e) {
    console.error('[WebSocket] Failed to load SSL certificates:', e.message);
    useHttps = false;
  }
}

var wss;
if (useHttps && sslOptions) {
  var httpsServer = https.createServer(sslOptions);
  httpsServer.listen(PORT, function() {
    console.log('[WebSocket] HTTPS WebSocket server running on port', PORT);
  });
  wss = new WebSocket.Server({
    server: httpsServer,
    maxPayload: 5 * 1024 * 1024
  });
} else {
  wss = new WebSocket.Server({
    port: PORT,
    maxPayload: 5 * 1024 * 1024
  });
}

var relayWss = new WebSocket.Server({
  port: RELAY_PORT,
  maxPayload: 8 * 1024 * 1024
});

relayWss.on('error', function(err) {
  console.error('[Relay] Server error:', err.message);
});

relayWss.on('connection', function(ws) {
  handleRelayConnection(ws);
});

console.log('Relay server listening on port', RELAY_PORT);

loadClassGroupIds();

wss.on('error', function(err) {
  if (err.code === 'EADDRINUSE') {
    console.error('[WebSocket] Port ' + PORT + ' is already in use! Another instance may be running.');
    console.error('[WebSocket] Run "cn kill" or "cn stop" to stop the existing process.');
    console.error('[WebSocket] WebSocket server will not start. Chat features will be unavailable.');
  } else {
    console.error('[WebSocket] Server error:', err.message);
  }
});

var clients = {};      // { user_id: websocket } —— 主连接（最新一条），兼容旧逻辑
// 同一用户允许多条连接：平板 + 电脑 + 多标签页同时在线是常态。
// 旧实现只保留一条并在新连接到达时关闭旧连接，而客户端不知道「自己被顶替」，
// 3 秒后重连又把另一台顶掉 —— 两台设备会无限互踢，聊天界面反复闪「正在连接聊天服务器」。
var userSockets = {};  // { user_id: [websocket, ...] }
var onlineUsers = {};  // { user_id: { user_id, net_name, real_name, gender, status } }

function addUserSocket(userId, ws) {
  var list = userSockets[userId] || (userSockets[userId] = []);
  if (list.indexOf(ws) === -1) list.push(ws);
  return list;
}

// 返回该用户剩余连接数（0 = 真正离线）
function removeUserSocket(userId, ws) {
  var list = userSockets[userId];
  if (!list) return 0;
  var idx = list.indexOf(ws);
  if (idx !== -1) list.splice(idx, 1);
  if (!list.length) { delete userSockets[userId]; return 0; }
  return list.length;
}

var messageRateLimit = {};
var recentClientMsgs = {};
var MAX_RECENT_CLIENT_MSGS = 100;

var RELAY_SERVERS = (process.env.RELAY_SERVERS || '').split(',').filter(function(s) { return s.trim() !== ''; });
var relayEnabled = true; // 默认启用，启动时从数据库读取
var RELAY_SECRET = process.env.RELAY_SECRET || '';
if (!RELAY_SECRET && config.relay.servers.length > 0) {
  console.error('[Relay] CRITICAL: RELAY_SECRET not set but relay servers configured!');
  console.error('[Relay] Remote admin commands will NOT be verified. Set RELAY_SECRET in .env for security.');
  console.error('[Relay] Continuing with unauthenticated relay - NOT recommended for production.');
}
var RELAY_SERVER_ID = process.env.RELAY_SERVER_ID || '';
if (!RELAY_SERVER_ID) {
  // 尝试从数据库读取持久化的 server_id
  try {
    var existingServerId = db.prepare("SELECT value FROM system_settings WHERE key = 'relay_server_id'").get();
    if (existingServerId && existingServerId.value) {
      RELAY_SERVER_ID = existingServerId.value;
    } else {
      RELAY_SERVER_ID = 'server-' + Math.random().toString(36).substr(2, 8);
      db.prepare("INSERT OR IGNORE INTO system_settings (key, value) VALUES ('relay_server_id', ?)").run(RELAY_SERVER_ID);
    }
  } catch (e) {
    RELAY_SERVER_ID = 'server-' + Math.random().toString(36).substr(2, 8);
    console.warn('[Relay] Could not persist server_id:', e.message);
  }
}
var relayPeers = [];
var remoteOnlineUsers = {};
// ===== 中继发送缓冲队列 =====
// 缘起：中继连接每约 65 秒会因对端/网络原因断开一次（code 1006），
// 重连+认证约需 3.5~4.5 秒。旧实现 relayToPeers() 在 relayPeers 为空时直接
// return，这段时间内发出的消息被**静默丢弃**，接收方只能靠刷新页面从库里拉到。
// 现改为入队缓冲，连接恢复后按序补发。队列有上限与过期淘汰，避免内存无界增长。
var RELAY_OUTBOX_MAX = 500;              // 队列最多缓存条数
var RELAY_OUTBOX_TTL = 5 * 60 * 1000;    // 超过 5 分钟的消息不再补发（已由 catchup 兜底）
var relayOutbox = [];                    // [{ message, queuedAt }]
var relayOutboxDropped = 0;              // 因超限/过期被丢弃的计数（诊断用）
var CLASS_GROUP_IDS = [];
function loadClassGroupIds() {
  try {
    var rows = db.prepare("SELECT id FROM groups WHERE id LIKE 'class_%'").all();
    CLASS_GROUP_IDS = rows.map(function(r) { return r.id; });
    console.log('[ChatServer] Loaded class groups:', CLASS_GROUP_IDS.join(', '));
  } catch (e) {
    CLASS_GROUP_IDS = ['class_08', 'class_18']; // fallback
    console.error('[ChatServer] Failed to load class groups, using fallback:', e.message);
  }
}

function isDuplicateClientMsg(userId, content) {
  if (!recentClientMsgs[userId]) return false;
  var now = Date.now();
  for (var i = recentClientMsgs[userId].length - 1; i >= 0; i--) {
    if (now - recentClientMsgs[userId][i].ts > 10000) {
      recentClientMsgs[userId].splice(0, i + 1);
      break;
    }
    if (recentClientMsgs[userId][i].content === content) return true;
  }
  return false;
}
function trackClientMsg(userId, content) {
  if (!recentClientMsgs[userId]) recentClientMsgs[userId] = [];
  recentClientMsgs[userId].push({ content: content, ts: Date.now() });
  if (recentClientMsgs[userId].length > MAX_RECENT_CLIENT_MSGS) {
    recentClientMsgs[userId].splice(0, recentClientMsgs[userId].length - MAX_RECENT_CLIENT_MSGS);
  }
}

var RELAY_PW_KEY = process.env.RELAY_SECRET || '';
if (!RELAY_PW_KEY && config.relay.servers.length > 0) {
  console.error('[Relay] FATAL: RELAY_SECRET must be set for relay password obfuscation');
}
function obfuscatePw(hash) {
  if (!hash || !RELAY_PW_KEY) return hash || '';
  var result = '';
  for (var i = 0; i < hash.length; i++) {
    result += String.fromCharCode(hash.charCodeAt(i) ^ RELAY_PW_KEY.charCodeAt(i % RELAY_PW_KEY.length));
  }
  return Buffer.from(result, 'binary').toString('base64');
}

function getUserClassId(userId) {
  // 6位格式 YYCCNN
  if (userId.length === 6 && /^\d{6}$/.test(userId)) {
    var yy = userId.substring(0, 2);
    var cc = userId.substring(2, 4);
    var nn = userId.substring(4, 6);
    if (nn === '00') return 'class_' + cc; // YYCC00 = 班管，仅可见该班
    return cc; // YYCCNN = 普通学生，CC为班级号
  }
  // 兼容旧格式 4位: 前两位为班级号
  if (userId.indexOf('08') === 0) return '08';
  if (userId.indexOf('18') === 0) return '18';
  // 班管（通过 isClassAdmin 检测）
  if (constants.isClassAdmin(userId)) {
    var ccAdmin = userId.substring(2, 4);
    return 'class_' + ccAdmin;
  }
  return '';
}

function canUserSeeGroup(userId, groupId) {
  var cls = getUserClassId(userId);
  // 仅对班级群（class_ 前缀）做班级归属限制
  if (groupId.indexOf('class_') === 0) {
    // 班管只能看自己班
    if (typeof cls === 'string' && cls.indexOf('class_') === 0) {
      return cls === groupId;
    }
    // 普通学生：从 groupId 提取班级号比较
    var groupClass = groupId.substring('class_'.length);
    return cls === groupClass;
  }
  // 非班级群（用户创建的群聊）：所有人可见
  return true;
}

function ensureUserInClassGroups(userId) {
  var cls = getUserClassId(userId);
  var groupsToJoin = [];
  if (typeof cls === 'string' && cls.indexOf('class_') === 0) {
    groupsToJoin.push(cls); // 班管加入对应班级群
  } else if (cls) {
    groupsToJoin.push('class_' + cls);
  }

  for (var i = 0; i < groupsToJoin.length; i++) {
    var group = stmtGetGroup.get(groupsToJoin[i]);
    if (group) {
      var members = parseMembersJson(group.members_json);
      if (members.indexOf(userId) === -1) {
        members.push(userId);
        stmtUpdateGroupMembers.run(JSON.stringify(members), groupsToJoin[i]);
      }
    }
  }
}

var relayCallbacks = {};

function checkWsRateLimit(userId, maxCount, windowMs) {
  // 机器人账号（astrbot-relay 的 linxi_ai）分段回复频繁，放宽到 8 倍额度，避免「发送过于频繁」吞掉 bot 消息
  if (userId === 'linxi_ai') {
    maxCount = maxCount * 8;
  }
  var now = Date.now();
  if (!messageRateLimit[userId] || now - messageRateLimit[userId].windowStart > windowMs) {
    messageRateLimit[userId] = { count: 1, windowStart: now };
    return true;
  }
  messageRateLimit[userId].count++;
  return messageRateLimit[userId].count <= maxCount;
}

// ===== Prepared statements =====

var stmtInsertChatMessage = db.prepare(
  'INSERT INTO chat_messages (room_id, sender_id, sender_name, content, type, extra_json) VALUES (?, ?, ?, ?, ?, ?)'
);

// 历史读取一律 COALESCE 当前 users.net_name：老消息可能在 poll 通道时期
// 把 user_id 存进了 sender_name（脏数据），以用户当前名字覆盖显示；
// 用户不在本机 users 表（跨班）时才回退消息里存的快照名。
var stmtGetChatHistory = db.prepare(
  'SELECT m.id, m.sender_id, COALESCE(u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.created_at ' +
  'FROM chat_messages m LEFT JOIN users u ON u.user_id = m.sender_id WHERE m.room_id = ? ORDER BY m.id DESC LIMIT ?'
);

var stmtGetChatHistoryOffset = db.prepare(
  'SELECT m.id, m.sender_id, COALESCE(u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.created_at ' +
  'FROM chat_messages m LEFT JOIN users u ON u.user_id = m.sender_id WHERE m.room_id = ? ORDER BY m.id DESC LIMIT ? OFFSET ?'
);

var stmtCountChatMessages = db.prepare(
  'SELECT COUNT(*) as total FROM chat_messages WHERE room_id = ?'
);

var stmtInsertPrivateMessage = db.prepare(
  'INSERT INTO private_messages (sender_id, receiver_id, content, type, extra_json) VALUES (?, ?, ?, ?, ?)'
);

var stmtGetPrivateHistory = db.prepare(
  // private_messages 没有 sender_name 列：LEFT JOIN users 补名字，跨班用户为空由前端兜底
  'SELECT m.id, m.sender_id, m.receiver_id, m.content, m.type, m.extra_json, m.read, m.recalled, m.created_at, COALESCE(u.net_name, u.real_name, \'\') AS sender_name ' +
  'FROM private_messages m LEFT JOIN users u ON u.user_id = m.sender_id ' +
  'WHERE (m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?) ' +
  'ORDER BY m.id DESC LIMIT ?'
);

var stmtInsertGroup = db.prepare(
  'INSERT INTO groups (id, name, creator_id, members_json) VALUES (?, ?, ?, ?)'
);

var stmtGetGroup = db.prepare(
  'SELECT id, name, creator_id, members_json, announcement, announcement_at, created_at, join_policy, mute_all, description FROM groups WHERE id = ?'
);

var stmtUpdateGroupMembers = db.prepare(
  'UPDATE groups SET members_json = ? WHERE id = ?'
);

var stmtGetUserGroups = db.prepare(
  'SELECT id, name, creator_id, members_json, announcement, announcement_at, created_at, join_policy, mute_all, description FROM groups'
);

var stmtDeleteGroupMessages = db.prepare(
  'DELETE FROM group_messages WHERE group_id = ?'
);

var stmtDeleteGroup = db.prepare(
  'DELETE FROM groups WHERE id = ?'
);

var stmtUpdateGroupCreator = db.prepare(
  'UPDATE groups SET creator_id = ? WHERE id = ?'
);

var stmtUpdateGroupAnnouncement = db.prepare(
  "UPDATE groups SET announcement = ?, announcement_at = datetime('now') WHERE id = ?"
);

var stmtUpdateGroupName = db.prepare(
  'UPDATE groups SET name = ? WHERE id = ?'
);

var stmtRecallChatMessage = db.prepare(
  'UPDATE chat_messages SET recalled = 1 WHERE id = ? AND sender_id = ?'
);

var stmtRecallPrivateMessage = db.prepare(
  'UPDATE private_messages SET recalled = 1 WHERE id = ? AND sender_id = ?'
);

var stmtRecallGroupMessage = db.prepare(
  'UPDATE group_messages SET recalled = 1 WHERE id = ? AND sender_id = ?'
);

var stmtGetChatMessage = db.prepare(
  'SELECT id, sender_id, created_at FROM chat_messages WHERE id = ?'
);

var stmtGetPrivateMessage = db.prepare(
  'SELECT id, sender_id, created_at FROM private_messages WHERE id = ?'
);

var stmtGetGroupMessage = db.prepare(
  'SELECT id, sender_id, created_at FROM group_messages WHERE id = ?'
);

var stmtGetGroupHistory = db.prepare(
  'SELECT m.id, m.sender_id, COALESCE(NULLIF(kv.value, \'\'), u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.recalled, m.created_at ' +
  'FROM group_messages m LEFT JOIN users u ON u.user_id = m.sender_id ' +
  'LEFT JOIN user_kv_store kv ON kv.user_id = m.sender_id AND kv.key = (\'group_nick_\' || m.group_id) ' +
  'WHERE m.group_id = ? ORDER BY m.id DESC LIMIT ?'
);

var stmtGetGroupHistoryOffset = db.prepare(
  'SELECT m.id, m.sender_id, COALESCE(NULLIF(kv.value, \'\'), u.net_name, m.sender_name) AS sender_name, m.content, m.type, m.extra_json, m.recalled, m.created_at ' +
  'FROM group_messages m LEFT JOIN users u ON u.user_id = m.sender_id ' +
  'LEFT JOIN user_kv_store kv ON kv.user_id = m.sender_id AND kv.key = (\'group_nick_\' || m.group_id) ' +
  'WHERE m.group_id = ? ORDER BY m.id DESC LIMIT ? OFFSET ?'
);

var stmtCountGroupMessages = db.prepare(
  'SELECT COUNT(*) as total FROM group_messages WHERE group_id = ?'
);

var stmtInsertGroupMessage = db.prepare(
  'INSERT INTO group_messages (group_id, sender_id, sender_name, content, type, extra_json) VALUES (?, ?, ?, ?, ?, ?)'
);

var stmtGetUserInfo = db.prepare(
  'SELECT user_id, net_name, real_name, gender, status FROM users WHERE user_id = ?'
);

// 群昵称：存在 user_kv_store，key = 'group_nick_<groupId>'（与 apps/chat/backend/routes.js 一致）
var stmtGetGroupNickname = db.prepare(
  'SELECT value FROM user_kv_store WHERE user_id = ? AND key = ?'
);

var stmtInsertRelayedChatMessage = db.prepare(
  'INSERT INTO chat_messages (room_id, sender_id, sender_name, content, type, extra_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
);

var stmtInsertRelayedPrivateMessage = db.prepare(
  'INSERT INTO private_messages (sender_id, receiver_id, content, type, extra_json, read, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
);

var stmtInsertRelayedGroupMessage = db.prepare(
  'INSERT INTO group_messages (group_id, sender_id, sender_name, content, type, extra_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
);

var stmtMarkPrivateRead = db.prepare(
  'UPDATE private_messages SET read = 1 WHERE sender_id = ? AND receiver_id = ? AND read = 0'
);

// ===== Helper functions =====

function broadcast(message, excludeClientId, skipRelay) {
  if (WS_VERBOSE && (message.type === 'new_message' || message.type === 'private_message' || message.type === 'group_message')) {
    console.log('[Broadcast] type=' + message.type + ' skipRelay=' + skipRelay + ' msgId=' + ((message.message && message.message.id) || 'none') + ' sender=' + ((message.message && message.message.sender_id) || 'none'));
  }
  var data = JSON.stringify(message);
  var disconnected = [];
  for (var clientId in userSockets) {
    if (clientId === excludeClientId) continue;
    var sockList = userSockets[clientId];
    for (var si = 0; si < sockList.length; si++) {
      var sock = sockList[si];
      try {
        if (sock.readyState !== WebSocket.OPEN) continue;
        if (sock.bufferedAmount > 512 * 1024) continue;
        sock.send(data);
      } catch (e) {
        disconnected.push(sock);
      }
    }
  }
  for (var i = 0; i < disconnected.length; i++) {
    handleDisconnect(disconnected[i].userId, disconnected[i]);
  }
  // 同步推送给 HTTP 长轮询客户端（排除 excludeClientId）
  for (var pollerId in pollQueues) {
    if (pollerId !== excludeClientId) {
      pushToPollQueue(pollerId, message);
    }
  }
}

// 仅广播给本地客户端，不中继到其他服务器
function broadcastToClients(message) {
  broadcast(message, null, true);
}

// ===== 第三方实时事件通道（realtime bus → WebSocket） =====
// 把 realtimeBus 发布的事件定向投递给目标用户：有 WS 连接直接走 WS，
// 否则回落到该用户的 HTTP 长轮询队列（sendToClient 内部已处理这两种情况）。
// 第三方应用即可用 WebSocket 直接订阅，无需再自行 HTTP 轮询。
realtimeBus.setDeliveryHook(function(userIds, event) {
  var ids = Array.isArray(userIds) ? userIds : [];
  for (var i = 0; i < ids.length; i++) {
    try { sendToClient(ids[i], event); } catch (e) {}
  }
});

// 上行：客户端经 WS / 长轮询发布第三方实时事件（与 HTTP POST /api/realtime/publish 等价）
function handleRealtimePublish(ws, data) {
  if (!ws || !ws.userId) return;
  var eventName = data && data.event;
  if (typeof eventName !== 'string' || !/^[a-zA-Z0-9_.:-]{1,80}$/.test(eventName)) return;
  realtimeBus.publish({
    type: 'extension_event',
    app_name: (data && data.app_name) || '',
    event: eventName,
    payload: (data && data.payload === undefined) ? null : (data ? data.payload : null),
    sender_id: ws.userId,
    created_at: new Date().toISOString()
  });
}

// ws 缺省时（中继/批量路径）视为该用户全部连接断开。
function handleDisconnect(userId, ws) {
  var remaining = 1;
  if (ws) {
    remaining = removeUserSocket(userId, ws);
    if (clients[userId] === ws) {
      delete clients[userId];
      var rest = userSockets[userId];
      if (rest && rest.length) clients[userId] = rest[rest.length - 1];
    }
  } else {
    delete userSockets[userId];
    delete clients[userId];
    remaining = 0;
  }
  // 用户还有别的设备/标签页在线：只少一条连接，不算下线
  if (remaining > 0) return;

  for (var roomCode in gomokuSubscriptions) {
    delete gomokuSubscriptions[roomCode][userId];
  }
  if (onlineUsers[userId]) {
    delete onlineUsers[userId];
    relayBus.emit('user_offline', { user_id: userId });
  }
  delete messageRateLimit[userId];
  // 仅当无长轮询注册时才从实时总线注销，避免误伤仍在长轮询的同一用户
  if (!pollQueues[userId]) realtimeBus.unregister(userId);
}

function sendToClient(userId, message) {
  // 优先走 WS：发给该用户的全部在线连接（多设备/多标签页都收得到）
  var list = userSockets[userId];
  if (list && list.length) {
    var data = JSON.stringify(message);
    if (data.length > 1024 * 1024) {
      console.warn('[WS] Dropping large message to user', userId, '- size:', Math.round(data.length / 1024), 'KB');
      return false;
    }
    var sent = false;
    for (var i = 0; i < list.length; i++) {
      var sock = list[i];
      if (sock.readyState !== WebSocket.OPEN) continue;
      try {
        if (sock.bufferedAmount > 512 * 1024) continue;
        sock.send(data);
        sent = true;
      } catch (e) {}
    }
    if (sent) return true;
    // 全部连接都发不出去 → 落入下方 poll 兜底
  }
  // 回退：若用户注册了 poll queue，推送到队列
  if (pollQueues[userId]) {
    pushToPollQueue(userId, message);
    return true;
  }
  return false;
}

function parseMembersJson(membersJsonStr) {
  try {
    return JSON.parse(membersJsonStr);
  } catch (e) {
    return [];
  }
}

function generateRelayMsgId() {
  return RELAY_SERVER_ID + '-' + Date.now() + '-' + Math.random().toString(36).substr(2, 6);
}

function relayToPeers(message) {
  if (!relayEnabled) return;
  if (!message.relay_msg_id) {
    message.relay_msg_id = generateRelayMsgId();
  }
  // 连接未就绪时不丢弃，改为入队，待重连后补发（见 flushRelayOutbox）。
  if (relayPeers.length === 0) {
    enqueueRelayOutbox(message);
    return;
  }
  var category = message.category || (message.payload && message.payload.type) || 'unknown';
  if (WS_VERBOSE) {
    console.log('[Relay-Send] category=' + category + ' relay_msg_id=' + message.relay_msg_id + ' peers=' + relayPeers.length + ' peerIds=[' + relayPeers.map(function(p) { return p.serverId; }).join(',') + ']');
  }
  var data = JSON.stringify(message);
  if (data.length > 10 * 1024 * 1024) {
    console.error('[Relay] Dropping oversized relay message:', Math.round(data.length / 1024 / 1024), 'MB');
    return;
  }
  var sentTo = {};
  var disconnected = [];
  for (var i = relayPeers.length - 1; i >= 0; i--) {
    var peerServerId = relayPeers[i].serverId;
    if (sentTo[peerServerId]) continue;
    if (relayPeers[i].ws.readyState === WebSocket.OPEN) {
      try {
        if (relayPeers[i].ws.bufferedAmount > 5 * 1024 * 1024) continue;
        relayPeers[i].ws.send(data);
        sentTo[peerServerId] = true;
      } catch (e) {
        disconnected.push(i);
      }
    } else if (relayPeers[i].ws.readyState !== WebSocket.CONNECTING) {
      disconnected.push(i);
    }
  }
  for (var j = disconnected.length - 1; j >= 0; j--) {
    relayPeers.splice(disconnected[j], 1);
  }
  // 一个 peer 都没发出去（全部在 CONNECTING 或已断开）→ 入队等待重连
  if (Object.keys(sentTo).length === 0 && relayEnabled) {
    enqueueRelayOutbox(message);
  }
}

/**
 * 消息入缓冲队列。超过上限时淘汰最旧的（并计数，便于诊断）。
 */
function enqueueRelayOutbox(message) {
  try {
    relayOutbox.push({ message: message, queuedAt: Date.now() });
    while (relayOutbox.length > RELAY_OUTBOX_MAX) {
      relayOutbox.shift();
      relayOutboxDropped++;
    }
    var cat = message.category || (message.payload && message.payload.type) || 'unknown';
    console.log('[Relay-Queue] buffered category=' + cat + ' size=' + relayOutbox.length +
      (relayOutboxDropped ? ' droppedTotal=' + relayOutboxDropped : ''));
  } catch (e) {
    console.error('[Relay-Queue] enqueue failed:', e.message);
  }
}

/**
 * 连接恢复后补发缓冲消息。由 relay_auth_ok 之后调用。
 * 过期（> RELAY_OUTBOX_TTL）的直接丢弃 —— 这段时间的数据已由 catchup 同步兜底，
 * 补发旧消息反而可能与 catchup 写入的数据重复。
 */
function flushRelayOutbox() {
  if (!relayOutbox.length) return;
  if (relayPeers.length === 0) return;
  var now = Date.now();
  var pending = relayOutbox;
  relayOutbox = [];
  var sent = 0;
  var expired = 0;
  for (var i = 0; i < pending.length; i++) {
    var item = pending[i];
    if (now - item.queuedAt > RELAY_OUTBOX_TTL) {
      expired++;
      continue;
    }
    try {
      relayToPeers(item.message);
      sent++;
    } catch (e) {
      console.error('[Relay-Queue] flush item failed:', e.message);
    }
  }
  if (sent || expired) {
    console.log('[Relay-Queue] flushed ' + sent + ' buffered message(s)' +
      (expired ? ', expired ' + expired : '') + ' after reconnect');
  }
}

/**
 * catchup 同步完成后，把本次「新入库」的消息补推给在线接收方。
 *
 * 背景：applySyncData 只写 sqlite，不触碰客户端连接。原先 catchup 补回来的
 * 消息在库里存在但界面上不出现，用户只能刷新页面 —— 这正是「跨班聊天不实时、
 * 要反复刷新」的主因之一。
 *
 * 去重：sendToClient → pushToPollQueue 内部对「同 type 同 message.id」有相邻去重；
 * 且直接中继路径已入库的消息在 applySyncData 中会被 pmCheck 命中而跳过，
 * 因此不会出现「直接推 + 补推」双份。
 *
 * ⚠️ 本函数所有推送一律带 `historical: true` —— 这是「兜底补数据」而非「新消息提醒」。
 *    实测案例：2026-09-10 09:56 的两条私聊，因中继断连漏同步，直到次日 10:37 才被
 *    catchup 补回；若照样弹通知，用户会收到「明明已经看过的消息又弹一遍」。
 *    实时消息的提醒由 relay-handlers.js 的直接推送路径负责，本函数不承担该职责。
 */
function pushNewlyAppliedFromSync(syncResult) {
  if (!syncResult || !syncResult.newly_applied) return;
  var applied = syncResult.newly_applied;
  var pushed = 0;

  // 私聊：只推给接收方
  if (applied.private_messages && applied.private_messages.length) {
    for (var i = 0; i < applied.private_messages.length; i++) {
      var pm = applied.private_messages[i];
      if (!pm.receiver_id) continue;
      try {
        sendToClient(pm.receiver_id, {
          type: 'private_message',
          // historical：本次推送的目的是「把 catchup 兜底补回的数据落到界面」，
          // 不是「通知用户有新消息」。补回来的可能是数小时甚至一天前的消息
          // （实时中继断连期间漏掉的），若照常弹通知，用户会反复收到
          // 「明明看过的消息又弹一遍」。前端见 historical 只入库、不弹窗不计未读。
          historical: true,
          from_user_id: pm.sender_id,
          message: {
            id: pm.id,
            type: pm.type,
            content: pm.content,
            sender_id: pm.sender_id,
            from_user_id: pm.sender_id,
            to_user_id: pm.receiver_id,
            created_at: pm.created_at
          }
        });
        pushed++;
      } catch (e) { /* 单个失败不影响其余 */ }
    }
  }

  // 群聊：推给除发送者外的所有成员
  if (applied.group_messages && applied.group_messages.length) {
    for (var g = 0; g < applied.group_messages.length; g++) {
      var gm = applied.group_messages[g];
      if (!gm.group_id) continue;
      var memberIds = [];
      try {
        var grp = db.prepare('SELECT members_json FROM groups WHERE id = ?').get(gm.group_id);
        if (grp) memberIds = parseMembersJson(grp.members_json);
      } catch (e) { memberIds = []; }
      for (var k = 0; k < memberIds.length; k++) {
        if (memberIds[k] === gm.sender_id) continue;
        try {
          sendToClient(memberIds[k], {
            type: 'group_message',
            // 同私聊：catchup 补同步的历史群消息静默入库，不触发通知与未读。
            historical: true,
            group_id: gm.group_id,
            message: {
              id: gm.id,
              type: gm.type,
              content: gm.content,
              sender_id: gm.sender_id,
              sender_name: gm.sender_name || '',
              recalled: 0,
              created_at: gm.created_at
            }
          });
          pushed++;
        } catch (e) { /* 单个失败不影响其余 */ }
      }
    }
  }

  // 公共聊天室：room_id=public 为全员广播，推给本端所有在线客户端
  if (applied.chat_messages && applied.chat_messages.length) {
    for (var c = 0; c < applied.chat_messages.length; c++) {
      var cm = applied.chat_messages[c];
      if (!cm || !cm.id) continue;
      try {
        // 第三参 skipRelay=true：数据来自对端，本地只广播给本端客户端，禁止再次中继
        broadcast({
          type: 'new_message',
          // 同私聊/群聊：catchup 补回的历史消息静默入库，不触发通知与未读
          historical: true,
          message: {
            id: cm.id,
            room_id: cm.room_id || 'public',
            type: cm.type,
            content: cm.content,
            sender_id: cm.sender_id,
            sender_name: cm.sender_name || '',
            recalled: 0,
            created_at: cm.created_at
          }
        }, null, true);
        pushed++;
      } catch (e) { /* 单个失败不影响其余 */ }
    }
  }

  if (pushed > 0) {
    // 标注 historical：便于日志判读「这次补推没有触发用户通知」，
    // 与实时推送路径（relay-handlers/正常 sendToClient）区分开。
    console.log('[Relay] Pushed ' + pushed + ' recovered message(s) to online clients after catchup (historical, silent)');
  }
}

// v5.24.1 双拨打架修复（联机卡住真凶）：
// 两个节点同时向对方拨号时，relayPeers 里会同时存在「我拨出去的」和「对方拨进来的」
// 两条同 ID 连接。旧代码在任一方认证成功时无条件 removeRelayPeerByServerId()，
// 于是：8i 拨进来 → 我关掉自己的出向 → 我判定断线重拨 → 8i 关掉它的入向 → 它重拨……
// 每 4~10 秒一轮，每轮都重跑 auth_ok 分支（全量 catchup 41KB + 补发上千条历史消息 +
// relay_sync 用户列表）。09 点一小时实测 312 次重连 / 790 次 catchup / 32MB 补发，
// 事件循环被反复按住 —— 拾光 10Hz 世界模拟与 /v5/sync 直接停摆近 3 分钟。
//
// 修法：只清理「另一条入向连接」，绝不关闭选中的那一条；同一 serverId 只保留先到的。
// side: 'in' = 对方拨进来（合入），'out' = 我拨出去（选出）。
function relayPeerFor(serverId) {
  for (var i = 0; i < relayPeers.length; i++) {
    if (relayPeers[i].serverId === serverId) return relayPeers[i];
  }
  return null;
}
// 关掉同 ID 的其它连接（保留 keepWs 那一条）
function dropDuplicateRelayPeers(serverId, keepWs) {
  var dropped = 0;
  for (var i = relayPeers.length - 1; i >= 0; i--) {
    var p = relayPeers[i];
    if (p.serverId !== serverId) continue;
    if (p.ws === keepWs) continue;
    try { p.ws.close(); } catch (e) {}
    relayPeers.splice(i, 1);
    dropped++;
  }
  return dropped;
}
// catchup 冷却：同一对端 30 秒内只做一次全量对账。
// 认证抖动（双拨、网络毛刺）不该每次都拉 41KB + 回放千条历史。
var relayCatchupAt = {};
var RELAY_CATCHUP_COOLDOWN_MS = 30000;
// v5.24.3：隧道寿命重建（每 55 秒一次，见 RELAY_LINK_LIFETIME_MS）**不需要**全量对账。
// 寿命重建是「同一条链路换了个 socket」，relaySync 的增量状态一直保留着，
// 重建后照常持续同步即可 —— 全量 catchup 只是白白多传 41KB 并回放历史消息。
// 这个标记由寿命守卫置位，重建成功后清掉；只有「意外断线」才走全量对账。
var relayLifetimeRebuild = false;
function shouldRunCatchup(serverId) {
  if (relayLifetimeRebuild) {
    console.log('[Relay] Catchup skipped for', serverId, '(planned lifetime rebuild — state kept)');
    return false;
  }
  var now = Date.now();
  var last = relayCatchupAt[serverId] || 0;
  if (now - last < RELAY_CATCHUP_COOLDOWN_MS) return false;
  relayCatchupAt[serverId] = now;
  return true;
}

// v5.24.1：出向通道注册表 —— 入向链路断开时，用它把「为对端让位而停下的拨号」重新拉起。
// 键是配置里的 relay URL（一个 URL 对应一条出向通道）；值是该通道的立即重连函数。
var relayOutboundRevivers = {};

// v5.24.1 拨号仲裁（双拨死锁的最终解法）：
// 两端各自「已有连接时拒绝对方的入向」，会导致双方都拒绝、都重拨，永远收敛不了。
// 确定性规则：**只有 serverId 字典序较小的一方负责拨号**（较小方主动拨，较大方只接受入向）。
// 这样与启动顺序、重启时机、网络抖动都无关，任何时刻最多一条链路。
function iShouldDial(remoteServerId) {
  if (!remoteServerId) return true;
  return String(RELAY_SERVER_ID) < String(remoteServerId);
}

// 对端 ID 提示：优先用已知还在的 peer；否则从 URL 最后一段推（RELAY_SERVERS 以主机为主，
// 无法反推 ID 时返回空串 → iShouldDial 视为「可以拨」，与原行为一致，不会误锁死）。
function peerIdHint() {
  for (var i = 0; i < relayPeers.length; i++) {
    if (relayPeers[i].serverId) return relayPeers[i].serverId;
  }
  return '';
}

// v5.24.1 链路超时参数（原值全部按「同机房」校准，跨机虚拟网实测不适用）：
//   本机 ↔ 8i：ping 平均 704ms / 最差 1712ms（0% 丢包）；
//   握手要 3 次往返 → 单次认证正常就要 4~6 秒，抖动时 15s 会误杀。
var RELAY_AUTH_TIMEOUT_MS = 45000;      // 认证窗口（原 15s）
var RELAY_HEARTBEAT_MS = 15000;         // 心跳间隔（原 30s）：更快发现真断，也更宽容于抖动
var RELAY_HEARTBEAT_MISS = 3;           // 连续错过 3 次才判死（原 1 次，慢链路上必误杀）
// v5.24.2：**隧道的连接寿命**。实测（2026-12-02）本机↔8i 走 wwnet0 时，
// 即使每 10 秒一个 ping 且每个都收到 pong，连接也必在 **60128ms** 时被 code 1006 掐断。
// 这不是空闲超时（有流量也没用），是隧道/中间设备的硬上限。
// 对策：在寿命到之前主动重建，让重连发生在「我们自己选的时刻」而不是
// 玩家正在打怪的时刻 —— 被动被掐会导致这一帧的命中/技能全丢。
var RELAY_LINK_LIFETIME_MS = 55000;     // 主动重建阈值（比实测 60s 早 5s）
var RELAY_LIFETIME_GUARD = true;        // 关掉它可退回「被动重建」行为

function onRelayEvent(eventType, callback) {
  if (!relayCallbacks[eventType]) {
    relayCallbacks[eventType] = [];
  }
  relayCallbacks[eventType].push(callback);
}

function emitRelayEvent(eventType, data) {
  if (relayCallbacks[eventType]) {
    for (var i = 0; i < relayCallbacks[eventType].length; i++) {
      try { relayCallbacks[eventType][i](data); } catch (e) {}
    }
  }
}

function processRelayedMessage(data) {
  relayBus.processRelayed(data);
}

// ===== 初始化联动事件总线 =====
relayBus.init({
  db: db,
  broadcast: broadcast,
  sendToClient: sendToClient,
  onlineUsers: onlineUsers,
  clients: clients,
  remoteOnlineUsers: remoteOnlineUsers,
  relaySync: relaySync,
  relayToPeers: relayToPeers,
  handleDisconnect: handleDisconnect,
  emitRelayEvent: emitRelayEvent,
  getSyncStmts: relaySync.getSyncStmts,
  stmtInsertRelayedChatMessage: stmtInsertRelayedChatMessage,
  stmtInsertRelayedPrivateMessage: stmtInsertRelayedPrivateMessage,
  stmtInsertRelayedGroupMessage: stmtInsertRelayedGroupMessage,
  stmtGetGroup: stmtGetGroup,
  stmtInsertGroup: stmtInsertGroup,
  stmtUpdateGroupMembers: stmtUpdateGroupMembers,
  stmtUpdateGroupName: stmtUpdateGroupName,
  stmtUpdateGroupAnnouncement: stmtUpdateGroupAnnouncement,
  stmtUpdateGroupCreator: stmtUpdateGroupCreator,
  stmtDeleteGroupMessages: stmtDeleteGroupMessages,
  stmtDeleteGroup: stmtDeleteGroup,
  stmtRecallChatMessage: stmtRecallChatMessage,
  stmtRecallPrivateMessage: stmtRecallPrivateMessage,
  stmtRecallGroupMessage: stmtRecallGroupMessage,
  parseMembersJson: parseMembersJson,
  obfuscatePw: obfuscatePw,
  deobfuscatePw: function(encoded) {
    if (!encoded || !RELAY_PW_KEY) return encoded || '';
    try {
      var decoded = Buffer.from(encoded, 'base64').toString('binary');
      var result = '';
      for (var i = 0; i < decoded.length; i++) {
        result += String.fromCharCode(decoded.charCodeAt(i) ^ RELAY_PW_KEY.charCodeAt(i % RELAY_PW_KEY.length));
      }
      return result;
    } catch (e) {
      return encoded;
    }
  },
  RELAY_SERVER_ID: RELAY_SERVER_ID
});

function handleRelayConnection(ws) {
  try {
    if (ws._socket) {
      ws._socket.setNoDelay(true);
      ws._socket.setKeepAlive(true, 30000);
    }
  } catch (e) {}
  if (!relayEnabled) {
    console.log('[Relay] Relay is disabled, rejecting inbound connection');
    try { ws.close(); } catch (e) {}
    return;
  }
  var authenticated = false;
  var peerServerId = '';
  var peerHeartbeat = null;

  var authTimeout = setTimeout(function() {
    if (!authenticated) {
      try { ws.close(); } catch (e) {}
    }
  }, RELAY_AUTH_TIMEOUT_MS);

  ws.on('message', function(rawMessage) {
    if (rawMessage.length > 10 * 1024 * 1024) {
      console.error('[Relay] Dropping oversized message:', Math.round(rawMessage.length / 1024 / 1024), 'MB');
      return;
    }
    var data;
    try { data = JSON.parse(rawMessage); } catch (e) { return; }

    if (!authenticated) {
      if (data.type === 'relay_auth') {
        clearTimeout(authTimeout);
        if (!RELAY_SECRET || !safeCompare(data.secret || '', RELAY_SECRET)) {
          // RELAY_SECRET 未配置时拒绝所有中继认证（避免空字符串导致认证被跳过）
          try { ws.close(); } catch (e) {}
          return;
        }
        authenticated = true;
        peerServerId = data.server_id || 'unknown';
        // v5.24.1：入向认证不再无条件踢掉同 ID 连接（双拨打架根因，见 dropDuplicateRelayPeers 注释）。
        // 若已有一条到同一对端的连接，**保留先到的那条**，把新的这条直接关掉：
        // 两条都活着会让两边各自以为「对方断了」，互相重拨形成每 4~10 秒一轮的风暴。
        var existingPeer = relayPeerFor(peerServerId);
        if (existingPeer) {
          var exOpen = existingPeer.ws && existingPeer.ws.readyState === WebSocket.OPEN;
          if (exOpen) {
            console.log('[Relay] Inbound auth from:', peerServerId, 'but an existing link is alive — keeping it, closing the duplicate');
            try { ws.close(); } catch (e) {}
            return;
          }
          dropDuplicateRelayPeers(peerServerId, ws);
        }
        relayPeers.push({ ws: ws, serverId: peerServerId });
        console.log('[Relay] Inbound peer accepted:', peerServerId, '| peers:', relayPeers.map(function(p) { return p.serverId; }).join(','));
        ws.send(JSON.stringify({
          type: 'relay_auth_ok',
          server_id: RELAY_SERVER_ID
        }));
        console.log('[Relay] Peer connected:', peerServerId);

        ws.isAlive = true;
        ws.missCount = 0;
        peerHeartbeat = setInterval(function() {
          if (ws.readyState === WebSocket.OPEN) {
            // v5.24.1：同出向 —— 连续错过 N 次才判死（慢链路单次迟到是常态）
            if (ws.isAlive === false) {
              ws.missCount = (ws.missCount || 0) + 1;
              if (ws.missCount >= RELAY_HEARTBEAT_MISS) {
                console.warn('[Relay] Server heartbeat timeout for peer:', peerServerId, '(' + ws.missCount + ' misses)');
                try { ws.terminate(); } catch (e) {}
                return;
              }
              console.warn('[Relay] Server heartbeat miss ' + ws.missCount + '/' + RELAY_HEARTBEAT_MISS + ' for', peerServerId);
            } else {
              ws.missCount = 0;
            }
            ws.isAlive = false;
            try { ws.send(JSON.stringify({ type: 'relay_ping' })); } catch (e) {}
          }
        }, RELAY_HEARTBEAT_MS);

        var onlineUsersList = [];
        for (var uid in onlineUsers) {
          onlineUsersList.push(onlineUsers[uid]);
        }
        ws.send(JSON.stringify({
          type: 'relay_sync',
          server_id: RELAY_SERVER_ID,
          online_users: onlineUsersList
        }));

        // v5.24.1：入向也带 catchup 冷却（同一对端 30s 内只全量对账一次）
        if (shouldRunCatchup(peerServerId)) {
          var mySyncState = relaySync.getSyncState();
          ws.send(JSON.stringify({
            type: 'relay_catchup_request',
            server_id: RELAY_SERVER_ID,
            sync_state: mySyncState
          }));
          console.log('[Relay] Sent catchup request to', peerServerId, 'my state:', JSON.stringify(mySyncState));
        } else {
          console.log('[Relay] Catchup skipped for inbound', peerServerId, '(cooldown)');
        }
      }
      return;
    }

    if (data.type === 'relay_message') {
      try {
        crashLogger.trackActivity('relay_message', (data.payload && data.payload.type) || 'unknown');
        processRelayedMessage(data);
      } catch (e) {
        console.error('[Relay] Error processing relay message:', e.message);
        crashLogger.writeCrashLog('RELAY_HANDLER_ERROR', e);
      }
    }

    if (data.type === 'relay_ping') {
      try { ws.send(JSON.stringify({ type: 'relay_pong', server_id: RELAY_SERVER_ID })); } catch (e) {}
    }

    if (data.type === 'relay_pong') {
      ws.isAlive = true;
    }

    if (data.type === 'relay_sync') {
      try {
        var syncUsers = data.online_users || [];
        var addedCount = 0;
        for (var si = 0; si < syncUsers.length; si++) {
          if (!onlineUsers[syncUsers[si].user_id]) {
            syncUsers[si].remote = true;
            syncUsers[si].server_id = data.server_id;
            remoteOnlineUsers[syncUsers[si].user_id] = syncUsers[si];
            addedCount++;
          }
        }
        if (addedCount > 0) {
          broadcast({ type: 'remote_users_sync', remote_users: remoteOnlineUsers }, null, true);
        }
        console.log('[Relay] Synced', addedCount, '/', syncUsers.length, 'users from', data.server_id);
      } catch (e) { console.error('[Relay] Error handling relay_sync:', e.message); }
    }

    if (data.type === 'relay_catchup_request') {
      try {
        if (crashLogger.isMemoryPressure()) {
          console.warn('[Relay] Skipping catchup request - memory pressure:', JSON.stringify(crashLogger.getMemoryMB()));
          ws.send(JSON.stringify({
            type: 'relay_catchup_response',
            server_id: RELAY_SERVER_ID,
            sync_state: relaySync.getSyncState(),
            data: { has_more: { overall: false }, next_state: {} }
          }));
          return;
        }
        var remoteState = data.sync_state || {};
        console.log('[Relay] Received catchup request from', data.server_id, 'remote state:', JSON.stringify(remoteState));
        var catchupData = relaySync.buildCatchupResponse(remoteState);
        var myState = relaySync.getSyncState();
        var response = JSON.stringify({
          type: 'relay_catchup_response',
          server_id: RELAY_SERVER_ID,
          sync_state: myState,
          data: catchupData
        });
        if (response.length > 10 * 1024 * 1024) {
          console.error('[Relay] Catchup response too large:', Math.round(response.length / 1024 / 1024), 'MB - truncating');
          var truncatedData = {};
          var dataKeys = Object.keys(catchupData);
          for (var tdi = 0; tdi < dataKeys.length; tdi++) {
            if (Array.isArray(catchupData[dataKeys[tdi]]) && dataKeys[tdi] !== 'has_more') {
              truncatedData[dataKeys[tdi]] = catchupData[dataKeys[tdi]].slice(0, 100);
            } else if (dataKeys[tdi] !== 'next_state' && dataKeys[tdi] !== 'has_more') {
              truncatedData[dataKeys[tdi]] = catchupData[dataKeys[tdi]];
            }
          }
          truncatedData.has_more = {};
          var truncTypes = ['chat_messages', 'private_messages', 'group_messages', 'posts', 'comments', 'likes', 'reactions', 'bookmarks', 'exp_logs', 'broadcasts', 'users', 'user_experience', 'user_settings'];
          var truncAnyMore = false;
          for (var tti = 0; tti < truncTypes.length; tti++) {
            var tt = truncTypes[tti];
            if (Array.isArray(truncatedData[tt]) && (truncatedData[tt].length >= 100 || (catchupData.has_more && catchupData.has_more[tt]))) {
              truncatedData.has_more[tt] = true;
              truncAnyMore = true;
            } else {
              truncatedData.has_more[tt] = false;
            }
          }
          truncatedData.has_more.overall = true;
          truncatedData.next_state = {};
          if (truncatedData.chat_messages && truncatedData.chat_messages.length > 0) truncatedData.next_state.last_chat_id = truncatedData.chat_messages[truncatedData.chat_messages.length - 1].id;
          if (truncatedData.private_messages && truncatedData.private_messages.length > 0) truncatedData.next_state.last_pm_id = truncatedData.private_messages[truncatedData.private_messages.length - 1].id;
          if (truncatedData.group_messages && truncatedData.group_messages.length > 0) truncatedData.next_state.last_gm_id = truncatedData.group_messages[truncatedData.group_messages.length - 1].id;
          if (truncatedData.posts && truncatedData.posts.length > 0) truncatedData.next_state.last_post_id = truncatedData.posts[truncatedData.posts.length - 1].id;
          if (truncatedData.comments && truncatedData.comments.length > 0) truncatedData.next_state.last_comment_id = truncatedData.comments[truncatedData.comments.length - 1].id;
          if (truncatedData.reactions && truncatedData.reactions.length > 0) truncatedData.next_state.last_reaction_id = truncatedData.reactions[truncatedData.reactions.length - 1].id;
          if (truncatedData.bookmarks && truncatedData.bookmarks.length > 0) truncatedData.next_state.last_bookmark_id = truncatedData.bookmarks[truncatedData.bookmarks.length - 1].id;
          if (truncatedData.likes && truncatedData.likes.length > 0) truncatedData.next_state.last_like_id = truncatedData.likes[truncatedData.likes.length - 1].id;
          if (truncatedData.exp_logs && truncatedData.exp_logs.length > 0) truncatedData.next_state.last_exp_log_id = truncatedData.exp_logs[truncatedData.exp_logs.length - 1].id;
          if (truncatedData.broadcasts && truncatedData.broadcasts.length > 0) truncatedData.next_state.last_broadcast_id = truncatedData.broadcasts[truncatedData.broadcasts.length - 1].id;
          if (truncatedData.users && truncatedData.users.length > 0) truncatedData.next_state.last_user_sync_time = truncatedData.users[truncatedData.users.length - 1].created_at || null;
          if (truncatedData.user_experience && truncatedData.user_experience.length > 0) truncatedData.next_state.last_exp_user_id = truncatedData.user_experience[truncatedData.user_experience.length - 1].user_id;
          if (truncatedData.user_settings && truncatedData.user_settings.length > 0) truncatedData.next_state.last_settings_user_id = truncatedData.user_settings[truncatedData.user_settings.length - 1].user_id;
          response = JSON.stringify({
            type: 'relay_catchup_response',
            server_id: RELAY_SERVER_ID,
            sync_state: myState,
            data: truncatedData
          });
        }
        ws.send(response);
        console.log('[Relay] Sent catchup response to', data.server_id, '- size:', Math.round(response.length / 1024), 'KB');
      } catch (e) { console.error('[Relay] Error handling relay_catchup_request:', e.message); }
    }

    if (data.type === 'relay_catchup_response') {
      var syncData = data.data || {};
      var remoteSyncState = data.sync_state || {};
      var hasMore = (syncData.has_more && syncData.has_more.overall) || false;
      var nextState = syncData.next_state || {};
      console.log('[Relay] Received catchup response from', data.server_id, 'has_more:', hasMore);
      if (crashLogger.isMemoryPressure()) {
        console.warn('[Relay] Skipping catchup apply - memory pressure:', JSON.stringify(crashLogger.getMemoryMB()));
        return;
      }
      try {
        var syncResult = relaySync.applySyncData(syncData);
        console.log('[Relay] Applied sync data from', data.server_id, ':', JSON.stringify(syncResult));
        // 补推：与出站路径同理 —— catchup 只写库不推客户端，不补推则必须刷新页面
        pushNewlyAppliedFromSync(syncResult);

        if (hasMore && nextState) {
          var batchState = Object.assign({}, remoteSyncState);
          if (nextState.last_chat_id) batchState.last_chat_id = Math.max(batchState.last_chat_id || 0, nextState.last_chat_id);
          if (nextState.last_pm_id) batchState.last_pm_id = Math.max(batchState.last_pm_id || 0, nextState.last_pm_id);
          if (nextState.last_gm_id) batchState.last_gm_id = Math.max(batchState.last_gm_id || 0, nextState.last_gm_id);
          if (nextState.last_post_id) batchState.last_post_id = Math.max(batchState.last_post_id || 0, nextState.last_post_id);
          if (nextState.last_comment_id) batchState.last_comment_id = Math.max(batchState.last_comment_id || 0, nextState.last_comment_id);
          if (nextState.last_reaction_id) batchState.last_reaction_id = Math.max(batchState.last_reaction_id || 0, nextState.last_reaction_id);
          if (nextState.last_bookmark_id) batchState.last_bookmark_id = Math.max(batchState.last_bookmark_id || 0, nextState.last_bookmark_id);
          if (nextState.last_like_id) batchState.last_like_id = Math.max(batchState.last_like_id || 0, nextState.last_like_id);
          if (nextState.last_exp_log_id) batchState.last_exp_log_id = Math.max(batchState.last_exp_log_id || 0, nextState.last_exp_log_id);
          if (nextState.last_broadcast_id) batchState.last_broadcast_id = Math.max(batchState.last_broadcast_id || 0, nextState.last_broadcast_id);
          if (nextState.last_user_sync_time) batchState.last_user_sync_time = nextState.last_user_sync_time;
          if (nextState.last_exp_user_id) batchState.last_exp_user_id = nextState.last_exp_user_id;
          if (nextState.last_settings_user_id) batchState.last_settings_user_id = nextState.last_settings_user_id;
          if (nextState.last_group_time) batchState.last_group_time = nextState.last_group_time;
          if (nextState.last_tombstone_time) batchState.last_tombstone_time = nextState.last_tombstone_time;
          setTimeout(function() {
            try {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                  type: 'relay_catchup_request',
                  server_id: RELAY_SERVER_ID,
                  sync_state: batchState
                }));
                console.log('[Relay] Sent next batch catchup request to', data.server_id);
              }
            } catch (e) {}
          }, 500);
        } else {
          if (remoteSyncState.last_chat_id > 0 || remoteSyncState.last_pm_id > 0 || remoteSyncState.last_gm_id > 0) {
            var myState = relaySync.getSyncState();
            var needReverseCatchup = false;
            if (myState.last_chat_id > (remoteSyncState.last_chat_id || 0)) needReverseCatchup = true;
            if (myState.last_pm_id > (remoteSyncState.last_pm_id || 0)) needReverseCatchup = true;
            if (myState.last_gm_id > (remoteSyncState.last_gm_id || 0)) needReverseCatchup = true;
            if (myState.last_post_id > (remoteSyncState.last_post_id || 0)) needReverseCatchup = true;

            // ⚠️ 防乒乓（2026-11-02 事故）：reverse catchup 发出去后，对端收到同样走
            // 本段逻辑再回一发 —— 两边各自在某个计数器上「领先」（chat/pm/gm/post 是
            // 各库独立自增，天然不可比），就会无限互发，每轮全表查询 + 批量写库，
            // 5Hz 打满事件循环（8i/18i 同时卡死的真凶）。冷却 45s：一个连接周期内
            // 最多回一发，够用且彻底断链。
            if (needReverseCatchup && Date.now() - (ws.__lastReverseAt || 0) > 45000) {
              ws.__lastReverseAt = Date.now();
              var reverseCatchupData = relaySync.buildCatchupResponse(remoteSyncState);
              var reverseResponse = JSON.stringify({
                type: 'relay_catchup_response',
                server_id: RELAY_SERVER_ID,
                sync_state: myState,
                data: reverseCatchupData
              });
              if (reverseResponse.length > 5 * 1024 * 1024) {
                console.error('[Relay] Reverse catchup too large, skipping');
              } else {
                ws.send(reverseResponse);
                console.log('[Relay] Sent reverse catchup to', data.server_id);
              }
            }
          }
        }
      } catch (e) {
        console.error('[Relay] Error applying sync data:', e.message);
      }
    }
  });

  ws.on('close', function() {
    clearTimeout(authTimeout);
    clearInterval(peerHeartbeat);
    var disconnectedServerId = null;
    for (var i = 0; i < relayPeers.length; i++) {
      if (relayPeers[i].ws === ws) {
        disconnectedServerId = relayPeers[i].serverId;
        console.log('[Relay] Peer disconnected:', disconnectedServerId);
        relayPeers.splice(i, 1);
        break;
      }
    }
    if (disconnectedServerId) {
      var toRemove = [];
      for (var ruid in remoteOnlineUsers) {
        if (remoteOnlineUsers[ruid].server_id === disconnectedServerId) {
          toRemove.push(ruid);
        }
      }
      for (var ti = 0; ti < toRemove.length; ti++) {
        delete remoteOnlineUsers[toRemove[ti]];
        broadcast({ type: 'remote_user_offline', user_id: toRemove[ti] }, null, true);
      }
      // v5.24.1 让位恢复：入向链路断了，而我们之前为它让位停掉了出向拨号 ——
      // 若不主动重拨，两端会永久失联（都等对方拨）。这里直接触发一次出向重连。
      if (!relayPeerFor(disconnectedServerId)) {
        try { scheduleRelayReconnectFor(disconnectedServerId); } catch (e) {}
      }
    }
  });

  ws.on('error', function() {});
}

// v5.24.1：入向链路断开后，把出向拨号唤回来。
// 没有这个，双方都可能停在「我让位了、等对方拨」的死锁上（对端若也实现了让位逻辑）。
// 实现上不区分 serverId ↔ URL：把所有出向通道都试一次（通常只有一条），
// 通道自己会判「已有活连接就不拨」。
function scheduleRelayReconnectFor(serverId) {
  var keys = Object.keys(relayOutboundRevivers);
  if (!keys.length) return;
  console.log('[Relay] Link to', serverId, 'gone — reviving outbound dial for', keys.length, 'channel(s)');
  for (var i = 0; i < keys.length; i++) {
    try { relayOutboundRevivers[keys[i]](); } catch (e) {}
  }
}

function connectToRelayPeers() {
  if (!relayEnabled) {
    console.log('[Relay] Relay is disabled, skipping connection');
    return;
  }
  if (RELAY_SERVERS.length === 0) return;

  for (var i = 0; i < RELAY_SERVERS.length; i++) {
    (function(rawUrl) {
      var targetUrl = rawUrl;
      var fallbackUrl = null;
      try {
        var urlObj = new URL(rawUrl);
        var urlPort = parseInt(urlObj.port, 10);
        if (urlPort === PORT) {
          // 配置写的是 HTTP 端口 → 换到 relay 端口，并把原始写入的留作 fallback
          urlObj.port = RELAY_PORT;
          targetUrl = urlObj.toString();
          fallbackUrl = rawUrl;
        }
        // v5.24.1：**删掉了「relay 端口 → PORT」的 fallback**。
        // 旧逻辑会把 ws://...:10011/relay 回退到 ws://...:9001/relay —— 而 9001 是
        // Express HTTP 端口，收到 relay_auth 也没有 relay_auth_ok 可回，
        // 于是每次都卡到 Auth timeout（code 1006）再重拨。这是「连接反复断开」的直接制造者。
        // 另一处同源问题：WS_PORT(10001) 上确实有 WS 服务在听，fallback 到那里的握手会成功、
        // 认证永远失败 —— 比连不上更糟（还会占着一条 ESTABLISHED 连接）。
        // 结论：relay 端口只认 relay 端口，宁可不 fallback。
      } catch (e) {}

      var reconnectAttempts = 0;
      // v5.24.1：旧的线性「3s×n、封顶 5s」退避已废弃 —— 它让对端长时间不可达时每 5 秒
      // 重拨一次，配合 close→revive→close 循环就是「连接风暴」。改由 scheduleReconnect
      // 内的指数退避（3/6/12/24/48/60s，连通后回落 1s）负责。
      var lastConnectTime = 0;
      var relayHeartbeat = null;
      var relayLifetimeTimer = null;   // v5.24.2：隧道寿命守卫定时器
      var lastErrorTime = 0;
      var peerState = 'disconnected';
      var connectUrl = targetUrl;
      var triedFallback = false;
      var authSucceeded = false;
      var yieldedToPeer = false;   // v5.24.1：本次出向连接主动让位给入向链路（close 时不重拨）
      // v5.24.1 单例守卫（连接风暴的最后一环）：
      // close → scheduleReconnect、入向断开 → revive、connect 内部的延迟自递归，
      // 三条路径各自 setTimeout(connect)，会同时排出 5~8 个拨号，日志里
      // 「attempt 1/2/3/4/5」并存就是这个。这里用三个状态位把并发压成单例：
      //   connectingWs : 当前那条正在握手的 socket（非空时绝不再拨）
      //   pendingTimer : 已排队的重拨定时器（非空时绝不再排）
      //   everConnected: 本通道是否成功连通过（决定退避是否重置）
      var connectingWs = null;
      var pendingTimer = null;
      var everConnected = false;

      function clearPending() {
        if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
      }
      function scheduleConnect(delay) {
        if (pendingTimer || connectingWs) return;      // 已有待办或在握手中
        pendingTimer = setTimeout(function () {
          pendingTimer = null;
          connect();
        }, Math.max(0, delay || 0));
      }

      function connect() {
        var now = Date.now();
        // 单例：已有握手中的 socket 就不拨（旧代码会在这里自递归排一堆定时器）
        if (connectingWs) return;
        if (now - lastConnectTime < 1000) {
          scheduleConnect(1000 - (now - lastConnectTime));
          return;
        }
        clearPending();
        lastConnectTime = now;
        authSucceeded = false;
        peerState = 'connecting';
        console.log('[Relay] Connecting to:', connectUrl, '(attempt', reconnectAttempts + 1, ')');
        var relayWs;
        try {
          relayWs = new WebSocket(connectUrl);
        } catch (e) {
          console.error('[Relay] Failed to create WebSocket:', e.message);
          peerState = 'error';
          scheduleReconnect();
          return;
        }
        connectingWs = relayWs;    // v5.24.1：登记握手中的 socket（单例守卫）

        // v5.24.1：认证超时 15s → 40s。本机到 8i 的虚拟网链路实测 ping 平均 704ms、
        // 最差 1712ms（0% 丢包但抖动剧烈）。HTTP 握手 + relay_auth + auth_ok 三次往返
        // 在这种链路上轻松超过 15s，于是连接被我们自己掐断（code 1006），
        // 每次掐断又触发重拨 —— 与双拨打架叠加，就是「联机一直卡住」的另一半。
        var authTimeout = setTimeout(function() {
          try { relayWs.close(); } catch (e) {}
          console.warn('[Relay] Auth timeout for:', targetUrl);
        }, RELAY_AUTH_TIMEOUT_MS);

        relayWs.on('open', function() {
          reconnectAttempts = 0;
          peerState = 'authenticating';
          relayWs.send(JSON.stringify({
            type: 'relay_auth',
            secret: RELAY_SECRET,
            server_id: RELAY_SERVER_ID
          }));
        });

        relayWs.on('message', function(rawMessage) {
          if (rawMessage.length > 10 * 1024 * 1024) {
            console.error('[Relay] Client dropping oversized message:', Math.round(rawMessage.length / 1024 / 1024), 'MB');
            return;
          }
          var data;
          try { data = JSON.parse(rawMessage); } catch (e) { return; }

          if (data.type === 'relay_auth_ok') {
            clearTimeout(authTimeout);
            var remoteServerId = data.server_id || 'unknown';
            // v5.24.1 拨号仲裁：只有字典序小的一方拨号。若我不该拨（对方更小），
            // 这条出向连接立刻让位，等对方拨进来。这样两端永远不会同时拨。
            if (!iShouldDial(remoteServerId)) {
              console.log('[Relay] Outbound auth ok from:', remoteServerId, '— but peer has dial priority, yielding');
              authSucceeded = false;
              yieldedToPeer = true;
              try { relayWs.close(); } catch (e) {}
              return;
            }
            authSucceeded = true;
            peerState = 'connected';
            everConnected = true;      // v5.24.1：连通过了 → 后续重连用短退避（快速恢复）
            // 若入向那条还活着，说明对方已经拨到我们这里 —— 这条出向连接是多余的，
            // 主动关掉自己（并停止重拨），避免「我关它、它关我」的双拨风暴。
            var exOutPeer = relayPeerFor(remoteServerId);
            if (exOutPeer && exOutPeer.ws && exOutPeer.ws !== relayWs && exOutPeer.ws.readyState === WebSocket.OPEN) {
              console.log('[Relay] Outbound auth ok from:', remoteServerId, 'but an inbound link is already alive — closing this outbound duplicate');
              authSucceeded = false;              // 不算成功，避免 close 里走「连接稳定」分支
              yieldedToPeer = true;               // v5.24.1：让位，close 时不再重拨（否则又是一轮）
              try { relayWs.close(); } catch (e) {}
              return;
            }
            dropDuplicateRelayPeers(remoteServerId, relayWs);
            relayPeers.push({ ws: relayWs, serverId: remoteServerId, connectedAt: Date.now(), state: peerState });
            console.log('[Relay] Outbound peer accepted:', remoteServerId, '| peers:', relayPeers.map(function(p) { return p.serverId; }).join(','));

            // 连接就绪 → 立即补发断线期间缓冲的消息（避免接收方要靠刷新才能看到）
            try { flushRelayOutbox(); } catch (e) { console.error('[Relay-Queue] flush error:', e.message); }

            var onlineUsersList = [];
            for (var uid in onlineUsers) {
              onlineUsersList.push(onlineUsers[uid]);
            }
            relayWs.send(JSON.stringify({
              type: 'relay_sync',
              server_id: RELAY_SERVER_ID,
              online_users: onlineUsersList
            }));

            // v5.24.1：全量 catchup 带冷却 —— 认证抖动时重复对账正是 3 分钟停摆的放大器。
            if (shouldRunCatchup(remoteServerId)) {
              var mySyncState = relaySync.getSyncState();
              relayWs.send(JSON.stringify({
                type: 'relay_catchup_request',
                server_id: RELAY_SERVER_ID,
                sync_state: mySyncState
              }));
              console.log('[Relay] Sent catchup request to', remoteServerId, 'my state:', JSON.stringify(mySyncState));
            } else if (!relayLifetimeRebuild) {
              console.log('[Relay] Catchup skipped for', remoteServerId, '(cooldown', RELAY_CATCHUP_COOLDOWN_MS + 'ms', ')');
            }
            // v5.24.3：计划内重建已完成，标记复位（后续意外断线仍走全量对账）
            relayLifetimeRebuild = false;

            relayWs.isAlive = true;
            relayWs.missCount = 0;
            // v5.24.2：寿命守卫 —— 隧道有 60 秒硬上限，在 55 秒时主动重建，
            // 让重连落在我们选的时刻，而不是玩家正打怪时被 code 1006 掐断。
            if (RELAY_LIFETIME_GUARD) {
              if (relayLifetimeTimer) { try { clearTimeout(relayLifetimeTimer); } catch (e) {} }
              relayLifetimeTimer = setTimeout(function () {
                console.log('[Relay] Link reached soft lifetime (' + RELAY_LINK_LIFETIME_MS + 'ms) — rebuilding proactively');
                relayLifetimeRebuild = true;   // v5.24.3：计划内重建，跳过全量 catchup
                try { relayWs.close(); } catch (e) {}
              }, RELAY_LINK_LIFETIME_MS);
            }
            relayHeartbeat = setInterval(function() {
              if (relayWs.readyState === WebSocket.OPEN) {
                // v5.24.1：连续错过 N 次才判死（原单次即杀）。
                // 704ms 平均 / 1712ms 峰值的链路上，单次 ping 迟到是常态，
                // 原逻辑把「慢」当成「死」，每次误杀都会触发一轮重连。
                if (relayWs.isAlive === false) {
                  relayWs.missCount = (relayWs.missCount || 0) + 1;
                  if (relayWs.missCount >= RELAY_HEARTBEAT_MISS) {
                    console.warn('[Relay] Heartbeat timeout (' + relayWs.missCount + ' misses), terminating connection to', targetUrl);
                    relayWs.terminate();
                    return;
                  }
                  console.warn('[Relay] Heartbeat miss ' + relayWs.missCount + '/' + RELAY_HEARTBEAT_MISS + ' — keeping link alive');
                } else {
                  relayWs.missCount = 0;
                }
                relayWs.isAlive = false;
                try { relayWs.send(JSON.stringify({ type: 'relay_ping' })); } catch (e) {}
              }
            }, RELAY_HEARTBEAT_MS);

            return;
          }

          if (data.type === 'relay_message') {
            try {
              processRelayedMessage(data);
            } catch (e) {
              console.error('[Relay] Error processing relay message:', e.message);
            }
          }

          if (data.type === 'relay_sync') {
            try {
              var syncUsers = data.online_users || [];
              var addedCount = 0;
              for (var si = 0; si < syncUsers.length; si++) {
                if (!onlineUsers[syncUsers[si].user_id]) {
                  syncUsers[si].remote = true;
                  syncUsers[si].server_id = data.server_id;
                  remoteOnlineUsers[syncUsers[si].user_id] = syncUsers[si];
                  addedCount++;
                }
              }
              if (addedCount > 0) {
                broadcast({ type: 'remote_users_sync', remote_users: remoteOnlineUsers }, null, true);
              }
              console.log('[Relay] Synced', addedCount, '/', syncUsers.length, 'users from', data.server_id);
            } catch (e) { console.error('[Relay] Error handling relay_sync:', e.message); }
          }

          if (data.type === 'relay_catchup_request') {
            try {
              if (crashLogger.isMemoryPressure()) {
                console.warn('[Relay] Skipping catchup request (client) - memory pressure:', JSON.stringify(crashLogger.getMemoryMB()));
                relayWs.send(JSON.stringify({
                  type: 'relay_catchup_response',
                  server_id: RELAY_SERVER_ID,
                  sync_state: relaySync.getSyncState(),
                  data: { has_more: { overall: false }, next_state: {} }
                }));
                return;
              }
              var remoteState = data.sync_state || {};
              console.log('[Relay] Received catchup request from', data.server_id);
              var catchupData = relaySync.buildCatchupResponse(remoteState);
              var myState = relaySync.getSyncState();
              var response = JSON.stringify({
                type: 'relay_catchup_response',
                server_id: RELAY_SERVER_ID,
                sync_state: myState,
                data: catchupData
              });
              if (response.length > 5 * 1024 * 1024) {
                console.error('[Relay] Catchup response too large:', Math.round(response.length / 1024 / 1024), 'MB - truncating');
                var cliTruncData = {};
                var cliDataKeys = Object.keys(catchupData);
                for (var cdi = 0; cdi < cliDataKeys.length; cdi++) {
                  if (Array.isArray(catchupData[cliDataKeys[cdi]]) && cliDataKeys[cdi] !== 'has_more') {
                    cliTruncData[cliDataKeys[cdi]] = catchupData[cliDataKeys[cdi]].slice(0, 100);
                  } else if (cliDataKeys[cdi] !== 'next_state' && cliDataKeys[cdi] !== 'has_more') {
                    cliTruncData[cliDataKeys[cdi]] = catchupData[cliDataKeys[cdi]];
                  }
                }
                cliTruncData.has_more = {};
                var cliTruncTypes = ['chat_messages', 'private_messages', 'group_messages', 'posts', 'comments', 'likes', 'reactions', 'bookmarks', 'exp_logs', 'broadcasts', 'users', 'user_experience', 'user_settings'];
                for (var cti = 0; cti < cliTruncTypes.length; cti++) {
                  var ctt = cliTruncTypes[cti];
                  if (Array.isArray(cliTruncData[ctt]) && (cliTruncData[ctt].length >= 100 || (catchupData.has_more && catchupData.has_more[ctt]))) {
                    cliTruncData.has_more[ctt] = true;
                  } else {
                    cliTruncData.has_more[ctt] = false;
                  }
                }
                cliTruncData.has_more.overall = true;
                cliTruncData.next_state = {};
                if (cliTruncData.chat_messages && cliTruncData.chat_messages.length > 0) cliTruncData.next_state.last_chat_id = cliTruncData.chat_messages[cliTruncData.chat_messages.length - 1].id;
                if (cliTruncData.private_messages && cliTruncData.private_messages.length > 0) cliTruncData.next_state.last_pm_id = cliTruncData.private_messages[cliTruncData.private_messages.length - 1].id;
                if (cliTruncData.group_messages && cliTruncData.group_messages.length > 0) cliTruncData.next_state.last_gm_id = cliTruncData.group_messages[cliTruncData.group_messages.length - 1].id;
                if (cliTruncData.posts && cliTruncData.posts.length > 0) cliTruncData.next_state.last_post_id = cliTruncData.posts[cliTruncData.posts.length - 1].id;
                if (cliTruncData.comments && cliTruncData.comments.length > 0) cliTruncData.next_state.last_comment_id = cliTruncData.comments[cliTruncData.comments.length - 1].id;
                if (cliTruncData.reactions && cliTruncData.reactions.length > 0) cliTruncData.next_state.last_reaction_id = cliTruncData.reactions[cliTruncData.reactions.length - 1].id;
                if (cliTruncData.bookmarks && cliTruncData.bookmarks.length > 0) cliTruncData.next_state.last_bookmark_id = cliTruncData.bookmarks[cliTruncData.bookmarks.length - 1].id;
                if (cliTruncData.likes && cliTruncData.likes.length > 0) cliTruncData.next_state.last_like_id = cliTruncData.likes[cliTruncData.likes.length - 1].id;
                if (cliTruncData.exp_logs && cliTruncData.exp_logs.length > 0) cliTruncData.next_state.last_exp_log_id = cliTruncData.exp_logs[cliTruncData.exp_logs.length - 1].id;
                if (cliTruncData.broadcasts && cliTruncData.broadcasts.length > 0) cliTruncData.next_state.last_broadcast_id = cliTruncData.broadcasts[cliTruncData.broadcasts.length - 1].id;
                if (cliTruncData.users && cliTruncData.users.length > 0) cliTruncData.next_state.last_user_sync_time = cliTruncData.users[cliTruncData.users.length - 1].created_at || null;
                if (cliTruncData.user_experience && cliTruncData.user_experience.length > 0) cliTruncData.next_state.last_exp_user_id = cliTruncData.user_experience[cliTruncData.user_experience.length - 1].user_id;
                if (cliTruncData.user_settings && cliTruncData.user_settings.length > 0) cliTruncData.next_state.last_settings_user_id = cliTruncData.user_settings[cliTruncData.user_settings.length - 1].user_id;
                response = JSON.stringify({
                  type: 'relay_catchup_response',
                  server_id: RELAY_SERVER_ID,
                  sync_state: myState,
                  data: cliTruncData
                });
              }
              relayWs.send(response);
              console.log('[Relay] Sent catchup response to', data.server_id, '- size:', Math.round(response.length / 1024), 'KB');
            } catch (e) { console.error('[Relay] Error handling catchup request:', e.message); }
          }

          if (data.type === 'relay_catchup_response') {
            var syncData = data.data || {};
            var remoteSyncState = data.sync_state || {};
            var hasMore = (syncData.has_more && syncData.has_more.overall) || false;
            var nextState = syncData.next_state || {};
            console.log('[Relay] Received catchup response from', data.server_id, 'has_more:', hasMore);
            if (crashLogger.isMemoryPressure()) {
              console.warn('[Relay] Skipping catchup apply (client) - memory pressure:', JSON.stringify(crashLogger.getMemoryMB()));
              return;
            }
            try {
              var syncResult = relaySync.applySyncData(syncData);
              console.log('[Relay] Applied sync data from', data.server_id, ':', JSON.stringify(syncResult));
              // 补推：catchup 只把数据写进库，不推客户端 —— 不补推的话在线用户
              // 必须刷新页面才能看到这些消息（跨班聊天"不实时"的直接原因之一）。
              pushNewlyAppliedFromSync(syncResult);

              if (hasMore && nextState) {
                var batchState = Object.assign({}, remoteSyncState);
                if (nextState.last_chat_id) batchState.last_chat_id = Math.max(batchState.last_chat_id || 0, nextState.last_chat_id);
                if (nextState.last_pm_id) batchState.last_pm_id = Math.max(batchState.last_pm_id || 0, nextState.last_pm_id);
                if (nextState.last_gm_id) batchState.last_gm_id = Math.max(batchState.last_gm_id || 0, nextState.last_gm_id);
                if (nextState.last_post_id) batchState.last_post_id = Math.max(batchState.last_post_id || 0, nextState.last_post_id);
                if (nextState.last_comment_id) batchState.last_comment_id = Math.max(batchState.last_comment_id || 0, nextState.last_comment_id);
                if (nextState.last_reaction_id) batchState.last_reaction_id = Math.max(batchState.last_reaction_id || 0, nextState.last_reaction_id);
                if (nextState.last_bookmark_id) batchState.last_bookmark_id = Math.max(batchState.last_bookmark_id || 0, nextState.last_bookmark_id);
                if (nextState.last_like_id) batchState.last_like_id = Math.max(batchState.last_like_id || 0, nextState.last_like_id);
                if (nextState.last_exp_log_id) batchState.last_exp_log_id = Math.max(batchState.last_exp_log_id || 0, nextState.last_exp_log_id);
                if (nextState.last_broadcast_id) batchState.last_broadcast_id = Math.max(batchState.last_broadcast_id || 0, nextState.last_broadcast_id);
                if (nextState.last_user_sync_time) batchState.last_user_sync_time = nextState.last_user_sync_time;
                if (nextState.last_exp_user_id) batchState.last_exp_user_id = nextState.last_exp_user_id;
                if (nextState.last_settings_user_id) batchState.last_settings_user_id = nextState.last_settings_user_id;
                if (nextState.last_group_time) batchState.last_group_time = nextState.last_group_time;
                if (nextState.last_tombstone_time) batchState.last_tombstone_time = nextState.last_tombstone_time;
                setTimeout(function() {
                  try {
                    if (relayWs.readyState === WebSocket.OPEN) {
                      relayWs.send(JSON.stringify({
                        type: 'relay_catchup_request',
                        server_id: RELAY_SERVER_ID,
                        sync_state: batchState
                      }));
                      console.log('[Relay] Sent next batch catchup request to', data.server_id);
                    }
                  } catch (e) {}
                }, 500);
              } else {
                if (remoteSyncState.last_chat_id > 0 || remoteSyncState.last_pm_id > 0 || remoteSyncState.last_gm_id > 0) {
                  var myState = relaySync.getSyncState();
                  var needReverseCatchup = false;
                  if (myState.last_chat_id > (remoteSyncState.last_chat_id || 0)) needReverseCatchup = true;
                  if (myState.last_pm_id > (remoteSyncState.last_pm_id || 0)) needReverseCatchup = true;
                  if (myState.last_gm_id > (remoteSyncState.last_gm_id || 0)) needReverseCatchup = true;
                  if (myState.last_post_id > (remoteSyncState.last_post_id || 0)) needReverseCatchup = true;

                  // 同上：每连接 45s 冷却，断掉双向 catchup 乒乓（2026-11-02 事故）
                  if (needReverseCatchup && Date.now() - (relayWs.__lastReverseAt || 0) > 45000) {
                    relayWs.__lastReverseAt = Date.now();
                    var reverseCatchupData = relaySync.buildCatchupResponse(remoteSyncState);
                    var reverseResponse = JSON.stringify({
                      type: 'relay_catchup_response',
                      server_id: RELAY_SERVER_ID,
                      sync_state: myState,
                      data: reverseCatchupData
                    });
                    if (reverseResponse.length > 5 * 1024 * 1024) {
                      console.error('[Relay] Reverse catchup too large, skipping');
                    } else {
                      relayWs.send(reverseResponse);
                      console.log('[Relay] Sent reverse catchup to', data.server_id);
                    }
                  }
                }
              }
            } catch (e) {
              console.error('[Relay] Error applying sync data:', e.message);
            }
          }

          if (data.type === 'relay_pong') {
            relayWs.isAlive = true;
          }
        });

        relayWs.on('close', function(code, reason) {
          clearTimeout(authTimeout);
          clearInterval(relayHeartbeat);
          if (relayLifetimeTimer) { try { clearTimeout(relayLifetimeTimer); } catch (e) {} relayLifetimeTimer = null; }
          peerState = 'disconnected';
          if (connectingWs === relayWs) connectingWs = null;   // v5.24.1：释放单例守卫
          for (var j = 0; j < relayPeers.length; j++) {
            if (relayPeers[j].ws === relayWs) {
              relayPeers.splice(j, 1);
              break;
            }
          }
          var logClose = code !== 1005 || !lastConnectTime || (Date.now() - lastConnectTime > 60000);
          if (logClose) {
            console.warn('[Relay] Connection closed to', connectUrl, 'code:', code, 'reason:', reason || 'none');
          }
          // v5.24.1：主动让位（双拨去重）不触发重拨 —— 对方已经有一条活链路到我们，
          // 再拨回去就是新一轮互相踢。等那条真的断了，入向 close 会让对端重拨，
          // 我们这边保持「无出向连接」即可。
          if (yieldedToPeer) {
            console.log('[Relay] Outbound channel yielded to existing peer link — staying idle');
            return;
          }
          if (!authSucceeded && !triedFallback && fallbackUrl) {
            triedFallback = true;
            connectUrl = fallbackUrl;
            console.log('[Relay] Trying fallback URL:', fallbackUrl);
            scheduleConnect(1000);
          } else {
            scheduleReconnect();
          }
        });

        relayWs.on('error', function(err) {
          lastErrorTime = Date.now();
          peerState = 'error';
          console.error('[Relay] Connection error to', connectUrl, ':', err ? err.message : 'unknown');
        });
      }

      function scheduleReconnect() {
        reconnectAttempts++;
        connectUrl = targetUrl;
        triedFallback = false;
        // v5.24.1：指数退避（3s → 6s → 12s → 24s → 封顶 60s）。
        // 原来是线性 3s×n + 5s 封顶 —— 等于「永远每 5 秒重试一次」，
        // 对端真的不可达时会一直刷屏并持续占 CPU。连通过一次后立刻回到 3s（快速恢复）。
        var base = everConnected ? 1000 : 3000;
        var delay = Math.min(base * Math.pow(2, Math.min(reconnectAttempts - 1, 5)), 60000);
        var jitter = Math.floor(Math.random() * Math.min(1000, delay * 0.2));
        console.log('[Relay] Reconnecting to', targetUrl, 'in', delay + jitter, 'ms (attempt', reconnectAttempts, ')');
        scheduleConnect(delay + jitter);
      }

      // v5.24.1：登记「立即重拨」入口（入向链路断开时由 scheduleRelayReconnectFor 调用）。
      // 只在当前没有活连接、且本方有拨号优先权时才拨。
      relayOutboundRevivers[rawUrl] = function () {
        if (!iShouldDial(peerIdHint())) return;
        for (var pi = 0; pi < relayPeers.length; pi++) {
          if (relayPeers[pi].ws && relayPeers[pi].ws.readyState === WebSocket.OPEN) return;
        }
        reconnectAttempts = 0;
        yieldedToPeer = false;
        connectUrl = targetUrl;
        triedFallback = false;
        scheduleConnect(300 + Math.floor(Math.random() * 400));
      };

      connect();
    })(RELAY_SERVERS[i].trim());
  }
}

// ===== Message handlers =====

function handleConnect(ws, data) {
  var userId = data.user_id;
  var token = data.token;

  if (!userId || !token) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少 user_id 或 token' }));
    return;
  }

  var result = jwtUtil.verifyToken(token);
  if (!result.valid) {
    ws.send(JSON.stringify({ type: 'error', message: 'Token 验证失败' }));
    return;
  }

  var decoded = result.data;
  if (decoded.user_id !== data.user_id) {
    ws.send(JSON.stringify({ type: 'error', message: '用户身份验证失败' }));
    return;
  }

  // 同一用户允许多条连接并存（多设备/多标签）：不再关闭旧连接。
  // 旧实现在此 close 旧连接 + 客户端不知道被顶替而无限重连，
  // 两台同账号设备会互相踢到天荒地老 —— 聊天界面反复弹「正在连接聊天服务器」。
  clients[userId] = ws;
  addUserSocket(userId, ws);
  ws.userId = userId;
  // 让本用户出现在实时总线上（isRegistered 为真），第三方应用的 publishToUsers 才能定位到在线 WS 用户
  realtimeBus.register(userId);

  // Load user info from database
  var userRow = stmtGetUserInfo.get(userId);
  if (!userRow) {
    // 账号已删除：token 还没过期也不能上线。
    // 否则删号后旧 token 能重连、往会话里写消息，还会在群成员/在线列表里诈尸。
    delete clients[userId];
    try { removeUserSocket(userId, ws); } catch (e) {}
    try { realtimeBus.unregister(userId); } catch (e) {}
    try { ws.send(JSON.stringify({ type: 'error', message: '账号不存在或已注销', fatal: true })); } catch (e) {}
    try { ws.close(); } catch (e) {}
    return;
  }
  var userInfo = {
    user_id: userRow.user_id,
    net_name: userRow.net_name,
    real_name: userRow.real_name,
    gender: userRow.gender,
    status: 'online'
  };

  onlineUsers[userId] = userInfo;

  ensureUserInClassGroups(userId);

  // Load last 50 public chat messages
  var history = [];
  try {
    var rows = stmtGetChatHistory.all('public', 50);
    for (var i = rows.length - 1; i >= 0; i--) {
      var extraData = {};
      try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) {}
      history.push({
        id: rows[i].id,
        type: rows[i].type,
        content: rows[i].content,
        sender_id: rows[i].sender_id,
        sender_name: rows[i].sender_name,
        reply_to: extraData.reply_to || null,
        created_at: time.toISOString(rows[i].created_at)
      });
    }
  } catch (e) {
    // ignore db errors for history
  }

  // Load user's groups
  var userGroups = [];
  try {
    var allGroups = stmtGetUserGroups.all();
    for (var g = 0; g < allGroups.length; g++) {
      if (!canUserSeeGroup(userId, allGroups[g].id)) continue;
      var groupMembers = parseMembersJson(allGroups[g].members_json);
      if (groupMembers.indexOf(userId) !== -1) {
        var isClassGroup = CLASS_GROUP_IDS.indexOf(allGroups[g].id) !== -1;
        userGroups.push({
          group_id: allGroups[g].id,
          group_name: allGroups[g].name,
          creator_id: allGroups[g].creator_id,
          member_count: groupMembers.length,
          members: groupMembers,
          announcement: allGroups[g].announcement || '',
          announcement_at: allGroups[g].announcement_at ? time.toISOString(allGroups[g].announcement_at) : null,
          created_at: time.toISOString(allGroups[g].created_at),
          is_class_group: isClassGroup
        });
      }
    }
  } catch (e) {
    // ignore db errors for groups
  }

  // Send welcome
  var onlineUsersList = [];
  var onlineUserIds = Object.keys(onlineUsers);
  for (var oui = 0; oui < onlineUserIds.length; oui++) {
    onlineUsersList.push(onlineUsers[onlineUserIds[oui]]);
  }
  var remoteUsersList = [];
  var remoteUserIds = Object.keys(remoteOnlineUsers);
  for (var rui = 0; rui < remoteUserIds.length; rui++) {
    remoteUsersList.push(remoteOnlineUsers[remoteUserIds[rui]]);
  }

  ws.send(JSON.stringify({
    type: 'connected',
    user_id: userId,
    users: onlineUsersList,
    remote_users: remoteUsersList,
    history: history,
    groups: userGroups
  }));

  // Broadcast user online
  relayBus.emit('user_online', { user_id: userId, user_info: userInfo }, userId);
}

// ===== 消息类型闸门 =====
// 新应用卡片统一走 app_card（第三方应用无需宿主改协议）；旧棋类邀请类型保留，
// 只为历史消息与尚未更新的客户端继续可用。
var CHAT_MSG_TYPES = [
  'text', 'community_forward', 'music_playlist', 'ai_forward', 'ai_batch',
  'gomoku_invite', 'chess_invite', 'weiqi_invite', 'app_card'
];

// app_card：content 必须是 JSON 对象，app/title 必填，整体不超过 4KB。
// 这里只校验形状，不查安装清单——接收端按应用名解析已装清单，
// 未安装/停用的应用卡片保持可展示但不可点击。
function isAppCardContent(content) {
  if (typeof content !== 'string' || content.length === 0 || content.length > 4096) return false;
  var card;
  try { card = JSON.parse(content); } catch (e) { return false; }
  if (!card || typeof card !== 'object' || Array.isArray(card)) return false;
  if (typeof card.app !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(card.app)) return false;
  if (typeof card.title !== 'string' || !card.title.trim() || card.title.length > 80) return false;
  return true;
}

function normalizeChatMsgType(rawType, content) {
  var type = typeof rawType === 'string' ? rawType : 'text';
  if (CHAT_MSG_TYPES.indexOf(type) === -1) return 'text';
  if (type === 'app_card' && !isAppCardContent(content)) return 'text';
  return type;
}

function handleTextMessage(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  if (!checkWsRateLimit(userId, 30, 60000)) {
    ws.send(JSON.stringify({ type: 'error', message: '发送过于频繁，请稍后再试' }));
    return;
  }

  var content = data.content;
  if (!content || typeof content !== 'string' || content.trim() === '') {
    ws.send(JSON.stringify({ type: 'error', message: '消息内容不能为空' }));
    return;
  }
  if (isDuplicateClientMsg(userId, content)) {
    return;
  }
  trackClientMsg(userId, content);

  // ⚠️ 名字必须以 users 表为准：poll 通道（平板轮询）与断线重连瞬间的用户
  //    不在内存 onlineUsers 里，走内存表会把 user_id（如 251800）当名字写进消息。
  //    PK 点查是微秒级，换不来多少性能，换来的是名字永远正确。
  var senderRow = stmtGetUserInfo.get(userId);
  var senderName = (senderRow && (senderRow.net_name || senderRow.real_name)) || userId;

  var msgType = normalizeChatMsgType(data.msg_type, content);

  var extraJson = '{}';
  if (data.reply_to) {
    extraJson = JSON.stringify({ reply_to: data.reply_to });
  }

  var result = stmtInsertChatMessage.run('public', userId, senderName, content, msgType, extraJson);

  var msgExtraObj = {};
  try { msgExtraObj = JSON.parse(extraJson); } catch (e3) {}
  msgExtraObj.original_id = result.lastInsertRowid;
  db.prepare('UPDATE chat_messages SET extra_json = ? WHERE id = ?').run(JSON.stringify(msgExtraObj), result.lastInsertRowid);

  relaySync.updateWatermark('chat_messages', result.lastInsertRowid);

  var messageObj = {
    id: result.lastInsertRowid,
    type: msgType,
    content: content,
    sender_id: userId,
    sender_name: senderName,
    reply_to: data.reply_to || null,
    temp_id: data.temp_id || null,
    created_at: time.nowISO()
  };

  relayBus.emit('new_message', { message: Object.assign({}, messageObj, { temp_id: undefined }), temp_id: data.temp_id || null }, userId);

  sendToClient(userId, {
    type: 'message_sent',
    message_id: result.lastInsertRowid,
    temp_id: data.temp_id || null,
    success: true
  });

  try { exp.addExp(userId, 'send_message'); } catch (e) {}
}

function handleEmojiMessage(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var content = data.content;
  if (!content || typeof content !== 'string' || content.trim() === '') {
    ws.send(JSON.stringify({ type: 'error', message: '表情内容不能为空' }));
    return;
  }
  if (isDuplicateClientMsg(userId, content)) {
    return;
  }
  trackClientMsg(userId, content);

  // ⚠️ 名字必须以 users 表为准：poll 通道（平板轮询）与断线重连瞬间的用户
  //    不在内存 onlineUsers 里，走内存表会把 user_id（如 251800）当名字写进消息。
  //    PK 点查是微秒级，换不来多少性能，换来的是名字永远正确。
  var senderRow = stmtGetUserInfo.get(userId);
  var senderName = (senderRow && (senderRow.net_name || senderRow.real_name)) || userId;

  var result = stmtInsertChatMessage.run('public', userId, senderName, content, 'emoji', '{}');

  var emojiExtraObj = {};
  emojiExtraObj.original_id = result.lastInsertRowid;
  db.prepare('UPDATE chat_messages SET extra_json = ? WHERE id = ?').run(JSON.stringify(emojiExtraObj), result.lastInsertRowid);

  relaySync.updateWatermark('chat_messages', result.lastInsertRowid);

  var emojiMsg = {
    id: result.lastInsertRowid,
    type: 'emoji',
    content: content,
    sender_id: userId,
    sender_name: senderName,
    reply_to: null,
    temp_id: data.temp_id || null,
    created_at: time.nowISO()
  };

  relayBus.emit('new_message', { message: emojiMsg, temp_id: data.temp_id || null }, userId);

  sendToClient(userId, {
    type: 'message_sent',
    message_id: result.lastInsertRowid,
    temp_id: data.temp_id || null,
    success: true
  });
}

function handlePrivateMessage(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  if (!checkWsRateLimit(userId, 30, 60000)) {
    ws.send(JSON.stringify({ type: 'error', message: '发送过于频繁，请稍后再试' }));
    return;
  }

  var targetUserId = data.target_user_id;
  var content = data.content;

  if (!targetUserId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少目标用户ID' }));
    return;
  }
  if (!content || typeof content !== 'string' || content.trim() === '') {
    ws.send(JSON.stringify({ type: 'error', message: '消息内容不能为空' }));
    return;
  }
  if (isDuplicateClientMsg(userId, targetUserId + ':' + content)) {
    return;
  }
  trackClientMsg(userId, targetUserId + ':' + content);

  var msgType = normalizeChatMsgType(data.msg_type, content);

  var extraJson = '{}';
  if (data.reply_to) {
    extraJson = JSON.stringify({ reply_to: data.reply_to });
  }

  var result = stmtInsertPrivateMessage.run(userId, targetUserId, content, msgType, extraJson);

  var pmExtraObj = {};
  try { pmExtraObj = JSON.parse(extraJson || '{}'); } catch (e3) {}
  pmExtraObj.original_id = result.lastInsertRowid;
  db.prepare('UPDATE private_messages SET extra_json = ? WHERE id = ?').run(JSON.stringify(pmExtraObj), result.lastInsertRowid);

  relaySync.updateWatermark('private_messages', result.lastInsertRowid);

  // 同上：私聊发送者名字也以 users 表为准，不信内存在线表
  var senderRow = stmtGetUserInfo.get(userId);
  var senderName = (senderRow && (senderRow.net_name || senderRow.real_name)) || userId;

  var messageObj = {
    id: result.lastInsertRowid,
    type: msgType,
    content: content,
    sender_id: userId,
    sender_name: senderName,
    from_user_id: userId,
    to_user_id: targetUserId,
    reply_to: data.reply_to || null,
    temp_id: data.temp_id || null,
    created_at: time.nowISO()
  };

  sendToClient(targetUserId, {
    type: 'private_message',
    from_user_id: userId,
    temp_id: data.temp_id || null,
    message: messageObj
  });

  sendToClient(userId, {
    type: 'private_message_sent',
    message_id: result.lastInsertRowid,
    temp_id: data.temp_id || null,
    target_user_id: targetUserId,
    success: true
  });

  relayBus.relayOnly('private_message', {
    from_user_id: userId,
    to_user_id: targetUserId,
    message: Object.assign({}, messageObj, { temp_id: undefined })
  });

  try { exp.addExp(userId, 'send_message'); } catch (e) {}
}

function handleGetPrivateHistory(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var targetUserId = data.target_user_id;
  if (!targetUserId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少目标用户ID' }));
    return;
  }

  var rows = stmtGetPrivateHistory.all(userId, targetUserId, targetUserId, userId, 50);
  var messages = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var extraData = {};
    try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) {}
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

  ws.send(JSON.stringify({
    type: 'private_message_history',
    target_user_id: targetUserId,
    messages: messages
  }));
}

function handleCreateGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupName = data.group_name;
  var memberIds = data.member_ids;

  if (!groupName || typeof groupName !== 'string' || groupName.trim() === '') {
    ws.send(JSON.stringify({ type: 'error', message: '群组名称不能为空' }));
    return;
  }
  if (!memberIds || !Array.isArray(memberIds)) {
    ws.send(JSON.stringify({ type: 'error', message: '成员列表无效' }));
    return;
  }

  var groupId = 'group_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);

  // Include creator in members
  var allMembers = [userId];
  for (var i = 0; i < memberIds.length; i++) {
    if (allMembers.indexOf(memberIds[i]) === -1) {
      allMembers.push(memberIds[i]);
    }
  }

  if (allMembers.length < 2) {
    ws.send(JSON.stringify({ type: 'error', message: '请至少选择1名群成员' }));
    return;
  }

  var membersJson = JSON.stringify(allMembers);

  try {
    stmtInsertGroup.run(groupId, groupName, userId, membersJson);
    relaySync.updateGroupWatermark();
  } catch (e) {
    ws.send(JSON.stringify({ type: 'error', message: '创建群组失败' }));
    return;
  }

  // Notify all members
  for (var j = 0; j < allMembers.length; j++) {
    sendToClient(allMembers[j], {
      type: 'group_created',
      group_id: groupId,
      group_name: groupName,
      success: true
    });
  }

  relayBus.relayOnly('group_created', {
    group_id: groupId, group_name: groupName, creator_id: userId, member_ids: allMembers
  });
}

function handleGroupMessage(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  if (!checkWsRateLimit(userId, 30, 60000)) {
    ws.send(JSON.stringify({ type: 'error', message: '发送过于频繁，请稍后再试' }));
    return;
  }

  var groupId = data.group_id;
  var content = data.content;

  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }
  if (!content || typeof content !== 'string' || content.trim() === '') {
    ws.send(JSON.stringify({ type: 'error', message: '消息内容不能为空' }));
    return;
  }
  if (isDuplicateClientMsg(userId, groupId + ':' + content)) {
    return;
  }
  trackClientMsg(userId, groupId + ':' + content);

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  // 成员身份即发送授权（机器人等特殊账号可能不满足班级可见性规则，但身为成员可发言）
  var members = parseMembersJson(group.members_json);
  if (members.indexOf(userId) === -1) {
    ws.send(JSON.stringify({ type: 'error', message: '你不是该群组成员' }));
    return;
  }
  // 全员禁言：群主和管理员仍可发言（用于发通知）
  if (group.mute_all && !isGroupManager(groupId, userId)) {
    ws.send(JSON.stringify({ type: 'error', message: '群聊已开启全员禁言' }));
    return;
  }

  // ⚠️ 名字必须以 users 表为准：poll 通道（平板轮询）与断线重连瞬间的用户
  //    不在内存 onlineUsers 里，走内存表会把 user_id（如 251800）当名字写进消息。
  //    PK 点查是微秒级，换不来多少性能，换来的是名字永远正确。
  //    群昵称优先：用户在本群设过昵称就显示昵称（与 QQ/微信群昵称一致）。
  var senderRow = stmtGetUserInfo.get(userId);
  var senderName = (senderRow && (senderRow.net_name || senderRow.real_name)) || userId;
  var nickRow = stmtGetGroupNickname.get(userId, 'group_nick_' + groupId);
  if (nickRow && nickRow.value && nickRow.value.trim()) senderName = nickRow.value.trim();

  var msgType = normalizeChatMsgType(data.msg_type, content);

  // @提及：只保留群内成员，最多 50 人；@全体用 mention_all 标记
  var extra = {};
  if (data.reply_to) extra.reply_to = data.reply_to;
  var mentions = [];
  if (Array.isArray(data.mentions)) {
    for (var mi = 0; mi < data.mentions.length && mentions.length < 50; mi++) {
      var mid = String(data.mentions[mi] || '');
      if (members.indexOf(mid) !== -1 && mentions.indexOf(mid) === -1) mentions.push(mid);
    }
  }
  if (mentions.length) extra.mentions = mentions;
  // @全体成员：群内所有成员均可使用，写入标记并推送 group_mention 提醒。
  if (data.mention_all === true) extra.mention_all = true;
  var extraJson = Object.keys(extra).length ? JSON.stringify(extra) : '{}';

  var result = stmtInsertGroupMessage.run(groupId, userId, senderName, content, msgType, extraJson);

  var gmExtraObj = {};
  try { gmExtraObj = JSON.parse(extraJson || '{}'); } catch (e3) {}
  gmExtraObj.original_id = result.lastInsertRowid;
  db.prepare('UPDATE group_messages SET extra_json = ? WHERE id = ?').run(JSON.stringify(gmExtraObj), result.lastInsertRowid);

  relaySync.updateWatermark('group_messages', result.lastInsertRowid);

  var messageObj = {
    id: result.lastInsertRowid,
    type: msgType,
    content: content,
    sender_id: userId,
    sender_name: senderName,
    reply_to: data.reply_to || null,
    mentions: extra.mentions || [],
    mention_all: !!extra.mention_all,
    temp_id: data.temp_id || null,
    recalled: 0,
    created_at: time.nowISO()
  };

  for (var i = 0; i < members.length; i++) {
    if (members[i] === userId) continue;
    sendToClient(members[i], {
      type: 'group_message',
      group_id: groupId,
      temp_id: data.temp_id || null,
      message: messageObj
    });
    // 被 @ 的成员收到明确提醒（普通消息只有会话红点，容易被忽略）
    if (extra.mention_all || mentions.indexOf(members[i]) !== -1) {
      sendToClient(members[i], {
        type: 'group_mention',
        group_id: groupId,
        sender_id: userId,
        sender_name: senderName,
        message_id: result.lastInsertRowid,
        content_preview: content.substring(0, 80)
      });
    }
  }
  sendToClient(userId, {
    type: 'group_message_sent',
    group_id: groupId,
    message_id: result.lastInsertRowid,
    temp_id: data.temp_id || null,
    success: true
  });

  relayBus.relayOnly('group_message', {
    group_id: groupId, member_ids: members, message: Object.assign({}, messageObj, { temp_id: undefined })
  });

  try { exp.addExp(userId, 'send_message'); } catch (e) {}
}

function handleJoinGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  var members = parseMembersJson(group.members_json);
  if (members.indexOf(userId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '你已经是该群组成员' }));
    return;
  }

  members.push(userId);
  stmtUpdateGroupMembers.run(JSON.stringify(members), groupId);
  relaySync.updateGroupWatermark();

  for (var i = 0; i < members.length; i++) {
    sendToClient(members[i], {
      type: 'group_member_joined',
      group_id: groupId,
      user_id: userId
    });
  }

  relayBus.relayOnly('group_member_joined', {
    group_id: groupId, user_id: userId
  });
}

function handleLeaveGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '班级群不可退出' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  // Creator cannot leave
  if (group.creator_id === userId) {
    ws.send(JSON.stringify({ type: 'error', message: '群主请先转让群聊或解散群聊' }));
    return;
  }

  var members = parseMembersJson(group.members_json);
  var idx = members.indexOf(userId);
  if (idx === -1) {
    ws.send(JSON.stringify({ type: 'error', message: '你不是该群组成员' }));
    return;
  }

  members.splice(idx, 1);
  stmtUpdateGroupMembers.run(JSON.stringify(members), groupId);
  relaySync.updateGroupWatermark();

  var allNotify = members.slice();
  allNotify.push(userId);
  for (var i = 0; i < allNotify.length; i++) {
    sendToClient(allNotify[i], {
      type: 'group_member_left',
      group_id: groupId,
      user_id: userId
    });
  }

  relayBus.relayOnly('group_member_left', {
    group_id: groupId, user_id: userId
  });
}

function handleGetGroups(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var allGroups = stmtGetUserGroups.all();
  var userGroups = [];
  for (var i = 0; i < allGroups.length; i++) {
    if (!canUserSeeGroup(userId, allGroups[i].id)) continue;
    var members = parseMembersJson(allGroups[i].members_json);
    if (members.indexOf(userId) !== -1) {
      userGroups.push({
        group_id: allGroups[i].id,
        group_name: allGroups[i].name,
        creator_id: allGroups[i].creator_id,
        member_count: members.length,
        announcement: allGroups[i].announcement || '',
        announcement_at: allGroups[i].announcement_at ? time.toISOString(allGroups[i].announcement_at) : null,
        created_at: time.toISOString(allGroups[i].created_at)
      });
    }
  }

  ws.send(JSON.stringify({
    type: 'groups_list',
    groups: userGroups
  }));
}

function handleGetGroupMembers(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  var members = parseMembersJson(group.members_json);

  ws.send(JSON.stringify({
    type: 'group_members_list',
    group_id: groupId,
    members: members
  }));
}

function handleLoadMore(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var offset = data.offset || 0;
  var limit = data.limit || 20;

  if (offset < 0) offset = 0;
  if (limit < 1) limit = 1;
  if (limit > 100) limit = 100;

  var rows = stmtGetChatHistoryOffset.all('public', limit, offset);
  var totalRow = stmtCountChatMessages.get('public');
  var total = totalRow.total;

  var messages = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var extraData = {};
    try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) {}
    messages.push({
      id: rows[i].id,
      type: rows[i].type,
      content: rows[i].content,
      sender_id: rows[i].sender_id,
      sender_name: rows[i].sender_name,
      reply_to: extraData.reply_to || null,
      created_at: time.toISOString(rows[i].created_at)
    });
  }

  var hasMore = (offset + limit) < total;

  ws.send(JSON.stringify({
    type: 'history_messages',
    messages: messages,
    has_more: hasMore
  }));
}

function handleMarkRead(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var targetUserId = data.target_user_id || data.chat_id;
  if (!targetUserId) {
    return;
  }

  var result = stmtMarkPrivateRead.run(targetUserId, userId);

  if (result.changes > 0) {
    sendToClient(targetUserId, {
      type: 'message_read',
      reader_id: userId,
      message_ids: data.message_ids || []
    });
  }

  relayBus.relayOnly('private_message_read', {
    reader_id: userId,
    target_user_id: targetUserId,
    message_ids: data.message_ids || []
  });
}

function handleStatusUpdate(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var status = data.status;
  if (!status || typeof status !== 'string') {
    ws.send(JSON.stringify({ type: 'error', message: '状态无效' }));
    return;
  }

  if (onlineUsers[userId]) {
    onlineUsers[userId].status = status;
  }

  relayBus.emit('user_status_change', { user_id: userId, status: status });
}

function handleTyping(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var isTyping = data.is_typing;
  var userInfo = onlineUsers[userId] || {};
  var userName = userInfo.net_name || userInfo.real_name || userId;

  if (data.group_id) {
    var group = stmtGetGroup.get(data.group_id);
    if (group) {
      var members = parseMembersJson(group.members_json);
      for (var i = 0; i < members.length; i++) {
        if (members[i] !== userId) {
          sendToClient(members[i], {
            type: 'user_typing',
            from_user_id: userId,
            from_user_name: userName,
            group_id: data.group_id,
            is_typing: !!isTyping
          });
        }
      }
      relayBus.relayOnly('user_typing', {
        from_user_id: userId, from_user_name: userName, group_id: data.group_id, is_typing: !!isTyping
      });
    }
  } else if (data.target_user_id) {
    sendToClient(data.target_user_id, {
      type: 'user_typing',
      from_user_id: userId,
      from_user_name: userName,
      is_typing: !!isTyping
    });
    relayBus.relayOnly('user_typing', {
      from_user_id: userId, from_user_name: userName, target_user_id: data.target_user_id, is_typing: !!isTyping
    });
  }
}

function handleDissolveGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '班级群不可解散' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  if (group.creator_id !== userId) {
    ws.send(JSON.stringify({ type: 'error', message: '只有群主才能解散群组' }));
    return;
  }

  var members = parseMembersJson(group.members_json);

  stmtDeleteGroupMessages.run(groupId);
  stmtDeleteGroup.run(groupId);
  relaySync.updateGroupWatermark();

  for (var i = 0; i < members.length; i++) {
    sendToClient(members[i], {
      type: 'group_dissolved',
      group_id: groupId
    });
  }

  relayBus.relayOnly('group_dissolved', {
    group_id: groupId, member_ids: members
  });
}

function handleTransferGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  var newOwnerId = data.new_owner_id ? String(data.new_owner_id) : null;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '班级群不可转让' }));
    return;
  }

  if (!newOwnerId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少新群主ID' }));
    return;
  }

  try {
    var group = stmtGetGroup.get(groupId);
    if (!group) {
      ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
      return;
    }

    if (String(group.creator_id) !== String(userId)) {
      ws.send(JSON.stringify({ type: 'error', message: '只有群主才能转让群组' }));
      return;
    }

    var members = parseMembersJson(group.members_json);
    // 确保成员ID统一为字符串进行比较
    var membersStr = members.map(function(m) { return String(m); });
    if (membersStr.indexOf(newOwnerId) === -1) {
      ws.send(JSON.stringify({ type: 'error', message: '新群主不是该群组成员' }));
      return;
    }

    stmtUpdateGroupCreator.run(newOwnerId, groupId);
    relaySync.updateGroupWatermark();

    for (var j = 0; j < members.length; j++) {
      sendToClient(members[j], {
        type: 'group_transferred',
        group_id: groupId,
        old_owner_id: userId,
        new_owner_id: newOwnerId
      });
    }

    relayBus.relayOnly('group_transferred', {
      group_id: groupId, old_owner_id: userId, new_owner_id: newOwnerId
    });

  } catch (e) {
    console.error('[WS] Transfer group error:', e.message);
    ws.send(JSON.stringify({ type: 'error', message: '转让群组失败' }));
  }
}

function handleInviteToGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  var inviteUserid = data.invite_user_id;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }
  if (!inviteUserid) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少被邀请用户ID' }));
    return;
  }

  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '班级群不可邀请成员' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  var members = parseMembersJson(group.members_json);
  if (members.indexOf(userId) === -1) {
    ws.send(JSON.stringify({ type: 'error', message: '你不是该群组成员' }));
    return;
  }

  if (members.indexOf(inviteUserid) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '该用户已是群组成员' }));
    return;
  }

  // 入群审批：邀请先变成待处理申请，群主/管理员同意后才真正入群
  if ((group.join_policy || 'auto') === 'approval') {
    var dup = db.prepare(
      "SELECT id FROM group_join_requests WHERE group_id = ? AND user_id = ? AND status = 'pending'"
    ).get(groupId, inviteUserid);
    if (!dup) {
      db.prepare('INSERT INTO group_join_requests (group_id, user_id, invited_by) VALUES (?, ?, ?)')
        .run(groupId, inviteUserid, userId);
    }
    ws.send(JSON.stringify({
      type: 'group_invite_sent', group_id: groupId, user_id: inviteUserid,
      message: '邀请已发送，等待群主或管理员审批'
    }));
    sendToClient(inviteUserid, {
      type: 'group_invited', group_id: groupId, group_name: group.name, invited_by: userId
    });
    relayBus.relayOnly('group_invited', {
      group_id: groupId, user_id: inviteUserid, group_name: group.name, invited_by: userId
    });
    broadcastJoinRequests(groupId);
    return;
  }

  addMemberToGroup(groupId, inviteUserid, userId);
}

// ===== 多条群公告：读写辅助（旧的单条 set_announcement 仍保留兼容）=====
function groupAnnouncementRows(groupId) {
  var rows = db.prepare(
    'SELECT id, group_id, content, created_by, created_by_name, created_at, updated_at ' +
    'FROM group_announcements WHERE group_id = ? ORDER BY id DESC LIMIT 50'
  ).all(groupId);
  return rows.map(function(a) {
    var u = a.created_by ? db.prepare('SELECT real_name, net_name FROM users WHERE user_id = ?').get(a.created_by) : null;
    return {
      id: a.id,
      group_id: a.group_id,
      content: a.content,
      created_by: a.created_by,
      author_name: a.created_by_name || (u && (u.real_name || u.net_name)) || a.created_by,
      created_at: time.toISOString(a.created_at),
      updated_at: a.updated_at ? time.toISOString(a.updated_at) : null
    };
  });
}

// groups.announcement 始终等于最新一条，旧客户端和中继的群组同步不会退化
function syncLegacyAnnouncement(groupId) {
  var latest = db.prepare(
    'SELECT content, created_at FROM group_announcements WHERE group_id = ? ORDER BY id DESC LIMIT 1'
  ).get(groupId);
  db.prepare('UPDATE groups SET announcement = ?, announcement_at = ? WHERE id = ?')
    .run(latest ? latest.content : '', latest ? latest.created_at : null, groupId);
}

function broadcastGroupAnnouncements(groupId, action, extra) {
  var announcements = groupAnnouncementRows(groupId);
  var localPayload = {
    type: 'group_announcements_changed',
    group_id: groupId,
    action: action,
    announcements: announcements
  };
  var relayPayload = { group_id: groupId, action: action, announcements: announcements };
  var key;
  for (key in (extra || {})) {
    if (!Object.prototype.hasOwnProperty.call(extra, key)) continue;
    localPayload[key] = extra[key];
    relayPayload[key] = extra[key];
  }
  var group = stmtGetGroup.get(groupId);
  if (group) {
    var members = parseMembersJson(group.members_json);
    for (var i = 0; i < members.length; i++) {
      sendToClient(members[i], localPayload);
    }
  }
  relayBus.relayOnly('group_announcements_changed', relayPayload);
}

function requireGroupOwnerForAnnouncement(ws, groupId) {
  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return null;
  }
  if (!isGroupManager(groupId, ws.userId)) {
    ws.send(JSON.stringify({ type: 'error', message: '只有群主或管理员才能管理群公告' }));
    return null;
  }
  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '班级群公告请联系班管发布' }));
    return null;
  }
  return group;
}

function validateAnnouncementContent(ws, content) {
  if (typeof content !== 'string' || !content.trim()) {
    ws.send(JSON.stringify({ type: 'error', message: '公告内容不能为空' }));
    return null;
  }
  var text = content.trim();
  if (text.length > 1000) {
    ws.send(JSON.stringify({ type: 'error', message: '公告内容不能超过1000字符' }));
    return null;
  }
  return text;
}

function handleCreateGroupAnnouncement(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }
  var groupId = data.group_id;
  if (!groupId || !requireGroupOwnerForAnnouncement(ws, groupId)) return;
  var text = validateAnnouncementContent(ws, data.content);
  if (!text) return;
  var countRow = db.prepare('SELECT COUNT(*) AS n FROM group_announcements WHERE group_id = ?').get(groupId);
  if (countRow && countRow.n >= 20) {
    ws.send(JSON.stringify({ type: 'error', message: '群公告最多保留20条，请先删除旧公告' }));
    return;
  }
  var u = onlineUsers[userId] || {};
  var info = db.prepare(
    'INSERT INTO group_announcements (group_id, content, created_by, created_by_name) VALUES (?, ?, ?, ?)'
  ).run(groupId, text, userId, u.real_name || u.net_name || userId);
  syncLegacyAnnouncement(groupId);
  relaySync.updateGroupWatermark();
  broadcastGroupAnnouncements(groupId, 'created', {
    announcement_id: Number(info.lastInsertRowid), announced_by: userId
  });
}

function handleUpdateGroupAnnouncement(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }
  var groupId = data.group_id;
  if (!groupId || !requireGroupOwnerForAnnouncement(ws, groupId)) return;
  var announcementId = Number(data.announcement_id);
  if (!announcementId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少公告ID' }));
    return;
  }
  var existing = db.prepare('SELECT id FROM group_announcements WHERE id = ? AND group_id = ?').get(announcementId, groupId);
  if (!existing) {
    ws.send(JSON.stringify({ type: 'error', message: '公告不存在' }));
    return;
  }
  var text = validateAnnouncementContent(ws, data.content);
  if (!text) return;
  var u = onlineUsers[userId] || {};
  db.prepare("UPDATE group_announcements SET content = ?, created_by_name = ?, updated_at = datetime('now') WHERE id = ?")
    .run(text, u.real_name || u.net_name || userId, announcementId);
  syncLegacyAnnouncement(groupId);
  relaySync.updateGroupWatermark();
  broadcastGroupAnnouncements(groupId, 'updated', { announcement_id: announcementId, announced_by: userId });
}

function handleDeleteGroupAnnouncement(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }
  var groupId = data.group_id;
  if (!groupId || !requireGroupOwnerForAnnouncement(ws, groupId)) return;
  var announcementId = Number(data.announcement_id);
  if (!announcementId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少公告ID' }));
    return;
  }
  var info = db.prepare('DELETE FROM group_announcements WHERE id = ? AND group_id = ?').run(announcementId, groupId);
  if (!info.changes) {
    ws.send(JSON.stringify({ type: 'error', message: '公告不存在' }));
    return;
  }
  syncLegacyAnnouncement(groupId);
  relaySync.updateGroupWatermark();
  broadcastGroupAnnouncements(groupId, 'deleted', { announcement_id: announcementId, announced_by: userId });
}

// ===== 群聊完整能力：管理员 / 入群审批 / 禁言 / 简介 =====
function isGroupManager(groupId, userId) {
  var group = stmtGetGroup.get(groupId);
  if (!group || !userId) return false;
  if (group.creator_id === userId) return true;
  return !!db.prepare('SELECT 1 FROM group_admins WHERE group_id = ? AND user_id = ?').get(groupId, userId);
}

function requireGroupManager(ws, groupId) {
  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return null;
  }
  if (!isGroupManager(groupId, ws.userId)) {
    ws.send(JSON.stringify({ type: 'error', message: '只有群主或管理员才能操作' }));
    return null;
  }
  return group;
}

function groupUserName(userId) {
  var u = stmtGetUserInfo.get(userId);
  // 真实姓名只参与搜索匹配，界面展示仍用昵称
  return (u && (u.net_name || u.real_name)) || userId;
}

function groupProfileOf(groupId) {
  var group = stmtGetGroup.get(groupId);
  if (!group) return null;
  var admins = db.prepare('SELECT user_id FROM group_admins WHERE group_id = ?').all(groupId).map(function(r) {
    return { user_id: r.user_id, user_name: groupUserName(r.user_id) };
  });
  return {
    group_id: groupId,
    join_policy: group.join_policy || 'auto',
    mute_all: !!group.mute_all,
    description: group.description || '',
    admins: admins
  };
}

function broadcastGroupProfile(groupId) {
  var profile = groupProfileOf(groupId);
  if (!profile) return;
  var group = stmtGetGroup.get(groupId);
  var members = parseMembersJson(group.members_json);
  for (var i = 0; i < members.length; i++) {
    sendToClient(members[i], { type: 'group_profile_changed', group_id: groupId, profile: profile });
  }
  relayBus.relayOnly('group_profile_changed', { group_id: groupId, profile: profile });
}

function pendingJoinRequests(groupId) {
  return db.prepare(
    "SELECT id, group_id, user_id, invited_by, status, created_at FROM group_join_requests " +
    "WHERE group_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 50"
  ).all(groupId).map(function(r) {
    return {
      id: r.id,
      group_id: r.group_id,
      user_id: r.user_id,
      user_name: groupUserName(r.user_id),
      invited_by: r.invited_by || '',
      created_at: time.toISOString(r.created_at)
    };
  });
}

function broadcastJoinRequests(groupId) {
  var group = stmtGetGroup.get(groupId);
  if (!group) return;
  var list = pendingJoinRequests(groupId);
  var members = parseMembersJson(group.members_json);
  for (var i = 0; i < members.length; i++) {
    if (isGroupManager(groupId, members[i])) {
      sendToClient(members[i], { type: 'group_join_requests_changed', group_id: groupId, requests: list });
    }
  }
  relayBus.relayOnly('group_join_requests_changed', { group_id: groupId, requests: list });
}

function addMemberToGroup(groupId, userId, invitedBy) {
  var group = stmtGetGroup.get(groupId);
  if (!group) return false;
  var members = parseMembersJson(group.members_json);
  if (members.indexOf(userId) !== -1) return false;
  members.push(userId);
  stmtUpdateGroupMembers.run(JSON.stringify(members), groupId);
  relaySync.updateGroupWatermark();
  var name = groupUserName(userId);
  for (var i = 0; i < members.length; i++) {
    sendToClient(members[i], {
      type: 'group_member_joined', group_id: groupId, user_id: userId,
      user_name: name, invited_by: invitedBy || '', group_name: group.name
    });
  }
  relayBus.relayOnly('group_member_joined', {
    group_id: groupId, user_id: userId, invited_by: invitedBy || '', group_name: group.name
  });
  return true;
}

function handleSetGroupAdmin(ws, data) {
  var userId = ws.userId;
  if (!userId) { ws.send(JSON.stringify({ type: 'error', message: '未连接' })); return; }
  var groupId = data.group_id;
  var target = data.user_id;
  var group = stmtGetGroup.get(groupId);
  if (!group) { ws.send(JSON.stringify({ type: 'error', message: '群组不存在' })); return; }
  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) { ws.send(JSON.stringify({ type: 'error', message: '班级群不可设置管理员' })); return; }
  if (group.creator_id !== userId) { ws.send(JSON.stringify({ type: 'error', message: '只有群主能设置管理员' })); return; }
  if (!target || target === userId) { ws.send(JSON.stringify({ type: 'error', message: '不能把自己设为管理员' })); return; }
  if (parseMembersJson(group.members_json).indexOf(target) === -1) {
    ws.send(JSON.stringify({ type: 'error', message: '该用户不是群成员' }));
    return;
  }
  if (data.enabled) {
    db.prepare('INSERT OR IGNORE INTO group_admins (group_id, user_id) VALUES (?, ?)').run(groupId, target);
  } else {
    db.prepare('DELETE FROM group_admins WHERE group_id = ? AND user_id = ?').run(groupId, target);
  }
  relaySync.updateGroupWatermark();
  broadcastGroupProfile(groupId);
}

function handleSetJoinPolicy(ws, data) {
  var groupId = data.group_id;
  var group = stmtGetGroup.get(groupId);
  if (!group) { ws.send(JSON.stringify({ type: 'error', message: '群组不存在' })); return; }
  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) { ws.send(JSON.stringify({ type: 'error', message: '班级群不可修改入群方式' })); return; }
  if (group.creator_id !== ws.userId) { ws.send(JSON.stringify({ type: 'error', message: '只有群主能修改入群方式' })); return; }
  var policy = data.policy === 'approval' ? 'approval' : 'auto';
  db.prepare('UPDATE groups SET join_policy = ? WHERE id = ?').run(policy, groupId);
  relaySync.updateGroupWatermark();
  broadcastGroupProfile(groupId);
}

function handleSetMuteAll(ws, data) {
  var groupId = data.group_id;
  var group = stmtGetGroup.get(groupId);
  if (!group) { ws.send(JSON.stringify({ type: 'error', message: '群组不存在' })); return; }
  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) { ws.send(JSON.stringify({ type: 'error', message: '班级群不可设置禁言' })); return; }
  if (group.creator_id !== ws.userId) { ws.send(JSON.stringify({ type: 'error', message: '只有群主能设置全员禁言' })); return; }
  db.prepare('UPDATE groups SET mute_all = ? WHERE id = ?').run(data.enabled ? 1 : 0, groupId);
  relaySync.updateGroupWatermark();
  broadcastGroupProfile(groupId);
}

function handleUpdateGroupDescription(ws, data) {
  var groupId = data.group_id;
  if (!requireGroupManager(ws, groupId)) return;
  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) { ws.send(JSON.stringify({ type: 'error', message: '班级群不可修改简介' })); return; }
  var desc = typeof data.description === 'string' ? data.description.trim() : '';
  if (desc.length > 200) { ws.send(JSON.stringify({ type: 'error', message: '群简介最多200字' })); return; }
  db.prepare('UPDATE groups SET description = ? WHERE id = ?').run(desc, groupId);
  relaySync.updateGroupWatermark();
  broadcastGroupProfile(groupId);
}

function handleRequestJoinGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) { ws.send(JSON.stringify({ type: 'error', message: '未连接' })); return; }
  var groupId = data.group_id;
  var group = stmtGetGroup.get(groupId);
  if (!group) { ws.send(JSON.stringify({ type: 'error', message: '群组不存在' })); return; }
  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) { ws.send(JSON.stringify({ type: 'error', message: '班级群请联系班管加入' })); return; }
  if (parseMembersJson(group.members_json).indexOf(userId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '你已在该群中' }));
    return;
  }
  if ((group.join_policy || 'auto') === 'auto') {
    addMemberToGroup(groupId, userId, '');
    ws.send(JSON.stringify({ type: 'group_join_request_handled', group_id: groupId, approved: true, group_name: group.name }));
    return;
  }
  var existing = db.prepare(
    "SELECT id FROM group_join_requests WHERE group_id = ? AND user_id = ? AND status = 'pending'"
  ).get(groupId, userId);
  if (existing) {
    ws.send(JSON.stringify({ type: 'group_join_request_handled', group_id: groupId, approved: false, pending: true, group_name: group.name }));
    return;
  }
  db.prepare('INSERT INTO group_join_requests (group_id, user_id, invited_by) VALUES (?, ?, ?)').run(groupId, userId, '');
  ws.send(JSON.stringify({ type: 'group_join_request_sent', group_id: groupId, group_name: group.name }));
  broadcastJoinRequests(groupId);
}

function handleHandleJoinRequest(ws, data) {
  var groupId = data.group_id;
  if (!requireGroupManager(ws, groupId)) return;
  var requestId = Number(data.request_id);
  var request = db.prepare("SELECT * FROM group_join_requests WHERE id = ? AND group_id = ? AND status = 'pending'").get(requestId, groupId);
  if (!request) { ws.send(JSON.stringify({ type: 'error', message: '入群申请不存在或已处理' })); return; }
  var approved = !!data.approve;
  if (approved) addMemberToGroup(groupId, request.user_id, ws.userId);
  db.prepare("UPDATE group_join_requests SET status = ?, handled_by = ?, handled_at = datetime('now') WHERE id = ?")
    .run(approved ? 'approved' : 'rejected', ws.userId, requestId);
  broadcastJoinRequests(groupId);
  var group = stmtGetGroup.get(groupId);
  sendToClient(request.user_id, {
    type: 'group_join_request_handled', group_id: groupId, approved: approved,
    group_name: group ? group.name : ''
  });
}

function handleSetAnnouncement(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  var announcement = data.announcement;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  if (!isGroupManager(groupId, userId)) {
    ws.send(JSON.stringify({ type: 'error', message: '只有群主或管理员才能设置公告' }));
    return;
  }

  if (!announcement || typeof announcement !== 'string' || announcement.trim() === '') {
    ws.send(JSON.stringify({ type: 'error', message: '公告内容不能为空' }));
    return;
  }
  if (announcement.length > 500) {
    ws.send(JSON.stringify({ type: 'error', message: '公告内容不能超过500字符' }));
    return;
  }

  stmtUpdateGroupAnnouncement.run(announcement, groupId);
  // 旧协议客户端仍在用 set_announcement：内容同步进多条公告表，
  // 这样新客户端不会漏看，且后续多条公告的「最新一条」与旧字段一致。
  var legacyLatest = db.prepare('SELECT content FROM group_announcements WHERE group_id = ? ORDER BY id DESC LIMIT 1').get(groupId);
  if (!legacyLatest || legacyLatest.content !== announcement) {
    var legacyUser = onlineUsers[userId] || {};
    db.prepare(
      'INSERT INTO group_announcements (group_id, content, created_by, created_by_name) VALUES (?, ?, ?, ?)'
    ).run(groupId, announcement, userId, legacyUser.real_name || legacyUser.net_name || userId);
  }
  relaySync.updateGroupWatermark();
  broadcastGroupAnnouncements(groupId, 'created', { announced_by: userId });

  var updatedGroup = stmtGetGroup.get(groupId);
  var announcementAt = updatedGroup ? time.toISOString(updatedGroup.announcement_at) : time.nowISO();

  var members = parseMembersJson(group.members_json);
  for (var i = 0; i < members.length; i++) {
    sendToClient(members[i], {
      type: 'group_announcement',
      group_id: groupId,
      announcement: announcement,
      announced_by: userId,
      announcement_at: announcementAt
    });
  }

  relayBus.relayOnly('group_announcement', {
    group_id: groupId, announcement: announcement, announced_by: userId, announcement_at: announcementAt
  });
}

function handleKickMember(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  var targetUserId = data.target_user_id;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '班级群不可踢人' }));
    return;
  }

  if (!targetUserId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少目标用户ID' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  if (!isGroupManager(groupId, userId)) {
    ws.send(JSON.stringify({ type: 'error', message: '只有群主或管理员才能移出成员' }));
    return;
  }

  if (targetUserId === userId) {
    ws.send(JSON.stringify({ type: 'error', message: '不能移出自己' }));
    return;
  }

  var members = parseMembersJson(group.members_json);
  var idx = members.indexOf(targetUserId);
  if (idx === -1) {
    ws.send(JSON.stringify({ type: 'error', message: '该用户不是群组成员' }));
    return;
  }

  members.splice(idx, 1);
  stmtUpdateGroupMembers.run(JSON.stringify(members), groupId);
  relaySync.updateGroupWatermark();

  for (var i = 0; i < members.length; i++) {
    sendToClient(members[i], {
      type: 'group_member_kicked',
      group_id: groupId,
      user_id: targetUserId,
      kicked_by: userId
    });
  }

  sendToClient(targetUserId, {
    type: 'group_member_left',
    group_id: groupId,
    user_id: targetUserId
  });

  relayBus.relayOnly('group_member_kicked', {
    group_id: groupId, user_id: targetUserId, kicked_by: userId
  });
}

function handleRenameGroup(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  var newName = data.new_name;
  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }
  if (!newName || typeof newName !== 'string' || newName.trim() === '') {
    ws.send(JSON.stringify({ type: 'error', message: '群组名称不能为空' }));
    return;
  }
  if (newName.length > 30) {
    ws.send(JSON.stringify({ type: 'error', message: '群组名称不能超过30个字符' }));
    return;
  }

  if (CLASS_GROUP_IDS.indexOf(groupId) !== -1) {
    ws.send(JSON.stringify({ type: 'error', message: '班级群不可改名' }));
    return;
  }

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  if (!isGroupManager(groupId, userId)) {
    ws.send(JSON.stringify({ type: 'error', message: '只有群主或管理员才能修改群名' }));
    return;
  }

  stmtUpdateGroupName.run(newName.trim(), groupId);
  relaySync.updateGroupWatermark();

  var members = parseMembersJson(group.members_json);
  for (var i = 0; i < members.length; i++) {
    sendToClient(members[i], {
      type: 'group_renamed',
      group_id: groupId,
      new_name: newName.trim()
    });
  }

  relayBus.relayOnly('group_renamed', {
    group_id: groupId, new_name: newName.trim()
  });
}

function handleRecallMessage(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var messageType = data.message_type;
  var messageId = data.message_id;
  var groupId = data.group_id;

  if (!messageType) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少消息类型' }));
    return;
  }
  if (!messageId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少消息ID' }));
    return;
  }

  var messageRow;
  if (messageType === 'public') {
    messageRow = stmtGetChatMessage.get(messageId);
  } else if (messageType === 'private') {
    messageRow = stmtGetPrivateMessage.get(messageId);
  } else if (messageType === 'group') {
    messageRow = stmtGetGroupMessage.get(messageId);
  } else {
    ws.send(JSON.stringify({ type: 'error', message: '未知的消息类型' }));
    return;
  }

  if (!messageRow) {
    ws.send(JSON.stringify({ type: 'error', message: '消息不存在' }));
    return;
  }

  if (messageRow.sender_id !== userId) {
    ws.send(JSON.stringify({ type: 'error', message: '只能撤回自己的消息' }));
    return;
  }

  var createdAtStr = messageRow.created_at;
  var createdAtMs = new Date(time.toISOString(createdAtStr)).getTime();
  var nowMs = Date.now();
  if (nowMs - createdAtMs > 120000) {
    ws.send(JSON.stringify({ type: 'error', message: '消息已超过2分钟，无法撤回' }));
    return;
  }

  if (messageType === 'public') {
    stmtRecallChatMessage.run(messageId, userId);
    relayBus.emit('message_recalled', {
      message_type: 'public',
      message_id: messageId,
      original_message_id: messageId,
      sender_id: userId
    });
  } else if (messageType === 'private') {
    stmtRecallPrivateMessage.run(messageId, userId);
    var otherUserId = messageRow.receiver_id || data.target_user_id;
    sendToClient(userId, {
      type: 'message_recalled',
      message_type: 'private',
      chat_id: otherUserId,
      message_id: messageId
    });
    sendToClient(otherUserId, {
      type: 'message_recalled',
      message_type: 'private',
      chat_id: userId,
      message_id: messageId
    });

    relayBus.relayOnly('message_recalled', {
      message_type: 'private', message_id: messageId, original_message_id: messageId,
      sender_id: userId, receiver_id: messageRow.receiver_id || data.target_user_id, chat_id: otherUserId
    });

  } else if (messageType === 'group') {
    if (!groupId) {
      ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
      return;
    }
    var group = stmtGetGroup.get(groupId);
    if (!group) {
      ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
      return;
    }
    var members = parseMembersJson(group.members_json);
    if (members.indexOf(userId) === -1) {
      ws.send(JSON.stringify({ type: 'error', message: '你不是该群组成员' }));
      return;
    }
    stmtRecallGroupMessage.run(messageId, userId);
    for (var i = 0; i < members.length; i++) {
      sendToClient(members[i], {
        type: 'message_recalled',
        message_type: 'group',
        group_id: groupId,
        message_id: messageId
      });
    }

    relayBus.relayOnly('message_recalled', {
      message_type: 'group', message_id: messageId, original_message_id: messageId,
      sender_id: userId, group_id: groupId
    });

  }
}

function handleGetGroupHistory(ws, data) {
  var userId = ws.userId;
  if (!userId) {
    ws.send(JSON.stringify({ type: 'error', message: '未连接' }));
    return;
  }

  var groupId = data.group_id;
  var offset = data.offset || 0;
  var limit = data.limit || 50;

  if (!groupId) {
    ws.send(JSON.stringify({ type: 'error', message: '缺少群组ID' }));
    return;
  }

  if (offset < 0) offset = 0;
  if (limit < 1) limit = 1;
  if (limit > 100) limit = 100;

  var group = stmtGetGroup.get(groupId);
  if (!group) {
    ws.send(JSON.stringify({ type: 'error', message: '群组不存在' }));
    return;
  }

  var members = parseMembersJson(group.members_json);
  if (members.indexOf(userId) === -1) {
    ws.send(JSON.stringify({ type: 'error', message: '你不是该群组成员' }));
    return;
  }

  var rows;
  if (offset > 0) {
    rows = stmtGetGroupHistoryOffset.all(groupId, limit, offset);
  } else {
    rows = stmtGetGroupHistory.all(groupId, limit);
  }

  var totalRow = stmtCountGroupMessages.get(groupId);
  var total = totalRow.total;

  var messages = [];
  for (var i = rows.length - 1; i >= 0; i--) {
    var extraData = {};
    try { extraData = JSON.parse(rows[i].extra_json || '{}'); } catch (e) {}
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

  var hasMore = (offset + limit) < total;

  ws.send(JSON.stringify({
    type: 'group_message_history',
    group_id: groupId,
    messages: messages,
    has_more: hasMore
  }));
}

var gomokuSubscriptions = {};
var gomokuDb = require('../utils/db');

function gomokuState(roomCode) {
  var room = gomokuDb.prepare('SELECT * FROM gomoku_rooms WHERE room_code = ? AND status = \'open\'').get(roomCode);
  if (!room) return null;
  var game = gomokuDb.prepare('SELECT * FROM gomoku_games WHERE room_code = ? AND status = \'active\' ORDER BY id DESC LIMIT 1').get(roomCode);
  if (!game) {
    var inserted = gomokuDb.prepare('INSERT INTO gomoku_games (room_code, size, board) VALUES (?, ?, ?)').run(roomCode, room.size, JSON.stringify(Array.from({ length: room.size }, function() { return Array(room.size).fill(null); })));
    game = gomokuDb.prepare('SELECT * FROM gomoku_games WHERE id = ?').get(inserted.lastInsertRowid);
  }
  return {
    roomCode: roomCode,
    size: game.size,
    board: JSON.parse(game.board),
    turn: game.turn,
    winner: game.winner,
    status: game.status,
    gameId: game.id,
    members: gomokuDb.prepare('SELECT m.user_id, m.role, m.color, m.joined_at, m.last_seen_at, u.net_name FROM gomoku_members m LEFT JOIN users u ON u.user_id = m.user_id WHERE m.room_code = ? ORDER BY m.joined_at').all(roomCode)
  };
}

function gomokuSend(ws, type, roomCode, data) {
  var message = Object.assign({ type: type, room_code: roomCode }, data || {});
  try { ws.send(JSON.stringify(message)); } catch (e) {}
}

function gomokuBroadcast(roomCode, type, data) {
  var subscribers = gomokuSubscriptions[roomCode] || {};
  for (var userId in subscribers) {
    if (clients[userId]) gomokuSend(clients[userId], type, roomCode, data);
  }
}

function gomokuMember(ws, roomCode) {
  return gomokuDb.prepare('SELECT * FROM gomoku_members WHERE room_code = ? AND user_id = ?').get(roomCode, ws.userId);
}

function handleGomokuSubscribe(ws, data) {
  var roomCode = String(data.room_code || '');
  var state = gomokuState(roomCode);
  if (!state) return gomokuSend(ws, 'gomoku_move_rejected', roomCode, { reason: '房间不存在或已关闭' });
  if (!gomokuMember(ws, roomCode)) return gomokuSend(ws, 'gomoku_move_rejected', roomCode, { reason: '不在房间中' });
  gomokuSubscriptions[roomCode] = gomokuSubscriptions[roomCode] || {};
  gomokuSubscriptions[roomCode][ws.userId] = true;
  gomokuSend(ws, 'gomoku_room_state', roomCode, { state: state });
}

function handleGomokuUnsubscribe(ws, data) {
  var roomCode = String(data.room_code || '');
  if (gomokuSubscriptions[roomCode]) delete gomokuSubscriptions[roomCode][ws.userId];
}

function handleGomokuMove(ws, data) {
  var roomCode = String(data.room_code || ''), row = Number(data.row), col = Number(data.col);
  var state = gomokuState(roomCode), member = gomokuMember(ws, roomCode);
  if (!state || !member || !member.color || !Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0 || row >= state.size || col >= state.size || state.board[row][col] || state.turn !== member.color) {
    return gomokuSend(ws, 'gomoku_move_rejected', roomCode, { reason: !state ? '房间不存在或已关闭' : '落子不合法', state: state });
  }
  state.board[row][col] = member.color;
  var winner = [[1, 0], [0, 1], [1, 1], [1, -1]].some(function(direction) {
    var count = 1;
    [[1, 1], [-1, -1]].forEach(function(sign) {
      var r = row + direction[0] * sign[0], c = col + direction[1] * sign[1];
      while (r >= 0 && c >= 0 && r < state.size && c < state.size && state.board[r][c] === member.color) { count++; r += direction[0] * sign[0]; c += direction[1] * sign[1]; }
    });
    return count >= 5;
  }) ? member.color : null;
  var nextTurn = winner ? member.color : member.color === 'black' ? 'white' : 'black';
  gomokuDb.prepare('UPDATE gomoku_games SET board = ?, turn = ?, winner = ?, status = ?, ended_at = CASE WHEN ? IS NULL THEN ended_at ELSE datetime(\'now\') END WHERE id = ?').run(JSON.stringify(state.board), nextTurn, winner, winner ? 'finished' : 'active', winner, state.gameId);
  gomokuDb.prepare('INSERT INTO gomoku_moves (game_id, user_id, color, row, col) VALUES (?, ?, ?, ?, ?)').run(state.gameId, ws.userId, member.color, row, col);
  gomokuBroadcast(roomCode, 'gomoku_room_changed', { state: gomokuState(roomCode), move: { user_id: ws.userId, color: member.color, row: row, col: col } });
}

function handleGomokuContinue(ws, data) {
  var roomCode = String(data.room_code || ''), state = gomokuState(roomCode), member = gomokuMember(ws, roomCode);
  if (!state || !member) return gomokuSend(ws, 'gomoku_move_rejected', roomCode, { reason: '无权继续对局' });
  gomokuDb.prepare('UPDATE gomoku_games SET status = \'finished\', ended_at = datetime(\'now\') WHERE id = ?').run(state.gameId);
  gomokuBroadcast(roomCode, 'gomoku_game_continued', { state: gomokuState(roomCode) });
}

// ===== Main connection handler =====

wss.on('connection', function connection(ws, req) {
  ws.isAlive = true;
  ws.userId = null;
  // 校园 Wi-Fi / NAT 会静默丢弃空闲 TCP；由内核 keepalive 探测死连接，
  // 配合应用层 ping（30s）避免「服务端以为在线、实际早已断」的幽灵连接。
  try {
    if (ws._socket) {
      ws._socket.setNoDelay(true);
      ws._socket.setKeepAlive(true, 30000);
    }
  } catch (e) {}

  ws.on('pong', function() {
    ws.isAlive = true;
  });

  ws.on('message', function incoming(rawMessage) {
    var data;
    try {
      data = JSON.parse(rawMessage);
    } catch (e) {
      ws.send(JSON.stringify({ type: 'error', message: '无效的JSON格式' }));
      return;
    }

    try {
      crashLogger.trackActivity('ws_message', data.type + ' user=' + (ws.userId || 'unknown'));
      switch (data.type) {
        case 'connect':
          handleConnect(ws, data);
          break;
        case 'text':
          handleTextMessage(ws, data);
          break;
        case 'emoji':
          handleEmojiMessage(ws, data);
          break;
        case 'private_message':
          handlePrivateMessage(ws, data);
          break;
        case 'get_private_history':
          handleGetPrivateHistory(ws, data);
          break;
        case 'create_group':
          handleCreateGroup(ws, data);
          break;
        case 'group_message':
          handleGroupMessage(ws, data);
          break;
        case 'join_group':
          handleJoinGroup(ws, data);
          break;
        case 'leave_group':
          handleLeaveGroup(ws, data);
          break;
        case 'get_groups':
          handleGetGroups(ws, data);
          break;
        case 'get_group_members':
          handleGetGroupMembers(ws, data);
          break;
        case 'load_more':
          handleLoadMore(ws, data);
          break;
        case 'status_update':
          handleStatusUpdate(ws, data);
          break;
        case 'typing':
          handleTyping(ws, data);
          break;
        case 'dissolve_group':
          handleDissolveGroup(ws, data);
          break;
        case 'transfer_group':
          handleTransferGroup(ws, data);
          break;
        case 'invite_to_group':
          handleInviteToGroup(ws, data);
          break;
        case 'set_announcement':
          handleSetAnnouncement(ws, data);
          break;
        case 'create_group_announcement':
          handleCreateGroupAnnouncement(ws, data);
          break;
        case 'update_group_announcement':
          handleUpdateGroupAnnouncement(ws, data);
          break;
        case 'delete_group_announcement':
          handleDeleteGroupAnnouncement(ws, data);
          break;
        case 'set_group_admin':
          handleSetGroupAdmin(ws, data);
          break;
        case 'set_join_policy':
          handleSetJoinPolicy(ws, data);
          break;
        case 'set_mute_all':
          handleSetMuteAll(ws, data);
          break;
        case 'update_group_description':
          handleUpdateGroupDescription(ws, data);
          break;
        case 'request_join_group':
          handleRequestJoinGroup(ws, data);
          break;
        case 'handle_join_request':
          handleHandleJoinRequest(ws, data);
          break;
        case 'kick_member':
          handleKickMember(ws, data);
          break;
        case 'rename_group':
          handleRenameGroup(ws, data);
          break;
        case 'recall_message':
          handleRecallMessage(ws, data);
          break;
        case 'get_group_history':
          handleGetGroupHistory(ws, data);
          break;
        case 'mark_read':
          handleMarkRead(ws, data);
          break;
        case 'realtime_publish':
          handleRealtimePublish(ws, data);
          break;
        case 'gomoku_subscribe':
          handleGomokuSubscribe(ws, data);
          break;
        case 'gomoku_unsubscribe':
          handleGomokuUnsubscribe(ws, data);
          break;
        case 'gomoku_move':
          handleGomokuMove(ws, data);
          break;
        case 'gomoku_continue':
          handleGomokuContinue(ws, data);
          break;
        case 'ping':
          ws.send(JSON.stringify({ type: 'pong' }));
          break;
        default:
          ws.send(JSON.stringify({ type: 'error', message: '未知的消息类型: ' + data.type }));
      }
    } catch (e) {
      console.error('[WS] Error handling message type:', data.type, e.message);
      crashLogger.writeCrashLog('WS_HANDLER_ERROR', e);
      try {
        ws.send(JSON.stringify({ type: 'error', message: '服务器处理消息时出错' }));
      } catch (sendErr) {}
    }
  });

  ws.on('close', function() {
    if (ws.userId) {
      handleDisconnect(ws.userId, ws);
    }
  });

  ws.on('error', function(err) {
    console.error('WebSocket error for user', ws.userId, err);
    if (ws.userId) {
      handleDisconnect(ws.userId, ws);
    }
  });
});

// ===== Heartbeat mechanism =====

var heartbeatInterval = setInterval(function() {
  try {
    var disconnected = [];
    for (var userId in userSockets) {
      var sockList = userSockets[userId];
      for (var hi = 0; hi < sockList.length; hi++) {
        var ws = sockList[hi];
        if (ws.isAlive === false) {
          try { ws.close(); } catch (e) {}
          disconnected.push(ws);
        } else {
          ws.isAlive = false;
          // 刷新实时总线注册时间：WS 用户不消费队列，若不同步刷新会被 TTL 清理误判为离线
          realtimeBus.register(userId);
          try {
            ws.ping();
          } catch (e) {
            try { ws.close(); } catch (e2) {}
            disconnected.push(ws);
          }
        }
      }
    }
    for (var i = 0; i < disconnected.length; i++) {
      handleDisconnect(disconnected[i].userId, disconnected[i]);
    }
  } catch (e) {
    console.error('[Heartbeat] Error:', e.message);
    crashLogger.writeCrashLog('HEARTBEAT_ERROR', e);
  }
}, 30000);

wss.on('close', function() {
  clearInterval(heartbeatInterval);
});

// ===== Super Island integration =====

function broadcastToIsland(notification) {
  if (notification.type === 'broadcast') {
    relayBus.emitLocal('broadcast_event', { notification: notification });
    // 跨班广播互通（2026-09-11）：广播从 localOnly 升级为实时中继。
    // 对端收到后由其 broadcast_event handler 插库并推送给对端用户（带 [CC] 来源标识）。
    // 防环：relay_msg_id 去重（processRelayed）+ 对端 handler 不再二次中继；
    // 防重：对端 5 分钟内容时间窗去重 + 系统欢迎语拒收。
    try { relayBus.relayOnly('broadcast_event', { notification: notification }); } catch (e) {
      console.error('[Relay] broadcast relay failed:', e.message);
    }
  } else {
    broadcast({
      type: 'super_island_notification',
      notification: notification
    }, null, true);
  }
}

// ===== HTTP 长轮询回退（用于不支持 WebSocket 的设备）=====
// pollQueues[user_id] = [{ ts: <ms>, event: <object> }]
var pollQueues = {};
var POLL_QUEUE_MAX = 200;           // 单用户队列上限，防止内存泄漏
var POLL_QUEUE_TTL_MS = 5 * 60 * 1000; // 5 分钟无 poll 视为离线
var pollLastSeen = {};              // pollLastSeen[user_id] = ms timestamp
// poll 事件序号：基于「毫秒时间戳 ×1000 + 同毫秒计数」生成。
// ⚠️ 为什么不能用从 0 开始的计数器：客户端现已把 since_seq 持久化到 localStorage
//（修复「看过的消息重新进入又弹通知」），若服务端重启后 seq 归零重新计数，
// 新事件的 seq 将全部小于客户端持久游标 → 客户端过滤掉一切新事件（漏投全部 poll 消息）。
// 时间基 seq 在重启后天然大于重启前，游标跨重启依然单调有效。
// 数值规模：1.8×10^12 ms ×1000 ≈ 1.8×10^15 < 2^53，JS number 安全。
var pollSeqLastMs = 0;
var pollSeqSameMs = 0;
function nextPollSeq() {
  var now = Date.now();
  if (now === pollSeqLastMs) {
    pollSeqSameMs++;
  } else {
    pollSeqLastMs = now;
    pollSeqSameMs = 0;
  }
  return now * 1000 + pollSeqSameMs;
}
function getCurrentPollSeq() {
  return pollSeqLastMs > 0 ? (pollSeqLastMs * 1000 + pollSeqSameMs) : 0;
}

function pushToPollQueue(userId, event) {
  if (!userId || !event) return;
  if (!pollQueues[userId]) return; // 用户未注册为 poller，忽略
  var queue = pollQueues[userId];
  // 同事件去重（防止 broadcast + sendToClient 重复入队）
  if (queue.length > 0) {
    var last = queue[queue.length - 1];
    if (last && last.event && event &&
        last.event.type === event.type &&
        last.event.message && event.message &&
        last.event.message.id === event.message.id) {
      return;
    }
  }
  queue.push({ ts: Date.now(), seq: nextPollSeq(), event: event });
  if (queue.length > POLL_QUEUE_MAX) {
    queue.splice(0, queue.length - POLL_QUEUE_MAX);
  }
}

function registerPoller(userId, userInfo) {
  if (!userId) return null;
  pollQueues[userId] = pollQueues[userId] || [];
  pollLastSeen[userId] = Date.now();
  // 让长轮询客户端也出现在实时总线上，第三方 publishToUsers 的 isRegistered 过滤才不会漏掉它们
  realtimeBus.register(userId);
  // 若该用户没有活动的 WS 连接，将其加入 onlineUsers
  if (!clients[userId] && userInfo) {
    onlineUsers[userId] = userInfo;
    relayBus.emit('user_online', { user_id: userId, user_info: userInfo }, userId);
  } else if (!onlineUsers[userId] && userInfo) {
    onlineUsers[userId] = userInfo;
  }
  return pollQueues[userId];
}

function unregisterPoller(userId) {
  delete pollQueues[userId];
  delete pollLastSeen[userId];
  // 若用户也没有 WS 连接，则下线
  if (!clients[userId] && onlineUsers[userId]) {
    delete onlineUsers[userId];
    relayBus.emit('user_offline', { user_id: userId });
  }
  // 仅当无 WS 连接时才从实时总线注销，避免误伤仍以 WS 在线的同一用户
  if (!clients[userId]) realtimeBus.unregister(userId);
}

function touchPoller(userId) {
  pollLastSeen[userId] = Date.now();
  // 同步刷新实时总线的活跃时间，避免长轮询用户被总线 TTL 误判为离线
  realtimeBus.register(userId);
}

function consumePollEvents(userId, sinceTs, sinceSeq) {
  if (!userId || !pollQueues[userId]) return [];
  touchPoller(userId);
  var queue = pollQueues[userId];
  var result = [];
  // 优先用单调递增序号做游标：避免时间戳游标在「事件入队时刻早于响应时刻」时漏投。
  // 注意 seq 从 1 开始，首次 poll 的 sinceSeq=0 必须走序号分支，故此处用
  // Number.isFinite 判定而非 > 0，否则首次 poll 会退回有竞态的时间戳分支。
  var useSeq = typeof sinceSeq === 'number' && isFinite(sinceSeq);
  if (useSeq) {
    for (var s = 0; s < queue.length; s++) {
      if (queue[s].seq > sinceSeq) {
        result.push({ ts: queue[s].ts, seq: queue[s].seq, event: queue[s].event });
      }
    }
  } else {
    for (var i = 0; i < queue.length; i++) {
      if (queue[i].ts > sinceTs) {
        result.push({ ts: queue[i].ts, seq: queue[i].seq, event: queue[i].event });
      }
    }
  }
  // 清除已消费且过期的事件
  var cutoff = Date.now() - POLL_QUEUE_TTL_MS;
  while (queue.length > 0 && queue[0].ts < cutoff) {
    queue.shift();
  }
  return result;
}

// 处理来自 HTTP 路由的消息（复用 WS handler）
// 返回 handler 通过 ws.send 发回调用方的消息数组
function handleHttpMessage(userId, data) {
  if (!userId || !data || !data.type) {
    return [{ type: 'error', message: '缺少 user_id 或消息类型' }];
  }
  var responses = [];
  var fakeWs = {
    userId: userId,
    isAlive: true,
    netName: (onlineUsers[userId] && onlineUsers[userId].net_name) || userId,
    connectedAt: new Date().toISOString(),
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    send: function(payload) {
      try {
        var parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
        responses.push(parsed);
      } catch (e) {}
    },
    close: function() {},
    ping: function() {},
    on: function() {},
    terminate: function() {}
  };
  try {
    switch (data.type) {
      case 'text': handleTextMessage(fakeWs, data); break;
      case 'emoji': handleEmojiMessage(fakeWs, data); break;
      case 'private_message': handlePrivateMessage(fakeWs, data); break;
      case 'create_group': handleCreateGroup(fakeWs, data); break;
      case 'group_message': handleGroupMessage(fakeWs, data); break;
      case 'leave_group': handleLeaveGroup(fakeWs, data); break;
      case 'dissolve_group': handleDissolveGroup(fakeWs, data); break;
      case 'transfer_group': handleTransferGroup(fakeWs, data); break;
      case 'invite_to_group': handleInviteToGroup(fakeWs, data); break;
      case 'set_announcement': handleSetAnnouncement(fakeWs, data); break;
      case 'create_group_announcement': handleCreateGroupAnnouncement(fakeWs, data); break;
      case 'update_group_announcement': handleUpdateGroupAnnouncement(fakeWs, data); break;
      case 'delete_group_announcement': handleDeleteGroupAnnouncement(fakeWs, data); break;
      case 'set_group_admin': handleSetGroupAdmin(fakeWs, data); break;
      case 'set_join_policy': handleSetJoinPolicy(fakeWs, data); break;
      case 'set_mute_all': handleSetMuteAll(fakeWs, data); break;
      case 'update_group_description': handleUpdateGroupDescription(fakeWs, data); break;
      case 'request_join_group': handleRequestJoinGroup(fakeWs, data); break;
      case 'handle_join_request': handleHandleJoinRequest(fakeWs, data); break;
      case 'kick_member': handleKickMember(fakeWs, data); break;
      case 'rename_group': handleRenameGroup(fakeWs, data); break;
      case 'recall_message': handleRecallMessage(fakeWs, data); break;
      case 'mark_read': handleMarkRead(fakeWs, data); break;
      case 'realtime_publish': handleRealtimePublish(fakeWs, data); break;
      case 'typing': handleTyping(fakeWs, data); break;
      case 'status_update': handleStatusUpdate(fakeWs, data); break;
      case 'get_private_history': handleGetPrivateHistory(fakeWs, data); break;
      case 'get_groups': handleGetGroups(fakeWs, data); break;
      case 'get_group_members': handleGetGroupMembers(fakeWs, data); break;
      case 'get_group_history': handleGetGroupHistory(fakeWs, data); break;
      case 'load_more': handleLoadMore(fakeWs, data); break;
      case 'ping':
        responses.push({ type: 'pong' });
        break;
      default:
        responses.push({ type: 'error', message: '未知的消息类型: ' + data.type });
    }
  } catch (e) {
    console.error('[Poll] Error handling HTTP message:', e.message);
    crashLogger.writeCrashLog('POLL_HANDLER_ERROR', e);
    responses.push({ type: 'error', message: '服务器处理消息时出错' });
  }
  return responses;
}

// 定期清理超时的 poller（超过 TTL 未 poll 视为离线）
setInterval(function() {
  var now = Date.now();
  var expired = [];
  for (var uid in pollLastSeen) {
    if (now - pollLastSeen[uid] > POLL_QUEUE_TTL_MS) {
      expired.push(uid);
    }
  }
  for (var i = 0; i < expired.length; i++) {
    unregisterPoller(expired[i]);
  }
  if (expired.length > 0) {
    console.log('[Poll] Cleaned up expired pollers:', expired.length);
  }
}, 60000).unref();

function getOnlineCount() {
  var wsCount = Object.keys(clients).length;
  var pollerIds = Object.keys(pollQueues);
  var pollOnlyCount = 0;
  for (var i = 0; i < pollerIds.length; i++) {
    if (!clients[pollerIds[i]]) pollOnlyCount++;
  }
  return wsCount + pollOnlyCount;
}

function getOnlineUsers() {
  var result = [];
  var seen = {};
  var userIds = Object.keys(clients);
  for (var i = 0; i < userIds.length; i++) {
    var ws = clients[userIds[i]];
    if (ws && ws.userId) {
      result.push({
        user_id: ws.userId,
        net_name: ws.netName || '',
        connected_at: ws.connectedAt || '',
        transport: 'ws'
      });
      seen[ws.userId] = true;
    }
  }
  // 包含 HTTP 长轮询客户端
  var pollerIds = Object.keys(pollQueues);
  for (var p = 0; p < pollerIds.length; p++) {
    var pid = pollerIds[p];
    if (seen[pid]) continue;
    var info = onlineUsers[pid] || {};
    result.push({
      user_id: pid,
      net_name: info.net_name || pid,
      connected_at: new Date(pollLastSeen[pid] || Date.now()).toISOString(),
      transport: 'poll'
    });
    seen[pid] = true;
  }
  try {
    var db = require('../utils/db');
    for (var j = 0; j < result.length; j++) {
      var row = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(result[j].user_id);
      if (row) {
        result[j].net_name = row.net_name || result[j].net_name;
        result[j].real_name = row.real_name || '';
      }
    }
  } catch (e) {}
  return result;
}

function getRemoteOnlineUsers() {
  return remoteOnlineUsers;
}

function getRelayPeers() {
  return relayPeers;
}

function relayCustomEvent(eventType, data, excludeClientId) {
  relayBus.emit(eventType, data, excludeClientId);
}

module.exports = {
  broadcastToIsland: broadcastToIsland,
  getOnlineCount: getOnlineCount,
  getOnlineUsers: getOnlineUsers,
  getRemoteOnlineUsers: getRemoteOnlineUsers,
  getRelayPeers: getRelayPeers,
  onRelayEvent: onRelayEvent,
  relayCustomEvent: relayCustomEvent,
  broadcast: broadcast,
  broadcastToClients: broadcastToClients,
  sendToClient: sendToClient,
  registerPoller: registerPoller,
  unregisterPoller: unregisterPoller,
  consumePollEvents: consumePollEvents,
  getCurrentPollSeq: getCurrentPollSeq,
  handleHttpMessage: handleHttpMessage,
  isPoller: function(userId) { return !!pollQueues[userId]; },
  getRelayEnabled: function() { return relayEnabled; },
  setRelayEnabled: function(enabled) {
    relayEnabled = enabled;
    if (!enabled) {
      for (var i = relayPeers.length - 1; i >= 0; i--) {
        try { relayPeers[i].ws.close(); } catch (e) {}
      }
      relayPeers = [];
      console.log('[Relay] Disabled and disconnected all peers');
    } else {
      console.log('[Relay] Enabled, will connect to peers');
      connectToRelayPeers();
    }
  },
  disconnectRelay: function() {
    for (var i = relayPeers.length - 1; i >= 0; i--) {
      try { relayPeers[i].ws.close(); } catch (e) {}
    }
    relayPeers = [];
    console.log('[Relay] Manually disconnected all peers');
  },
  connectRelay: function() {
    if (relayEnabled) {
      connectToRelayPeers();
    }
  }
};

// 启动时读取服务器模式
try {
  var modeRow = db.prepare('SELECT value FROM system_settings WHERE key = ?').get('server_mode');
  if (modeRow && modeRow.value === 'single') {
    relayEnabled = false;
    console.log('[Relay] Server mode is single, relay disabled');
  } else {
    relayEnabled = true;
    console.log('[Relay] Server mode is multi, relay enabled');
  }
} catch (e) {
  console.log('[Relay] Could not read server mode, defaulting to enabled');
}

setTimeout(connectToRelayPeers, 2000);

setInterval(function() {
  if (relayPeers.length === 0) return;
  var mySyncState = relaySync.getSyncState();
  var catchupRequest = JSON.stringify({
    type: 'relay_catchup_request',
    server_id: RELAY_SERVER_ID,
    sync_state: mySyncState
  });
  for (var i = 0; i < relayPeers.length; i++) {
    try {
      if (relayPeers[i].ws.readyState === WebSocket.OPEN) {
        relayPeers[i].ws.send(catchupRequest);
      }
    } catch (e) {}
  }
  console.log('[Relay] Periodic catchup request sent to', relayPeers.length, 'peers');
}, 300000);

console.log('WebSocket Chat Server running on port ' + PORT);
if (RELAY_SERVERS.length > 0) {
  console.log('[Relay] Will connect to:', RELAY_SERVERS.join(', '));
}
