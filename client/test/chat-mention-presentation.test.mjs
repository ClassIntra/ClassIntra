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

test('@全体成员只向群主/管理员开放，前后端都有守卫', () => {
  const chat = readFileSync(new URL('../../apps/chat/frontend/Chat.vue', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../../server/src/ws/chat-server.js', import.meta.url), 'utf8');
  assert.match(chat, /v-if="isGroupChat\(currentChat\) && isGroupManagerOfCurrent"[^\n]*@click="insertMention\('all'\)"/);
  assert.match(chat, /if \(userId === 'all'\)[\s\S]{0,120}if \(!self\.isGroupManagerOfCurrent\) return/);
  assert.match(server, /data\.mention_all === true && isGroupManager\(groupId, userId\)/);
});
