import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const path = new URL('../src/utils/glass-webgl.js', import.meta.url);
const load = async () => {
  const geometry = 'data:text/javascript;base64,' + readFileSync(new URL('../src/utils/liquid-glass.js', import.meta.url)).toString('base64');
  const source = readFileSync(path, 'utf8').replace("from './liquid-glass'", 'from ' + JSON.stringify(geometry));
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
};

test('无硬件加速或驱动拒绝时，明确返回回退而非中断界面', async () => {
  const { createGlassRenderer } = await load();
  assert.equal(createGlassRenderer({ getContext: () => null }), null);
  assert.equal(createGlassRenderer({ getContext: () => { throw new Error('GPU unavailable'); } }), null);
});

test('着色器编译失败时释放已创建的 GPU 资源', async () => {
  const { createGlassRenderer } = await load();
  let deletedProgram = 0;
  let deletedShader = 0;
  const gl = {
    getParameter: () => 4096,
    createProgram: () => ({}),
    createShader: () => ({}),
    shaderSource() {}, compileShader() {}, attachShader() {},
    getShaderParameter: () => false,
    deleteProgram: () => { deletedProgram++; },
    deleteShader: () => { deletedShader++; }
  };
  assert.equal(createGlassRenderer({ getContext: () => gl }), null);
  assert.equal(deletedProgram, 1);
  assert.equal(deletedShader, 1);
});

test('纹理超限或上传错误码也触发回退，不把黑色画面当作成功', async () => {
  const { createGlassRenderer } = await load();
  function driver(limit, error) {
    const methods = {
      NO_ERROR: 0, getParameter: () => limit,
      createProgram: () => ({}), createShader: () => ({}), createBuffer: () => ({}), createTexture: () => ({}),
      getShaderParameter: () => true, getProgramParameter: () => true, getAttribLocation: () => 0,
      getUniformLocation: () => ({}), isContextLost: () => false, getError: () => error
    };
    return new Proxy(methods, { get: (target, key) => key in target ? target[key] : () => {} });
  }
  const video = { videoWidth: 1920, videoHeight: 1080 };
  const rect = { x: 0, y: 0, width: 1000, height: 160 };
  for (const gl of [driver(1024, 0), driver(4096, 1281)]) {
    const renderer = createGlassRenderer({ getContext: () => gl, width: 500, height: 80 });
    assert.ok(renderer);
    assert.equal(renderer.draw(video, rect, 500, 80, 0.5, false), false);
    renderer.dispose();
  }
});
