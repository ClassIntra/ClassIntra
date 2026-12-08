var WebSocketManager = function() {
  this.ws = null;
  this.url = '';
  this.connected = false;
  this.authenticated = false;
  this.reconnectAttempts = 0;
  this.maxReconnectAttempts = 10;
  this.reconnectDelay = 3000;
  this.heartbeatInterval = 30000;
  this.heartbeatTimer = null;
  this.reconnectTimer = null;
  this.listeners = {};
  this.token = '';
  this._lastConnectedData = null;
  this._intentionalDisconnect = false;
  this._lastPongReceived = true;
  this._offlineQueue = [];
  this._maxOfflineQueue = 50;
  this._connectionState = 'disconnected';
  // 旧版腾讯 X5 / QQ 浏览器经常暴露 WebSocket 对象，但无法稳定完成握手，直接使用 HTTP 长轮询。
  //
  // ⚠️ 2026-12-08 修正：原来的正则里有 `Android.*Version\/4\.`，本意是拦「老的
  // Android 4.x 浏览器」。但 Android **系统 WebView**（UA 带 `; wv`）的标准 UA 就是
  // `... Android 9; CB-C8hPro Build/...; wv) AppleWebKit/537.36 ... Version/4.0 Chrome/89 ...`
  // ——`Version/4.0` 是 WebView 的固定标记，跟 Android 版本毫无关系。
  // 结果：全班 40 台定制平板（CB-C8hPro / CB-C6-STU）全被误判成 X5，构造时就把
  // `_transport` 定成 'poll'，**连一次 WebSocket 握手都不试**，全部压在 5 路并发长轮询上；
  // 长轮询挂起 8~11s，40 台设备把连接池和事件循环占满 → 主线程阻塞 4~6s → 全班卡死。
  // 实测：10001 端口零学生连接，chat/poll 3 分钟内 83 次、52 次超 3s。
  //
  // 现在的判定：只认真正的 X5 内核标记（TBS / MQQBrowser / XWEB），以及 Android 4.x
  // 及更老的真实版本号（`Android 4.` 才降级）。WebView 的 `Version/4.0` 不再误伤。
  var userAgent = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  var isLegacyAndroid = /Android\s+[1-4]\.[0-9]/i.test(userAgent);   // Android ≤ 4.x
  this._x5Browser = /TBS|MQQBrowser|XWEB/i.test(userAgent) || isLegacyAndroid;
  // HTTP 长轮询回退
  this._transport = this._x5Browser ? 'poll' : 'ws';     // 'ws' or 'poll'
  this._pollTimer = null;
  this._pollLastTs = 0;       // 上次 poll 拉到的事件 ts（兼容旧服务端）
  // 上次 poll 拉到的事件序号（主游标，单调递增）。
  // ⚠️ 必须持久化：此前是内存变量，刷新/重新进入 CI 即归零，首次 poll since_seq=0
  // 会把服务端队列里 5 分钟 TTL 内的全部事件（含用户刚看过、刚弹过通知的私聊）重发一遍，
  // 表现为「明明看过了，重新进入又弹通知」。持久化游标后刷新不再重复投递。
  var storedPollSeq = 0;
  try { storedPollSeq = parseInt(localStorage.getItem('classintra_poll_seq'), 10) || 0; } catch (e) {}
  this._pollLastSeq = storedPollSeq;
  this._pollInFlight = false;
  this._pollStopped = false;
  this._pollRetryDelay = 1000; // 错误重试延迟（指数退避，初始 1s，最大 30s）
  this._wsSupported = (typeof WebSocket !== 'undefined');
  // poll 模式下"探回 WS"的定时器：见 _startWsUpgradeProbe
  this._wsUpgradeTimer = null;
};

// ===== WebSocket transport =====

WebSocketManager.prototype.connect = function(url) {
  var self = this;
  // 若已切换到 poll 模式，直接走 poll
  if (self._transport === 'poll') {
    self._startPolling();
    return;
  }
  // 检测浏览器是否支持 WebSocket
  if (!self._wsSupported) {
    console.warn('[WS] WebSocket not supported, falling back to HTTP polling');
    self._switchToPolling();
    return;
  }
  self.url = url || self.url;
  self._intentionalDisconnect = false;
  self._pollStopped = false;
  self.token = localStorage.getItem('token') || '';

  if (self.ws && (self.ws.readyState === WebSocket.CONNECTING || self.ws.readyState === WebSocket.OPEN)) {
    return;
  }

  var wsUrl = self.url;
  if (self.token) {
    var separator = wsUrl.indexOf('?') > -1 ? '&' : '?';
    wsUrl += separator + 'token=' + encodeURIComponent(self.token);
  }

  self.connectTimeout = setTimeout(function() {
    if (!self.connected) {
      console.warn('WebSocket connection timeout');
      self.emit('_wsTimeout', {});
      if (self.ws) {
        self.ws.onclose = null;
        self.ws.close();
        self.ws = null;
      }
      self.scheduleReconnect();
    }
  }, 10000);

  try {
    self.ws = new WebSocket(wsUrl);
  } catch (e) {
    clearTimeout(self.connectTimeout);
    self.scheduleReconnect();
    return;
  }

  self.ws.onopen = function() {
    clearTimeout(self.connectTimeout);
    self.connected = true;
    self._connectionState = 'connected';
    self.emit('_connectionStateChange', { state: 'connected' });
    self.reconnectAttempts = 0;
    // WS 已接管：立刻停掉 HTTP 长轮询。
    // 双通道并行时同一条私聊会被投递两次 —— 表现为「一条消息弹两个通知、
    // 未读数跳 2」，而轮询那一路还在白占服务端 /api/chat/poll 的长连接。
    // 2026-12-07 实测：全班一天仍有 2.8 万次 poll，其中多半是这种残留。
    self._stopWsUpgradeProbe();
    if (self._pollTimer || self._pollInFlight) {
      self._stopPolling();
      self._transport = 'ws';
    }
    self.startHeartbeat();
    self.emit('_wsOpen', {});
    self._sendConnectMessage();
    self._flushOfflineQueue();
  };

  self.ws.onmessage = function(event) {
    try {
      var data = JSON.parse(event.data);
      if (data.type === 'connected') {
        self.authenticated = true;
        self._lastConnectedData = data;
      }
      if (data.type === 'pong') {
        self._lastPongReceived = true;
        return;
      }
      if (data.type) {
        self.emit(data.type, data);
      }
      self.emit('_message', data);
    } catch (e) {}
  };

  self.ws.onclose = function() {
    clearTimeout(self.connectTimeout);
    self.connected = false;
    self._connectionState = 'disconnected';
    self.emit('_connectionStateChange', { state: 'disconnected' });
    self.authenticated = false;
    self.stopHeartbeat();
    self.emit('_wsClose', {});
    // 若已超过最大重试次数，切换到 polling
    if (self.reconnectAttempts >= self.maxReconnectAttempts) {
      console.warn('[WS] Max reconnect attempts reached, switching to HTTP polling');
      self._switchToPolling();
    } else {
      self.scheduleReconnect();
    }
  };

  self.ws.onerror = function() {
    clearTimeout(self.connectTimeout);
    self.emit('_wsError', {});
  };
};

WebSocketManager.prototype.disconnect = function() {
  this.stopHeartbeat();
  if (this.connectTimeout) {
    clearTimeout(this.connectTimeout);
    this.connectTimeout = null;
  }
  if (this.reconnectTimer) {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }
  this._intentionalDisconnect = true;
  if (this.ws) {
    this.ws.onclose = null;
    this.ws.close();
    this.ws = null;
  }
  this._stopPolling();
  this._stopWsUpgradeProbe();
  this.connected = false;
  this.authenticated = false;
};

// 返回值约定：
//   'sent'    —— 已真正写入传输通道（WS 已发出 / HTTP 已发起请求）
//   'queued'  —— 通道未就绪，已进入离线队列，待重连后补发
//   'dropped' —— 通道未就绪且队列已满，消息被丢弃（调用方应提示用户失败）
WebSocketManager.prototype.send = function(data) {
  // WS 模式优先
  if (this._transport === 'ws' && this.ws && this.ws.readyState === WebSocket.OPEN) {
    var payload = typeof data === 'string' ? data : JSON.stringify(data);
    try {
      this.ws.send(payload);
      return 'sent';
    } catch (e) {
      // 发送异常：降级入队，交由重连补发
      if (this._offlineQueue.length < this._maxOfflineQueue) {
        this._offlineQueue.push(data);
        return 'queued';
      }
      return 'dropped';
    }
  }
  // Poll 模式：通过 HTTP 发送
  if (this._transport === 'poll') {
    this._sendViaHttp(data);
    return 'sent';
  }
  // WS 暂未就绪，入队
  if (this._offlineQueue.length < this._maxOfflineQueue) {
    this._offlineQueue.push(data);
    return 'queued';
  }
  return 'dropped';
};

WebSocketManager.prototype._flushOfflineQueue = function() {
  while (this._offlineQueue.length > 0) {
    var data = this._offlineQueue.shift();
    // send() 可能因通道再次断开而把消息重新入队，导致 while 死循环；
    // 这里只在返回值不是 'queued' 时继续，避免同一批消息反复入队-出队空转。
    var r = this.send(data);
    if (r === 'queued') {
      // 已重新入队（或被后续逻辑处理），停止本轮冲刷，等下次连接事件再试
      break;
    }
  }
};

WebSocketManager.prototype.getConnectionState = function() {
  return this._connectionState;
};

WebSocketManager.prototype.on = function(event, callback) {
  if (!this.listeners[event]) {
    this.listeners[event] = [];
  }
  this.listeners[event].push(callback);
};

WebSocketManager.prototype.off = function(event, callback) {
  if (!this.listeners[event]) return;
  if (!callback) {
    this.listeners[event] = [];
    return;
  }
  var idx = this.listeners[event].indexOf(callback);
  if (idx > -1) {
    this.listeners[event].splice(idx, 1);
  }
};

WebSocketManager.prototype.emit = function(event, data) {
  if (!this.listeners[event]) return;
  for (var i = 0; i < this.listeners[event].length; i++) {
    try {
      this.listeners[event][i](data);
    } catch (e) {}
  }
};

WebSocketManager.prototype.startHeartbeat = function() {
  var self = this;
  self.stopHeartbeat();
  self._lastPongReceived = true;
  self.heartbeatTimer = setInterval(function() {
    if (self.ws && self.ws.readyState === WebSocket.OPEN) {
      if (!self._lastPongReceived) {
        console.warn('WebSocket heartbeat: no pong received, reconnecting');
        self.ws.onclose = null;
        self.ws.close();
        self.ws = null;
        self.connected = false;
        self.authenticated = false;
        self.stopHeartbeat();
        self.scheduleReconnect();
        return;
      }
      self._lastPongReceived = false;
      self.send({ type: 'ping' });
    }
  }, self.heartbeatInterval);
};

WebSocketManager.prototype.stopHeartbeat = function() {
  if (this.heartbeatTimer) {
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }
};

WebSocketManager.prototype.scheduleReconnect = function() {
  var self = this;
  if (self._intentionalDisconnect || self.reconnectAttempts >= self.maxReconnectAttempts) {
    // 超过最大重试次数，切换到 polling
    if (self._wsSupported && self._transport === 'ws') {
      console.warn('[WS] Max reconnect attempts reached, switching to HTTP polling');
      self._switchToPolling();
    }
    return;
  }
  self.reconnectAttempts++;
  self._connectionState = 'reconnecting';
  self.emit('_connectionStateChange', { state: 'reconnecting', attempt: self.reconnectAttempts });
  // 抖动：100 台设备同一时刻掉线（PM2 重启 / Wi-Fi 抖动）时，固定延迟会让它们
  // 在同一毫秒一起重连，形成一次小型 DDoS。±25% 抖动把请求摊开在窗口内。
  var base = self.reconnectDelay * Math.min(self.reconnectAttempts, 5);
  var delay = Math.round(base * (0.75 + Math.random() * 0.5));
  self.reconnectTimer = setTimeout(function() {
    self.connect();
  }, delay);
};

WebSocketManager.prototype._sendConnectMessage = function() {
  var token = localStorage.getItem('token') || '';
  var userStr = localStorage.getItem('user') || 'null';
  var user = null;
  try { user = JSON.parse(userStr); } catch (e) {}
  if (token && user && user.user_id) {
    this.send({
      type: 'connect',
      user_id: user.user_id,
      token: token
    });
  }
};

WebSocketManager.prototype.getLastConnectedData = function() {
  return this._lastConnectedData;
};

WebSocketManager.prototype.isReady = function() {
  return this.connected && this.authenticated;
};

WebSocketManager.prototype.ensureConnected = function() {
  var token = localStorage.getItem('token');
  if (!token) return;
  // 已连接但凭据已变（登录 / 切换账号，SPA 内不重载页面）：先断开旧连接，
  // 否则 WS 会继续以旧用户身份收发（跨班登录后尤其明显 —— 新账号的消息会被算到旧账号头上）。
  if (this.connected && this.token && this.token !== token) {
    try { this.disconnect(); } catch (e) {}
  }
  if (this.connected) return;
  this.connect(this._wsEndpointUrl());
};

// 计算 WS 端点。关键（2026-12-07）：
// · http  → ws://host:10001/ws（主实例明文监听）
// · https → wss://host/ws（同源，默认 443；由 app-https 实例的升级代理转发到 10001）
//   此前 https 也硬拼 wss://host:10001 —— TLS 握手打到明文端口必失败，
//   导致全班平板永久退回长轮询（单条 poll 挂 5~26 秒）。
WebSocketManager.prototype._wsEndpointUrl = function() {
  var protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  var host = window.location.hostname;
  if (protocol === 'wss:') return protocol + '//' + host + '/ws';
  var wsPort = window.__WS_PORT__ || '10001';
  return protocol + '//' + host + ':' + wsPort + '/ws';
};

// ===== HTTP 长轮询回退 =====

WebSocketManager.prototype._switchToPolling = function() {
  if (this._transport === 'poll') return;
  this._transport = 'poll';
  // 清理 WS 残留
  if (this.ws) {
    try { this.ws.onclose = null; this.ws.close(); } catch (e) {}
    this.ws = null;
  }
  this.stopHeartbeat();
  this.connected = false;
  this.authenticated = false;
  this._startPolling();
  this._startWsUpgradeProbe();
};

// ===== poll → WS 回升探测 =====
// 历史行为：一旦重连次数耗尽降级到 poll，_transport 就永久是 'poll'，
// 直到用户刷新页面。可 WS 断线往往只是 momentary（服务端重启 / Wi-Fi 抖动），
// 之后整节课都在用长轮询：延迟更高、服务端每台设备都多压一条长连接。
//
// 这里每 60 秒悄悄建一条探测连接，握上手就切回 WS。用独立连接而不是复用
// 主状态机，是为了不惊动 poll 循环 —— 探测失败时学生完全无感。
var WS_UPGRADE_INTERVAL_MS = 60000;
var WS_UPGRADE_TIMEOUT_MS = 5000;
WebSocketManager.prototype._startWsUpgradeProbe = function() {
  var self = this;
  if (self._wsUpgradeTimer) return;
  if (!self._wsSupported) return;
  self._wsUpgradeTimer = setInterval(function() {
    if (self._transport !== 'poll' || self._intentionalDisconnect) return;
    var token = localStorage.getItem('token');
    if (!token) return;   // 未登录不探测：登录后会走正常 ensureConnected
    var probe = null;
    var settled = false;
    var watchdog = null;
    try {
      probe = new WebSocket(self._wsEndpointUrl() + '?token=' + encodeURIComponent(token));
    } catch (e) { return; }
    function settle() {
      if (settled) return true;
      settled = true;
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
      return false;
    }
    watchdog = setTimeout(function() {
      if (settle()) return;
      try { probe.onopen = probe.onerror = null; probe.close(); } catch (e) {}
    }, WS_UPGRADE_TIMEOUT_MS);
    probe.onopen = function() {
      if (settle()) { try { probe.close(); } catch (e) {} return; }
      try { probe.close(); } catch (e) {}
      // 握手成功：切回 WS 通道，让主状态机重新建连（带 connect 消息 / 心跳 / 离线冲刷）
      self._transport = 'ws';
      self._stopWsUpgradeProbe();
      self._stopPolling();
      self.reconnectAttempts = 0;
      self._intentionalDisconnect = false;
      self.connect();
    };
    probe.onerror = function() {
      if (settle()) return;
      try { probe.close(); } catch (e) {}
    };
  }, WS_UPGRADE_INTERVAL_MS);
  if (self._wsUpgradeTimer.unref) self._wsUpgradeTimer.unref();
};

WebSocketManager.prototype._stopWsUpgradeProbe = function() {
  if (this._wsUpgradeTimer) {
    clearInterval(this._wsUpgradeTimer);
    this._wsUpgradeTimer = null;
  }
};

WebSocketManager.prototype._getPollHeaders = function() {
  var token = localStorage.getItem('token') || '';
  return {
    'Content-Type': 'application/json',
    'Authorization': token ? ('Bearer ' + token) : ''
  };
};

WebSocketManager.prototype._startPolling = function() {
  var self = this;
  if (self._pollTimer || self._pollInFlight) return;
  self._pollStopped = false;
  self.token = localStorage.getItem('token') || ''; // 记录当前凭据，供 ensureConnected 做 token 变更比对
  self._pollRetryDelay = 1000; // 重置指数退避延迟
  self._connectionState = 'connecting';
  self.emit('_connectionStateChange', { state: 'connecting', transport: 'poll' });

  // 1. 注册 poller
  fetch('/api/chat/poll/register', {
    method: 'POST',
    headers: self._getPollHeaders(),
    credentials: 'same-origin',
    body: JSON.stringify({})
  }).then(function(response) {
    if (!response.ok) throw new Error('register failed: ' + response.status);
    return response.json();
  }).then(function(result) {
    if (!result || result.code !== 200 || !result.data) {
      throw new Error('register invalid response');
    }
    var data = result.data;
    self._pollLastTs = data.server_time || Date.now();
    // ⚠️ 序号游标不得清零：这是「看过的消息重新进入又弹通知」的直接原因。
    // 此前每次 poll 重连都把 _pollLastSeq 归零，首次 poll since_seq=0 会把服务端
    // 队列中 5 分钟 TTL 内的残留事件（含刚看过并弹过通知的私聊）整批重发。
    // 正确行为：沿用构造时从 localStorage 恢复的游标，只消费真正的增量。
    // 漏投防御：服务端 seq 回退（重启）由下方 cur_seq 检测兜底。
    self._lastConnectedData = data;
    self.authenticated = true;
    self.connected = true;
    self._connectionState = 'connected';
    self.emit('_connectionStateChange', { state: 'connected', transport: 'poll' });
    // 模拟 WS connected 消息
    self.emit('connected', data);
    self.emit('_message', data);
    // 刷新离线队列
    self._flushOfflineQueue();
    // 2. 启动长轮询循环
    self._schedulePoll();
  }).catch(function(err) {
    console.error('[Poll] Register failed:', err.message);
    self.connected = false;
    self.authenticated = false;
    self._connectionState = 'disconnected';
    self.emit('_connectionStateChange', { state: 'disconnected', transport: 'poll', error: err.message });
    // 指数退避重试，最大 30s（带抖动，避免全班同步重试）
    self._pollRetryDelay = Math.min(self._pollRetryDelay * 2, 30000);
    self._pollTimer = setTimeout(function() {
      self._pollTimer = null;
      self._startPolling();
    }, Math.round(self._pollRetryDelay * (0.75 + Math.random() * 0.5)));
  });
};

WebSocketManager.prototype._schedulePoll = function() {
  var self = this;
  if (self._pollStopped) return;
  if (self._pollTimer) return;
  self._pollTimer = setTimeout(function() {
    self._pollTimer = null;
    self._doPoll();
  }, 100 + Math.floor(Math.random() * 150));
};

WebSocketManager.prototype._doPoll = function() {
  var self = this;
  if (self._pollStopped) return;
  if (self._pollInFlight) {
    // 上一次 poll 还在进行，等待后重新调度
    self._pollTimer = setTimeout(function() {
      self._pollTimer = null;
      self._schedulePoll();
    }, 1000);
    return;
  }
  self._pollInFlight = true;
  var url = '/api/chat/poll?since=' + encodeURIComponent(self._pollLastTs) +
            '&since_seq=' + encodeURIComponent(self._pollLastSeq || 0);
  fetch(url, {
    method: 'GET',
    headers: self._getPollHeaders(),
    credentials: 'same-origin'
  }).then(function(response) {
    if (!response.ok) {
      // 401 = 服务端已丢失本用户的 poller 注册（TTL 清理 / 服务端重启）。
      // 只会盲目重试的话将永久 401 死锁：收不到推送、发送被静默丢弃。
      // 触发一次完整的重新 register 后继续正常 poll。
      if (response.status === 401) {
        console.warn('[Poll] 401 (stale poller), re-registering');
        self._pollInFlight = false;
        self._startPolling();
        return null;
      }
      throw new Error('poll failed: ' + response.status);
    }
    return response.json();
  }).then(function(result) {
    if (!result) return; // 401 触发 re-register，本轮回合结束
    if (!result || result.code !== 200 || !result.data) {
      throw new Error('poll invalid response');
    }
    var events = result.data.events || [];
    for (var i = 0; i < events.length; i++) {
      var evt = events[i];
      if (evt.ts && evt.ts > self._pollLastTs) {
        self._pollLastTs = evt.ts;
      }
      // 序号游标优先：不依赖时间戳比较，避免竞态漏投
      if (typeof evt.seq === 'number' && evt.seq > (self._pollLastSeq || 0)) {
        self._pollLastSeq = evt.seq;
      }
      if (evt.event) {
        if (evt.event.type) {
          self.emit(evt.event.type, evt.event);
        }
        self.emit('_message', evt.event);
      }
    }
    // 用服务端回传的 last_seq 推进游标（无事件时保持不变）
    if (typeof result.data.last_seq === 'number' && result.data.last_seq > (self._pollLastSeq || 0)) {
      self._pollLastSeq = result.data.last_seq;
    }
    // 服务端 seq 回退检测：服务端重启且未用时间基 seq 时，当前计数会小于客户端
    // 持久化游标 → 若不重置，客户端将永久过滤掉所有新事件（漏投全部 poll 消息）。
    if (typeof result.data.cur_seq === 'number' && result.data.cur_seq < (self._pollLastSeq || 0)) {
      console.warn('[Poll] Server seq regressed (restart?), resetting cursor:', self._pollLastSeq, '->', result.data.cur_seq);
      self._pollLastSeq = result.data.cur_seq;
    }
    // 持久化游标：刷新/重开后从上次位置继续，不重复投递队列残留事件
    try { localStorage.setItem('classintra_poll_seq', String(self._pollLastSeq || 0)); } catch (e) {}
    // 时间戳仅作兼容兜底（服务端未回传 last_seq 的旧版本）
    if (result.data.last_seq === undefined && result.data.server_time && result.data.server_time > self._pollLastTs) {
      self._pollLastTs = result.data.server_time;
    }
    self._pollInFlight = false;
    // 成功后重置重试延迟
    self._pollRetryDelay = 1000;
    // 短间隔继续 poll
    self._schedulePoll();
  }).catch(function(err) {
    console.error('[Poll] Fetch error:', err.message);
    self._pollInFlight = false;
    // 指数退避：每次失败翻倍延迟，最大 30s（带抖动）
    var delay = Math.round(self._pollRetryDelay * (0.75 + Math.random() * 0.5));
    self._pollRetryDelay = Math.min(self._pollRetryDelay * 2, 30000);
    self._pollTimer = setTimeout(function() {
      self._pollTimer = null;
      self._schedulePoll();
    }, delay);
  });
};

WebSocketManager.prototype._stopPolling = function() {
  this._pollStopped = true;
  if (this._pollTimer) {
    clearTimeout(this._pollTimer);
    this._pollTimer = null;
  }
  // 注销 poller（异步，忽略错误）
  try {
    fetch('/api/chat/poll/unregister', {
      method: 'POST',
      headers: this._getPollHeaders(),
      credentials: 'same-origin',
      body: JSON.stringify({})
    }).catch(function() {});
  } catch (e) {}
};

WebSocketManager.prototype._sendViaHttp = function(data) {
  var self = this;
  var payload = typeof data === 'string' ? data : JSON.stringify(data);
  var body;
  try { body = JSON.parse(payload); } catch (e) { body = { type: 'text', content: payload }; }
  fetch('/api/chat/poll/send', {
    method: 'POST',
    headers: self._getPollHeaders(),
    credentials: 'same-origin',
    body: JSON.stringify(body)
  }).then(function(response) {
    if (!response.ok) throw new Error('send failed: ' + response.status);
    return response.json();
  }).then(function(result) {
    if (!result || result.code !== 200 || !result.data) return;
    var responses = result.data.responses || [];
    for (var i = 0; i < responses.length; i++) {
      var evt = responses[i];
      if (evt && evt.type) {
        self.emit(evt.type, evt);
      }
      self.emit('_message', evt);
    }
  }).catch(function(err) {
    console.error('[Poll] Send error:', err.message);
    // 发送失败：能入队则入队待重试，不能入队则必须回传失败信号。
    // 注意 send() 对本分支返回的是 'sent'（请求已发起，异步结果未定），
    // 因此只能通过事件总线把真实结果告诉上层，由 UI 把消息置为 failed / sending。
    var tempId = body && (body.temp_id || body.tempId) ? (body.temp_id || body.tempId) : null;
    if (self._offlineQueue.length < self._maxOfflineQueue) {
      self._offlineQueue.push(data);
      self.emit('send_queued', { temp_id: tempId, reason: err.message });
    } else {
      self.emit('send_failed', { temp_id: tempId, reason: err.message });
    }
  });
};

// 第三方应用统一使用的全局实时事件 API。
WebSocketManager.prototype.publish = function(event, payload, appName) {
  return fetch('/api/realtime/publish', {
    method: 'POST',
    headers: this._getPollHeaders(),
    credentials: 'same-origin',
    body: JSON.stringify({ event: event, payload: payload, app_name: appName || '' })
  }).then(function(response) {
    if (!response.ok) throw new Error('realtime publish failed: ' + response.status);
    return response.json();
  });
};

WebSocketManager.prototype.subscribe = function(event, callback) {
  var wrapped = function(data) {
    if (data && data.event === event) callback(data.payload, data);
  };
  this.on('extension_event', wrapped);
  return function() { this.off('extension_event', wrapped); }.bind(this);
};

var instance = new WebSocketManager();

var autoConnect = function() {
  var token = localStorage.getItem('token');
  if (token && !instance.connected) {
    instance.connect(instance._wsEndpointUrl());
  }
};

if (typeof window !== 'undefined') {
  // 首连也加抖动：全班同时开机时不要让 100 个 WS 握手挤在同一毫秒
  var initialDelay = 100 + Math.floor(Math.random() * 1200);
  if (document.readyState === 'complete') {
    setTimeout(autoConnect, initialDelay);
  } else {
    window.addEventListener('load', function() {
      setTimeout(autoConnect, initialDelay);
    });
  }
}

export default instance;
export { autoConnect };
