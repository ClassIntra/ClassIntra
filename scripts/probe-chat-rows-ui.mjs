// 消息行渲染断言：连发分组 / 日期分隔 / 自己消息 / 撤回 / 系统消息 / 时间戳。
// 渲染窗口化之后最容易悄悄坏掉的就是这些「看上下文才知道怎么画」的规则。
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const OUT = join(tmpdir(), 'ci-chat-rows');
mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9422;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const ME = '999999';
const token = jwt.sign({ user_id: ME, is_admin: 1, is_class_admin: 1, role: 'admin' }, SECRET, { expiresIn: '1h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-chat-rows-' + Date.now())}`,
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
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception || {}).description || 'exc');
};
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
const evalJS = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300));
  return r.result.value;
};
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); const p = join(OUT, n); writeFileSync(p, Buffer.from(s.data, 'base64')); return p; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}` });
await send('Page.navigate', { url: 'http://127.0.0.1:9001/chat' });
await sleep(6000);

let pass = 0, fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  if (!ok) console.log('  FAIL ' + name + ' → got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want));
  else console.log('  ok   ' + name);
};

// 两天前的一条、昨天 3 条连发（同人不同人）、今天自己的消息 + 撤回 + 系统消息
const inject = `(function(){
  var page = document.querySelector('.chat-page'); var vm = page && page.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  var now = Date.now(), D = 86400000;
  var list = [
    { id: 9200001, message_id: 9200001, sender_id: 'u1', sender_name: '甲', content: '前天的消息', type: 'text', created_at: new Date(now - 2*D).toISOString(), recalled: 0 },
    { id: 9200002, message_id: 9200002, sender_id: 'u1', sender_name: '甲', content: '昨天第一条', type: 'text', created_at: new Date(now - D + 3600000).toISOString(), recalled: 0 },
    { id: 9200003, message_id: 9200003, sender_id: 'u1', sender_name: '甲', content: '昨天第二条（应分组）', type: 'text', created_at: new Date(now - D + 3630000).toISOString(), recalled: 0 },
    { id: 9200004, message_id: 9200004, sender_id: 'u1', sender_name: '甲', content: '昨天第三条（应分组）', type: 'text', created_at: new Date(now - D + 3660000).toISOString(), recalled: 0 },
    { id: 9200005, message_id: 9200005, sender_id: 'u2', sender_name: '乙', content: '换人的消息', type: 'text', created_at: new Date(now - D + 3700000).toISOString(), recalled: 0 },
    { id: 9200006, message_id: 9200006, sender_id: '${ME}', sender_name: '我', content: '我今天说的', type: 'text', created_at: new Date(now - 60000).toISOString(), recalled: 0 },
    { id: 9200007, message_id: 9200007, sender_id: 'u2', sender_name: '乙', content: '这条被撤回了', type: 'text', created_at: new Date(now - 30000).toISOString(), recalled: 1 },
    { id: 9200008, message_id: 9200008, sender_id: 'u3', sender_name: '丙', content: '丙进来了', type: 'system', created_at: new Date(now - 20000).toISOString(), recalled: 0 }
  ];
  vm.$store.commit('chat/SET_MESSAGES', list);
  // headless 会话里 auth.user 可能还没落地，手工补一份当前用户，
  // 否则 isOwn 永远 false，「自己的消息靠右」这条断言测不到东西。
  try { vm.$store.state.auth.user = { user_id: '${ME}', net_name: '我', is_admin: 1, role: 'admin' }; } catch (e) {}
  vm.renderWindowSize = 80;
  window.__vm = vm;
  return { ok: true };
})()`;
await evalJS(inject);
await sleep(1000);

const res = await evalJS(`(function(){
  var vm = window.__vm;
  var rows = vm.renderRows;
  var wrappers = document.querySelectorAll('.chat-bubble-wrapper');
  var byId = function(id){
    var el = document.querySelector('[data-msg-id="' + id + '"]');
    if (!el) return null;
    var av = el.querySelector('.bubble-avatar');
    return {
      hasAvatar: !!(av && av.children.length),
      placeholder: !!el.querySelector('.bubble-avatar--placeholder'),
      hasSender: !!el.querySelector('.bubble-sender'),
      hasDate: !!el.querySelector('.date-separator'),
      dateText: el.querySelector('.date-separator-text') ? el.querySelector('.date-separator-text').textContent.trim() : '',
      hasTime: !!el.querySelector('.bubble-time'),
      own: !!el.querySelector('.own-bubble'),
      recalled: !!el.querySelector('.recalled-bubble'),
      system: !!el.querySelector('.system-message')
    };
  };
  return {
    rowCount: rows.length,
    domCount: wrappers.length,
    me: vm.currentUser ? { id: vm.currentUser.user_id, type: typeof vm.currentUser.user_id } : null,
    rowFlags: rows.map(function(r){ return r.key + ':' + r.isOwn + ':' + r.groupedWithPrev; }),
    m1: byId(9200001), m2: byId(9200002), m3: byId(9200003), m4: byId(9200004),
    m5: byId(9200005), m6: byId(9200006), m7: byId(9200007), m8: byId(9200008),
    dateLabels: Array.prototype.map.call(document.querySelectorAll('.date-separator-text'), function(e){ return e.textContent.trim(); })
  };
})()`);

console.log('=== 消息行渲染 ===');
console.log('  当前用户:', JSON.stringify(res.me));
console.log('  行标记:', JSON.stringify(res.rowFlags));
check('全部 8 条都渲染出来', res.domCount, 8);
check('第 1 条有日期分隔', res.m1.hasDate, true);
check('第 2 条跨天有日期分隔', res.m2.hasDate, true);
check('第 2 条显示头像与昵称', [res.m2.hasAvatar, res.m2.hasSender], [true, true]);
check('第 3 条同人连发：头像占位', res.m3.placeholder, true);
// 昵称不随分组隐藏（QQ 也一直显示，这里只验证没被我改坏）
check('第 3 条同人连发：昵称仍显示', res.m3.hasSender, true);
check('第 4 条同人连发：头像仍占位', res.m4.placeholder, true);
check('第 5 条换人：重新显示头像与昵称', [res.m5.hasAvatar, res.m5.hasSender], [true, true]);
check('自己的消息靠右', res.m6.own, true);
check('撤回消息有标记', res.m7.recalled, true);
check('系统消息居中样式', res.m8.system, true);
check('首条显示时间戳', res.m1.hasTime, true);
check('连发第二条不显示时间戳', res.m3.hasTime, false);
check('日期分隔共 3 个（前天/昨天/今天）', res.dateLabels.length, 3);
console.log('  日期标签:', JSON.stringify(res.dateLabels));
console.log('截图:', await shot('rows.png'));

if (errors.length) { console.log('页面异常:', errors.slice(0, 5)); fail++; }
console.log('\n通过 ' + pass + ' / 失败 ' + fail);
ws.close(); chrome.kill();
process.exit(fail ? 1 : 0);
