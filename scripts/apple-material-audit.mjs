// 真实浏览器与像素验收：在同一帧壁纸上比较五档材质，避免把 CSS 声明当作视觉结果。
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import sharp from 'sharp';

const out = resolve(process.env.CI_UI_SHOTS || '.screenshots/apple-material');
mkdirSync(out, { recursive: true });
const ws = new WebSocket(process.env.CI_UI_CDP);
await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; });
let session, counter = 0;
const pending = new Map();
ws.onmessage = event => {
  const item = JSON.parse(event.data), task = pending.get(item.id);
  if (!task) return;
  pending.delete(item.id); clearTimeout(task.timer);
  item.error ? task.no(new Error(item.error.message)) : task.yes(item.result);
};
function send(method, params = {}, attached = true) {
  return new Promise((yes, no) => {
    const id = ++counter;
    const timer = setTimeout(() => { pending.delete(id); no(new Error(method + ' 超时')); }, 18000);
    pending.set(id, { yes, no, timer });
    ws.send(JSON.stringify({ id, method, params, ...(attached && session ? { sessionId: session } : {}) }));
  });
}
async function run(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function capture(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const buffer = Buffer.from(r.data, 'base64');
  writeFileSync(resolve(out, name), buffer);
  return buffer;
}
async function ready() {
  for (let n = 0; n < 120; n++) {
    if (await run("!!document.querySelector('.settings-glass-pill[data-lens-ready=true]')")) return;
    await pause(100);
  }
  throw new Error('真实玻璃渲染没有就绪，不能用纯色兜底算作通过');
}
const report = [];
try {
  const { targetInfos } = await send('Target.getTargets', {}, false);
  const target = targetInfos.find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:20001/'));
  if (!target) throw new Error('没有独立验收页面');
  session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false)).sessionId;
  await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 600, deviceScaleFactor: 1, mobile: false });
  await run(`(async function(){var app=document.getElementById('app').__vue__;window.__ciMaterialBefore={theme:app.$store.state.settings.theme,glass:app.$store.state.settings.glassTransparency};await app.$router.push('/settings').catch(function(){});await new Promise(function(r){setTimeout(r,500)});document.querySelector('.settings-page').__vue__.activeNav='customize';return true;})()`);
  await pause(700);
  if (await run("!!document.querySelector('.lock-screen') || document.documentElement.classList.contains('offline-secure')")) throw new Error('正常解锁后才能进行材质验收');
  await ready();
  await run("(function(){var video=document.querySelector('.glass-preview-video');if(video)video.pause();return true;})()");
  for (const theme of ['light', 'dark']) {
    await run("document.getElementById('app').__vue__.$store.commit('settings/SET_THEME'," + JSON.stringify(theme) + ");true");
    await pause(300);
    await ready();
    const rect = await run("document.querySelector('.settings-glass-pill').getBoundingClientRect().toJSON()");
    const sample = { left: Math.round(rect.x + rect.width * .68), top: Math.round(rect.y + rect.height * .30), width: 24, height: 18 };
    await run("document.querySelector('.settings-glass-pill').style.visibility='hidden';true");
    const baseline = await sharp(await capture('background-' + theme + '.png')).extract(sample).removeAlpha().raw().toBuffer();
    await run("document.querySelector('.settings-glass-pill').style.visibility='';true");
    const rows = [];
    for (const mode of ['fully-tinted', 'tinted', 'default', 'clear', 'ultra-clear']) {
      await run("document.getElementById('app').__vue__.$store.commit('settings/SET_GLASS_TRANSPARENCY'," + JSON.stringify(mode) + ");true");
      await pause(300);
      if (mode !== 'fully-tinted') await ready();
      const file = `material-${theme}-${mode}.png`;
      const pixels = await sharp(await capture(file)).extract(sample).removeAlpha().raw().toBuffer();
      let difference = 0;
      for (let i = 0; i < pixels.length; i++) difference += Math.abs(pixels[i] - baseline[i]);
      const state = await run("(function(){var e=document.querySelector('.settings-glass-pill');return {mode:document.querySelector('.settings-page').__vue__.glassPreviewMode,fill:getComputedStyle(e).backgroundColor,tint:getComputedStyle(e).getPropertyValue('--ci-glass-tint').trim(),hint:document.querySelector('.glass-setting-hint').textContent};})()");
      const row = { theme, setting: mode, file, meanPixelDifference: difference / pixels.length, ...state };
      rows.push(row); report.push(row); console.log(JSON.stringify(row));
    }
    const opaque = rows[0].meanPixelDifference, clear = rows[4].meanPixelDifference;
    if (!(clear < opaque * .5 && clear < rows[1].meanPixelDifference)) throw new Error(theme + ' 清透档没有真正透出背景');
  }
  writeFileSync(resolve(out, 'material-report.json'), JSON.stringify(report, null, 2));
} finally {
  if (session) {
    await run("(function(){var before=window.__ciMaterialBefore;if(before){var s=document.getElementById('app').__vue__.$store;s.commit('settings/SET_THEME',before.theme);s.commit('settings/SET_GLASS_TRANSPARENCY',before.glass);delete window.__ciMaterialBefore;}var pill=document.querySelector('.settings-glass-pill');if(pill)pill.style.visibility='';return true;})()").catch(() => {});
    await send('Target.detachFromTarget', { sessionId: session }, false).catch(() => {});
  }
  ws.close();
}
