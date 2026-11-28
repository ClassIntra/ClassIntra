import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../apps/wallet/frontend/Wallet.vue', import.meta.url), 'utf8');

test('钱包支持导出当前筛选的流水 CSV（支付宝/微信同款能力）', () => {
  assert.match(src, /导出流水/);
  assert.match(src, /exportLedger: function \(\)/);
  assert.match(src, /limit: 100, direction: self\.direction/);
  assert.match(src, /if \(next && \+\+pages < 50\) \{ fetchPage\(next\); return; \}/);
  assert.match(src, /\\ufeff/); // BOM：Excel 直接打开不乱码
  assert.match(src, /text\/csv;charset=utf-8/);
  assert.match(src, /class="kind-chip export-chip"/);
});
