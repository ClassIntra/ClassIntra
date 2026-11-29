import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('全局 toast 有生命周期进度条，连续提示会重新起跑', () => {
  const app = read('client/src/App.vue');
  const store = read('client/src/store/modules/toast.js');
  assert.match(app, /:key="toast\.seq" v-if="toast\.show" class="global-toast"/);
  assert.match(app, /class="toast-progress" :style="\{ '--toast-duration'/);
  assert.match(app, /@keyframes toast-progress-shrink/);
  assert.match(app, /prefers-reduced-motion[\s\S]{0,120}\.toast-progress \{ animation: none/);
  assert.match(store, /duration: 4000,\s*seq: 0/);
  assert.match(store, /state\.seq = \(state\.seq \|\| 0\) \+ 1/);
  // Material 3：带操作的提示不自动消失；普通提示 4–10s
  assert.match(store, /payload\.link \? 0 : 4000/);
  assert.match(store, /if \(duration > 0\) \{[\s\S]{0,160}_toastTimer = setTimeout/);
  assert.match(app, /v-if="toast\.duration > 0" class="toast-progress"/);
});

test('撤回自己的消息有一句轻轻的玩笑，对方的仍保持中性', () => {
  const bubble = read('client/src/components/ChatBubble.vue');
  assert.match(bubble, /class="bubble-recalled">\{\{ recallText \}\}</);
  assert.match(bubble, /if \(!this\.isOwn\) return '该消息已撤回'/);
  assert.match(bubble, /就当没发生过[\s\S]{0,80}悄悄改个错别字吧[\s\S]{0,80}重新说一遍/);
  assert.match(bubble, /hash = \(hash \* 31 \+ id\.charCodeAt\(i\)\) >>> 0/);
});

test('聊天发送键有一次性轻弹反馈，并在销毁时清理计时器', () => {
  const chat = read('apps/chat/frontend/Chat.vue');
  assert.match(chat, /sendPulse: false/);
  assert.match(chat, /'send-btn--pulse': sendPulse/);
  assert.match(chat, /@keyframes send-glyph-pop/);
  assert.match(chat, /prefers-reduced-motion[\s\S]{0,160}send-btn--pulse/);
  assert.match(chat, /if \(this\._sendPulseTimer\) \{ clearTimeout\(this\._sendPulseTimer\)/);
});

test('音乐收藏有一次心跳动画，且尊重减弱动态偏好', () => {
  const music = read('apps/music/frontend/Music.vue');
  assert.match(music, /'fav-pop': song\.isFavorite/);
  assert.match(music, /song\.isFavorite \? 'fav-on' : 'fav-off'/);
  assert.match(music, /@keyframes fav-heart-pop/);
  assert.match(music, /prefers-reduced-motion[\s\S]{0,160}\.song-row-fav i\.fav-pop \{ animation: none/);
});
