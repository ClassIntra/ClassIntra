// 学元实时通知（2026-11-15）
// ============================================================
// 转账到账 / 红包被领 / 红包过期退回 —— 这三类事件以前只躺在账本流水里，
// 当事人要主动打开钱包才知道。现在经平台实时总线推给对方：
// WS 在线用户即时送达，长轮询用户由队列在 5 分钟窗口内补偿投递。
//
// 约定：
//   - 事件名统一 xy.* 前缀，客户端 wsManager.subscribe('xy.received', ...) 订阅；
//   - payload 只带展示字段，不带任何余额 —— 余额以账本为准；
//   - 通知失败静默：通知是锦上添花，绝不能影响资金主流程。
//
// 红包服务保持「不发通知」的约定（见 yuanbao.js 文件头）：本模块是平台层通知面，
// 由转账 / 红包领取 / 过期退回三条链路的调用点各自触发。
// 编码约定：var / function

var realtimeBus = require('../utils/realtime-bus');
var db = require('../utils/db');

function userNameOf(uid) {
  var r = db.prepare('SELECT net_name, real_name FROM users WHERE user_id = ?').get(String(uid));
  return r ? (r.net_name || r.real_name || String(uid)) : String(uid);
}

function notify(userId, event, payload) {
  if (!userId) return;
  try {
    realtimeBus.publishToUsers([String(userId)], {
      type: 'extension_event',
      app_name: 'wallet',
      event: event,
      payload: payload || null,
      created_at: new Date().toISOString()
    });
  } catch (e) { /* 通知是尽力而为，不抛 */ }
}

// 转账到账（收款方）。via=chat 时聊天里已有一张转账卡片消息，
// 前端据此对 via=chat 不再弹 toast，避免「卡片 + 提示」双重打扰。
function transferReceived(to, from, amountCent, memo, via) {
  notify(to, 'xy.received', {
    kind: 'transfer',
    amount: Math.round(Number(amountCent) || 0) / 100,
    from: String(from),
    from_name: userNameOf(from),
    note: String(memo || ''),
    via: via === 'chat' ? 'chat' : 'wallet'
  });
}

// 红包被领（通知发送方）。跨班领取时领取人是外班镜像账户，
// 本地查不到名字时调用方可传 claimerName 兜底。
function packetClaimed(senderId, packet, amountCent, claimerId, claimerName) {
  var p = packet || {};
  notify(senderId, 'xy.packet.claimed', {
    kind: 'packet_claim',
    packet_id: p.id,
    note: String(p.note || ''),
    amount: Math.round(Number(amountCent) || 0) / 100,
    claimer: String(claimerId || ''),
    claimer_name: claimerName || userNameOf(claimerId),
    remaining_count: p.remaining_count
  });
}

// 红包过期退回（通知发送方）：「24 小时没人领完」也是一种该被知道的资金变动。
function packetRefunded(senderId, packetId, amountCent, note) {
  notify(senderId, 'xy.packet.refund', {
    kind: 'packet_refund',
    packet_id: packetId,
    note: String(note || ''),
    amount: Math.round(Number(amountCent) || 0) / 100
  });
}

// ---- 待收款转账（2026-11-27）----
// 转账不再即时到账：发起只冻结，收款人点「收款」后才真正入账。
// 三个事件分别对应「有人给你转账 / 对方收了 / 超时退回」，前端据此弹提示并刷新。
function transferIncoming(to, from, amountCent, memo, transferId) {
  notify(to, 'xy.transfer.incoming', {
    kind: 'transfer_incoming',
    transfer_id: Number(transferId) || 0,
    amount: Math.round(Number(amountCent) || 0) / 100,
    from: String(from),
    from_name: userNameOf(from),
    note: String(memo || '')
  });
}

function transferClaimed(senderId, claimerId, amountCent, memo, transferId) {
  notify(senderId, 'xy.transfer.claimed', {
    kind: 'transfer_claimed',
    transfer_id: Number(transferId) || 0,
    amount: Math.round(Number(amountCent) || 0) / 100,
    claimer: String(claimerId || ''),
    claimer_name: userNameOf(claimerId),
    note: String(memo || '')
  });
}

function transferReturned(senderId, transferId, amountCent, memo) {
  notify(senderId, 'xy.transfer.returned', {
    kind: 'transfer_returned',
    transfer_id: Number(transferId) || 0,
    amount: Math.round(Number(amountCent) || 0) / 100,
    note: String(memo || '')
  });
}

module.exports = {
  notify: notify,
  userNameOf: userNameOf,
  transferReceived: transferReceived,
  packetClaimed: packetClaimed,
  packetRefunded: packetRefunded,
  transferIncoming: transferIncoming,
  transferClaimed: transferClaimed,
  transferReturned: transferReturned
};
