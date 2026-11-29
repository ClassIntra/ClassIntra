// 在独立已登录浏览器中进入本地棋局，不创建线上房间、不修改用户偏好或发出落子请求。
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const socket = process.env.CI_UI_CDP;
if (!socket) throw new Error('请指定 CI_UI_CDP');
const out = resolve(process.env.CI_UI_SHOTS || '.screenshots/board-ui');
mkdirSync(out, { recursive: true });
const ws = new WebSocket(socket);
await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no; });
const pending = new Map();
let id = 0;
let session;
ws.onmessage = event => {
  const item = JSON.parse(event.data);
  if (!pending.has(item.id)) return;
  const { yes, no, timer } = pending.get(item.id);
  clearTimeout(timer); pending.delete(item.id);
  item.error ? no(new Error(item.error.message)) : yes(item.result);
};
function send(method, params = {}, attach = true) {
  return new Promise((yes, no) => {
    const key = ++id;
    const timer = setTimeout(() => { pending.delete(key); no(new Error('CDP 超时：' + method)); }, 20000);
    pending.set(key, { yes, no, timer });
    ws.send(JSON.stringify({ id: key, method, params, ...(attach && session ? { sessionId: session } : {}) }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
}
async function wait(expression) {
  for (let n = 0; n < 130; n++) {
    if (await evaluate(expression)) return;
    await pause(120);
  }
  throw new Error('未就绪：' + expression);
}
async function click(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',inline:'nearest'});true`);
  await pause(180);
  const point = await evaluate(`(function(){var e=document.querySelector(${JSON.stringify(selector)});if(!e)throw new Error('找不到本地对局入口');var r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
}
const report = [];
try {
  const origin = process.env.CI_UI_ORIGIN || 'http://127.0.0.1:20001';
  const { targetInfos } = await send('Target.getTargets', {}, false);
  const target = targetInfos.find(t => t.type === 'page' && t.url.startsWith(origin + '/'));
  if (!target) throw new Error('找不到独立验收页');
  session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true }, false)).sessionId;
  const profiles = [['light', 960, 600], ['dark', 960, 600], ['light', 375, 812], ['light', 960, 360], ['dark', 960, 360]];
  for (const [theme, width, height] of profiles) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await evaluate(`document.getElementById('app').__vue__.$store.commit('settings/SET_THEME',${JSON.stringify(theme)});true`);
    for (const game of ['gomoku', 'chess', 'weiqi']) {
      await evaluate(`document.getElementById('app').__vue__.$router.push('/${game}').catch(function(){}).then(function(){return true;})`);
      const action = game === 'weiqi' ? '.weiqi-entry [data-action="start-local"]' : `.${game}-entry [data-action="local"]`;
      await wait(`!!document.querySelector(${JSON.stringify(action)}) && !document.querySelector('.app-shell-skeleton') && !document.documentElement.hasAttribute('data-page-moving') && !document.getElementById('app-loading')`);
      await pause(180);
      await click(action);
      await wait(`(function(){var e=document.querySelector('.${game}-board');return !!e&&e.getBoundingClientRect().height>10;})()`);
      await pause(400);
      if (await evaluate(`!!document.querySelector('.lock-screen')||document.documentElement.classList.contains('offline-secure')`)) throw new Error('不能以锁屏或断网画面通过验收');
      const metrics = await evaluate(`(function(){
        var board=document.querySelector('.${game}-board'),r=board.getBoundingClientRect();
        var header=document.querySelector('.app-shell-nav'),h=header.getBoundingClientRect();
        var status=document.querySelector('.${game}-nav-status'),s=status&&status.getBoundingClientRect();
        var back=document.querySelector('.anb-back'),b=back.getBoundingClientRect();
        var actions=document.querySelector('.anb-actions-float'),a=actions&&actions.getBoundingClientRect();
        return {board:{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom},header:{height:h.height},status:status&&status.innerText,backText:back.innerText,inside:r.left>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,overlap:!!(s&&a&&Math.min(s.right,a.right)>Math.max(s.left,a.left)+1&&Math.min(s.bottom,a.bottom)>Math.max(s.top,a.top)+1),error:!!document.querySelector('.error-boundary,.app-shell-error-icon')};
      })()`);
      const name = `${theme}-${width}x${height}-${game}-local.png`;
      const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      writeFileSync(resolve(out, name), Buffer.from(shot.data, 'base64'));
      report.push({ game, theme, width, height, file: name, ...metrics });
      writeFileSync(resolve(out, 'board-report.json'), JSON.stringify(report, null, 2));
      console.log(JSON.stringify(report.at(-1)));
    }
  }
} finally {
  if (session) await send('Target.detachFromTarget', { sessionId: session }, false).catch(() => {});
  ws.close();
}
if (report.some(row => !row.inside || row.overlap || row.error || row.backText)) process.exitCode = 1;
