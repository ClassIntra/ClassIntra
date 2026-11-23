// 通用应用卡片 UI 探针：聊天渲染 / 转发弹窗 / 社区渲染与点击。
// 无需开发者密码：注入签名 JWT（仅内存，不落盘），拦截 /api/market/installed
// 返回固定三款棋类应用，其余请求走真实服务；不发送任何聊天消息（无副作用）。
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const BASE = 'http://127.0.0.1:9001';
const OUT = join(tmpdir(), 'ci-app-card');
mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9423;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
if (!SECRET) { console.error('未找到 JWT_SECRET'); process.exit(1); }
const ME = '999999';
const token = jwt.sign({ user_id: ME, is_admin: 1, is_class_admin: 1, role: 'admin' }, SECRET, { expiresIn: '1h' });

const icon = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><rect width="44" height="44" fill="#3b82f6"/></svg>');
const INSTALLED = [
  { name: 'gomoku', label: '五子棋', icon, color: '#e94f37', route: '/gomoku', enabled: true },
  { name: 'chess', label: '象棋', icon, color: '#b45309', route: '/chess', enabled: true },
  { name: 'weiqi', label: '围棋', icon, color: '#111827', route: '/weiqi', enabled: true }
];

const b64url = (obj) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
const marker = (card) => '[ci-card:' + b64url(card) + ']';

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-app-card-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let page = null;
for (let i = 0; i < 60; i++) { try { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; } catch {} await sleep(400); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map(); const errors = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); return; }
  if (m.method === 'Fetch.requestPaused') {
    const url = m.params.request.url;
    let body = null;
    if (url.indexOf('/api/market/installed') !== -1) body = { code: 200, data: { apps: INSTALLED } };
    else if (url.indexOf('/api/market/dev-preview') !== -1) body = { code: 200, data: { apps: [] } };
    if (body) {
      send('Fetch.fulfillRequest', {
        requestId: m.params.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
        body: Buffer.from(JSON.stringify(body)).toString('base64')
      }).catch(() => {});
    } else {
      send('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {});
    }
  } else if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception || {}).description || 'exc');
};
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const evalJS = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
};
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); const p = join(OUT, n); writeFileSync(p, Buffer.from(s.data, 'base64')); return p; };
let pass = 0, fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok ? '' : ' → got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)));
};

await send('Page.enable'); await send('Runtime.enable');
try { await send('Fetch.enable', { patterns: [{ urlPattern: '*api/market/installed*', requestStage: 'Request' }, { urlPattern: '*api/market/dev-preview*', requestStage: 'Request' }] }); } catch (e) {}
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}` });

// ---------- 1. 聊天：渲染 + 点击 ----------
const goodCard = { app: 'gomoku', title: '房间码 7F3K', subtitle: '小明 邀请你加入对局', badge: '对局邀请', actionLabel: '加入对局', action: '/gomoku?roomCode=7F3K' };
const weiqiCard = { app: 'weiqi', title: '房间码 WN01', subtitle: '小红 邀请你手谈一局', badge: '对局邀请', params: { roomCode: 'WN01' } };
const expiredCard = { app: 'gomoku', title: '过期邀请', subtitle: '早已结束', badge: '对局邀请', expiresAt: '2020-01-01T00:00:00Z' };
const unknownCard = { app: 'nosuchapp', title: '未知应用卡片', badge: '分享' };

await send('Page.navigate', { url: BASE + '/chat' });
await sleep(7000);
await evalJS(`(function(){
  var page = document.querySelector('.chat-page'); var vm = page && page.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  if (!vm) throw new Error('chat vm 未找到');
  var now = Date.now();
  var list = [
    { id: 9300001, message_id: 9300001, sender_id: 'u1', sender_name: '甲', content: ${JSON.stringify(JSON.stringify(goodCard))}, type: 'app_card', created_at: new Date(now - 60000).toISOString(), recalled: 0 },
    { id: 9300002, message_id: 9300002, sender_id: 'u1', sender_name: '甲', content: JSON.stringify(${JSON.stringify(weiqiCard)}), type: 'app_card', created_at: new Date(now - 50000).toISOString(), recalled: 0 },
    { id: 9300003, message_id: 9300003, sender_id: 'u2', sender_name: '乙', content: JSON.stringify({ app: 'gomoku', roomCode: 'AB12', senderName: '乙' }), type: 'gomoku_invite', created_at: new Date(now - 40000).toISOString(), recalled: 0 },
    { id: 9300004, message_id: 9300004, sender_id: 'u2', sender_name: '乙', content: JSON.stringify(${JSON.stringify(expiredCard)}), type: 'app_card', created_at: new Date(now - 30000).toISOString(), recalled: 0 },
    { id: 9300005, message_id: 9300005, sender_id: 'u2', sender_name: '乙', content: JSON.stringify(${JSON.stringify(unknownCard)}), type: 'app_card', created_at: new Date(now - 20000).toISOString(), recalled: 0 }
  ];
  vm.$store.commit('chat/SET_MESSAGES', list);
  try { vm.$store.state.auth.user = { user_id: '${ME}', net_name: '我', is_admin: 1, role: 'admin' }; } catch (e) {}
  vm.renderWindowSize = 80;
  window.__vm = vm;
  return true;
})()`);
await sleep(800);

const chatRes = await evalJS(`(function(){
  var vm = window.__vm;
  function pick(id){
    var el = document.querySelector('[data-msg-id="' + id + '"]');
    if (!el) return null;
    var card = el.querySelector('.bubble-app-card');
    if (!card) return { missing: true, html: el.innerHTML.slice(0, 120) };
    var label = card.querySelector('.forward-label');
    var badge = card.querySelector('.app-card-badge');
    var title = card.querySelector('.forward-title');
    var meta = card.querySelector('.forward-meta');
    var action = card.querySelector('.forward-action');
    return {
      label: label ? label.textContent.trim() : '',
      badge: badge ? badge.textContent.trim() : '',
      title: title ? title.textContent.trim() : '',
      meta: meta ? meta.textContent.trim() : '',
      action: action ? action.textContent.trim() : '',
      disabled: card.className.indexOf('bubble-app-card--disabled') !== -1,
      hasLabelIcon: !!card.querySelector('.app-card-label-icon'),
      hasTileImg: !!card.querySelector('.app-card-tile img')
    };
  }
  return { c1: pick(9300001), c2: pick(9300002), c3: pick(9300003), c4: pick(9300004), c5: pick(9300005) };
})()`);

console.log('=== 聊天卡片渲染 ===');
check('app_card 名称+徽标', [chatRes.c1.label.indexOf('五子棋') !== -1, chatRes.c1.badge], [true, '对局邀请']);
check('app_card 标题/副标题/动作', [chatRes.c1.title, chatRes.c1.meta.indexOf('小明 邀请你加入对局') !== -1, chatRes.c1.action.indexOf('加入对局') !== -1], ['房间码 7F3K', true, true]);
check('app_card 有应用图标、可点', [chatRes.c1.hasLabelIcon, chatRes.c1.hasTileImg, chatRes.c1.disabled], [true, true, false]);
check('无 action 时按路由+params 派生', [chatRes.c2.label.indexOf('围棋') !== -1, chatRes.c2.title], [true, '房间码 WN01']);
check('旧 gomoku_invite 走兼容适配器', [chatRes.c3.label.indexOf('五子棋') !== -1, chatRes.c3.badge, chatRes.c3.title, chatRes.c3.action.indexOf('加入对局') !== -1], [true, '对局邀请', '房间码 AB12', true]);
check('过期卡片显示已过期且不可点', [chatRes.c4.action.indexOf('已过期') !== -1, chatRes.c4.disabled], [true, true]);
check('未安装应用显示应用未安装且不可点', [chatRes.c5.action.indexOf('应用未安装') !== -1, chatRes.c5.disabled], [true, true]);

const clickRes = await evalJS(`(function(){
  var vm = window.__vm;
  var got = [];
  var orig = vm.$router.push;
  vm.$router.push = function(to){ got.push(typeof to === 'string' ? to : JSON.stringify(to)); return Promise.resolve(); };
  var card = document.querySelector('[data-msg-id="9300001"] .bubble-app-card');
  card.click();
  var expCard = document.querySelector('[data-msg-id="9300004"] .bubble-app-card');
  expCard.click();
  var unknown = document.querySelector('[data-msg-id="9300005"] .bubble-app-card');
  unknown.click();
  vm.$router.push = orig;
  return got;
})()`);
console.log('=== 聊天卡片点击 ===');
check('点击已装卡片跳到对应应用路由', clickRes, ['/gomoku?roomCode=7F3K']);
await shot('chat-app-card.png');

// ---------- 2. 聊天：转发弹窗 ----------
const fwdUrl = BASE + '/chat?forward=' + encodeURIComponent(JSON.stringify(goodCard)) + '&forwardType=app_card';
await send('Page.navigate', { url: fwdUrl });
await sleep(7000);
const fwdRes = await evalJS(`(function(){
  var page = document.querySelector('.chat-page'); var vm = page && page.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  if (!vm) return { missing: true };
  return {
    showModal: !!vm.showForwardModal,
    type: vm.pendingForwardType,
    cardTitle: vm.pendingAppCard ? vm.pendingAppCard.title : '',
    typeLabel: vm.forwardModalTypeLabel,
    hasTargets: document.querySelectorAll('.forward-target-item').length > 0
  };
})()`);
console.log('=== 转发弹窗（?forward&forwardType=app_card） ===');
check('弹窗打开且类型为 app_card', [fwdRes.showModal, fwdRes.type], [true, 'app_card']);
check('卡片标题与类型标签正确', [fwdRes.cardTitle, fwdRes.typeLabel], ['房间码 7F3K', '五子棋 · 对局邀请']);
await shot('chat-forward-modal.png');

// ---------- 3. 社区：渲染 / 预览 / 点击 ----------
const communityCard = { app: 'gomoku', title: '房间码 7F3K', subtitle: '小明 邀请你加入对局', badge: '对局邀请', actionLabel: '加入对局', action: '/gomoku?roomCode=7F3K' };
const xssCard = { app: 'gomoku', title: '<img src=x onerror=window.__xss=1>危险', badge: '对局邀请' };
const expiredPostCard = { app: 'gomoku', title: '过期房间', badge: '对局邀请', expiresAt: '2020-01-01T00:00:00Z' };
const unknownPostCard = { app: 'nosuchapp', title: '未知卡片', badge: '分享' };

await send('Page.navigate', { url: BASE + '/community' });
await sleep(6000);
const comRes = await evalJS(`(function(){
  var page = document.querySelector('.community-page'); var vm = page && page.__vue__;
  if (!vm) return { missing: true };
  window.__cvm = vm;
  function parse(html){
    var d = document.createElement('div'); d.innerHTML = html;
    var card = d.querySelector('.ci-app-post-card');
    if (!card) return { missing: true, head: html.slice(0, 160) };
    return {
      text: card.textContent,
      token: card.getAttribute('data-ci-card') || '',
      title: (card.querySelector('span span:nth-child(2)') || {}).textContent || card.textContent
    };
  }
  var htmlNew = vm.renderMarkdown(${JSON.stringify(marker(communityCard) + ' 来下盘棋')}, 'u1');
  var htmlLegacy = vm.renderMarkdown('[gomoku:AB12]', 'u1');
  var htmlXss = vm.renderMarkdown(${JSON.stringify(marker(xssCard))}, 'u1');
  var htmlExpired = vm.renderMarkdown(${JSON.stringify(marker(expiredPostCard))}, 'u1');
  var htmlUnknown = vm.renderMarkdown(${JSON.stringify(marker(unknownPostCard))}, 'u1');
  return {
    newCard: parse(htmlNew),
    hasNew: htmlNew.indexOf('ci-app-post-card') !== -1,
    legacyHasCard: htmlLegacy.indexOf('ci-app-post-card') !== -1,
    legacyText: parse(htmlLegacy).text || '',
    xssHasCard: htmlXss.indexOf('ci-app-post-card') !== -1,
    xssRaw: htmlXss.indexOf('<img src=x') !== -1,
    xssEscaped: htmlXss.indexOf('&lt;img') !== -1,
    expiredText: parse(htmlExpired).text || '',
    unknownText: parse(htmlUnknown).text || '',
    preview: vm.getPostPreview(${JSON.stringify(marker(communityCard) + ' 来下盘棋')}),
    previewLegacy: vm.getPostPreview('[gomoku:AB12]')
  };
})()`);

console.log('=== 社区卡片渲染 ===');
check('ci-card 标记渲染成通用卡片', [comRes.hasNew, comRes.newCard.text.indexOf('房间码 7F3K') !== -1, comRes.newCard.text.indexOf('对局邀请') !== -1], [true, true, true]);
check('旧 [gomoku:CODE] 标记兼容', [comRes.legacyHasCard, comRes.legacyText.indexOf('点击加入对局（满员自动观战）') !== -1], [true, true]);
check('卡片文本转义（不注入 HTML）', [comRes.xssHasCard, comRes.xssRaw, comRes.xssEscaped], [true, false, true]);
check('社区过期卡片显示已过期', comRes.expiredText.indexOf('已过期') !== -1, true);
check('社区未安装应用显示应用未安装', comRes.unknownText.indexOf('应用未安装') !== -1, true);
check('列表预览为 [徽标] 标题', [comRes.preview.indexOf('对局邀请') !== -1, comRes.preview.indexOf('房间码 7F3K') !== -1], [true, true]);
check('旧标记预览兼容', comRes.previewLegacy.indexOf('房间码 AB12') !== -1, true);

const comClick = await evalJS(`(function(){
  var vm = window.__cvm;
  var got = [];
  var orig = vm.$router.push;
  vm.$router.push = function(to){ got.push(typeof to === 'string' ? to : JSON.stringify(to)); return Promise.resolve(); };
  function clickCard(markdown){
    var d = document.createElement('div');
    d.innerHTML = vm.renderMarkdown(markdown, 'u1');
    document.body.appendChild(d);
    var card = d.querySelector('.ci-app-post-card');
    if (card) vm.onMarkdownClick({ target: card, preventDefault: function(){}, stopPropagation: function(){} });
    d.parentNode && d.parentNode.removeChild(d);
  }
  clickCard(${JSON.stringify(marker(communityCard))});
  clickCard(${JSON.stringify(marker(expiredPostCard))});
  clickCard(${JSON.stringify(marker(unknownPostCard))});
  vm.$router.push = orig;
  return got;
})()`);
console.log('=== 社区卡片点击 ===');
check('只有可用的已装卡片会跳转', comClick, ['/gomoku?roomCode=7F3K']);

await shot('community-app-card.png');
console.log('运行时异常: ' + errors.length + (errors.length ? ' → ' + errors.slice(0, 2).join(' | ') : ''));

try { ws.close(); } catch (e) {}
try { chrome.kill(); } catch (e) {}
console.log('\n结果: ' + pass + ' 通过, ' + fail + ' 失败');
process.exit(fail ? 1 : 0);
