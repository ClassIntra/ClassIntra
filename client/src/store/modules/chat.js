import Vue from 'vue';
import wsManager from '@/utils/websocket';
import api from '@/utils/api';
// 时间戳归一化比较：created_at 有 SQLite/ISO 两种格式并存，裸 localeCompare 同日内必错序
import { cmpTimeAsc } from '@/utils/time-compare';

var savedPinned = [];
try {
  var stored = localStorage.getItem('classintra_pinned_chats');
  if (stored) {
    savedPinned = JSON.parse(stored);
  }
} catch (e) {
  savedPinned = [];
}

var savedDnd = {};
try {
  var storedDnd = localStorage.getItem('classintra_dnd_settings');
  if (storedDnd) {
    savedDnd = JSON.parse(storedDnd);
  }
} catch (e) {
  savedDnd = {};
}

// 未读计数持久化。
// 背景：unread 原先只存活在内存里，刷新/重新进入应用即归零，
// 与「重新进入还能看到提示」的预期恰好相反 —— 桌面角标刷新就没了，
// 而超能岛的公告却因每次重新拉取而反复出现，两者行为割裂。
// 这里把未读计数落到 localStorage，让「未读」在刷新后保持一致，
// 只有用户真正进入会话时才由 CLEAR_UNREAD 清零。
// 读取时做类型清洗：只接受正整数，脏数据一律丢弃。
var savedUnread = {};
try {
  var storedUnread = localStorage.getItem('classintra_unread_chats');
  if (storedUnread) {
    var parsedUnread = JSON.parse(storedUnread);
    if (parsedUnread && typeof parsedUnread === 'object') {
      var unreadKeys = Object.keys(parsedUnread);
      for (var uk = 0; uk < unreadKeys.length; uk++) {
        var uv = parseInt(parsedUnread[unreadKeys[uk]], 10);
        if (isFinite(uv) && uv > 0) savedUnread[unreadKeys[uk]] = uv;
      }
    }
  }
} catch (e) {
  savedUnread = {};
}

function persistUnread(map) {
  try {
    localStorage.setItem('classintra_unread_chats', JSON.stringify(map || {}));
  } catch (e) {
    // 写入失败（隐私模式/配额满）不阻断业务，未读仅在内存内生效
  }
}

var state = {
  messages: [],
  onlineUsers: [],
  remoteOnlineUsers: [],
  currentChat: 'public',
  chatTabs: 'public',
  privateChats: {},
  groups: [],
  contacts: [],
  unread: savedUnread,
  groupChats: {},
  dndSettings: savedDnd,
  groupMembers: {},
  pinnedChats: savedPinned,
  remotePosts: [],
  _messageIdSet: {},
  _privateMsgIdSet: {},
  _groupMsgIdSet: {},
  _contentDedupSet: {}
};

var getters = {
  currentMessages: function(state) {
    if (state.currentChat === 'public') {
      return state.messages;
    }
    if (state.currentChat.indexOf('group_') === 0 || state.currentChat.indexOf('class_') === 0) {
      return state.groupChats[state.currentChat] || [];
    }
    return state.privateChats[state.currentChat] || [];
  },
  onlineUsers: function(state) {
    return state.onlineUsers;
  },
  contacts: function(state) {
    return state.contacts;
  },
  groups: function(state) {
    return state.groups;
  },
  unread: function(state) {
    return state.unread;
  },
  // 全部会话未读总数。
  // 抽成 getter 而非各处自行遍历：桌面角标（Desktop.vue）与超能岛收起态
  // 都要这个数字，两处各写一遍必然漂移。
  unreadTotal: function(state) {
    var total = 0;
    var keys = Object.keys(state.unread || {});
    for (var i = 0; i < keys.length; i++) {
      var n = parseInt(state.unread[keys[i]], 10);
      if (isFinite(n) && n > 0) total += n;
    }
    return total;
  },
  isDnd: function(state) {
    return function(chatId) {
      return !!state.dndSettings[chatId];
    };
  },
  isPinned: function(state) {
    return function(chatId) {
      return state.pinnedChats.indexOf(chatId) !== -1;
    };
  },
  getGroupMessages: function(state) {
    return function(groupId) {
      return state.groupChats[groupId] || [];
    };
  }
};

var mutations = {
  ADD_MESSAGE: function(state, msg) {
    var msgId = msg.id || msg.message_id;
    var target;
    if (msg.chatId === 'public' || !msg.chatId) {
      target = state.messages;
    } else {
      if (!state.privateChats[msg.chatId]) {
        Vue.set(state.privateChats, msg.chatId, []);
      }
      target = state.privateChats[msg.chatId];
    }
    // ID去重 - 最可靠的去重方式
    if (msgId) {
      var idSet = msg.chatId && msg.chatId !== 'public' ? (state._privateMsgIdSet[msg.chatId] || (Vue.set(state._privateMsgIdSet, msg.chatId, {}))) : state._messageIdSet;
      if (idSet[msgId]) return;
      idSet[msgId] = true;
    }
    var dedupScope = msg.chatId || 'public';
    if (!state._contentDedupSet[dedupScope]) {
      Vue.set(state._contentDedupSet, dedupScope, {});
    }
    // 内容精确去重
    var dedupKey = (msg.sender_id || '') + ':' + (msg.content || '') + ':' + (msg.created_at || '');
    if (dedupKey && state._contentDedupSet[dedupScope][dedupKey]) return;
    // 扫描最近20条消息进行宽松去重（sender_id + content 匹配）
    var looseDedupKey = (msg.sender_id || '') + ':' + (msg.content || '');
    if (looseDedupKey && target.length > 0) {
      var scanStart = Math.max(0, target.length - 20);
      for (var di = target.length - 1; di >= scanStart; di--) {
        var existMsg = target[di];
        var existLooseKey = (existMsg.sender_id || '') + ':' + (existMsg.content || '');
        if (existLooseKey === looseDedupKey) {
          // 找到相同内容消息，更新其ID如果没有服务端ID
          if (msgId && !existMsg._serverId && (existMsg.id !== msgId)) {
            Vue.set(target[di], 'id', msgId);
            Vue.set(target[di], '_serverId', true);
          }
          return;
        }
      }
    }
    if (dedupKey) state._contentDedupSet[dedupScope][dedupKey] = true;
    if (msgId) msg._serverId = true;
    target.push(msg);
    if (target.length > 500) {
      var removed = target.splice(0, target.length - 500);
      var cleanIdSet = (msg.chatId && msg.chatId !== 'public')
        ? (state._privateMsgIdSet[msg.chatId] || {})
        : state._messageIdSet;
      for (var ri = 0; ri < removed.length; ri++) {
        var rid = removed[ri].id || removed[ri].message_id;
        if (rid) { delete cleanIdSet[rid]; }
        var rDedupKey = (removed[ri].sender_id || '') + ':' + (removed[ri].content || '') + ':' + (removed[ri].created_at || '');
        if (rDedupKey && state._contentDedupSet[dedupScope]) { delete state._contentDedupSet[dedupScope][rDedupKey]; }
      }
    }
  },
  SET_MESSAGES: function(state, messages) {
    state.messages = messages;
    state._messageIdSet = {};
    state._contentDedupSet['public'] = {};
    for (var si = 0; si < messages.length; si++) {
      var sid = messages[si].id || messages[si].message_id;
      if (sid) { state._messageIdSet[sid] = true; }
      var sDedupKey = (messages[si].sender_id || '') + ':' + (messages[si].content || '') + ':' + (messages[si].created_at || '');
      if (sDedupKey) { state._contentDedupSet['public'][sDedupKey] = true; }
    }
  },
  UPDATE_MESSAGE_ID: function(state, payload) {
    var oldId = payload.oldId;
    var newId = payload.newId;
    for (var i = 0; i < state.messages.length; i++) {
      var msgId = state.messages[i].id || state.messages[i].message_id;
      var msgTempId = state.messages[i].tempId;
      if (msgId === oldId || msgTempId === oldId) {
        var oldDedupKey = (state.messages[i].sender_id || '') + ':' + (state.messages[i].content || '') + ':' + (state.messages[i].created_at || '');
        state.messages[i]._serverId = true;
        if (state.messages[i].id) state.messages[i].id = newId;
        if (state.messages[i].message_id) state.messages[i].message_id = newId;
        // 服务端已确认：清掉临时 id，否则前端会继续把它当本地临时消息，
        // 发送状态将永远停在 sending（与私聊 REPLACE_TEMP_MESSAGE 的处理保持一致）
        if (msgTempId) Vue.delete(state.messages[i], 'tempId');
        if (state._messageIdSet[newId]) break;
        delete state._messageIdSet[oldId];
        state._messageIdSet[newId] = true;
        if (oldDedupKey && state._contentDedupSet['public']) {
          delete state._contentDedupSet['public'][oldDedupKey];
        }
        var newDedupKey = (state.messages[i].sender_id || '') + ':' + (state.messages[i].content || '') + ':' + (state.messages[i].created_at || '');
        if (newDedupKey && !state._contentDedupSet['public']) {
          Vue.set(state._contentDedupSet, 'public', {});
        }
        if (newDedupKey && state._contentDedupSet['public']) {
          state._contentDedupSet['public'][newDedupKey] = true;
        }
        break;
      }
    }
  },
  UPDATE_GROUP_MESSAGE_ID: function(state, payload) {
    var groupId = payload.groupId;
    var oldId = payload.oldId;
    var newId = payload.newId;
    if (!state.groupChats[groupId]) return;
    var msgs = state.groupChats[groupId];
    var dedupScope = 'group_' + groupId;
    for (var i = 0; i < msgs.length; i++) {
      var msgId = msgs[i].id || msgs[i].message_id;
      var msgTempId = msgs[i].tempId;
      if (msgId === oldId || msgTempId === oldId) {
        var oldDedupKey = (msgs[i].sender_id || '') + ':' + (msgs[i].content || '') + ':' + (msgs[i].created_at || '');
        msgs[i]._serverId = true;
        if (msgs[i].id) msgs[i].id = newId;
        if (msgs[i].message_id) msgs[i].message_id = newId;
        // 服务端已确认：清掉临时 id（原因同 UPDATE_MESSAGE_ID）
        if (msgTempId) Vue.delete(msgs[i], 'tempId');
        if (state._groupMsgIdSet[groupId]) {
          delete state._groupMsgIdSet[groupId][oldId];
          state._groupMsgIdSet[groupId][newId] = true;
        }
        if (oldDedupKey && state._contentDedupSet[dedupScope]) {
          delete state._contentDedupSet[dedupScope][oldDedupKey];
        }
        var newDedupKey = (msgs[i].sender_id || '') + ':' + (msgs[i].content || '') + ':' + (msgs[i].created_at || '');
        if (newDedupKey && !state._contentDedupSet[dedupScope]) {
          Vue.set(state._contentDedupSet, dedupScope, {});
        }
        if (newDedupKey && state._contentDedupSet[dedupScope]) {
          state._contentDedupSet[dedupScope][newDedupKey] = true;
        }
        break;
      }
    }
  },
  SET_ONLINE_USERS: function(state, users) {
    state.onlineUsers = users;
  },
  SET_REMOTE_ONLINE_USERS: function(state, users) {
    state.remoteOnlineUsers = users;
  },
  ADD_REMOTE_ONLINE_USER: function(state, user) {
    var exists = state.remoteOnlineUsers.some(function(u) { return u.user_id === user.user_id; });
    if (!exists) {
      state.remoteOnlineUsers.push(user);
    }
  },
  REMOVE_REMOTE_ONLINE_USER: function(state, userId) {
    state.remoteOnlineUsers = state.remoteOnlineUsers.filter(function(u) {
      return u.user_id !== userId;
    });
  },
  SET_CURRENT_CHAT: function(state, chatId) {
    state.currentChat = chatId;
  },
  SET_CHAT_TABS: function(state, tab) {
    state.chatTabs = tab;
  },
  SET_CONTACTS: function(state, contacts) {
    state.contacts = contacts;
  },
  // 收到/发出消息时同步会话列表摘要与排序时间。
  // 说明：会话列表的预览文案与排序依赖 contact/group 上的 last_message* 字段，
  // 这些字段只在 loadContacts/loadGroups 时刷新，导致"对方发消息但侧栏预览/排序不动"。
  // 该 mutation 让未读之外的两项也能实时更新，避免用户误以为消息没到。
  UPDATE_CHAT_PREVIEW: function(state, payload) {
    var chatId = payload.chatId;
    var isGroup = payload.isGroup;
    var list = isGroup ? state.groups : state.contacts;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var itemId = isGroup ? list[i].group_id : list[i].user_id;
      if (itemId !== chatId) continue;
      var preview = payload.content || '';
      if (preview.length > 60) preview = preview.substring(0, 60);
      Vue.set(list[i], 'last_message', preview);
      Vue.set(list[i], 'last_message_type', payload.msgType || 'text');
      Vue.set(list[i], 'last_message_sender', payload.senderName || '');
      Vue.set(list[i], 'last_message_sender_id', payload.senderId || '');
      Vue.set(list[i], 'last_message_at', payload.createdAt || new Date().toISOString());
      return;
    }
  },
  SET_GROUPS: function(state, groups) {
    state.groups = groups;
  },
  ADD_GROUP: function(state, group) {
    state.groups.push(group);
  },
  // 多条群公告：整组替换服务端快照，同时同步旧字段，兼容只认 announcement 的展示位
  SET_GROUP_ANNOUNCEMENTS: function(state, payload) {
    var list = payload.announcements || [];
    for (var i = 0; i < state.groups.length; i++) {
      if (state.groups[i].group_id !== payload.groupId) continue;
      Vue.set(state.groups[i], 'announcements', list);
      Vue.set(state.groups[i], 'announcement_count', list.length);
      Vue.set(state.groups[i], 'announcement', list.length ? list[0].content : '');
      Vue.set(state.groups[i], 'announcement_at', list.length ? (list[0].created_at || null) : null);
      return;
    }
  },
  SET_GROUP_PROFILE: function(state, payload) {
    if (!payload.profile) return;
    for (var i = 0; i < state.groups.length; i++) {
      if (state.groups[i].group_id !== payload.groupId) continue;
      var p = payload.profile;
      Vue.set(state.groups[i], 'join_policy', p.join_policy || 'auto');
      Vue.set(state.groups[i], 'mute_all', !!p.mute_all);
      Vue.set(state.groups[i], 'description', p.description || '');
      Vue.set(state.groups[i], 'admins', p.admins || []);
      return;
    }
  },
  SET_PRIVATE_MESSAGES: function(state, payload) {
    var existing = state.privateChats[payload.chatId];
    // 合并前记录本地已知的撤回状态，防止历史接口载荷缺失 recalled 时状态回退
    var recalledMap = {};
    if (existing) {
      for (var rk = 0; rk < existing.length; rk++) {
        var rMsgId = existing[rk].id || existing[rk].message_id;
        if (rMsgId && existing[rk].recalled === 1) {
          recalledMap[String(rMsgId)] = 1;
        }
      }
    }
    if (existing && existing.length > 0 && payload.messages && payload.messages.length > 0) {
      var serverMap = {};
      for (var si = 0; si < payload.messages.length; si++) {
        var sid = payload.messages[si].id || payload.messages[si].message_id;
        if (sid) serverMap[String(sid)] = payload.messages[si];
      }
      var merged = payload.messages.slice();
      for (var j = 0; j < existing.length; j++) {
        var exMsg = existing[j];
        var eid = exMsg.id || exMsg.message_id;
        if (eid && serverMap[String(eid)]) continue;
        if (exMsg.tempId) {
          var matched = false;
          for (var mi = 0; mi < payload.messages.length; mi++) {
            if (payload.messages[mi].sender_id === exMsg.sender_id &&
                payload.messages[mi].content === exMsg.content) {
              matched = true;
              break;
            }
          }
          if (matched) continue;
        }
        merged.push(exMsg);
      }
      merged.sort(cmpTimeAsc);
      // 回填本地已撤回标记（历史载荷未携带 recalled 时兜底）
      for (var rb = 0; rb < merged.length; rb++) {
        var mMsgId = merged[rb].id || merged[rb].message_id;
        if (mMsgId && recalledMap[String(mMsgId)] && merged[rb].recalled !== 1) {
          Vue.set(merged[rb], 'recalled', 1);
          Vue.set(merged[rb], 'content', '该消息已撤回');
        }
      }
      Vue.set(state.privateChats, payload.chatId, merged);
    } else {
      var fresh = payload.messages || [];
      for (var rb2 = 0; rb2 < fresh.length; rb2++) {
        var fMsgId = fresh[rb2].id || fresh[rb2].message_id;
        if (fMsgId && recalledMap[String(fMsgId)] && fresh[rb2].recalled !== 1) {
          fresh[rb2].recalled = 1;
          fresh[rb2].content = '该消息已撤回';
        }
      }
      Vue.set(state.privateChats, payload.chatId, fresh);
    }
    if (!state._privateMsgIdSet[payload.chatId]) {
      Vue.set(state._privateMsgIdSet, payload.chatId, {});
    }
    if (!state._contentDedupSet[payload.chatId]) {
      Vue.set(state._contentDedupSet, payload.chatId, {});
    }
    var pmList = state.privateChats[payload.chatId] || [];
    for (var pi = 0; pi < pmList.length; pi++) {
      var pmId = pmList[pi].id || pmList[pi].message_id;
      if (pmId) { state._privateMsgIdSet[payload.chatId][pmId] = true; }
      var pmDedupKey = (pmList[pi].sender_id || '') + ':' + (pmList[pi].content || '') + ':' + (pmList[pi].created_at || '');
      if (pmDedupKey) { state._contentDedupSet[payload.chatId][pmDedupKey] = true; }
    }
  },
  // 未读计数：SET 递增写、CLEAR 归零写，两者都必须落 localStorage。
  // 只写内存的话，刷新后未读清零 —— 用户会看到「刚才明明有红点，进来看就没了」，
  // 而公告类提示却反复出现，体验上自相矛盾。
  SET_UNREAD: function(state, payload) {
    var count = parseInt(payload.count, 10);
    if (!isFinite(count) || count < 0) count = 0;
    Vue.set(state.unread, payload.chatId, count);
    persistUnread(state.unread);
  },
  CLEAR_UNREAD: function(state, chatId) {
    Vue.set(state.unread, chatId, 0);
    persistUnread(state.unread);
  },
  // 一次性清空所有会话未读（登出 / 全部已读场景）
  CLEAR_ALL_UNREAD: function(state) {
    var keys = Object.keys(state.unread);
    for (var i = 0; i < keys.length; i++) {
      Vue.set(state.unread, keys[i], 0);
    }
    persistUnread(state.unread);
  },
  ADD_GROUP_MESSAGE: function(state, payload) {
    if (!state.groupChats[payload.groupId]) {
      Vue.set(state.groupChats, payload.groupId, []);
    }
    var target = state.groupChats[payload.groupId];
    var msgId = payload.message.id || payload.message.message_id;
    // ID去重
    if (msgId) {
      if (!state._groupMsgIdSet[payload.groupId]) { Vue.set(state._groupMsgIdSet, payload.groupId, {}); }
      if (state._groupMsgIdSet[payload.groupId][msgId]) return;
      state._groupMsgIdSet[payload.groupId][msgId] = true;
    }
    var gmDedupKey = (payload.message.sender_id || '') + ':' + (payload.message.content || '') + ':' + (payload.message.created_at || '');
    var gmDedupScope = 'group_' + payload.groupId;
    if (!state._contentDedupSet[gmDedupScope]) {
      Vue.set(state._contentDedupSet, gmDedupScope, {});
    }
    // 内容精确去重
    if (gmDedupKey && state._contentDedupSet[gmDedupScope][gmDedupKey]) return;
    // 扫描最近20条消息进行宽松去重
    var gmLooseKey = (payload.message.sender_id || '') + ':' + (payload.message.content || '');
    if (gmLooseKey && target.length > 0) {
      var gmScanStart = Math.max(0, target.length - 20);
      for (var gdi = target.length - 1; gdi >= gmScanStart; gdi--) {
        var gmExistMsg = target[gdi];
        var gmExistKey = (gmExistMsg.sender_id || '') + ':' + (gmExistMsg.content || '');
        if (gmExistKey === gmLooseKey) {
          if (msgId && !gmExistMsg._serverId && (gmExistMsg.id !== msgId)) {
            Vue.set(target[gdi], 'id', msgId);
            Vue.set(target[gdi], '_serverId', true);
          }
          return;
        }
      }
    }
    if (gmDedupKey) state._contentDedupSet[gmDedupScope][gmDedupKey] = true;
    if (msgId) payload.message._serverId = true;
    target.push(payload.message);
    if (target.length > 500) {
      var removed = target.splice(0, target.length - 500);
      for (var ri = 0; ri < removed.length; ri++) {
        var rid = removed[ri].id || removed[ri].message_id;
        if (rid) { delete state._groupMsgIdSet[payload.groupId][rid]; }
        var rGmDedupKey = (removed[ri].sender_id || '') + ':' + (removed[ri].content || '') + ':' + (removed[ri].created_at || '');
        if (rGmDedupKey && state._contentDedupSet[gmDedupScope]) { delete state._contentDedupSet[gmDedupScope][rGmDedupKey]; }
      }
    }
  },
  ADD_SYSTEM_MESSAGE: function(state, payload) {
    var groupId = payload.groupId;
    var msg = {
      id: 'sys_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
      type: 'system',
      content: payload.content,
      created_at: new Date().toISOString()
    };
    if (!state.groupChats[groupId]) {
      Vue.set(state.groupChats, groupId, []);
    }
    state.groupChats[groupId].push(msg);
  },
  SET_GROUP_MESSAGES: function(state, payload) {
    var existing = state.groupChats[payload.groupId];
    if (existing && existing.length > 0 && payload.messages && payload.messages.length > 0) {
      var serverMap = {};
      for (var si = 0; si < payload.messages.length; si++) {
        var sid = payload.messages[si].id || payload.messages[si].message_id;
        if (sid) serverMap[String(sid)] = payload.messages[si];
      }
      var merged = payload.messages.slice();
      for (var j = 0; j < existing.length; j++) {
        var exMsg = existing[j];
        var eid = exMsg.id || exMsg.message_id;
        if (eid && serverMap[String(eid)]) continue;
        if (exMsg.tempId) {
          var matched = false;
          for (var mi = 0; mi < payload.messages.length; mi++) {
            if (payload.messages[mi].sender_id === exMsg.sender_id &&
                payload.messages[mi].content === exMsg.content) {
              matched = true;
              break;
            }
          }
          if (matched) continue;
        }
        merged.push(exMsg);
      }
      merged.sort(cmpTimeAsc);
      Vue.set(state.groupChats, payload.groupId, merged);
    } else {
      Vue.set(state.groupChats, payload.groupId, payload.messages);
    }
    if (!state._groupMsgIdSet[payload.groupId]) {
      Vue.set(state._groupMsgIdSet, payload.groupId, {});
    }
    var sgmScope = 'group_' + payload.groupId;
    if (!state._contentDedupSet[sgmScope]) {
      Vue.set(state._contentDedupSet, sgmScope, {});
    }
    var gmList = state.groupChats[payload.groupId] || [];
    for (var gi = 0; gi < gmList.length; gi++) {
      var gmId = gmList[gi].id || gmList[gi].message_id;
      if (gmId) { state._groupMsgIdSet[payload.groupId][gmId] = true; }
      var gmDedupKey2 = (gmList[gi].sender_id || '') + ':' + (gmList[gi].content || '') + ':' + (gmList[gi].created_at || '');
      if (gmDedupKey2) { state._contentDedupSet[sgmScope][gmDedupKey2] = true; }
    }
  },
  SET_GROUP_MEMBERS: function(state, payload) {
    Vue.set(state.groupMembers, payload.groupId, payload.members);
  },
  REMOVE_GROUP: function(state, groupId) {
    state.groups = state.groups.filter(function(g) {
      return g.group_id !== groupId;
    });
    Vue.delete(state.groupChats, groupId);
    Vue.delete(state.groupMembers, groupId);
  },
  UPDATE_GROUP: function(state, updatedGroup) {
    for (var i = 0; i < state.groups.length; i++) {
      if (state.groups[i].group_id === updatedGroup.group_id) {
        Vue.set(state.groups, i, Object.assign({}, state.groups[i], updatedGroup));
        break;
      }
    }
  },
  TOGGLE_DND: function(state, payload) {
    Vue.set(state.dndSettings, payload.chatId, payload.enabled);
    try {
      localStorage.setItem('classintra_dnd_settings', JSON.stringify(state.dndSettings));
    } catch (e) {}
  },
  REPLACE_TEMP_MESSAGE: function(state, payload) {
    var msgs = state.privateChats[payload.chatId];
    if (msgs) {
      for (var i = msgs.length - 1; i >= 0; i--) {
        var msgId = msgs[i].id || msgs[i].message_id;
        var msgTempId = msgs[i].tempId;
        if ((msgTempId && msgTempId === payload.tempId) || msgId === payload.tempId) {
          var oldDedupKey = (msgs[i].sender_id || '') + ':' + (msgs[i].content || '') + ':' + (msgs[i].created_at || '');
          msgs[i]._serverId = true;
          Vue.set(msgs[i], 'id', payload.messageId);
          if (msgTempId) Vue.delete(msgs[i], 'tempId');
          var dedupScope = payload.chatId || 'public';
          if (oldDedupKey && state._contentDedupSet[dedupScope]) {
            delete state._contentDedupSet[dedupScope][oldDedupKey];
          }
          var newDedupKey = (msgs[i].sender_id || '') + ':' + (msgs[i].content || '') + ':' + (msgs[i].created_at || '');
          if (newDedupKey && !state._contentDedupSet[dedupScope]) {
            Vue.set(state._contentDedupSet, dedupScope, {});
          }
          if (newDedupKey && state._contentDedupSet[dedupScope]) {
            state._contentDedupSet[dedupScope][newDedupKey] = true;
          }
          break;
        }
      }
    }
  },
  TOGGLE_PIN: function(state, chatId) {
    var idx = state.pinnedChats.indexOf(chatId);
    if (idx !== -1) {
      state.pinnedChats.splice(idx, 1);
    } else {
      state.pinnedChats.push(chatId);
    }
    try {
      localStorage.setItem('classintra_pinned_chats', JSON.stringify(state.pinnedChats));
    } catch (e) {
      // ignore storage errors
    }
  },
  RECALL_MESSAGE: function(state, payload) {
    var chatType = payload.chatType;
    var chatId = payload.chatId;
    var messageId = payload.messageId;
    var messages;
    if (chatType === 'public') {
      messages = state.messages;
    } else if (chatType === 'private') {
      messages = state.privateChats[chatId];
    } else if (chatType === 'group') {
      messages = state.groupChats[chatId];
    }
    if (messages) {
      for (var i = 0; i < messages.length; i++) {
        var mId = messages[i].id || messages[i].message_id;
        if (String(mId) === String(messageId)) {
          Vue.set(messages[i], 'recalled', 1);
          Vue.set(messages[i], 'content', '该消息已撤回');
          break;
        }
      }
    }
  },
  ADD_REMOTE_POST: function(state, post) {
    if (!state.remotePosts) {
      Vue.set(state, 'remotePosts', []);
    }
    state.remotePosts.push(post);
  },
  PREPEND_MESSAGES: function(state, messages) {
    var existing = state.messages || [];
    var existingIds = {};
    for (var i = 0; i < existing.length; i++) {
      existingIds[existing[i].id] = true;
    }
    var toPrepend = [];
    for (var j = 0; j < messages.length; j++) {
      if (!existingIds[messages[j].id]) {
        toPrepend.push(messages[j]);
      }
    }
    state.messages = toPrepend.concat(existing);
  },
  PREPEND_GROUP_MESSAGES: function(state, payload) {
    var existing = state.groupChats[payload.groupId] || [];
    var existingIds = {};
    for (var i = 0; i < existing.length; i++) {
      existingIds[existing[i].id] = true;
    }
    var toPrepend = [];
    for (var j = 0; j < payload.messages.length; j++) {
      if (!existingIds[payload.messages[j].id]) {
        toPrepend.push(payload.messages[j]);
      }
    }
    Vue.set(state.groupChats, payload.groupId, toPrepend.concat(existing));
  }
};

var actions = {
  sendMessage: function(context, msg) {
    var sendData = {
      type: 'text',
      content: msg.content,
      msg_type: msg.msg_type || 'text',
      temp_id: msg.tempId || msg.id || null
    };
    if (msg.reply_to) {
      sendData.reply_to = msg.reply_to;
    }
    var result = wsManager.send(sendData);
    context.commit('ADD_MESSAGE', msg);
    // 透传真实发送结果，供 UI 区分「已发送 / 待补发 / 发送失败」
    return result || 'sent';
  },
  sendPrivateMessage: function(context, msg) {
    var sendData = {
      type: 'private_message',
      target_user_id: msg.chatId,
      content: msg.content,
      msg_type: msg.msg_type || 'text',
      temp_id: msg.tempId || null
    };
    if (msg.reply_to) {
      sendData.reply_to = msg.reply_to;
    }
    var result = wsManager.send(sendData);
    context.commit('ADD_MESSAGE', msg);
    return result || 'sent';
  },
  loadMessages: function(context) {
    return api.get('/chat/messages').then(function(response) {
      context.commit('SET_MESSAGES', response.data.data || []);
    });
  },
  loadContacts: function(context) {
    return api.get('/chat/contacts').then(function(response) {
      context.commit('SET_CONTACTS', response.data.data || []);
    });
  },
  loadGroups: function(context) {
    return api.get('/chat/groups').then(function(response) {
      context.commit('SET_GROUPS', response.data.data || []);
    });
  },
  createGroup: function(context, groupData) {
    return api.post('/chat/groups', {
      group_name: groupData.group_name,
      member_ids: groupData.member_ids
    }).then(function(response) {
      context.commit('ADD_GROUP', response.data.data);
      return response.data.data;
    });
  },
  loadPrivateMessages: function(context, chatId) {
    return api.get('/chat/private/' + chatId).then(function(response) {
      context.commit('SET_PRIVATE_MESSAGES', {
        chatId: chatId,
        messages: response.data.data || []
      });
    });
  },
  sendGroupMessage: function(context, msg) {
    var sendData = {
      type: 'group_message',
      group_id: msg.chatId,
      content: msg.content,
      msg_type: msg.msg_type || 'text',
      temp_id: msg.tempId || msg.id || null
    };
    if (msg.reply_to) {
      sendData.reply_to = msg.reply_to;
    }
    if (msg.mentions && msg.mentions.length) sendData.mentions = msg.mentions;
    if (msg.mention_all) sendData.mention_all = true;
    var result = wsManager.send(sendData);
    context.commit('ADD_GROUP_MESSAGE', {
      groupId: msg.chatId,
      message: msg
    });
    return result || 'sent';
  },
  loadGroupMessages: function(context, groupId) {
    return api.get('/chat/groups/' + groupId + '/messages').then(function(response) {
      var responseData = response.data.data;
      var messages = [];
      if (responseData) {
        messages = responseData.messages || (Array.isArray(responseData) ? responseData : []);
      }
      context.commit('SET_GROUP_MESSAGES', {
        groupId: groupId,
        messages: messages
      });
    });
  },
  loadGroupMembers: function(context, groupId) {
    return api.get('/chat/groups/' + groupId + '/members').then(function(response) {
      var responseData = response.data.data;
      var members = [];
      if (responseData) {
        members = responseData.members || (Array.isArray(responseData) ? responseData : []);
      }
      context.commit('SET_GROUP_MEMBERS', {
        groupId: groupId,
        members: members
      });
    });
  },
  recallMessage: function(context, payload) {
    var messageType = payload.messageType;
    var messageId = payload.messageId;
    var chatId = payload.chatId;
    var groupId = payload.groupId;
    var promise;
    if (messageType === 'public') {
      promise = api.post('/chat/messages/' + messageId + '/recall');
    } else if (messageType === 'private') {
      promise = api.post('/chat/private/' + messageId + '/recall');
    } else if (messageType === 'group') {
      promise = api.post('/chat/groups/' + groupId + '/recall/' + messageId);
    } else {
      return Promise.reject(new Error('无效的消息类型'));
    }
    return promise.then(function() {
      context.commit('RECALL_MESSAGE', {
        chatType: messageType,
        chatId: chatId,
        messageId: messageId
      });
    });
  },
  dissolveGroup: function(context, groupId) {
    wsManager.send({
      type: 'dissolve_group',
      group_id: groupId
    });
  },
  leaveGroup: function(context, payload) {
    var groupId = payload.groupId;
    var newOwnerId = payload.newOwnerId;
    if (newOwnerId) {
      wsManager.send({
        type: 'transfer_group',
        group_id: groupId,
        new_owner_id: newOwnerId
      });
    } else {
      wsManager.send({
        type: 'leave_group',
        group_id: groupId
      });
    }
  },
  inviteToGroup: function(context, payload) {
    wsManager.send({
      type: 'invite_to_group',
      group_id: payload.groupId,
      invite_user_id: payload.userId
    });
  },
  setAnnouncement: function(context, payload) {
    wsManager.send({
      type: 'set_announcement',
      group_id: payload.groupId,
      announcement: payload.announcement
    });
  },
  // 多条群公告：列表走 HTTP，增删改走 WebSocket（真实推送由 https 进程发出）
  loadGroupAnnouncements: function(context, groupId) {
    return api.get('/chat/groups/' + groupId + '/announcements').then(function(response) {
      context.commit('SET_GROUP_ANNOUNCEMENTS', {
        groupId: groupId,
        announcements: (response.data && response.data.data && response.data.data.announcements) || []
      });
    });
  },
  createGroupAnnouncement: function(context, payload) {
    wsManager.send({
      type: 'create_group_announcement',
      group_id: payload.groupId,
      content: payload.content
    });
  },
  updateGroupAnnouncement: function(context, payload) {
    wsManager.send({
      type: 'update_group_announcement',
      group_id: payload.groupId,
      announcement_id: payload.announcementId,
      content: payload.content
    });
  },
  deleteGroupAnnouncement: function(context, payload) {
    wsManager.send({
      type: 'delete_group_announcement',
      group_id: payload.groupId,
      announcement_id: payload.announcementId
    });
  },
  // ===== 完整群聊能力 =====
  setGroupAdmin: function(context, payload) {
    wsManager.send({
      type: 'set_group_admin', group_id: payload.groupId,
      user_id: payload.userId, enabled: !!payload.enabled
    });
  },
  setJoinPolicy: function(context, payload) {
    wsManager.send({ type: 'set_join_policy', group_id: payload.groupId, policy: payload.policy });
  },
  setMuteAll: function(context, payload) {
    wsManager.send({ type: 'set_mute_all', group_id: payload.groupId, enabled: !!payload.enabled });
  },
  updateGroupDescription: function(context, payload) {
    wsManager.send({ type: 'update_group_description', group_id: payload.groupId, description: payload.description });
  },
  requestJoinGroup: function(context, groupId) {
    wsManager.send({ type: 'request_join_group', group_id: groupId });
  },
  handleJoinRequest: function(context, payload) {
    wsManager.send({
      type: 'handle_join_request', group_id: payload.groupId,
      request_id: payload.requestId, approve: !!payload.approve
    });
  },
  loadJoinRequests: function(context, groupId) {
    return api.get('/chat/groups/' + groupId + '/join-requests').then(function(response) {
      return (response.data && response.data.data && response.data.data.requests) || [];
    });
  },
  loadGroupProfile: function(context, groupId) {
    return api.get('/chat/groups/' + groupId + '/profile').then(function(response) {
      var profile = (response.data && response.data.data && response.data.data.profile) || null;
      context.commit('SET_GROUP_PROFILE', { groupId: groupId, profile: profile });
      return profile;
    });
  },
  loadAnnouncementReaders: function(context, groupId) {
    return api.get('/chat/groups/' + groupId + '/announcement-readers').then(function(response) {
      return (response.data && response.data.data) || { total: 0, acknowledged: [], unacknowledged: [] };
    });
  },
  loadGroupNicknames: function(context, groupId) {
    return api.get('/chat/groups/' + groupId + '/group-nickname').then(function(response) {
      return (response.data && response.data.data) || { nickname: '', members: {} };
    });
  },
  setGroupNickname: function(context, payload) {
    return api.post('/chat/groups/' + payload.groupId + '/group-nickname', { nickname: payload.nickname });
  },
  kickMember: function(context, payload) {
    wsManager.send({
      type: 'kick_member',
      group_id: payload.groupId,
      target_user_id: payload.targetUserId
    });
  },
  renameGroup: function(context, payload) {
    wsManager.send({
      type: 'rename_group',
      group_id: payload.groupId,
      new_name: payload.newName
    });
  },
  markRead: function(context, payload) {
    wsManager.send({
      type: 'mark_read',
      target_user_id: payload.targetUserId,
      message_ids: payload.messageIds || []
    });
  }
};

export default {
  namespaced: true,
  state: state,
  getters: getters,
  mutations: mutations,
  actions: actions
};
