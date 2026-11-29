import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

// 用真实算法验证几何；不依赖 Vue 或浏览器截图桩。
const url = new URL('../src/utils/liquid-glass.js', import.meta.url);
const load = async () => import('data:text/javascript;base64,' + Buffer.from(readFileSync(url, 'utf8')).toString('base64'));

test('背景 cover 坐标与 CSS center/cover 一致', async () => {
  const { coverGeometry } = await load();
  const landscape = coverGeometry(1600, 900, 960, 600);
  assert.equal(landscape.scale, 2 / 3);
  assert.ok(Math.abs(landscape.left + 53.33333333333333) < 0.000001);
  assert.equal(landscape.top, 0);
  const portrait = coverGeometry(600, 1200, 960, 600);
  assert.equal(portrait.scale, 1.6);
  assert.equal(portrait.top, -660);
  assert.equal(coverGeometry(0, 900, 960, 600), null);
});

test('胶囊中心不折射，曲面边缘有偏移且始终落在照片内', async () => {
  const { lensCoordinate } = await load();
  const center = lensCoordinate(100, 25, 200, 50, 1);
  assert.equal(center.x, 100);
  assert.equal(center.y, 25);
  const edge = lensCoordinate(100, 1, 200, 50, 1);
  assert.ok(edge.y > 1 && edge.y < 25);
  assert.ok(lensCoordinate(100, 1, 200, 50, 0.2).y < edge.y);
});

test('CSS 渐变层不在函数内的逗号处分开，保留 rgba', async () => {
  const { splitLayers } = await load();
  assert.deepEqual(splitLayers('radial-gradient(90% 70% at 80% 8%, rgba(2,4,6,.5) 0%, rgba(2,4,6,0) 55%), linear-gradient(135deg, #000 0%, #fff 100%)'), [
    'radial-gradient(90% 70% at 80% 8%, rgba(2,4,6,.5) 0%, rgba(2,4,6,0) 55%)',
    'linear-gradient(135deg, #000 0%, #fff 100%)'
  ]);
});

test('视频折射使用限量缓冲，静态预览保留细节', async () => {
  const { lensBufferSize } = await load();
  assert.deepEqual(lensBufferSize(500, 80, true), { width: 300, height: 48 });
  assert.deepEqual(lensBufferSize(310, 72, false), { width: 310, height: 72 });
  const wide = lensBufferSize(1600, 80, true);
  assert.ok(wide.width * wide.height <= 18000);
});

test('视频裁取玻璃所覆盖的源区域，边界不超出照片', async () => {
  const { lensSourceRect } = await load();
  assert.deepEqual(lensSourceRect(1920, 1200, 960, 600, 230, 504, 500, 80), { x: 460, y: 1008, width: 1000, height: 160 });
  assert.deepEqual(lensSourceRect(1920, 1200, 960, 600, -10, 590, 100, 30), { x: 0, y: 1180, width: 180, height: 20 });
});
