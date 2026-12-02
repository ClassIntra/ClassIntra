/**
 * relay-handlers.js - 联动事件处理器注册
 *
 * 所有中继事件的处理器集中注册在此文件。
 * 每个处理器接收 (payload, ctx) 参数：
 *   payload: 中继消息的 payload 对象
 *   ctx: 处理器上下文，包含 db, broadcast, sendToClient, ss, stmts 等快捷访问
 *
 * 添加新事件只需：
 *   1. 在此文件中 bus.register('event_type', handler)
 *   2. 在发送端调用 bus.emit('event_type', data)
 *   无需修改其他任何文件
 */

var bus = require('./relay-bus');
var looksLikeGbkMojibake = require('./mojibake-guard').looksLikeGbkMojibake;

// ========== CC 云盘文件预取 ==========

// 云盘文件预取抽到独立模块：离线补同步（relay-sync）同样要调用它，
// 引 relay-handlers 会把整个事件注册文件拖进来，两边都引小模块更干净。
var preFetchCloudFiles = require('./cloud-prefetch').preFetchCloudFiles;

// 将任意时间戳格式标准化为 SQLite datetime 格式 (YYYY-MM-DD HH:MM:SS)
// 确保跨班中继帖子和本地帖子的 created_at 格式一致，TEXT 排序正确
function normalizeSqliteTime(ts) {
  if (!ts) {
    var d = new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0') + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0') + ':' +
      String(d.getSeconds()).padStart(2, '0');
  }
  // 去除 T、Z、毫秒，统一为 YYYY-MM-DD HH:MM:SS
  var normalized = String(ts)
    .replace('T', ' ')
    .replace('Z', '')
    .replace(/\.\d+/, '')
    .substring(0, 19);
  return normalized;
}

// ===================================================================
// 聊天消息
// ===================================================================

// 时间戳归一化（去非数字取前 14 位），容忍本地格式与 ISO 格式差异，用于回环去重
function normTs(v) {
  return String(v || '').replace(/[^0-9]/g, '').substring(0, 14);
}

// 回环去重：按 sender+content+归一化时间戳 匹配最近 5 条，命中即视为同一消息
function isRelayDuplicate(ctx, table, whereCols, values, createdAt) {
  var where = whereCols.map(function (c) { return c + ' = ?'; }).join(' AND ');
  var stmt = ctx.db.prepare(
    'SELECT id, created_at FROM ' + table + ' WHERE ' + where + ' ORDER BY id DESC LIMIT 5'
  );
  // 必须用 stmt 作为 this 调用：better-sqlite3 的 statement 方法依赖 this 访问原生句柄，
  // 用 .apply(null, values) 会抛 "TypeError: Illegal invocation"，导致中继消息全部丢失。
  var recent = stmt.all.apply(stmt, values);
  var tsKey = normTs(createdAt);
  for (var i = 0; i < recent.length; i++) {
    if (createdAt && (recent[i].created_at === createdAt || normTs(recent[i].created_at) === tsKey)) {
      return recent[i];
    }
  }
  return null;
}

bus.register('new_message', function(payload, ctx) {
  if (!payload.message) return;
  var msg = payload.message;
  preFetchCloudFiles(msg.content, ctx.sourceServer);
  try {
    var dup = isRelayDuplicate(ctx, 'chat_messages', ['sender_id', 'content'], [msg.sender_id, msg.content], msg.created_at);
    if (dup) {
      console.log('[Relay-Dedup] Duplicate new_message, skipping: id=' + dup.id);
      return;
    }
    var extraJson = JSON.stringify({
      relayed_from: ctx.sourceServer,
      original_id: msg.id || null,
      reply_to: msg.reply_to || null
    });
    var result = ctx.stmts.insertRelayedChatMessage.run(
      'public', msg.sender_id, msg.sender_name, msg.content, msg.type || 'text', extraJson, msg.created_at || null
    );
    ctx.relaySync.updateWatermark('chat_messages', result.lastInsertRowid);
    if (result.lastInsertRowid) {
      var extraObj = {};
      try { extraObj = JSON.parse(extraJson || '{}'); } catch (e) {}
      extraObj.original_id = msg.id;
      ctx.db.prepare('UPDATE chat_messages SET extra_json = ? WHERE id = ?').run(JSON.stringify(extraObj), result.lastInsertRowid);
    }
    // 第三参 skipRelay=true：对端已入库，本地广播给本端客户端即可，禁止再次中继（否则回环成对重复）
    ctx.broadcast({
      type: 'new_message',
      message: {
        id: result.lastInsertRowid,
        type: msg.type || 'text',
        content: msg.content,
        sender_id: msg.sender_id,
        sender_name: msg.sender_name,
        reply_to: msg.reply_to || null,
        created_at: msg.created_at || null
      }
    }, null, true);
  } catch (e) { console.error('[RelayBus] new_message error:', e.message); }
});

bus.register('private_message', function(payload, ctx) {
  if (!payload.message) return;
  var pm = payload.message;
  preFetchCloudFiles(pm.content, ctx.sourceServer);
  try {
    var dupPm = isRelayDuplicate(ctx, 'private_messages', ['sender_id', 'receiver_id', 'content'], [pm.from_user_id || pm.sender_id, pm.to_user_id, pm.content], pm.created_at);
    if (dupPm) {
      console.log('[Relay] Duplicate private_message, skipping: id=' + dupPm.id);
      return;
    }
    var extraJson = JSON.stringify({
      relayed_from: ctx.sourceServer,
      original_id: pm.id || null,
      reply_to: pm.reply_to || null
    });
    var result = ctx.stmts.insertRelayedPrivateMessage.run(
      pm.from_user_id || pm.sender_id, pm.to_user_id, pm.content, pm.type || 'text', extraJson, pm.read || 0, pm.created_at || null
    );
    ctx.relaySync.updateWatermark('private_messages', result.lastInsertRowid);
    if (result.lastInsertRowid) {
      var extraObj = {};
      try { extraObj = JSON.parse(extraJson); } catch (e) {}
      extraObj.original_id = pm.id;
      ctx.db.prepare('UPDATE private_messages SET extra_json = ? WHERE id = ?').run(JSON.stringify(extraObj), result.lastInsertRowid);
    }
    // 只推送给接收方（发送方在源服务器已收到private_message_sent）
    // ⚠️ 不能前置判断 ctx.clients[to_user_id] —— poll 传输（腾讯 X5 平板）的用户
    //    不在 clients 里，只在 pollQueues 里。sendToClient 内部已做 WS→poll 双路回退，
    //    前置判断会让平板端收不到实时推送，只能靠刷新页面拉历史。
    ctx.sendToClient(pm.to_user_id, {
      type: 'private_message',
      from_user_id: pm.from_user_id || pm.sender_id,
      message: {
        id: result.lastInsertRowid,
        type: pm.type || 'text',
        content: pm.content,
        sender_id: pm.from_user_id || pm.sender_id,
        sender_name: pm.sender_name || '',
        from_user_id: pm.from_user_id || pm.sender_id,
        to_user_id: pm.to_user_id,
        reply_to: pm.reply_to || null,
        created_at: pm.created_at || null
      }
    });
  } catch (e) { console.error('[RelayBus] private_message error:', e.message); }
});

bus.register('group_message', function(payload, ctx) {
  if (!payload.message) return;
  var gm = payload.message;
  preFetchCloudFiles(gm.content, ctx.sourceServer);
  var gmGroupId = payload.group_id;
  var gmGroup = ctx.stmts.getGroup.get(gmGroupId);
  if (gmGroup) {
    try {
      var dupGm = isRelayDuplicate(ctx, 'group_messages', ['group_id', 'sender_id', 'content'], [gmGroupId, gm.sender_id, gm.content], gm.created_at);
      if (dupGm) {
        console.log('[Relay] Duplicate group_message, skipping: id=' + dupGm.id);
        return;
      }
      var extraJson = JSON.stringify({
        relayed_from: ctx.sourceServer,
        original_id: gm.id || null,
        reply_to: gm.reply_to || null,
        mentions: gm.mentions || [],
        mention_all: !!gm.mention_all
      });
      var result = ctx.stmts.insertRelayedGroupMessage.run(
        gmGroupId, gm.sender_id, gm.sender_name, gm.content, gm.type || 'text', extraJson, gm.created_at || null
      );
      ctx.relaySync.updateWatermark('group_messages', result.lastInsertRowid);
      if (result.lastInsertRowid) {
        var extraObj = {};
        try { extraObj = JSON.parse(extraJson); } catch (e) {}
        extraObj.original_id = gm.id;
        ctx.db.prepare('UPDATE group_messages SET extra_json = ? WHERE id = ?').run(JSON.stringify(extraObj), result.lastInsertRowid);
      }
      var members = ctx.parseMembersJson(gmGroup.members_json);
      var localMsg = {
        id: result.lastInsertRowid,
        type: gm.type || 'text',
        content: gm.content,
        sender_id: gm.sender_id,
        sender_name: gm.sender_name || '',
        reply_to: gm.reply_to || null,
        mentions: gm.mentions || [],
        mention_all: !!gm.mention_all,
        recalled: 0,
        created_at: gm.created_at || null
      };
      for (var i = 0; i < members.length; i++) {
        if (members[i] === gm.sender_id) continue;
        ctx.sendToClient(members[i], { type: 'group_message', group_id: gmGroupId, message: localMsg });
        if (gm.mention_all || (gm.mentions || []).indexOf(members[i]) !== -1) {
          ctx.sendToClient(members[i], {
            type: 'group_mention',
            group_id: gmGroupId,
            sender_id: gm.sender_id,
            sender_name: gm.sender_name || '',
            message_id: gm.id,
            content_preview: String(gm.content || '').substring(0, 80)
          });
        }
      }
    } catch (e) { console.error('[RelayBus] group_message error:', e.message); }
  } else {
    // fallback: 群组不在本地，仅推送给本地在线的成员（消息无法撤回，因为没有本地DB记录）
    var allMemberIds = [gm.sender_id];
    if (payload.member_ids && Array.isArray(payload.member_ids)) {
      allMemberIds = payload.member_ids;
    }
    var fallbackMsg = {
      id: gm.id, type: gm.type || 'text', content: gm.content,
      sender_id: gm.sender_id, sender_name: gm.sender_name || '',
      reply_to: gm.reply_to || null, recalled: 0, created_at: gm.created_at || null,
      _fallback: true
    };
    for (var j = 0; j < allMemberIds.length; j++) {
      if (allMemberIds[j] === gm.sender_id) continue;
      // 同 private_message：不前置判断 ctx.clients，poll 传输的用户只在 pollQueues 里。
      // sendToClient 内部已有 WS→poll 双路回退。
      ctx.sendToClient(allMemberIds[j], { type: 'group_message', group_id: gmGroupId, message: fallbackMsg });
    }
  }
});

bus.register('message_recalled', function(payload, ctx) {
  var recallType = payload.message_type;
  var recallOriginalId = payload.original_message_id;

  if (recallType === 'public') {
    var localMsg = null;
    if (recallOriginalId) {
      try {
        localMsg = ctx.db.prepare("SELECT id, sender_id FROM chat_messages WHERE json_extract(extra_json, '$.original_id') = ?").get(String(recallOriginalId));
      } catch (e) {}
    }
    if (localMsg) {
      ctx.stmts.recallChatMessage.run(localMsg.id, localMsg.sender_id);
      ctx.broadcast({ type: 'message_recalled', message_type: 'public', message_id: localMsg.id });
    } else {
      console.warn('[Relay] message_recalled: public message not found for original_id=' + recallOriginalId);
    }
  } else if (recallType === 'private') {
    var localPm = null;
    if (recallOriginalId) {
      try {
        localPm = ctx.db.prepare("SELECT id, sender_id, receiver_id FROM private_messages WHERE json_extract(extra_json, '$.original_id') = ?").get(String(recallOriginalId));
      } catch (e) {}
    }
    if (localPm) {
      ctx.stmts.recallPrivateMessage.run(localPm.id, localPm.sender_id);
      ctx.sendToClient(localPm.receiver_id, { type: 'message_recalled', message_type: 'private', message_id: localPm.id, chat_id: localPm.sender_id });
      ctx.sendToClient(localPm.sender_id, { type: 'message_recalled', message_type: 'private', message_id: localPm.id, chat_id: localPm.receiver_id });
    } else {
      console.warn('[Relay] message_recalled: private message not found for original_id=' + recallOriginalId);
    }
  } else if (recallType === 'group' && payload.group_id) {
    var localGm = null;
    if (recallOriginalId) {
      try {
        localGm = ctx.db.prepare("SELECT id, sender_id FROM group_messages WHERE group_id = ? AND json_extract(extra_json, '$.original_id') = ?").get(payload.group_id, String(recallOriginalId));
      } catch (e) {}
    }
    if (localGm) {
      ctx.stmts.recallGroupMessage.run(localGm.id, localGm.sender_id);
      var group = ctx.stmts.getGroup.get(payload.group_id);
      if (group) {
        var members = ctx.parseMembersJson(group.members_json);
        for (var i = 0; i < members.length; i++) {
          ctx.sendToClient(members[i], { type: 'message_recalled', message_type: 'group', group_id: payload.group_id, message_id: localGm.id });
        }
      }
    } else {
      console.warn('[Relay] message_recalled: group message not found for original_id=' + recallOriginalId + ' group_id=' + payload.group_id);
    }
  }
});

// ===================================================================
// 用户状态
// ===================================================================

bus.register('user_online', function(payload, ctx) {
  if (!payload.user_info) return;
  try {
    if (!ctx.onlineUsers[payload.user_id]) {
      var rUserInfo = payload.user_info;
      if (rUserInfo) {
        rUserInfo.remote = true;
        rUserInfo.server_id = ctx.sourceServer;
        ctx.remoteOnlineUsers[payload.user_id] = rUserInfo;
        ctx.broadcast({ type: 'remote_user_online', user_id: payload.user_id, user_info: rUserInfo });
      }
    }
  } catch (e) { console.error('[RelayBus] user_online error:', e.message); }
});

bus.register('user_offline', function(payload, ctx) {
  try {
    if (ctx.remoteOnlineUsers[payload.user_id]) {
      delete ctx.remoteOnlineUsers[payload.user_id];
      ctx.broadcast({ type: 'remote_user_offline', user_id: payload.user_id });
    }
  } catch (e) { console.error('[RelayBus] user_offline error:', e.message); }
});

bus.register('user_status_change', function(payload, ctx) {
  try {
    if (ctx.onlineUsers[payload.user_id]) {
      ctx.onlineUsers[payload.user_id].status = payload.status;
      ctx.broadcast({ type: 'user_status_change', user_id: payload.user_id, status: payload.status });
    }
  } catch (e) { console.error('[RelayBus] user_status_change error:', e.message); }
});

bus.register('user_typing', function(payload, ctx) {
  try {
    if (payload.group_id) {
      var group = ctx.stmts.getGroup.get(payload.group_id);
      if (group) {
        var members = ctx.parseMembersJson(group.members_json);
        for (var i = 0; i < members.length; i++) {
          if (members[i] !== payload.from_user_id) {
            ctx.sendToClient(members[i], {
              type: 'user_typing', from_user_id: payload.from_user_id,
              from_user_name: payload.from_user_name, group_id: payload.group_id, is_typing: payload.is_typing
            });
          }
        }
      }
    } else if (payload.target_user_id) {
      ctx.sendToClient(payload.target_user_id, {
        type: 'user_typing', from_user_id: payload.from_user_id,
        from_user_name: payload.from_user_name, is_typing: payload.is_typing
      });
    }
  } catch (e) { console.error('[RelayBus] user_typing error:', e.message); }
});

// ===================================================================
// 用户数据同步
// ===================================================================

bus.register('user_registered', function(payload, ctx) {
  try {
    var existing = ctx.db.prepare('SELECT user_id FROM users WHERE user_id = ?').get(payload.user_id);
    if (!existing) {
      // 编码防御（2026-12 linxi_ai 事故）：对端把 UTF-8 字节当 GBK 解码后发来的
      // 乱码名字不落库，用 user_id 兜底，管理员可后续改名。
      var safeNet = looksLikeGbkMojibake(payload.net_name) ? payload.user_id : payload.net_name;
      var safeReal = looksLikeGbkMojibake(payload.real_name) ? payload.user_id : payload.real_name;
      if (safeNet !== payload.net_name || safeReal !== payload.real_name) {
        console.warn('[Relay] user_registered 名字疑似 GBK 乱码，已用 user_id 兜底:', payload.user_id);
      }
      ctx.db.prepare(
        'INSERT OR IGNORE INTO users (user_id, net_name, real_name, gender, password_hash, status, is_admin, info_json, wechat, qq, phone, address, signature, privacy_settings, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        payload.user_id, safeNet, safeReal, payload.gender || '',
        '', 'active', payload.is_admin || 0,
        payload.info_json || '{}', payload.wechat || '', payload.qq || '',
        payload.phone || '', payload.address || '', payload.signature || '',
        payload.privacy_settings || '{}',
        payload.created_at || new Date().toISOString()
      );
      console.log('[Relay] Synced new user:', payload.user_id, safeNet);
      // 重新注册的合法用户要清掉旧墓碑：否则后续全量快照会把这行拦掉，
      // 对端下发的旧墓碑也会把它误删（250801 幽灵账号事故的连锁问题）。
      try {
        ctx.db.prepare('DELETE FROM sync_tombstones WHERE data_type = ? AND record_id = ?').run('users', payload.user_id);
      } catch (te) { console.warn('[Relay] 清理用户墓碑失败:', payload.user_id, te.message); }
    }
  } catch (e) { console.error('[RelayBus] user_registered error:', e.message); }
});

bus.register('user_login', function(payload, ctx) {
  try {
    ctx.db.prepare('UPDATE users SET last_login = datetime(\'now\') WHERE user_id = ?').run(payload.user_id);
    ctx.db.prepare('UPDATE users SET updated_at = datetime(\'now\') WHERE user_id = ?').run(payload.user_id);
  } catch (e) { console.error('[RelayBus] user_login error:', e.message); }
}, { localOnly: true });

bus.register('password_changed', function(payload, ctx) {
  try {
    ctx.db.prepare('UPDATE users SET password_hash = ? WHERE user_id = ?').run(payload.password_hash, payload.user_id);
    console.log('[Relay] Synced password change for user:', payload.user_id);
  } catch (e) { console.error('[RelayBus] password_changed error:', e.message); }
});

bus.register('user_profile_updated', function(payload, ctx) {
  try {
    // 编码防御（2026-12 linxi_ai 事故）：对端发来的乱码名字不覆盖本库，
    // 也不向其他班继续广播，其余资料字段照常同步。
    var badNetName = looksLikeGbkMojibake(payload.net_name);
    var badRealName = looksLikeGbkMojibake(payload.real_name);
    if (badNetName || badRealName) {
      console.warn('[Relay] user_profile_updated 名字疑似 GBK 乱码，已拦截: user=' + payload.user_id + ' net=' + badNetName + ' real=' + badRealName);
    }
    // 动态SQL：只更新非空字段，不覆盖 is_admin、status、password_hash
    var fields = [];
    var values = [];
    // avatar_hash / avatar_crop：头像同步（图片文件由 Syncthing 同步 Resources/cloud，
    // 这里只同步"引用哪张图 + 裁切参数"，不搬字节）
    var profileFields = ['net_name', 'real_name', 'gender', 'info_json', 'wechat', 'qq', 'phone', 'address', 'signature', 'privacy_settings', 'avatar_hash', 'avatar_crop', 'cover_hash', 'cover_crop'];
    for (var i = 0; i < profileFields.length; i++) {
      var f = profileFields[i];
      if ((f === 'net_name' && badNetName) || (f === 'real_name' && badRealName)) continue;
      // 头像两个字段**允许空值**：空 hash 代表"用户删掉了头像"，必须能同步过去，
      // 否则对端会一直停在上一个头像上。其余字段沿用"非空才覆盖"的老语义。
      var avatarField = (f === 'avatar_hash' || f === 'avatar_crop' || f === 'cover_hash' || f === 'cover_crop');
      if (payload[f] !== undefined && payload[f] !== null && (avatarField || payload[f] !== '')) {
        fields.push(f + ' = ?');
        values.push(payload[f]);
      }
    }
    if (fields.length > 0) {
      values.push(payload.user_id);
      try {
        ctx.db.prepare('UPDATE users SET ' + fields.join(', ') + ', updated_at = datetime(\'now\') WHERE user_id = ?').run(values);
        console.log('[Relay] Synced profile update for user:', payload.user_id);
      } catch (updErr) {
        // net_name / real_name 有 UNIQUE 约束：跨班同名会导致整条同步失败。
        // 冲突时剔除名称字段重试，保证其余资料仍能同步到位（名称保持本地值）。
        if (String(updErr.message).indexOf('UNIQUE') > -1) {
          var safeFields = [];
          var safeValues = [];
          for (var si = 0; si < fields.length; si++) {
            if (fields[si] === 'net_name = ?' || fields[si] === 'real_name = ?') continue;
            safeFields.push(fields[si]);
            safeValues.push(values[si]);
          }
          if (safeFields.length > 0) {
            safeValues.push(payload.user_id);
            ctx.db.prepare('UPDATE users SET ' + safeFields.join(', ') + ', updated_at = datetime(\'now\') WHERE user_id = ?').run(safeValues);
            console.warn('[Relay] 名称冲突，已跳过 net_name/real_name 同步其余资料：user=' + payload.user_id);
          } else {
            console.warn('[Relay] 名称冲突且无其他字段可同步：user=' + payload.user_id);
          }
        } else {
          throw updErr;
        }
      }
    }
    var broadcastData = { type: 'user_profile_updated', user_id: payload.user_id };
    var bFields = ['net_name', 'real_name', 'gender', 'info_json', 'wechat', 'qq', 'phone', 'address', 'signature', 'privacy_settings', 'avatar_hash', 'avatar_crop', 'cover_hash', 'cover_crop'];
    for (var k = 0; k < bFields.length; k++) {
      var bf = bFields[k];
      if ((bf === 'net_name' && badNetName) || (bf === 'real_name' && badRealName)) continue;
      var avatarBroadcast = (bf === 'avatar_hash' || bf === 'avatar_crop' || bf === 'cover_hash' || bf === 'cover_crop');
      if (payload[bf] !== undefined && payload[bf] !== null && (avatarBroadcast || payload[bf] !== '')) {
        broadcastData[bf] = payload[bf];
      }
    }
    ctx.broadcast(broadcastData);
  } catch (e) { console.error('[RelayBus] user_profile_updated error:', e.message); }
});

// 账号状态只允许 active / disabled（与 PATCH /admin/users/:id/status 的校验一致）。
// 其它值一律视为脏数据：旧版本把「升/降管理员」也塞进这个事件，status 写成
// admin_promoted / admin_demoted，对端照原样写进 users.status —— 用户于是不再是
// active：钱包选人看不到他、转账报「没找到这个学号」、跨班收款校验判他「不是有效用户」。
// 2026-11-05 生产事故（班管转不了账），别再写回去。
var LIFECYCLE_STATUS = { active: 1, disabled: 1 };

bus.register('admin_user_status_changed', function(payload, ctx) {
  try {
    var fields = [];
    var values = [];
    var status = String(payload.status || '');
    if (LIFECYCLE_STATUS[status]) {
      fields.push('status = ?'); values.push(status);
      fields.push('ban_reason = ?'); values.push(status === 'disabled' ? (payload.reason || '') : '');
      fields.push('ban_expires_at = ?'); values.push(status === 'disabled' ? (payload.ban_expires_at || null) : null);
    }
    // is_admin 与账号状态是两码事：只改权限，绝不碰 status
    if (payload.is_admin !== undefined && payload.is_admin !== null) {
      fields.push('is_admin = ?'); values.push(payload.is_admin ? 1 : 0);
    }
    if (!fields.length) return;

    values.push(payload.user_id);
    var stmt = ctx.db.prepare('UPDATE users SET ' + fields.join(', ') + ' WHERE user_id = ?');
    stmt.run.apply(stmt, values);
    console.log('[Relay] Synced admin change for user:', payload.user_id, '->', fields.join(', '));

    var msg = { type: 'admin_user_status_changed', user_id: payload.user_id };
    if (LIFECYCLE_STATUS[status]) msg.status = status;
    if (payload.is_admin !== undefined && payload.is_admin !== null) msg.is_admin = !!payload.is_admin;
    ctx.broadcast(msg);

    // 封禁时踢下线
    if (status === 'disabled' && ctx.clients[payload.user_id]) {
      try {
        ctx.sendToClient(payload.user_id, {
          type: 'account_banned',
          status: 'disabled',
          reason: payload.reason || '',
          ban_expires_at: payload.ban_expires_at || null
        });
        ctx.clients[payload.user_id].close();
      } catch (e) {}
    }
  } catch (e) { console.error('[RelayBus] admin_user_status_changed error:', e.message); }
});

// ========== 设备指令信箱跨服务器同步 ==========
// 源服务器下发控制指令（封禁/解禁、大字广播）时，除本地落库外还会把指令中继到对端。
// 对端在自己库里落一份（复用同一个 cmd_uid），这样漫游到对端的用户连上后也能补拉到；
// 客户端按 cmd_uid 幂等去重，收到两份也只会执行一次。
bus.register('device_command', function(payload, ctx) {
  try {
    var targets = Array.isArray(payload.targets) ? payload.targets : [];
    if (!payload.uid || targets.length === 0) return;
    var deviceCommands = require('../services/device-commands');
    deviceCommands.enqueue(targets, payload.cmd_type, payload.payload || {}, {
      uid: payload.uid,
      createdBy: payload.created_by || '',
      expiresAt: payload.expires_at || null
    });
    // 对端已在线的用户立刻推送一次（补拉兜底仍然保留）
    var msg = {
      type: 'device_command',
      uid: payload.uid,
      cmd_type: payload.cmd_type,
      payload: payload.payload || {}
    };
    for (var i = 0; i < targets.length; i++) {
      try { ctx.sendToClient(targets[i], msg); } catch (e) {}
    }
  } catch (e) { console.error('[RelayBus] device_command error:', e.message); }
});

// 指令注销（大字撤回时源服务器发来）：把对端库里同源、未投递的指令标记为
// 已投递，避免漫游到对端的设备补拉到已作废的指令（典型：先发大字再秒撤回）。
bus.register('device_command_cancel', function(payload, ctx) {
  try {
    var targets = Array.isArray(payload.targets) ? payload.targets : [];
    if (!payload.cmd_type || !payload.match_field || targets.length === 0) return;
    var deviceCommands = require('../services/device-commands');
    var n = deviceCommands.cancelPending(targets, payload.cmd_type, payload.match_field, payload.match_value);
    if (n) console.log('[RelayBus] device_command_cancel: ' + payload.cmd_type + ' cancelled=' + n);
  } catch (e) { console.error('[RelayBus] device_command_cancel error:', e.message); }
});

bus.register('user_deleted', function(payload, ctx) {
  try {
    ctx.db.prepare('DELETE FROM user_experience WHERE user_id = ?').run(payload.user_id);
    ctx.db.prepare('DELETE FROM user_settings WHERE user_id = ?').run(payload.user_id);
    ctx.db.prepare('DELETE FROM community_likes WHERE user_id = ?').run(payload.user_id);
    ctx.db.prepare('DELETE FROM community_bookmarks WHERE user_id = ?').run(payload.user_id);
    ctx.db.prepare('DELETE FROM users WHERE user_id = ?').run(payload.user_id);
    ctx.relaySync.recordTombstone('users', payload.user_id);
    // 清理本地在线状态，使用emitLocal避免触发user_offline中继（用户已删除，不应中继离线状态）
    if (ctx.clients[payload.user_id]) {
      try { ctx.clients[payload.user_id].close(); } catch (e) {}
      delete ctx.clients[payload.user_id];
    }
    if (ctx.onlineUsers[payload.user_id]) {
      delete ctx.onlineUsers[payload.user_id];
      ctx.broadcast({ type: 'user_offline', user_id: payload.user_id });
    }
    console.log('[Relay] Synced user deletion:', payload.user_id);
  } catch (e) { console.error('[RelayBus] user_deleted error:', e.message); }
});

bus.register('user_settings_updated', function(payload, ctx) {
  try {
    // 墓碑拦截：已删用户的设置行不再写入（防止对端滞后事件复活孤儿行）
    if (ctx.db.prepare('SELECT 1 FROM sync_tombstones WHERE data_type = ? AND record_id = ?').get('users', payload.user_id)) return;
    var existing = ctx.ss.settingsCheck.get(payload.user_id);
    if (existing) {
      ctx.ss.settingsUpdate.run(payload.theme, payload.wallpaper, payload.notifications_json, payload.user_id);
    } else {
      ctx.ss.settingsInsert.run(payload.user_id, payload.theme, payload.wallpaper, payload.notifications_json);
    }
    console.log('[Relay] Synced settings for user:', payload.user_id);
    ctx.sendToClient(payload.user_id, { type: 'user_settings_updated', theme: payload.theme, wallpaper: payload.wallpaper });
  } catch (e) { console.error('[RelayBus] user_settings_updated error:', e.message); }
});

bus.register('exp_updated', function(payload, ctx) {
  try {
    // 墓碑拦截：已删用户的经验行不再写入（防止对端滞后事件复活孤儿行）
    if (ctx.db.prepare('SELECT 1 FROM sync_tombstones WHERE data_type = ? AND record_id = ?').get('users', payload.user_id)) return;
    var existingExp = ctx.ss.expCheck.get(payload.user_id);
    if (existingExp) {
      var localExp = ctx.ss.expGetLocal.get(payload.user_id);
      if (payload.exp > (localExp ? localExp.exp : 0)) {
        ctx.ss.expUpdate.run(payload.exp, payload.level, payload.show_level_community, payload.show_level_chat, payload.user_id);
      }
    } else {
      ctx.ss.expInsert.run(payload.user_id, payload.exp, payload.level, payload.show_level_community, payload.show_level_chat, null, 0);
    }
    console.log('[Relay] Synced exp for user:', payload.user_id);
    ctx.sendToClient(payload.user_id, { type: 'exp_updated', user_id: payload.user_id, exp: payload.exp, level: payload.level });
  } catch (e) { console.error('[RelayBus] exp_updated error:', e.message); }
});

// ===================================================================
// 社区事件
// ===================================================================

bus.register('community_event', function(payload, ctx) {
  var cAction = payload.action;

  if (cAction === 'create_post' && payload.post) {
    var rp = payload.post;
    try {
      var rpExtra = {};
      try { rpExtra = JSON.parse(rp.extra_json || '{}'); } catch (e) {}
      if (!rpExtra.relayed_from) rpExtra.relayed_from = ctx.sourceServer;
      rpExtra.original_id = rp.id;

      // 标准化时间戳为 SQLite datetime 格式（统一 TEXT 排序）
      var normalizedTime = normalizeSqliteTime(rp.created_at);

      // 回源预取：帖子内容引用的云盘图（跨班封面/正文图）先拉到本地，
      // 否则 [cloud-img]/markdown 引用的 hash 在本地无文件，封面必然 404
      try { preFetchCloudFiles(rp.content || '', ctx.sourceServer); } catch (e) {}

      // Try to insert with original ID first
      var insertResult = ctx.db.prepare(
        'INSERT OR IGNORE INTO community_posts (id, user_id, type, title, content, anonymous, visible_groups, hidden_groups, like_count, comment_count, extra_json, tags, share_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        rp.id, rp.user_id, rp.type || 'forum', rp.title || '', rp.content || '',
        rp.anonymous || 0, rp.visible_groups || '[]', rp.hidden_groups || '[]',
        0, 0, JSON.stringify(rpExtra), rp.tags || '[]', 0, normalizedTime
      );

      var localPostId = rp.id;
      if (insertResult.changes === 0) {
        // ID conflict - insert without specifying ID (auto-increment)
        var localResult = ctx.db.prepare(
          'INSERT INTO community_posts (user_id, type, title, content, anonymous, visible_groups, hidden_groups, like_count, comment_count, extra_json, tags, share_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          rp.user_id, rp.type || 'forum', rp.title || '', rp.content || '',
          rp.anonymous || 0, rp.visible_groups || '[]', rp.hidden_groups || '[]',
          0, 0, JSON.stringify(rpExtra), rp.tags || '[]', 0, normalizedTime
        );
        localPostId = localResult.lastInsertRowid;
        // Store the ID mapping for subsequent comment/like lookups
        ctx.db.prepare('INSERT OR REPLACE INTO post_id_mappings (original_id, local_id, source_server) VALUES (?, ?, ?)').run(
          String(rp.id), localPostId, ctx.sourceServer
        );
        console.log('[Relay] Post ID remapped:', rp.id, '->', localPostId);
      }
      ctx.relaySync.updateWatermark('community_posts', localPostId);

      // Broadcast with the local post ID
      var broadcastPost = Object.assign({}, rp, { id: localPostId });
      ctx.broadcast(Object.assign({}, payload, { post: broadcastPost }));
    } catch (e) { console.error('[RelayBus] community_event create_post error:', e.message); }
  } else if (cAction === 'create_comment' && payload.comment) {
    var rc = payload.comment;
    try {
      // Resolve post_id: check if original post_id exists locally, if not try mapping
      var localPostIdForComment = rc.post_id;
      var postExists = ctx.db.prepare('SELECT id FROM community_posts WHERE id = ?').get(rc.post_id);
      if (!postExists) {
        var mapping = ctx.db.prepare('SELECT local_id FROM post_id_mappings WHERE original_id = ?').get(String(rc.post_id));
        if (mapping) {
          localPostIdForComment = mapping.local_id;
        }
      }
      try { preFetchCloudFiles(rc.content || '', ctx.sourceServer); } catch (e) {}
      ctx.ss.commentInsert.run(rc.id, localPostIdForComment, rc.user_id, rc.parent_id, rc.content, 0, rc.created_at || new Date().toISOString());
      ctx.db.prepare('UPDATE community_posts SET comment_count = comment_count + 1 WHERE id = ?').run(localPostIdForComment);
      ctx.relaySync.updateWatermark('community_comments', rc.id);
    } catch (e) { console.error('[RelayBus] community_event create_comment error:', e.message); }
  } else if (cAction === 'create_like' && payload.like) {
    var rl = payload.like;
    try {
      // Resolve target_id for post/comment likes via mapping
      var localTargetId = String(rl.target_id);
      if (rl.target_type === 'post') {
        var postCheck = ctx.db.prepare('SELECT id FROM community_posts WHERE id = ?').get(Number(rl.target_id));
        if (!postCheck) {
          var postMapping = ctx.db.prepare('SELECT local_id FROM post_id_mappings WHERE original_id = ?').get(String(rl.target_id));
          if (postMapping) {
            localTargetId = String(postMapping.local_id);
          }
        }
      }
      var likeResult = ctx.db.prepare('INSERT OR IGNORE INTO community_likes (user_id, target_type, target_id, created_at) VALUES (?, ?, ?, ?)').run(
        rl.user_id, rl.target_type, localTargetId, new Date().toISOString()
      );
      if (likeResult.lastInsertRowid) {
        ctx.relaySync.updateWatermark('community_likes', likeResult.lastInsertRowid);
      }
      if (rl.target_type === 'post') {
        ctx.db.prepare('UPDATE community_posts SET like_count = like_count + 1 WHERE id = ?').run(Number(localTargetId));
      } else if (rl.target_type === 'comment') {
        ctx.db.prepare('UPDATE community_comments SET like_count = like_count + 1 WHERE id = ?').run(Number(localTargetId));
      }
    } catch (e) { console.error('[RelayBus] community_event create_like error:', e.message); }
  } else if (cAction === 'delete_post' && payload.post_id) {
    try {
      // Resolve local post ID via mapping
      var delPostId = payload.post_id;
      var delPostCheck = ctx.db.prepare('SELECT id FROM community_posts WHERE id = ?').get(delPostId);
      if (!delPostCheck) {
        var delMapping = ctx.db.prepare('SELECT local_id FROM post_id_mappings WHERE original_id = ?').get(String(delPostId));
        if (delMapping) { delPostId = delMapping.local_id; }
      }
      var commentIds = ctx.db.prepare('SELECT id FROM community_comments WHERE post_id = ?').all(delPostId).map(function(c) { return c.id; });
      if (commentIds.length > 0) {
        var placeholders = commentIds.map(function() { return '?'; }).join(',');
        ctx.db.prepare('DELETE FROM community_likes WHERE target_type = \'comment\' AND target_id IN (' + placeholders + ')').run(commentIds);
      }
      ctx.db.prepare('DELETE FROM community_likes WHERE target_type = \'post\' AND target_id = ?').run(String(delPostId));
      ctx.db.prepare('DELETE FROM community_bookmarks WHERE post_id = ?').run(delPostId);
      ctx.db.prepare('DELETE FROM community_comments WHERE post_id = ?').run(delPostId);
      ctx.db.prepare('DELETE FROM community_posts WHERE id = ?').run(delPostId);
      ctx.db.prepare('DELETE FROM post_id_mappings WHERE local_id = ? OR original_id = ?').run(delPostId, String(payload.post_id));
      ctx.relaySync.recordTombstone('community_posts', delPostId);
    } catch (e) { console.error('[RelayBus] community_event delete_post error:', e.message); }
  } else if (cAction === 'delete_like' && payload.like) {
    var dl = payload.like;
    try {
      var dlTargetId = String(dl.target_id);
      if (dl.target_type === 'post') {
        var dlPostCheck = ctx.db.prepare('SELECT id FROM community_posts WHERE id = ?').get(Number(dl.target_id));
        if (!dlPostCheck) {
          var dlPostMapping = ctx.db.prepare('SELECT local_id FROM post_id_mappings WHERE original_id = ?').get(String(dl.target_id));
          if (dlPostMapping) { dlTargetId = String(dlPostMapping.local_id); }
        }
      }
      var dlResult = ctx.db.prepare('DELETE FROM community_likes WHERE user_id = ? AND target_type = ? AND target_id = ?').run(
        dl.user_id, dl.target_type, dlTargetId
      );
      if (dlResult.changes > 0) {
        if (dl.target_type === 'post') {
          ctx.db.prepare('UPDATE community_posts SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?').run(Number(dlTargetId));
        } else if (dl.target_type === 'comment') {
          ctx.db.prepare('UPDATE community_comments SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?').run(Number(dlTargetId));
        }
      }
    } catch (e) { console.error('[RelayBus] community_event delete_like error:', e.message); }
  } else if (cAction === 'share_post' && payload.post_id) {
    try {
      // Resolve local post ID via mapping
      var sharePostId = payload.post_id;
      var sharePostCheck = ctx.db.prepare('SELECT id FROM community_posts WHERE id = ?').get(sharePostId);
      if (!sharePostCheck) {
        var shareMapping = ctx.db.prepare('SELECT local_id FROM post_id_mappings WHERE original_id = ?').get(String(sharePostId));
        if (shareMapping) { sharePostId = shareMapping.local_id; }
      }
      ctx.db.prepare('UPDATE community_posts SET share_count = share_count + 1 WHERE id = ?').run(sharePostId);
    } catch (e) { console.error('[RelayBus] community_event share_post error:', e.message); }
  }

  // 触发本地广播
  ctx.broadcast(payload);
});

bus.register('community_group_created', function(payload, ctx) {
  try {
    ctx.db.prepare('INSERT OR IGNORE INTO community_groups (id, name, creator_id, created_at) VALUES (?, ?, ?, ?)').run(
      payload.id, payload.name, payload.creator_id, payload.created_at || new Date().toISOString()
    );
  } catch (e) { console.error('[RelayBus] community_group_created error:', e.message); }
  ctx.broadcast({ type: 'community_group_created', id: payload.id, name: payload.name, creator_id: payload.creator_id });
});

// ===================================================================
// 广播通知
// ===================================================================

bus.register('broadcast_event', function(payload, ctx) {
  var bn = payload.notification || {};
  // 系统欢迎语拒收（与 relay-sync 接收侧同防）：对端历史欢迎语不应通过实时通道进来
  var bcContent = bn.content || '';
  if (bcContent.indexOf('欢迎使用 ') === 0 && bcContent.indexOf(' 系统！') === bcContent.length - 4) return;
  try {
    // 内容时间窗去重：admin 路径（routes/admin.js）已先行入库（需要 lastInsertRowid
    // 返回给前端），随后 broadcastToIsland → emitLocal 走到这里若再插一次，会因
    // datetime('now') 与首次插入的时间戳不同而绕开 (content, created_at) 唯一索引，
    // 同一条广播在库里出现两份（超能岛列表重复）。5 分钟内同内容视为同一次广播。
    var winStart = new Date(Date.now() - 5 * 60 * 1000).toISOString().replace('T', ' ').substring(0, 19);
    var bcDup = ctx.db.prepare('SELECT rowid FROM broadcasts WHERE content = ? AND created_at >= ? LIMIT 1').get(
      bcContent, winStart
    );
    if (!bcDup) {
      var bcRes = ctx.db.prepare("INSERT OR IGNORE INTO broadcasts (content, priority, created_at) VALUES (?, ?, datetime('now'))").run(
        bcContent, bn.priority || 'normal'
      );
      // 回填本库 id：前端未读计数（read-state）依赖 id 判重
      if (bcRes && bcRes.lastInsertRowid) bn.id = bcRes.lastInsertRowid;
    }
  } catch (e) { console.error('[RelayBus] broadcast_event error:', e.message); }
  ctx.broadcast({
    type: 'super_island_notification',
    notification: {
      type: 'broadcast',
      id: bn.id,
      content: bn.content,
      priority: bn.priority,
      relayed_from: ctx.sourceServer
    }
  });
});

// ===================================================================
// 消息反应 & 收藏
// ===================================================================

bus.register('message_reaction_added', function(payload, ctx) {
  try {
    ctx.ss.reactionInsert.run(payload.message_id, payload.message_type, payload.user_id, payload.emoji, payload.created_at || new Date().toISOString());
    console.log('[Relay] Synced reaction added');
  } catch (e) { console.error('[RelayBus] message_reaction_added error:', e.message); }
  ctx.broadcast({ type: 'message_reaction_added', message_id: payload.message_id, message_type: payload.message_type, user_id: payload.user_id, emoji: payload.emoji });
});

bus.register('message_reaction_removed', function(payload, ctx) {
  try {
    ctx.db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND message_type = ? AND user_id = ? AND emoji = ?').run(
      payload.message_id, payload.message_type, payload.user_id, payload.emoji
    );
    console.log('[Relay] Synced reaction removed');
  } catch (e) { console.error('[RelayBus] message_reaction_removed error:', e.message); }
  ctx.broadcast({ type: 'message_reaction_removed', message_id: payload.message_id, message_type: payload.message_type, user_id: payload.user_id, emoji: payload.emoji });
});

bus.register('bookmark_updated', function(payload, ctx) {
  try {
    if (payload.action === 'add') {
      ctx.ss.bookmarkInsert.run(payload.user_id, payload.post_id, payload.created_at || new Date().toISOString());
    } else if (payload.action === 'remove') {
      ctx.db.prepare('DELETE FROM community_bookmarks WHERE user_id = ? AND post_id = ?').run(payload.user_id, payload.post_id);
    }
    console.log('[Relay] Synced bookmark:', payload.action, payload.user_id, payload.post_id);
  } catch (e) { console.error('[RelayBus] bookmark_updated error:', e.message); }
  ctx.broadcast({ type: 'bookmark_updated', action: payload.action, user_id: payload.user_id, post_id: payload.post_id });
});

// ===================================================================
// 群组操作
// ===================================================================

bus.register('group_created', function(payload, ctx) {
  try {
    var existingGroup = ctx.stmts.getGroup.get(payload.group_id);
    if (!existingGroup) {
      ctx.stmts.insertGroup.run(payload.group_id, payload.group_name, payload.creator_id, JSON.stringify(payload.member_ids || []));
      ctx.relaySync.updateGroupWatermark();
    }
    var memberIds = payload.member_ids || [];
    for (var i = 0; i < memberIds.length; i++) {
      ctx.sendToClient(memberIds[i], { type: 'group_created', group_id: payload.group_id, group_name: payload.group_name, success: true });
    }
  } catch (e) { console.error('[RelayBus] group_created error:', e.message); }
});

bus.register('group_member_joined', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (group) {
      var members = ctx.parseMembersJson(group.members_json);
      if (members.indexOf(payload.user_id) === -1) {
        members.push(payload.user_id);
        ctx.stmts.updateGroupMembers.run(JSON.stringify(members), payload.group_id);
        ctx.relaySync.updateGroupWatermark();
      }
      for (var i = 0; i < members.length; i++) {
        ctx.sendToClient(members[i], {
          type: 'group_member_joined', group_id: payload.group_id, user_id: payload.user_id,
          invited_by: payload.invited_by || null, group_name: payload.group_name || group.name
        });
      }
    }
  } catch (e) { console.error('[RelayBus] group_member_joined error:', e.message); }
});

bus.register('group_member_left', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (group) {
      var members = ctx.parseMembersJson(group.members_json);
      var idx = members.indexOf(payload.user_id);
      if (idx !== -1) {
        members.splice(idx, 1);
        ctx.stmts.updateGroupMembers.run(JSON.stringify(members), payload.group_id);
        ctx.relaySync.updateGroupWatermark();
      }
      var allNotify = members.slice();
      allNotify.push(payload.user_id);
      for (var i = 0; i < allNotify.length; i++) {
        ctx.sendToClient(allNotify[i], { type: 'group_member_left', group_id: payload.group_id, user_id: payload.user_id });
      }
    }
  } catch (e) { console.error('[RelayBus] group_member_left error:', e.message); }
});

bus.register('group_member_kicked', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (group) {
      var members = ctx.parseMembersJson(group.members_json);
      var idx = members.indexOf(payload.user_id);
      if (idx !== -1) {
        members.splice(idx, 1);
        ctx.stmts.updateGroupMembers.run(JSON.stringify(members), payload.group_id);
        ctx.relaySync.updateGroupWatermark();
      }
      for (var i = 0; i < members.length; i++) {
        ctx.sendToClient(members[i], { type: 'group_member_kicked', group_id: payload.group_id, user_id: payload.user_id, kicked_by: payload.kicked_by });
      }
      ctx.sendToClient(payload.user_id, { type: 'group_member_left', group_id: payload.group_id, user_id: payload.user_id });
    }
  } catch (e) { console.error('[RelayBus] group_member_kicked error:', e.message); }
});

bus.register('group_dissolved', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (group) {
      var members = ctx.parseMembersJson(group.members_json);
      ctx.stmts.deleteGroupMessages.run(payload.group_id);
      ctx.stmts.deleteGroup.run(payload.group_id);
      ctx.relaySync.updateGroupWatermark();
      for (var i = 0; i < members.length; i++) {
        ctx.sendToClient(members[i], { type: 'group_dissolved', group_id: payload.group_id });
      }
    }
  } catch (e) { console.error('[RelayBus] group_dissolved error:', e.message); }
});

bus.register('group_renamed', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (group) {
      ctx.stmts.updateGroupName.run(payload.new_name, payload.group_id);
      ctx.relaySync.updateGroupWatermark();
      var members = ctx.parseMembersJson(group.members_json);
      for (var i = 0; i < members.length; i++) {
        ctx.sendToClient(members[i], { type: 'group_renamed', group_id: payload.group_id, new_name: payload.new_name });
      }
    }
  } catch (e) { console.error('[RelayBus] group_renamed error:', e.message); }
});

bus.register('group_announcement', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (group) {
      ctx.stmts.updateGroupAnnouncement.run(payload.announcement, payload.group_id);
      ctx.relaySync.updateGroupWatermark();
      var members = ctx.parseMembersJson(group.members_json);
      for (var i = 0; i < members.length; i++) {
        ctx.sendToClient(members[i], {
          type: 'group_announcement', group_id: payload.group_id, announcement: payload.announcement,
          announced_by: payload.announced_by, announcement_at: payload.announcement_at
        });
      }
    }
  } catch (e) { console.error('[RelayBus] group_announcement error:', e.message); }
});

// 群资料（管理员 / 入群方式 / 禁言 / 简介）：全量快照同步
bus.register('group_profile_changed', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (!group) return;
    var p = payload.profile || {};
    ctx.db.prepare("UPDATE groups SET join_policy = ?, mute_all = ?, description = ? WHERE id = ?")
      .run(p.join_policy === 'approval' ? 'approval' : 'auto', p.mute_all ? 1 : 0,
        String(p.description || '').substring(0, 200), payload.group_id);
    if (Array.isArray(p.admins)) {
      ctx.db.prepare('DELETE FROM group_admins WHERE group_id = ?').run(payload.group_id);
      var insertAdmin = ctx.db.prepare('INSERT OR IGNORE INTO group_admins (group_id, user_id) VALUES (?, ?)');
      for (var a = 0; a < p.admins.length; a++) {
        var uid = String((p.admins[a] && p.admins[a].user_id) || '');
        if (uid) insertAdmin.run(payload.group_id, uid);
      }
    }
    ctx.relaySync.updateGroupWatermark();
    var members = ctx.parseMembersJson(group.members_json);
    for (var i = 0; i < members.length; i++) {
      ctx.sendToClient(members[i], { type: 'group_profile_changed', group_id: payload.group_id, profile: p });
    }
  } catch (e) { console.error('[RelayBus] group_profile_changed error:', e.message); }
});

// 入群申请：只同步待处理列表，处理完的一方删除后快照会自然清掉对端
bus.register('group_join_requests_changed', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (!group) return;
    var list = Array.isArray(payload.requests) ? payload.requests : [];
    ctx.db.prepare("DELETE FROM group_join_requests WHERE group_id = ? AND status = 'pending'").run(payload.group_id);
    var insert = ctx.db.prepare(
      "INSERT INTO group_join_requests (id, group_id, user_id, invited_by, status, created_at) " +
      "VALUES (?, ?, ?, ?, 'pending', ?)"
    );
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || !r.user_id) continue;
      insert.run(Number(r.id) || null, payload.group_id, String(r.user_id), String(r.invited_by || ''), normalizeSqliteTime(r.created_at));
    }
    var members = ctx.parseMembersJson(group.members_json);
    for (var j = 0; j < members.length; j++) {
      var uid = members[j];
      var manager = group.creator_id === uid || !!ctx.db.prepare('SELECT 1 FROM group_admins WHERE group_id = ? AND user_id = ?').get(payload.group_id, uid);
      if (manager) {
        ctx.sendToClient(uid, { type: 'group_join_requests_changed', group_id: payload.group_id, requests: list });
      }
    }
  } catch (e) { console.error('[RelayBus] group_join_requests_changed error:', e.message); }
});

bus.register('group_invited', function(payload, ctx) {
  try {
    ctx.sendToClient(payload.user_id, {
      type: 'group_invited', group_id: payload.group_id,
      group_name: payload.group_name || '', invited_by: payload.invited_by || ''
    });
  } catch (e) { console.error('[RelayBus] group_invited error:', e.message); }
});

// 多条群公告：按「全量快照」同步，避免中间某条事件丢失导致两端列表不一致。
// 快照里保留公告 id，编辑 / 删除时两端 id 一致，前端无需二次映射。
bus.register('group_announcements_changed', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (!group) return;
    var incoming = Array.isArray(payload.announcements) ? payload.announcements : [];
    var clean = incoming.filter(function(a) {
      return a && typeof a.content === 'string' && a.content.trim();
    }).slice(0, 20);
    // 异常空载荷不覆盖本地数据（例如旧版本对端误发）
    if (!clean.length && incoming.length) return;

    var writeSnapshot = ctx.db.transaction(function() {
      ctx.db.prepare('DELETE FROM group_announcements WHERE group_id = ?').run(payload.group_id);
      var insert = ctx.db.prepare(
        'INSERT OR REPLACE INTO group_announcements ' +
        '(id, group_id, content, created_by, created_by_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      var maxId = 0;
      for (var i = 0; i < clean.length; i++) {
        var a = clean[i];
        var aid = Number(a.id) || 0;
        if (aid > maxId) maxId = aid;
        insert.run(
          aid || null,
          payload.group_id,
          String(a.content).substring(0, 1000),
          String(a.created_by || ''),
          String(a.author_name || a.created_by || ''),
          normalizeSqliteTime(a.created_at),
          a.updated_at ? normalizeSqliteTime(a.updated_at) : null
        );
      }
      // 避免后续本地新建公告复用对端已用过的 id
      if (maxId) {
        ctx.db.prepare("INSERT OR REPLACE INTO sqlite_sequence (name, seq) VALUES ('group_announcements', ?)").run(maxId);
      }
      var latest = ctx.db.prepare(
        'SELECT content, created_at FROM group_announcements WHERE group_id = ? ORDER BY id DESC LIMIT 1'
      ).get(payload.group_id);
      ctx.db.prepare('UPDATE groups SET announcement = ?, announcement_at = ? WHERE id = ?')
        .run(latest ? latest.content : '', latest ? latest.created_at : null, payload.group_id);
    });
    writeSnapshot();

    ctx.relaySync.updateGroupWatermark();
    var members = ctx.parseMembersJson(group.members_json);
    for (var j = 0; j < members.length; j++) {
      ctx.sendToClient(members[j], {
        type: 'group_announcements_changed',
        group_id: payload.group_id,
        action: payload.action || 'updated',
        announcements: clean,
        announcement_id: payload.announcement_id,
        announced_by: payload.announced_by
      });
    }
  } catch (e) { console.error('[RelayBus] group_announcements_changed error:', e.message); }
});

bus.register('group_transferred', function(payload, ctx) {
  try {
    var group = ctx.stmts.getGroup.get(payload.group_id);
    if (group) {
      ctx.stmts.updateGroupCreator.run(payload.new_owner_id, payload.group_id);
      ctx.relaySync.updateGroupWatermark();
      var members = ctx.parseMembersJson(group.members_json);
      for (var i = 0; i < members.length; i++) {
        ctx.sendToClient(members[i], {
          type: 'group_transferred', group_id: payload.group_id,
          old_owner_id: payload.old_owner_id, new_owner_id: payload.new_owner_id
        });
      }
    }
  } catch (e) { console.error('[RelayBus] group_transferred error:', e.message); }
});

bus.register('private_message_read', function(payload, ctx) {
  try {
    // 同上：poll 传输用户不在 clients 里，不能前置判断（否则已读状态不实时）
    ctx.sendToClient(payload.target_user_id, {
      type: 'message_read', reader_id: payload.reader_id, message_ids: payload.message_ids || []
    });
  } catch (e) { console.error('[RelayBus] private_message_read error:', e.message); }
});

// ===================================================================
// 远程管理 & 其他
// ===================================================================

bus.register('remote_admin_action', function(payload, ctx) {
  ctx.emitRelayEvent('remote_admin_action', payload);
});

bus.register('remote_admin_response', function(payload, ctx) {
  ctx.emitRelayEvent('remote_admin_response', payload);
});

bus.register('app_update_available', function(payload, ctx) {
  ctx.broadcast({ type: 'app_update_available', version: payload.version, url: payload.url, notes: payload.notes });
});

// ===================================================================
// 云盘分组分享码同步（跨班级/跨服务器分享码可用）
// ===================================================================

bus.register('cloud_share_code_created', function(payload, ctx) {
  var db = ctx.db;
  if (!db || !payload.share_code || !payload.source_user_id || !payload.folder_name) return;

  // 1. 同步 cloud_folders 记录（源用户的分组 + 分享码）
  var existingFolder = db.prepare('SELECT id FROM cloud_folders WHERE user_id = ? AND name = ?').get(payload.source_user_id, payload.folder_name);
  if (existingFolder) {
    db.prepare('UPDATE cloud_folders SET share_code = ? WHERE id = ?').run(payload.share_code, existingFolder.id);
  } else {
    try {
      db.prepare('INSERT INTO cloud_folders (user_id, name, share_code) VALUES (?, ?, ?)').run(payload.source_user_id, payload.folder_name, payload.share_code);
    } catch (e) {
      // 并发冲突时尝试更新
      try {
        db.prepare('UPDATE cloud_folders SET share_code = ? WHERE user_id = ? AND name = ?').run(payload.share_code, payload.source_user_id, payload.folder_name);
      } catch (e2) { /* ignore */ }
    }
  }

  // 2. 同步文件记录（cloud_files）和文件引用（cloud_user_files）
  // 文件内容通过 Syncthing 同步到磁盘，或通过 peer-fetch 按需拉取
  if (payload.files && payload.files.length > 0) {
    var insertFile = db.prepare('INSERT OR IGNORE INTO cloud_files (hash, owner_user_id, original_name, size, mime_type, storage_path) VALUES (?, ?, ?, ?, ?, ?)');
    var insertFileRef = db.prepare('INSERT OR IGNORE INTO cloud_user_files (user_id, file_hash, display_name, folder) VALUES (?, ?, ?, ?)');
    for (var i = 0; i < payload.files.length; i++) {
      var f = payload.files[i];
      try {
        // 插入文件元数据（文件内容已由 Syncthing 同步或可按 storage_path 直接访问）
        insertFile.run(f.hash, payload.source_user_id, f.display_name, f.size, f.mime_type, f.storage_path);
        // 插入源用户的文件引用（导入时需查询源用户的文件列表）
        insertFileRef.run(payload.source_user_id, f.hash, f.display_name, payload.folder_name);
      } catch (e) { /* 忽略单条错误，继续同步其他文件 */ }
    }
  }

  console.log('[RelayBus] 云盘分享码已同步:', payload.share_code, '文件数:', payload.files ? payload.files.length : 0);
});

console.log('[RelayBus] Registered', Object.keys(bus.registry).length, 'event handlers');
