// Relay RPC：在 relay 双向消息通道之上提供「请求-响应」能力
// ============================================================
// 背景（2026-11-30）：8i↔18i 的 HTTP 直连走 wwnet 隧道（172.21.180.x）。
// 隧道欠费后全断，而 8i 是对称 NAT、无公网 IP、无 IPv6 —— HTTP 直连没有备用路径。
// 但 relay（WebSocket）是双向的：18i 主动连 8i 的 10011（实测 317ms），
// 连接建立后两端都能沿同一条 socket 互发消息。
//
// 本模块把 relayBus 的单向 emit 包成 RPC：
//   call(handler, payload) → 发 relay_rpc_request（带 id）→ 等 relay_rpc_response
//   register(handler, fn)  → 收到 request 时调 fn(payload)，回传结果/错误
//
// ⚠️ 安全：relay 是端到端加密的，但请求里带用户身份和资金动作，
//    必须校验：只允许白名单 handler（stock_proxy），且 payload 带 mesh 签名。
//    handler 端复用 xy-mesh 的验签逻辑，不在这里另造轮子。

var crypto = require('crypto');
var relayBus = require('./relay-bus');

var RPC_REQUEST = 'relay_rpc_request';
var RPC_RESPONSE = 'relay_rpc_response';
var DEFAULT_TIMEOUT = 20000;

var pending = {};          // id -> { resolve, reject, timer }
var handlers = {};         // handler name -> function(payload) -> Promise<data>
var idSeq = 0;
var inited = false;

function makeId() {
  idSeq += 1;
  return String(process.pid) + ':' + Date.now().toString(36) + ':' + idSeq;
}

function init() {
  if (inited) return;
  inited = true;

  relayBus.register(RPC_REQUEST, function (payload, ctx) {
    var id = payload && payload.id;
    var name = payload && payload.handler;
    var args = payload && payload.args;
    if (!id || !name) return;
    var fn = handlers[name];
    if (!fn) {
      sendResponse(id, null, 'no handler: ' + name);
      return;
    }
    Promise.resolve()
      .then(function () { return fn(args, ctx); })
      .then(function (data) { sendResponse(id, data, null); },
            function (err) { sendResponse(id, null, String(err && err.message || err)); });
  });

  relayBus.register(RPC_RESPONSE, function (payload) {
    var id = payload && payload.id;
    var p = pending[id];
    if (!p) return;                    // 超时后的迟到响应，丢弃
    clearTimeout(p.timer);
    delete pending[id];
    if (payload.error) p.reject(new Error(payload.error));
    else p.resolve(payload.result);
  });
}

function sendResponse(id, result, error) {
  relayBus.emit(RPC_RESPONSE, { id: id, result: result, error: error });
}

// 注册本地处理器。fn(args, ctx) 可返回 Promise。
function register(name, fn) {
  init();
  handlers[name] = fn;
}

// 发 RPC 请求并等待响应。
function call(name, args, timeoutMs) {
  init();
  var id = makeId();
  var ms = Number(timeoutMs) || DEFAULT_TIMEOUT;
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () {
      delete pending[id];
      reject(new Error('relay rpc timeout (' + ms + 'ms): ' + name));
    }, ms);
    if (timer.unref) timer.unref();
    pending[id] = { resolve: resolve, reject: reject, timer: timer };
    try {
      relayBus.emit(RPC_REQUEST, { id: id, handler: name, args: args });
    } catch (e) {
      clearTimeout(timer);
      delete pending[id];
      reject(e);
    }
  });
}

// 供测试/运维查看挂起请求
function stats() {
  return { pending: Object.keys(pending).length, handlers: Object.keys(handlers) };
}

module.exports = {
  register: register,
  call: call,
  stats: stats,
  RPC_REQUEST: RPC_REQUEST,
  RPC_RESPONSE: RPC_RESPONSE
};
