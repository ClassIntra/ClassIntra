// 聊天媒体加载体检：真实页面里图片/视频的可传输字节数与耗时。
// 用法：node scripts/probe-chat-media-load.mjs
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const OUT = join(tmpdir(), 'ci-chat-media');
mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9491;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const token = jwt.sign({ user_id: '999999', is_admin: 1, is_class_admin: 1, role: 'admin' }, SECRET, { expiresIn: '1h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-chat-media-' + Date.now())}`,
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
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
};

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
await send('Page.addScriptToEvaluateOnNewDocument', { source: `try{ localStorage.setItem('token',${JSON.stringify(token)}); }catch(e){}` });

// 第一趟：全新 profile，媒体全部冷加载
await send('Page.navigate', { url: 'http://127.0.0.1:9001/chat' });
await sleep(7000);
const cold = await evalJS(`(function(){
  var items = performance.getEntriesByType('resource').filter(function(e){
    return /\\/resources\\/|\\/api\\/cloud\\/files\\//.test(e.name);
  }).map(function(e){
    return { url: e.name.replace(location.origin, '').slice(0, 110),
             dur: Math.round(e.duration), size: e.transferSize, enc: e.encodedBodySize };
  });
  var total = items.reduce(function(a,b){ return a + (b.size || 0); }, 0);
  return { count: items.length, totalKB: Math.round(total/1024), items: items.slice(0, 12) };
})()`);
console.log('=== 冷加载（新会话）===');
console.log('媒体请求数:', cold.count, '总传输:', cold.totalKB + 'KB');
console.log(JSON.stringify(cold.items, null, 1));

// 第二趟：同一页面刷新，命中缓存
await send('Page.reload');
await sleep(6000);
const warm = await evalJS(`(function(){
  var items = performance.getEntriesByType('resource').filter(function(e){
    return /\\/resources\\/|\\/api\\/cloud\\/files\\//.test(e.name);
  }).map(function(e){ return { url: e.name.replace(location.origin,'').slice(0,80), size: e.transferSize, dur: Math.round(e.duration), cached: e.transferSize === 0 }; });
  var total = items.reduce(function(a,b){ return a + (b.size || 0); }, 0);
  return { count: items.length, totalKB: Math.round(total/1024), zero: items.filter(function(i){return i.cached;}).length };
})()`);
console.log('=== 刷新后（命中缓存）===');
console.log('媒体请求数:', warm.count, '总传输:', warm.totalKB + 'KB', '零字节(缓存命中):', warm.zero);

// 长截图卡片：注入一张 760x16011 的图，确认被标记为 data-tall
const TALL = '/resources/cloud/.trash/014effa63ae53c6b3ea75aff36b8398f7ef8daf59d08335c63dd7c5d79494e07.png';
await evalJS(`(function(){
  var page = document.querySelector('.chat-page'); var vm = page && page.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  var now = Date.now();
  vm.$store.commit('chat/SET_MESSAGES', [
    { id: 9500001, message_id: 9500001, sender_id: 'u1', sender_name: '甲', content: ${JSON.stringify(TALL)}, type: 'text', created_at: new Date(now - 30000).toISOString(), recalled: 0 }
  ]);
  window.__vm = vm;
  return true;
})()`);
await sleep(3500);
const tall = await evalJS(`(function(){
  var im = document.querySelector('img.msg-image');
  if (!im) return { found: false };
  var r = im.getBoundingClientRect();
  var perf = performance.getEntriesByType('resource').filter(function(e){ return e.name.indexOf('014effa6') > -1; });
  return { found: true, tall: im.getAttribute('data-tall') === '1',
           w: Math.round(r.width), h: Math.round(r.height),
           nat: im.naturalWidth + 'x' + im.naturalHeight,
           bytes: perf.length ? perf[0].transferSize : null,
           src: im.getAttribute('src').slice(0, 80) };
})()`);
console.log('=== 长截图卡片 ===');
console.log(JSON.stringify(tall, null, 1));
const s = await send('Page.captureScreenshot', { format: 'png' });
const p = join(OUT, 'tall.png');
writeFileSync(p, Buffer.from(s.data, 'base64'));
console.log('截图:', p);

if (errors.length) console.log('页面异常:', errors.slice(0, 3));
ws.close(); chrome.kill();
