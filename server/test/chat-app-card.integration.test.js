// 聊天 app_card 端到端：合法卡片按 app_card 落库；非法卡片降级为 text；
// 旧棋类邀请类型（gomoku_invite 等）继续接受。与 gomoku WS 集成测试同一套
// 临时 DB + 临时端口启动方式，不触碰真实数据库。
var test = require('node:test');
var assert = require('node:assert/strict');
var childProcess = require('node:child_process');
var fs = require('node:fs');
var os = require('node:os');
var path = require('node:path');
var WebSocket = require('ws');

var serverDir = path.resolve(__dirname, '..');
var projectDir = path.resolve(serverDir, '..');
var tempDir;
var child;
var childError = '';
var baseUrl = 'http://127.0.0.1:19111';
var wsUrl = 'ws://127.0.0.1:19112/ws';
var token = '';
var userId = '';

function request(route, options) {
  return fetch(baseUrl + route, options || {}).then(async function(response) {
    var contentType = response.headers.get('content-type') || '';
    var body = contentType.indexOf('application/json') !== -1
      ? await response.json()
      : await response.text();
    return { response: response, body: body };
  });
}

function waitForHealth() {
  return new Promise(async function(resolve, reject) {
    var lastError;
    for (var i = 0; i < 80; i++) {
      try {
        var result = await request('/api/system/health');
        if (result.response.status === 200 && result.body.code === 200) return resolve();
      } catch (error) {
        lastError = error;
      }
      await new Promise(function(done) { setTimeout(done, 100); });
    }
    reject(lastError || new Error(childError || '服务未启动'));
  });
}

function openClient() {
  return new Promise(function(resolve, reject) {
    var socket = new WebSocket(wsUrl, { headers: { authorization: 'Bearer ' + token } });
    var messages = [];
    var timer = setTimeout(function() { socket.close(); reject(new Error('WebSocket 连接超时')); }, 5000);
    socket.on('open', function() {
      socket.send(JSON.stringify({ type: 'connect', user_id: userId, token: token }));
    });
    socket.on('message', function(raw) {
      var message = JSON.parse(raw.toString());
      messages.push(message);
      if (message.type === 'connected') {
        clearTimeout(timer);
        resolve({ socket: socket, messages: messages, history: message.history || [] });
      }
    });
    socket.on('error', reject);
  });
}

function waitForMessage(socket, type, match) {
  return new Promise(function(resolve, reject) {
    var timer = setTimeout(function() { reject(new Error('未收到 ' + type)); }, 5000);
    function onMessage(raw) {
      var message = JSON.parse(raw.toString());
      if (message.type === type && (!match || match(message))) {
        clearTimeout(timer);
        socket.off('message', onMessage);
        resolve(message);
      }
    }
    socket.on('message', onMessage);
  });
}

test.before(async function() {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'classintra-chat-appcard-'));
  child = childProcess.spawn(process.execPath, ['src/app.js'], {
    cwd: serverDir,
    env: Object.assign({}, process.env, {
      JWT_SECRET: 'chat-appcard-test-secret',
      DEV_PASSWORD: 'TestPass123',
      DB_PATH: path.join(tempDir, 'classintra.db'),
      PORT: '19111',
      WS_PORT: '19112',
      RELAY_PORT: '19113',
      NODE_ENV: 'test'
    }),
    stdio: ['ignore', 'ignore', 'pipe']
  });
  child.stderr.on('data', function(chunk) { childError += chunk.toString(); });
  await waitForHealth();
  var login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ account: '999999', password: 'TestPass123' })
  });
  assert.equal(login.response.status, 200);
  token = login.body.data.token;
  userId = login.body.data.user_info.user_id;
});

test.after(async function() {
  if (child && !child.killed) {
    child.kill('SIGTERM');
    await new Promise(function(resolve) { setTimeout(resolve, 500); });
  }
  if (tempDir) {
    try { fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) {}
  }
});

test('合法 app_card 按 app_card 落库', async function() {
  var client = await openClient();
  var socket = client.socket;
  var card = { app: 'gomoku', title: '房间码 7F3K', subtitle: '测试用户 邀请你加入对局', badge: '对局邀请', actionLabel: '加入对局', params: { roomCode: '7F3K' } };
  socket.send(JSON.stringify({ type: 'text', msg_type: 'app_card', content: JSON.stringify(card), temp_id: 't1' }));
  var sent = await waitForMessage(socket, 'message_sent', function(m) { return m.temp_id === 't1'; });
  assert.equal(sent.success, true);
  socket.close();

  var again = await openClient();
  var found = (again.history || []).filter(function(m) { return m.sender_id === userId && m.type === 'app_card'; });
  assert.equal(found.length, 1);
  var parsed = JSON.parse(found[0].content);
  assert.equal(parsed.app, 'gomoku');
  assert.equal(parsed.title, '房间码 7F3K');
  again.socket.close();
});

test('非法 app_card 降级为 text', async function() {
  var client = await openClient();
  var socket = client.socket;
  // 大写 app 不匹配 ^[a-z0-9] 开头规则，且缺 title
  socket.send(JSON.stringify({ type: 'text', msg_type: 'app_card', content: JSON.stringify({ app: 'GOMOKU', badge: 'x' }), temp_id: 't2' }));
  var sent = await waitForMessage(socket, 'message_sent', function(m) { return m.temp_id === 't2'; });
  assert.equal(sent.success, true);
  socket.close();

  var again = await openClient();
  var found = (again.history || []).filter(function(m) { return m.sender_id === userId && m.content.indexOf('"GOMOKU"') !== -1; });
  assert.equal(found.length, 1);
  assert.equal(found[0].type, 'text');
  again.socket.close();
});

test('旧棋类邀请类型继续接受', async function() {
  var client = await openClient();
  var socket = client.socket;
  socket.send(JSON.stringify({ type: 'text', msg_type: 'gomoku_invite', content: JSON.stringify({ app: 'gomoku', roomCode: 'TEST1', senderName: '测试用户' }), temp_id: 't3' }));
  var sent = await waitForMessage(socket, 'message_sent', function(m) { return m.temp_id === 't3'; });
  assert.equal(sent.success, true);
  socket.close();

  var again = await openClient();
  var found = (again.history || []).filter(function(m) { return m.sender_id === userId && m.type === 'gomoku_invite'; });
  assert.equal(found.length, 1);
  var parsed = JSON.parse(found[0].content);
  assert.equal(parsed.roomCode, 'TEST1');
  again.socket.close();
});
