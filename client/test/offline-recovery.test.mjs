import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('成功心跳会解除断网遮罩，即使 API 拦截器已经先将网络标为在线', () => {
  const source = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');
  const heartbeat = source.slice(source.indexOf('self._heartbeatTimer = setInterval'));
  const match = heartbeat.match(/\.then\((function\(res\) \{[\s\S]*?\n      \})\)\.catch/);
  assert.ok(match);
  let restored = 0;
  const app = {
    _offlineLocked: true,
    $store: { state: { network: { online: true } }, commit() {} },
    restoreFromOffline() { restored++; this._offlineLocked = false; }
  };
  const onHealthyHeartbeat = Function('self', 'return (' + match[1] + ')')(app);
  onHealthyHeartbeat({ data: { code: 200 } });
  assert.equal(restored, 1);
  assert.equal(app._offlineLocked, false);
});
