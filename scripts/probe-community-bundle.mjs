// 社区包体与 KaTeX 懒加载验证（可长期保留）
// 1) 社区页首屏不再下载 katex
// 2) 含公式内容：先出原文占位，ensureKatex 后水合为 .katex
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const { WebSocket } = require('../server/node_modules/ws/index.js');

const USER = process.argv[2] || '251804';
const APP = process.env.CI_BASE || 'http://127.0.0.1:9001';
const PORT = 9385;

function signToken() {
  const jwt = require('../server/node_modules/jsonwebtoken/index.js');
  let sec = null;
  for (const l of fs.readFileSync('server/.env', 'utf8').split(/\r?\n/)) {
    const m = /^\s*JWT_SECRET\s*=\s*(.*)$/.exec(l);
    if (m) { sec = m[1].trim().replace(/^["']|["']$/g, ''); break; }
  }
  return jwt.sign({ user_id: USER }, sec, { expiresIn: '10m' });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 从 manifest 取 latex-renderer 的产物名（页面内动态 import 用）
const manifest = JSON.parse(fs.readFileSync('client/dist/.vite/manifest.json', 'utf8'));
let latexChunk = '';
for (const k in manifest) {
  if (/latex-renderer/.test(k) && /\.js$/.test(k)) latexChunk = manifest[k].file.split('/').pop();
}

const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=C:/Users/iflytek/AppData/Local/Temp/ci-cb-${Date.now()}`,
  '--no-first-run', '--disable-extensions', '--mute-audio',
  '--window-size=1043,787', 'about:blank'
], { stdio: 'ignore' });

let pass = 0, fail = 0;
const ok = (cond, label, extra) => { if (cond) { pass++; console.log('  ✅ ' + label + (extra ? ' — ' + extra : '')); } else { fail++; console.log('  ❌ ' + label + (extra ? ' — ' + extra : '')); } };

(async () => {
  for (let i = 0; i < 50; i++) { try { await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json(); break; } catch (e) { await sleep(400); } }
  let page = null;
  for (let i = 0; i < 30; i++) { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); page = l.find(t => t.type === 'page'); if (page) break; await sleep(300); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pend = new Map(); const errs = []; const reqUrl = new Map(); const loaded = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errs.push(((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text || '').slice(0, 200));
    if (m.method === 'Network.requestWillBeSent') reqUrl.set(m.params.requestId, m.params.request.url);
    if (m.method === 'Network.loadingFinished') {
      const u = reqUrl.get(m.params.requestId) || '';
      if (u) loaded.set(u, (loaded.get(u) || 0) + (m.params.encodedDataLength || 0));
    }
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); p.res(m.result); }
  };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, { res }); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalJS = (expr) => send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }).then(r => r.result && r.result.value);

  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1043, height: 787, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `${APP}/` });
  await sleep(1200);
  await evalJS(`localStorage.setItem('token', ${JSON.stringify(signToken())}); localStorage.setItem('user', JSON.stringify({user_id:'${USER}',net_name:'诊断',is_admin:0,role:'user'})); true`);

  loaded.clear();
  await send('Page.navigate', { url: `${APP}/community` });
  await sleep(5000);

  const katexReqs = Array.from(loaded.keys()).filter(u => /katex/.test(u) && /\.js/.test(u));
  const total = Array.from(loaded.entries()).reduce((s, [, b]) => s + b, 0);
  const community = Array.from(loaded.entries()).find(([u]) => /Community-.*\.js/.test(u));

  console.log('\n=== 社区页传输 ===');
  console.log('  katex 请求:', katexReqs.length ? katexReqs.map(u => u.split('/').pop()).join(', ') : '无');
  console.log('  Community chunk:', community ? Math.round(community[1] / 1024) + 'KB (gzip)' : '未加载');
  console.log('  合计:', (total / 1048576).toFixed(2) + 'MB / ' + loaded.size + ' 个请求');

  ok(katexReqs.length === 0, '首屏不下载 katex（大多数帖子没有公式）');
  ok(!!community && community[1] < 100 * 1024, 'Community chunk < 100KB（gzip）', community ? Math.round(community[1] / 1024) + 'KB' : '');
  ok(errs.length === 0, '社区页无 JS 异常', errs.length ? errs[0] : '');

  // 公式链路：占位 → 加载 katex → 水合
  console.log('\n=== KaTeX 按需水合 ===');
  const hydrate = await evalJS(`(async function(){
    try {
      var mod = await import('/assets/${latexChunk}');
      var keys = Object.keys(mod || {});
      // vite 会压缩导出名：单个 default 导出在共享 chunk 里可能变成 { L } 之类的具名导出
      var LR = (mod && mod.default) || (mod && mod.L) || mod;
      if (!LR || typeof LR.renderFinalHtml !== 'function') {
        var cand = null;
        for (var i = 0; i < keys.length; i++) {
          if (mod[keys[i]] && typeof mod[keys[i]].renderFinalHtml === 'function') { cand = mod[keys[i]]; break; }
        }
        if (cand) LR = cand;
      }
      if (!LR || typeof LR.renderFinalHtml !== 'function') {
        return { error: 'no renderFinalHtml', keys: keys };
      }
      var host = document.createElement('div');
      host.id = 'latex-probe';
      host.innerHTML = LR.renderFinalHtml('<p>inline %%LATEXPLACEHOLDER0%% done</p>', {
        '%%LATEXPLACEHOLDER0%%': { formula: 'a^2+b^2=c^2', displayMode: false }
      });
      document.body.appendChild(host);
      var pendingBefore = host.querySelectorAll('.latex-pending').length;
      var preserved = (host.textContent || '').indexOf('a^2+b^2=c^2') !== -1;
      await LR.ensureKatex();
      await new Promise(function(r){ setTimeout(r, 80); });
      var katexAfter = host.querySelectorAll('.katex').length;
      var pendingAfter = host.querySelectorAll('.latex-pending').length;
      host.parentNode.removeChild(host);
      return { pendingBefore: pendingBefore, preserved: preserved, katexAfter: katexAfter, pendingAfter: pendingAfter };
    } catch (e) { return { error: String(e && e.message || e) }; }
  })()`);
  console.log('  ' + JSON.stringify(hydrate));
  ok(!hydrate.error, '模块可动态加载', hydrate.error || '');
  ok(hydrate.pendingBefore >= 1, 'katex 未就绪时输出原文占位');
  ok(hydrate.preserved, '占位保留公式原文（内容不缺席）');
  ok(hydrate.katexAfter >= 1, 'ensureKatex 后水合为渲染结果');
  ok(hydrate.pendingAfter === 0, '水合后无残留占位');

  console.log('\n结果：' + pass + '/' + (pass + fail));
  ws.close(); chrome.kill();
  process.exit(fail ? 1 : 0);
})();
