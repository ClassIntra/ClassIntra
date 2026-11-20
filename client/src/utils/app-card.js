// 通用应用卡片（app_card）
// ============================================================
// 第三方应用把「房间邀请 / 内容分享」做成聊天或社区里的卡片，不再需要宿主为每个
// 应用写一段渲染代码。契约只认这份 payload，宿主按 app 名去已装清单里取图标/名称/路由。
//
// 聊天消息：msg_type = 'app_card'，content = JSON.stringify(payload)
// 社区标记：[ci-card:<base64url(JSON payload)>]
//
// 编码约定：全文件 var / function / 单引号 / 2 空格缩进（Chrome 80 兼容基线）。

var APP_CARD_TYPE = 'app_card';
var APP_CARD_MARKER_RE = /\[ci-card:([A-Za-z0-9_-]+)\]/g;

var APP_CARD_LIMITS = {
  app: 64,
  title: 80,
  subtitle: 120,
  badge: 24,
  actionLabel: 16,
  action: 512,
  expiresAt: 40,
  params: 12,
  paramKey: 32,
  paramValue: 200,
  content: 4096
};

// 旧消息类型 → 通用卡片的兼容映射。
// 这三款应用已经在线上发过大量邀请消息，历史记录必须继续可读；
// 新应用一律发 app_card，不再往这里加条目。
var LEGACY_INVITE_TYPES = {
  gomoku_invite: { app: 'gomoku', label: '五子棋', badge: '对局邀请', actionLabel: '加入对局', invitee: '邀请你加入对局' },
  chess_invite: { app: 'chess', label: '象棋', badge: '对局邀请', actionLabel: '加入对局', invitee: '邀请你加入对局' },
  weiqi_invite: { app: 'weiqi', label: '围棋', badge: '对局邀请', actionLabel: '加入对局', invitee: '邀请你手谈一局' }
};

function clipText(value, max) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  var text = String(value).replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  if (text.length > max) text = text.slice(0, max).trim();
  return text;
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isAppName(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value);
}

// 只允许站内路由：/path?query#hash。禁止 //host、协议、反斜杠与控制字符。
function isInternalPath(value) {
  if (typeof value !== 'string') return false;
  if (value.length === 0 || value.length > APP_CARD_LIMITS.action) return false;
  if (value.charAt(0) !== '/' || value.charAt(1) === '/' || value.charAt(1) === '\\') return false;
  return !/[\\\x00-\x1f\x7f]/.test(value);
}

function sanitizeParams(params) {
  if (!isPlainObject(params)) return null;
  var keys = Object.keys(params);
  var out = {};
  var count = 0;
  for (var i = 0; i < keys.length && count < APP_CARD_LIMITS.params; i++) {
    var key = keys[i];
    if (!/^[A-Za-z0-9_]{1,32}$/.test(key)) continue;
    var raw = params[key];
    var type = typeof raw;
    if (type !== 'string' && type !== 'number' && type !== 'boolean') continue;
    var value = clipText(raw, APP_CARD_LIMITS.paramValue);
    if (!value) continue;
    out[key] = value;
    count++;
  }
  return count ? out : null;
}

function sanitizeAppCard(input) {
  if (!isPlainObject(input)) return null;
  if (!isAppName(input.app)) return null;
  var title = clipText(input.title, APP_CARD_LIMITS.title);
  if (!title) return null;

  var card = { app: input.app, title: title };
  var subtitle = clipText(input.subtitle, APP_CARD_LIMITS.subtitle);
  if (subtitle) card.subtitle = subtitle;
  var badge = clipText(input.badge, APP_CARD_LIMITS.badge);
  if (badge) card.badge = badge;
  var actionLabel = clipText(input.actionLabel, APP_CARD_LIMITS.actionLabel);
  if (actionLabel) card.actionLabel = actionLabel;
  if (isInternalPath(input.action)) card.action = input.action;
  var params = sanitizeParams(input.params);
  if (params) card.params = params;
  var expiresAt = clipText(input.expiresAt, APP_CARD_LIMITS.expiresAt);
  if (expiresAt && !isNaN(Date.parse(expiresAt))) card.expiresAt = expiresAt;
  return card;
}

function queryFromParams(params) {
  if (!params) return '';
  var keys = Object.keys(params);
  var parts = [];
  for (var i = 0; i < keys.length; i++) {
    parts.push(encodeURIComponent(keys[i]) + '=' + encodeURIComponent(params[keys[i]]));
  }
  return parts.length ? '?' + parts.join('&') : '';
}

function pathWithinRoute(action, route) {
  if (!route) return false;
  if (action === route) return true;
  if (action.indexOf(route) !== 0) return false;
  var rest = action.charAt(route.length);
  return rest === '?' || rest === '#' || rest === '/';
}

/**
 * 卡片点击目标：显式 action 优先；否则用应用路由 + params 拼 query。
 * route 未知（应用未安装/停用）时返回空串 —— 卡片仍可展示，但不可跳转。
 * action 必须落在该应用自己的路由前缀下，防止「声称是 A 应用、实际跳 B 页面」。
 */
function buildAppCardAction(card, appRoute) {
  if (!card) return '';
  var route = typeof appRoute === 'string' ? appRoute : '';
  var action = isInternalPath(card.action) ? card.action : '';
  if (action) {
    if (route && !pathWithinRoute(action, route)) return '';
    if (!route) return '';
    return action;
  }
  if (!route) return '';
  return route + queryFromParams(card.params);
}

function isAppCardExpired(card, nowMs) {
  if (!card || !card.expiresAt) return false;
  var at = Date.parse(card.expiresAt);
  if (isNaN(at)) return false;
  return at < (typeof nowMs === 'number' ? nowMs : Date.now());
}

function parseAppCardContent(content) {
  if (typeof content !== 'string' || !content || content.length > APP_CARD_LIMITS.content) return null;
  try { return sanitizeAppCard(JSON.parse(content)); } catch (e) { return null; }
}

// 旧类型（gomoku_invite / chess_invite / weiqi_invite）→ 通用卡片
function legacyInviteCard(type, data) {
  var spec = LEGACY_INVITE_TYPES[type];
  var payload = isPlainObject(data) ? data : {};
  if (!spec) {
    // 历史兜底：早期只有 roomCode、没有 app 字段的邀请都来自五子棋
    if (!payload.roomCode) return null;
    spec = LEGACY_INVITE_TYPES.gomoku_invite;
  }
  var code = String(payload.roomCode || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 12);
  var sender = clipText(payload.senderName, 20) || '同学';
  var card = sanitizeAppCard({
    app: spec.app,
    title: code ? '房间码 ' + code : '对局邀请',
    subtitle: sender + ' ' + spec.invitee,
    badge: spec.badge,
    actionLabel: spec.actionLabel,
    params: code ? { roomCode: code } : null
  });
  return card ? { card: card, fallbackLabel: spec.label } : null;
}

/**
 * 从聊天消息解析卡片。返回 { card, fallbackLabel } 或 null。
 * fallbackLabel 只用于旧类型：应用在接收方未安装时仍能显示「五子棋」这类名字。
 */
function appCardFromMessage(message) {
  if (!message) return null;
  if (message.type === APP_CARD_TYPE) {
    var card = parseAppCardContent(message.content);
    return card ? { card: card, fallbackLabel: '' } : null;
  }
  var data = null;
  try { data = JSON.parse(message.content); } catch (e) { data = null; }
  return legacyInviteCard(message.type, data);
}

// 聊天转发弹窗入口：?forward=<payload>&forwardType=app_card 或旧 forwardType。
// 只认显式类型，避免把带 roomCode 字段的普通转发误判成邀请。
function appCardFromForward(forwardType, data) {
  if (!isPlainObject(data)) return null;
  if (forwardType === APP_CARD_TYPE) {
    var card = sanitizeAppCard(data);
    return card ? { card: card, fallbackLabel: '' } : null;
  }
  if (LEGACY_INVITE_TYPES[forwardType]) return legacyInviteCard(forwardType, data);
  return null;
}

// ---------- 社区标记：base64url(UTF-8 JSON) ----------
function toBase64Url(text) {
  var utf8 = unescape(encodeURIComponent(String(text)));
  var b64 = btoa(utf8);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token) {
  var b64 = String(token).replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  var utf8 = atob(b64);
  return decodeURIComponent(escape(utf8));
}

function encodeAppCardToken(card) {
  var clean = sanitizeAppCard(card);
  if (!clean) return '';
  return toBase64Url(JSON.stringify(clean));
}

function encodeAppCardMarker(card) {
  var token = encodeAppCardToken(card);
  return token ? '[ci-card:' + token + ']' : '';
}

function decodeAppCardMarker(token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  try { return sanitizeAppCard(JSON.parse(fromBase64Url(token))); } catch (e) { return null; }
}

// 把文本里的 [ci-card:...] 交给 replacer(card, token)；非法标记原样保留
function replaceAppCardMarkers(text, replacer) {
  if (typeof text !== 'string' || typeof replacer !== 'function') return String(text || '');
  return text.replace(APP_CARD_MARKER_RE, function(marker, token) {
    var card = decodeAppCardMarker(token);
    return card ? replacer(card, token) : marker;
  });
}

export {
  APP_CARD_TYPE,
  APP_CARD_LIMITS,
  LEGACY_INVITE_TYPES,
  sanitizeAppCard,
  parseAppCardContent,
  appCardFromMessage,
  appCardFromForward,
  legacyInviteCard,
  buildAppCardAction,
  isAppCardExpired,
  isInternalPath,
  encodeAppCardToken,
  encodeAppCardMarker,
  decodeAppCardMarker,
  replaceAppCardMarkers
};