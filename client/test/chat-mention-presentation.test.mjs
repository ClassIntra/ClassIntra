import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/utils/rich-text-renderer.js', import.meta.url), 'utf8');
const RichTextRenderer = (await import('data:text/javascript;base64,' +
  Buffer.from(source.replace(/export default\s*\{[\s\S]*$/, '') +
    '\nexport default { renderRichText: renderRichText, applyMentionHighlight: applyMentionHighlight };').toString('base64'))).default;

test('@提及在聊天气泡里被渲染成醒目 chip，普通正文不受影响', () => {
  const html = RichTextRenderer.renderRichText('@全体成员 明天开会 @张三', { mentions: true });
  assert.match(html, /<span class="chat-mention">@全体成员<\/span>/);
  assert.match(html, /<span class="chat-mention">@张三<\/span>/);
  assert.ok(!/chat-mention/.test(RichTextRenderer.renderRichText('@全体成员 明天开会')),
    '非聊天富文本默认不高亮');
});

test('@高亮不破坏链接、搜索高亮与 HTML 转义', () => {
  const html = RichTextRenderer.renderRichText('@小林 看 https://example.com <script>坏</script>', {
    mentions: true, linksAsText: true
  });
  assert.match(html, /<span class="chat-mention">@小林<\/span>/);
  assert.doesNotMatch(html, /<script>/);
});

test('群聊里输入 @ 自动弹选人，键盘上下/Enter 可选，鼠标悬停同步高亮', () => {
  const chat = readFileSync(new URL('../../apps/chat/frontend/Chat.vue', import.meta.url), 'utf8');
  // 必须直接读 DOM 最新值：v-model 与 @input 的执行顺序不保证
  assert.match(chat, /var el = e && e\.target \? e\.target : this\.\$refs\.composerInput/);
  assert.match(chat, /var text = el && typeof el\.value === 'string' \? el\.value : \(this\.inputText \|\| ''\)/);
  assert.match(chat, /caret > 0 && text\.charAt\(caret - 1\) === '@'\) this\.openMentionPicker\(\)/);
  assert.match(chat, /@keydown\.down\.prevent="moveMentionSelection\(1\)"/);
  assert.match(chat, /@keydown\.up\.prevent="moveMentionSelection\(-1\)"/);
  assert.match(chat, /@keydown\.enter\.prevent="pickMentionAtActive"/);
  assert.match(chat, /:class="\{ 'is-active': index === mentionActiveIndex \}"/);
  assert.match(chat, /class="mention-popover" role="listbox"/);
  assert.doesNotMatch(chat, /class="modal-overlay" @click\.self="showMentionPicker = false"/);
  assert.match(chat, /mentionOptions: function\(\)/);
  assert.match(chat, /mentionSearch: function\(\)[\s\S]{0,120}mentionActiveIndex = 0/);
});

test('@全体成员对群内所有成员开放，前后端都不做角色限制', () => {
  const chat = readFileSync(new URL('../../apps/chat/frontend/Chat.vue', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../../server/src/ws/chat-server.js', import.meta.url), 'utf8');
  assert.match(chat, /if \(this\.isGroupChat\(this\.currentChat\) \|\| this\.currentChat === 'public'\)[\s\S]{0,120}id: 'all'/);
  assert.doesNotMatch(chat, /if \(userId === 'all'\)[\s\S]{0,80}isGroupManagerOfCurrent/);
  assert.match(server, /if \(data\.mention_all === true\) extra\.mention_all = true;/);
  assert.doesNotMatch(server, /mention_all === true && isGroupManager/);
});
