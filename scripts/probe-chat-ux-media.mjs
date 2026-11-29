// 聊天消息体验验证：长文本折叠 / 多图左右切换 / 视频不裁剪 + 时长 / 草稿跟随会话。
// 用法：node scripts/probe-chat-ux-media.mjs
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const OUT = join(tmpdir(), 'ci-chat-ux');
mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9461;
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
  `--user-data-dir=${join(tmpdir(), 'ci-chat-ux-' + Date.now())}`,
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
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok ? '' : ' → got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)));
};

const IMGS = ['/resources/photos/Gauss.jpg', '/resources/photos/1777906302590.png', '/resources/photos/Image_1763220348143.png'];
const VIDEO = '/resources/cloud/.trash/660f139e47ad14784262e03eebe628b4f5f4bf56e9e922619706a975a409b75a.mp4';

const longText = '这是一段很长的作业讨论。'.repeat(48) + '（完）';

const inject = `(function(){
  var page = document.querySelector('.chat-page'); var vm = page && page.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  var now = Date.now();
  var list = [
    { id: 9300001, message_id: 9300001, sender_id: 'u1', sender_name: '甲', content: ${JSON.stringify(longText)}, type: 'text', created_at: new Date(now - 600000).toISOString(), recalled: 0 },
    { id: 9300002, message_id: 9300002, sender_id: 'u2', sender_name: '乙', content: ${JSON.stringify(IMGS[0])}, type: 'text', created_at: new Date(now - 500000).toISOString(), recalled: 0 },
    { id: 9300003, message_id: 9300003, sender_id: 'u2', sender_name: '乙', content: ${JSON.stringify(IMGS[1])}, type: 'text', created_at: new Date(now - 490000).toISOString(), recalled: 0 },
    { id: 9300004, message_id: 9300004, sender_id: 'u2', sender_name: '乙', content: ${JSON.stringify(IMGS[2])}, type: 'text', created_at: new Date(now - 480000).toISOString(), recalled: 0 },
    { id: 9300005, message_id: 9300005, sender_id: 'u3', sender_name: '丙', content: ${JSON.stringify(VIDEO)}, type: 'text', created_at: new Date(now - 470000).toISOString(), recalled: 0 }
  ];
  vm.$store.commit('chat/SET_MESSAGES', list);
  try { vm.$store.state.auth.user = { user_id: '999999', net_name: '我', is_admin: 1, role: 'admin' }; } catch (e) {}
  vm.renderWindowSize = 80;
  window.__vm = vm;
  return { ok: true };
})()`;
await evalJS(inject);
await sleep(2500);

// ---- 1. 长文本折叠 ----
const fold = await evalJS(`(function(){
  var el = document.querySelector('[data-msg-id="9300001"] .bubble-content');
  var btn = document.querySelector('[data-msg-id="9300001"] .bubble-expand-btn');
  return { collapsed: !!el && el.classList.contains('is-collapsed'),
           h: el ? Math.round(el.getBoundingClientRect().height) : 0,
           hasBtn: !!btn, btnText: btn ? btn.textContent.trim() : '' };
})()`);
console.log('=== 长文本折叠 ===');
check('超长消息默认收起', fold.collapsed, true);
check('收起高度约 260', fold.h >= 250 && fold.h <= 270, true);
check('有展开按钮', fold.hasBtn, true);
check('按钮文案', fold.btnText, '展开全文');
// 滚到长文本本身再截图，否则截图停在底部看不到折叠效果
await evalJS(`(function(){ var el = document.querySelector('[data-msg-id="9300001"]'); if (el) el.scrollIntoView({ block: 'start' }); return !!el; })()`);
await sleep(800);
console.log('  截图:', await shot('01-folded.png'));

await evalJS(`(function(){ var b = document.querySelector('[data-msg-id="9300001"] .bubble-expand-btn'); if (b) b.click(); return !!b; })()`);
await sleep(500);
const unfolded = await evalJS(`(function(){
  var el = document.querySelector('[data-msg-id="9300001"] .bubble-content');
  var btn = document.querySelector('[data-msg-id="9300001"] .bubble-expand-btn');
  return { collapsed: el ? el.classList.contains('is-collapsed') : null,
           h: el ? Math.round(el.getBoundingClientRect().height) : 0,
           btnText: btn ? btn.textContent.trim() : '' };
})()`);
check('展开后不再裁切', unfolded.collapsed, false);
check('展开后高度变大', unfolded.h > 260, true);
check('按钮变收起', unfolded.btnText, '收起');
console.log('  展开后高度:', unfolded.h);

// ---- 诊断：图片消息到底渲染成了什么 ----
const dbg = await evalJS(`(function(){
  var el = document.querySelector('[data-msg-id="9300002"] .bubble-content');
  var rows = window.__vm.renderRows;
  var row = null;
  for (var i = 0; i < rows.length; i++) { if (String(rows[i].key) === '9300002') { row = rows[i]; break; } }
  return { html: el ? el.innerHTML.slice(0, 500) : 'none',
           imgs: document.querySelectorAll('.msg-image').length,
           rowBotHtml: row ? String(row.botHtml).slice(0, 80) : 'no-row',
           content: row ? String(row.msg.content).slice(0, 80) : 'no-row',
           dims: Array.prototype.map.call(document.querySelectorAll('.msg-image'), function(im){
             var r = im.getBoundingClientRect();
             var cs = getComputedStyle(im);
             return { complete: im.complete, nw: im.naturalWidth, nh: im.naturalHeight,
                      w: Math.round(r.width), h: Math.round(r.height),
                      cssW: cs.width, cssMaxW: cs.maxWidth, cssH: cs.height, display: cs.display };
           }) };
})()`);
console.log('=== 图片消息诊断 ===');
console.log(JSON.stringify(dbg, null, 1));

// ---- 2. 多图预览 ----
await evalJS(`(function(){
  var el = document.querySelector('[data-msg-id="9300002"] .msg-image');
  if (el) el.click();
  return !!el;
})()`);
await sleep(900);
const pv1 = await evalJS(`(function(){
  var ov = document.querySelector('.image-preview-overlay');
  var img = document.querySelector('.preview-image');
  var counter = document.querySelector('.preview-counter');
  var navs = document.querySelectorAll('.preview-nav');
  return { open: !!ov, src: img ? img.getAttribute('src') : '',
           counter: counter ? counter.textContent.trim() : '', navs: navs.length,
           loading: !!document.querySelector('.preview-loading') };
})()`);
console.log('=== 多图预览 ===');
check('预览层打开', pv1.open, true);
// 真实聊天室随时有新消息进来，媒体总数会变；只断言格式与相对递增
check('有 位置/总数 指示', /^\d+ \/ \d+$/.test(pv1.counter), true);
check('左右按钮都在', pv1.navs, 2);
check('首图正确', pv1.src.indexOf('Gauss.jpg') > -1, true);
console.log('  截图:', await shot('02-preview-1.png'));

await evalJS(`(function(){ var n = document.querySelector('.preview-nav--next'); if (n) n.click(); return !!n; })()`);
await sleep(700);
const pv2 = await evalJS(`(function(){
  var img = document.querySelector('.preview-image');
  var counter = document.querySelector('.preview-counter');
  return { src: img ? img.getAttribute('src') : '', counter: counter ? counter.textContent.trim() : '' };
})()`);
check('下一张：序号 +1', parseInt(pv2.counter, 10) === parseInt(pv1.counter, 10) + 1, true);
check('下一张：图片换人', pv2.src.indexOf('1777906302590.png') > -1, true);

// 键盘右方向键再切一张
await evalJS(`(function(){ document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', keyCode: 39, bubbles: true })); return true; })()`);
await sleep(600);
const pv3 = await evalJS(`(function(){
  var counter = document.querySelector('.preview-counter');
  return { counter: counter ? counter.textContent.trim() : '' };
})()`);
check('键盘右箭头再 +1', parseInt(pv3.counter, 10) === parseInt(pv2.counter, 10) + 1, true);
console.log('  截图:', await shot('03-preview-3.png'));

// Esc 关闭
await evalJS(`(function(){ document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true })); return true; })()`);
await sleep(600);
const pvClosed = await evalJS(`!!document.querySelector('.image-preview-overlay')`);
check('Esc 关闭预览', pvClosed, false);

// ---- 3. 视频 ----
await sleep(3000);
const vid = await evalJS(`(function(){
  var v = document.querySelector('[data-msg-id="9300005"] video.msg-video');
  if (!v) return { found: false };
  var cs = getComputedStyle(v);
  return { found: true, objectFit: cs.objectFit, readyState: v.readyState, duration: v.duration,
           dur: document.querySelector('[data-msg-id="9300005"] .msg-video-duration')
             ? document.querySelector('[data-msg-id="9300005"] .msg-video-duration').textContent.trim() : '',
           wrapperW: Math.round(v.getBoundingClientRect().width),
           wrapperH: Math.round(v.getBoundingClientRect().height) };
})()`);
console.log('=== 视频 ===');
check('视频元素存在', vid.found, true);
check('不裁剪（contain）', vid.objectFit, 'contain');
check('有时长角标', !!vid.dur, true);
console.log('  视频尺寸:', vid.wrapperW + 'x' + vid.wrapperH, '时长:', vid.dur, 'readyState:', vid.readyState, 'duration:', vid.duration);
console.log('  截图:', await shot('04-video.png'));

// ---- 4. 草稿跟随会话 ----
const draft = await evalJS(`(function(){
  var vm = window.__vm;
  var contacts = (vm.contacts || []).filter(function(c){ return c && c.user_id; });
  if (!contacts.length) return { skip: true };
  var other = contacts[0].user_id;
  vm.inputText = '半句话的草稿';
  vm.selectChat(other);
  return new Promise(function(resolve){
    setTimeout(function(){
      var afterSwitch = vm.inputText;
      vm.selectChat('public');
      setTimeout(function(){
        resolve({ skip: false, other: other, afterSwitch: afterSwitch, back: vm.inputText });
      }, 600);
    }, 600);
  });
})()`);
console.log('=== 草稿 ===');
if (draft.skip) { console.log('  跳过：没有联系人'); }
else {
  check('切到别的会话不串台', draft.afterSwitch, '');
  check('切回来草稿还在', draft.back, '半句话的草稿');
}

if (errors.length) { console.log('页面异常:', errors.slice(0, 5)); fail++; }
console.log('\n通过 ' + pass + ' / 失败 ' + fail);
ws.close(); chrome.kill();
process.exit(fail ? 1 : 0);
