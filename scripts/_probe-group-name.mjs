// 只读探针：看群聊标题与群设置面板里群名到底显示什么
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const REPO = 'D:/NetWork/Integration/ClassIntra';
const OUT = join(tmpdir(), 'ci-group-name');
mkdirSync(OUT, { recursive: true });
const CDP_PORT = 9431;
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const require = createRequire(REPO + '/server/node_modules/');
const jwt = require('jsonwebtoken');
let SECRET = null;
for (const line of readFileSync(REPO + '/server/.env', 'utf8').split(/\r?\n/)) {
  const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(line);
  if (m) { SECRET = m[1].trim().replace(/^["']|["']$/g, ''); break; }
}
const USER = process.env.PROBE_USER || '250822';
const token = jwt.sign({ user_id: USER, is_admin: 0, role: 'student' }, SECRET, { expiresIn: '1h' });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`,
  `--user-data-dir=${join(tmpdir(), 'ci-group-name-' + Date.now())}`,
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
await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', { source:
  `try{ localStorage.setItem('token',${JSON.stringify(token)}); localStorage.setItem('user',${JSON.stringify(JSON.stringify({ user_id: USER, net_name: '探针', real_name: '探针' }))}); }catch(e){}` });
await send('Page.navigate', { url: 'http://127.0.0.1:9001/chat' });
await sleep(8000);

const info = await evalJS(`(function(){
  var page = document.querySelector('.chat-page'); var vm = page && page.__vue__;
  while (vm && !vm.$store) vm = vm.$parent;
  if (!vm) return { error: 'no vm', html: document.body.innerHTML.slice(0, 500) };
  return {
    title: document.querySelector('.chat-title-float') ? document.querySelector('.chat-title-float').textContent.trim() : null,
    groups: vm.$store.state.chat.groups.map(function(g){ return { id: g.group_id, name: g.group_name, cls: g.is_class_group }; }),
    currentChat: vm.currentChat,
    contacts: vm.$store.state.chat.contacts.length,
    sidebarItems: Array.prototype.map.call(document.querySelectorAll('.chat-item-name'), function(n){ return n.textContent.replace(/\\s+/g,' ').trim(); })
  };
})()`);
console.log(JSON.stringify(info, null, 2));
await shot('chat.png');
console.log('screenshot', OUT);
chrome.kill();
process.exit(0);
