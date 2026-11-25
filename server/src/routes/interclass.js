// 班际通道（ClassIntra ↔ ClassIntra，2026-11-24）
//
// 用途：班与班之间的直接服务调用。当前端点：
//   POST /announcements/ingest   跨班公告接收（发布 / 编辑 / 撤回三合一）
//
// 为什么不放进 cluss-bridge：那是 Cluss 项目（独立项目）的服务面，信任域是
// 「Cluss 必须持有 RELAY_SECRET」。班际公告若是用同一个裸密钥头，等于把
// 「伪造任何班的公告」的能力也交给了 Cluss —— 信任域被无谓扩大。班际通道
// 用 cross-pay 同款的 HMAC 载荷签名（canonical = ts|ref|from_server）：
// 密钥不出请求、每个请求独立签名、ts 有 10 分钟新鲜窗防重放旧签名。
//
// 与 cross-pay 同强度约束：
//   1. HMAC 签名验签（timingSafeEqual）+ ts 新鲜窗
//   2. 只动 announcements / announcement_reads 两张表，按 origin 定位对端副本
//   3. ref 幂等：origin = 'interclass:<from_server>:<ref>' 唯一索引；
//      同一 ref 再来一次 = 覆盖更新（源班编辑后重新选人不必换 ref）
//   4. 有上限：标题/正文/名单长度钳制；快页引用按本班注册表过滤
//   5. 受众：源班 audience=all → 本班全班；audience=users → 只保留本班
//      真实账号里的名单成员（外班/镜像账号天然滤掉），名单为空则撤下本班副本
//   6. action=delete：撤下本班副本（源班取消跨班或删除公告时）
//
// 对端登记：server/src/services/peers.js（env WALLET_PEERS 种子 + 往来自学习）。
// RELAY_SECRET 未配置时整条通道拒绝服务（不放行）。

var express = require('express');
var router = express.Router();
var crypto = require('crypto');
var db = require('../utils/db');
var config = require('../config');

var TS_WINDOW_MS = 10 * 60 * 1000;
var MAX_AUDIENCE = 500;

function secret() {
  var s = (config.relay && config.relay.secret) || process.env.RELAY_SECRET || '';
  if (!s) return '';
  return s;
}

function safeEqual(a, b) {
  var ba = Buffer.from(String(a || ''), 'utf8');
  var bb = Buffer.from(String(b || ''), 'utf8');
  if (ba.length !== bb.length) return false;
  try { return crypto.timingSafeEqual(ba, bb); } catch (e) { return false; }
}

function rawSign(text) {
  return crypto.createHmac('sha256', secret()).update(String(text)).digest('hex');
}

// canonical 与发送端（admin.js relayAnnouncementToPeers）必须逐字段一致
function canonical(p) {
  return [String(p.ts || ''), String(p.ref || ''), String(p.from_server || '')].join('|');
}

// 按 ref 找本班已摄取的那一条（origin 唯一索引）。
// 兼容旧版定时发布用的 sched-<id> ref：统一 ref 之后，编辑/撤回仍能对上旧副本，
// 否则旧副本会永远留在对端，成为「删不掉的公告」。
function findIngested(ref, fromServer) {
  var origin = 'interclass:' + fromServer + ':' + ref;
  var row = db.prepare('SELECT id, origin FROM announcements WHERE origin = ?').get(origin);
  if (row) return row;
  return db.prepare('SELECT id, origin FROM announcements WHERE origin = ?')
    .get('interclass:' + fromServer + ':sched-' + ref) || null;
}

function parseAudienceIds(raw) {
  var arr = [];
  try { arr = JSON.parse(raw || '[]'); } catch (e) { arr = []; }
  if (!Array.isArray(arr)) return [];
  var out = [];
  for (var i = 0; i < arr.length && out.length < MAX_AUDIENCE; i++) {
    var uid = typeof arr[i] === 'string' ? arr[i].trim().slice(0, 32) : '';
    if (uid && out.indexOf(uid) === -1) out.push(uid);
  }
  return out;
}

// 把源班名单收敛成本班真实账号：镜像账号（外班同学在本班的占位账号）与
// 根本不存在的学号都滤掉——他们不在这台机器上登录，留着只会污染名单。
function mapAudienceToLocal(ids) {
  var out = [];
  if (!ids.length) return out;
  try {
    var marks = ids.map(function() { return '?'; }).join(',');
    var stmt = db.prepare(
      "SELECT user_id FROM users WHERE IFNULL(password_hash, '') != '' " +
      "AND user_id GLOB '[0-9][0-9][0-9][0-9][0-9][0-9]' AND user_id IN (" + marks + ")"
    );
    var rows = stmt.all.apply(stmt, ids);
    var set = {};
    for (var i = 0; i < rows.length; i++) set[rows[i].user_id] = true;
    // 保持源班的选择顺序，前端展示/已读名单读起来更稳定
    for (var j = 0; j < ids.length; j++) {
      if (set[ids[j]]) out.push(ids[j]);
    }
  } catch (e) {
    return [];
  }
  return out;
}

function broadcastChanged(action, id) {
  try {
    require('../ws/chat-server').broadcast({
      type: 'announcements_changed', action: action,
      id: Number(id), at: new Date().toISOString()
    });
  } catch (e) {}
}

function removeIngested(row) {
  db.prepare('DELETE FROM announcements WHERE id = ?').run(row.id);
  db.prepare('DELETE FROM announcement_reads WHERE announcement_id = ?').run(row.id);
  broadcastChanged('deleted', row.id);
}

router.post('/announcements/ingest', function(req, res) {
  var s = secret();
  if (!s) return res.status(503).json({ code: 503, message: '未配置 RELAY_SECRET，班际通道不可用' });

  var ts = String(req.body.ts || '');
  var ref = String(req.body.ref || '').trim().slice(0, 64);
  var fromServer = String(req.body.from_server || '').trim().slice(0, 32) || 'peer';
  var sig = String(req.body.sig || '');
  var action = req.body.action === 'delete' ? 'delete' : 'upsert';

  // ts 新鲜窗：±10 分钟，堵住旧签名重放
  var tsNum = Number(ts);
  if (!ts || isNaN(tsNum) || Math.abs(Date.now() - tsNum) > TS_WINDOW_MS) {
    return res.status(403).json({ code: 403, message: '签名已过期' });
  }
  if (!safeEqual(rawSign(canonical({ ts: ts, ref: ref, from_server: fromServer })), sig)) {
    return res.status(403).json({ code: 403, message: '签名校验失败' });
  }
  if (!ref) return res.status(400).json({ code: 400, message: 'ref required' });

  // ── 撤回：源班删除公告 / 取消跨班 ──
  if (action === 'delete') {
    var hit = findIngested(ref, fromServer);
    if (!hit) return res.json({ code: 200, message: 'nothing to delete', data: { deleted: false } });
    removeIngested(hit);
    return res.json({ code: 200, message: 'deleted', data: { deleted: true, id: hit.id } });
  }

  // ── 发布 / 编辑覆盖 ──
  var title = String(req.body.title || '').trim().slice(0, 200);
  var content = String(req.body.content || '').slice(0, 2000);
  var type = ['notice', 'homework', 'activity'].indexOf(req.body.type) !== -1 ? req.body.type : 'notice';
  var deadline = String(req.body.deadline || '').trim().slice(0, 32);
  if (deadline && isNaN(new Date(deadline).getTime())) deadline = '';
  var authorRaw = String(req.body.author_name || '').trim().slice(0, 60);
  if (!title) return res.status(400).json({ code: 400, message: 'title required' });

  var audience = req.body.audience === 'users' ? 'users' : 'all';
  var audienceIds = parseAudienceIds(req.body.audience_ids);
  if (audience === 'users') {
    audienceIds = mapAudienceToLocal(audienceIds);
    // 本班没有名单里的任何真实账号 → 这条公告与本班无关。
    // 已有副本要撤掉（源班重新选人后的旧副本），没有就什么都不做。
    if (!audienceIds.length) {
      var stale = findIngested(ref, fromServer);
      if (stale) removeIngested(stale);
      return res.json({ code: 200, message: 'no local audience', data: { skipped: true, deleted: !!stale } });
    }
  } else {
    audienceIds = [];
  }

  var quickpageRegistry = require('../utils/quickpage-registry');
  var qpList = [];
  try {
    var arr = JSON.parse(req.body.quickpages || '[]');
    if (Array.isArray(arr)) qpList = arr;
  } catch (e) {}
  qpList = qpList.filter(function(n) {
    return typeof n === 'string' && n && quickpageRegistry.quickpageExists(n);
  });

  var authorName = ('来自' + fromServer + (authorRaw ? '·' + authorRaw : '')).slice(0, 60);
  var existed = findIngested(ref, fromServer);

  if (existed) {
    // 覆盖更新：正文 / 类型 / 活动页 / 截止 / 受众全部以源班为准；
    // origin 与 created_at 保留（同一份公告的身份不变）。
    db.prepare(
      'UPDATE announcements SET title = ?, content = ?, type = ?, quickpage = ?, quickpages = ?, deadline = ?, audience = ?, audience_ids = ?, author_name = ? WHERE id = ?'
    ).run(title, content, type, qpList[0] || '', JSON.stringify(qpList), deadline, audience, JSON.stringify(audienceIds), authorName, existed.id);
    // 受众收窄后清掉不在新名单里的已读回执（旧收件人的已读不再计入「已读 x/y」）
    if (audience === 'users' && audienceIds.length) {
      try {
        var marks = audienceIds.map(function() { return '?'; }).join(',');
        var delStmt = db.prepare('DELETE FROM announcement_reads WHERE announcement_id = ? AND user_id NOT IN (' + marks + ')');
        delStmt.run.apply(delStmt, [existed.id].concat(audienceIds));
      } catch (e) {}
    }
    broadcastChanged('updated', existed.id);
    return res.json({ code: 200, message: 'updated', data: { id: existed.id, updated: true } });
  }

  var origin = 'interclass:' + fromServer + ':' + ref;
  var result = db.prepare(
    "INSERT INTO announcements (title, content, type, author_id, author_name, pinned, quickpage, quickpages, audience, audience_ids, deadline, origin, created_at) VALUES (?, ?, ?, 'interclass', ?, 0, ?, ?, ?, ?, ?, ?, datetime('now'))"
  ).run(title, content, type, authorName, qpList[0] || '', JSON.stringify(qpList), audience, JSON.stringify(audienceIds), deadline, origin);

  broadcastChanged('created', result.lastInsertRowid);
  res.json({ code: 200, message: 'ok', data: { id: Number(result.lastInsertRowid) } });
});

module.exports = router;
