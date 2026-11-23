// 班际通道（ClassIntra ↔ ClassIntra，2026-11-24）
//
// 用途：班与班之间的直接服务调用。当前端点：
//   POST /announcements/ingest   跨班公告接收（选人发送不跨班，v1 一律全班广播）
//
// 为什么不放进 cluss-bridge：那是 Cluss 项目（独立项目）的服务面，信任域是
// 「Cluss 必须持有 RELAY_SECRET」。班际公告若是用同一个裸密钥头，等于把
// 「伪造任何班的公告」的能力也交给了 Cluss —— 信任域被无谓扩大。班际通道
// 用 cross-pay 同款的 HMAC 载荷签名（canonical = ts|ref|from_server）：
// 密钥不出请求、每个请求独立签名、ts 有 10 分钟新鲜窗防重放旧签名。
//
// 与 cross-pay 同强度约束：
//   1. HMAC 签名验签（timingSafeEqual）+ ts 新鲜窗
//   2. 只动 announcements 表、只 INSERT（不改/不删任何既有行）
//   3. ref 幂等：origin = 'interclass:<from_server>:<ref>' 唯一索引，重放返回原 id
//   4. 有上限：标题/正文/名单长度钳制；快页引用按本班注册表过滤
//      （对端注册的页面名在本班未必存在，留着只会退化）
//
// 对端登记：server/src/services/peers.js（env WALLET_PEERS 种子 + 往来自学习）。
// RELAY_SECRET 未配置时整条通道拒绝服务（不放行）。

var express = require('express');
var router = express.Router();
var crypto = require('crypto');
var db = require('../utils/db');
var config = require('../config');

var TS_WINDOW_MS = 10 * 60 * 1000;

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

router.post('/announcements/ingest', function(req, res) {
  var s = secret();
  if (!s) return res.status(503).json({ code: 503, message: '未配置 RELAY_SECRET，班际通道不可用' });

  var ts = String(req.body.ts || '');
  var ref = String(req.body.ref || '').trim().slice(0, 64);
  var fromServer = String(req.body.from_server || '').trim().slice(0, 32) || 'peer';
  var sig = String(req.body.sig || '');

  // ts 新鲜窗：±10 分钟，堵住旧签名重放
  var tsNum = Number(ts);
  if (!ts || isNaN(tsNum) || Math.abs(Date.now() - tsNum) > TS_WINDOW_MS) {
    return res.status(403).json({ code: 403, message: '签名已过期' });
  }
  if (!safeEqual(rawSign(canonical({ ts: ts, ref: ref, from_server: fromServer })), sig)) {
    return res.status(403).json({ code: 403, message: '签名校验失败' });
  }

  var title = String(req.body.title || '').trim().slice(0, 200);
  var content = String(req.body.content || '').slice(0, 2000);
  var type = ['notice', 'homework', 'activity'].indexOf(req.body.type) !== -1 ? req.body.type : 'notice';
  var deadline = String(req.body.deadline || '').trim().slice(0, 32);
  if (deadline && isNaN(new Date(deadline).getTime())) deadline = '';
  var authorRaw = String(req.body.author_name || '').trim().slice(0, 60);
  if (!title) return res.status(400).json({ code: 400, message: 'title required' });
  if (!ref) return res.status(400).json({ code: 400, message: 'ref required' });
  var origin = 'interclass:' + fromServer + ':' + ref;

  var existed = db.prepare('SELECT id FROM announcements WHERE origin = ?').get(origin);
  if (existed) {
    // 重放（发送端超时重试等）：幂等返回原 id，不重复落库
    return res.json({ code: 200, message: 'already ingested', data: { id: existed.id, deduped: true } });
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
  var result = db.prepare(
    "INSERT INTO announcements (title, content, type, author_id, author_name, pinned, quickpage, quickpages, audience, audience_ids, deadline, origin, created_at) VALUES (?, ?, ?, 'interclass', ?, 0, ?, ?, 'all', '[]', ?, ?, datetime('now'))"
  ).run(title, content, type, authorName, qpList[0] || '', JSON.stringify(qpList), deadline, origin);

  try {
    require('../ws/chat-server').broadcast({
      type: 'announcements_changed', action: 'created',
      id: Number(result.lastInsertRowid), at: new Date().toISOString()
    });
  } catch (e) {}

  res.json({ code: 200, message: 'ok', data: { id: Number(result.lastInsertRowid) } });
});

module.exports = router;
