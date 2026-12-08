// 探针 6：只改本地状态，验证机器人等待提示已并入标题栏「正在输入...」
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const OUT = join(tmpdir(), 'ci-group-name');
mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9436;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const USER = process.env.PROBE_USER || '250822';
const BOT = 'linxi_ai';
const token = jwt.sign({ user_id: USER, is_admin: 0, role: 'student' }, SECRET, { expiresIn: '1h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-bot-typing-' + Date.now())}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--mute-audio',
  '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });

const getJSON = async (p) => (await fetch(`http://127.0.0.1:${CDP_PORT}${p}`)).json();
let page = null;
for (let i = 0; i < 60; i++) { try { const l = await getJSON('/json/list'); page = l.find(t => t.type === 'page'); if (page) break; } catch {} await sleep(400); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map();
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
};
const send = (m, p = {}) => new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method: m, params: p })); });
const evalJS = async e => {
  const r = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result.value;
};
const shot = async (n) => { const s = await send('Page.captureScreenshot', { format: 'png' }); const p = join(OUT, n); writeFileSync(p, Buffer.from(s.data, 'base64')); return p; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1000, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source:
  `try{ localStorage.setItem('token',${JSON.stringify(token)}); localStorage.setItem('user',${JSON.stringify(JSON.stringify({ user_id: USER, net_name: '探针', real_name: '探针' }))}); }catch(e){}` });
await send('Page.navigate', { url: 'http://127.0.0.1:9001/chat' });
let mounted = false;
for (let i = 0; i < 30; i++) {
  await sleep(3000);
  mounted = await evalJS(`!!document.querySelector('.chat-page')`);
  if (mounted) break;
  await evalJS(`(function(){ var el=document.querySelector('.big-text-stage'); if(el&&el.parentNode) el.parentNode.removeChild(el); return true; })()`);
}
console.log('mounted', mounted);
const VM = `(function(){ var page = document.querySelector('.chat-page'); var vm = page && page.__vue__; while (vm && !vm.$store) vm = vm.$parent; return vm; })()`;

const hasBot = await evalJS(`(function(){ var vm=${VM}; return vm.contacts.some(function(c){ return c.user_id === ${JSON.stringify(BOT)}; }); })()`);
console.log('contact has bot', hasBot);
await evalJS(`(function(){ var vm=${VM}; vm.selectChat(${JSON.stringify(BOT)}); return true; })()`);
await sleep(3000);

console.log('before', JSON.stringify(await evalJS(`(function(){
  var vm=${VM};
  return { title: vm.chatTitle, typing: vm.typingDisplayText, dom: document.querySelector('.chat-title-float').textContent.trim(), bubble: !!document.querySelector('.bot-typing-row') };
})()`)));

console.log('set botTyping', JSON.stringify(await evalJS(`(function(){
  var vm=${VM}; vm.botTyping = true;
  return new Promise(function(res){ vm.$nextTick(function(){
    res({ title: vm.chatTitle, typing: vm.typingDisplayText, dom: document.querySelector('.chat-title-float').textContent.trim(), bubble: !!document.querySelector('.bot-typing-row') });
  }); });
})()`)));
await shot('bot-typing.png');

console.log('after clear', JSON.stringify(await evalJS(`(function(){
  var vm=${VM}; vm.botTyping = false;
  return new Promise(function(res){ vm.$nextTick(function(){
    res({ typing: vm.typingDisplayText, dom: document.querySelector('.chat-title-float').textContent.trim() });
  }); });
})()`)));
chrome.kill();
process.exit(0);
