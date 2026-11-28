import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');

test('@ 选人不会留下触发用的多余 @', () => {
  const chat = read('apps/chat/frontend/Chat.vue');
  assert.match(chat, /before = before\.replace\(\/@\\s\*\$\/, ''\)/);
});

test('云盘多选会把全部选中文件回传，不再只取第一个', () => {
  const picker = read('apps/resource/frontend/CloudFilePicker.vue');
  const receiver = read('client/src/mixins/cloud-picker-receiver.js');
  assert.match(picker, /__cloudPickerFiles/);
  assert.match(picker, /self\.selectedHashes\.map\(function\(id\)/);
  assert.doesNotMatch(picker, /var firstHash = self\.selectedHashes\[0\]/);
  assert.match(receiver, /sessionStorage\.getItem\('__cloudPickerFiles'\) \|\| sessionStorage\.getItem\('__cloudPickerFile'\)/);
  assert.match(receiver, /Array\.isArray\(parsed && parsed\.files\) \? parsed\.files : \[parsed\]/);
  assert.match(receiver, /files\.forEach\(this\.onCloudImageSelect, this\)/);
});
