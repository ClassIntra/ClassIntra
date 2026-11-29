import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// client 源码是不带 type:module 的浏览器 ESM，Node 不能直接 import；
// 与 helpers/load-market-sdk.mjs 同样用 vm 剥掉导出语法后加载。
function loadCleaners() {
  const file = new URL('../src/utils/chat-content-clean.js', import.meta.url);
  const source = readFileSync(file, 'utf8')
    .replace(/export default \{[\s\S]*?\};\s*$/, '')
    .replace(/export \{[\s\S]*?\};/, '');
  const sandbox = vm.createContext({});
  return new vm.Script('(function () {\n' + source + '\nreturn { cleanBotNoise, isBotNoiseOnly, markdownToPreview };\n})', { filename: file.pathname })
    .runInContext(sandbox)();
}

const { cleanBotNoise, isBotNoiseOnly, markdownToPreview } = loadCleaners();

test('bot 日志：delivered_paths + 英文脚手架的碎片消息只留正文', () => {
  const raw = ' delivered_paths=["D:\\\\NetWork\\\\Integration\\\\AstrBot\\\\data\\\\temp\\\\astrbot_plugin_image_generation\\\\gen_841ac982_1795077019_9ee5cf.png"]. These images delivered to user. AI: 眉毛版好了 柳叶眉 远山那种';
  assert.equal(cleanBotNoise(raw), '眉毛版好了 柳叶眉 远山那种');
});

test('bot 日志：整行任务状态是噪音，整条消息应隐藏', () => {
  const raw = '[ImageGenerationTask] task_id=36ef13de, status=succeeded, result_count=1, delivered=true, error=, delivered_paths=["D:\\\\x\\\\gen.png"]. These images was already sent to the user;';
  assert.equal(cleanBotNoise(raw), '');
  assert.equal(isBotNoiseOnly(raw), true);
});

test('bot 日志：正常文本 + 行内任务头，保留正常文本', () => {
  const raw = '这回怎么这么久 画师罢工了？再等等\n\n<ImageGenerationTask> task_id=841ac982,';
  assert.equal(cleanBotNoise(raw), '这回怎么这么久 画师罢工了？再等等');
});

test('bot 日志：纯元数据碎片行是噪音', () => {
  const raw = ' status=succeeded, result_count=1, delivered=true, error=,';
  assert.equal(cleanBotNoise(raw), '');
});

test('bot 日志：普通聊天文本原样保留', () => {
  const raw = '行吧 你一步步拼图呢 下回是不是要点腮红了';
  assert.equal(cleanBotNoise(raw), raw);
  assert.equal(isBotNoiseOnly(raw), false);
});

test('预览：Markdown 图片贴不露出文件名与 URL', () => {
  const raw = '![mwnd81kjf3e32566.png](/api/cloud/files/601d715e3bdeac97f1830b67cdfb435e337574a56808b2239063ffc85142d5a5.png?w=800)\n\n钗头凤·红酥手';
  assert.equal(markdownToPreview(raw), '[图片] 钗头凤·红酥手');
});

test('预览：视频 / 音频链接显示类型占位', () => {
  assert.equal(markdownToPreview('错了 是 [这个](/resources/cloud/botmedia/remote/dv4fc74191d137.mp4)'), '错了 是 [视频]');
  assert.equal(markdownToPreview('![clip.mp4](/x/clip.mp4)'), '[视频]');
  assert.equal(markdownToPreview('![voice.mp3](/x/voice.mp3)'), '[音频]');
});

test('预览：普通链接保留文字，不暴露 URL', () => {
  assert.equal(markdownToPreview('看看 [校历](https://example.com/a/b) 吧'), '看看 校历 吧');
});

test('预览：云盘媒体标签转占位', () => {
  const hash = 'a'.repeat(64);
  assert.equal(markdownToPreview('[cloud-img:' + hash + '.png]'), '[图片]');
  assert.equal(markdownToPreview('[cloud-video:' + hash + '.mp4] 运动会'), '[视频] 运动会');
});
