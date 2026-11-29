import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';

const path = new URL('../src/utils/optical-glass.js', import.meta.url);
function load() {
  assert.ok(existsSync(path), '需要真实背景折射控制器，而非只叠加白色底');
  const source = readFileSync(path, 'utf8').replace(/^import .*;\r?$/gm, '').replace(/export /g, '');
  const api = Function('createGlass', source + '\nreturn { createOpticalGlassController, opticalGlassDirective, setOpticalGlassStatic };')(() => { throw new Error('测试必须注入绘制工厂'); });
  // 本文件测的是折射引擎本体（几何、清理、降级）；静态材质模式另有专门断言。
  if (api.setOpticalGlassStatic) api.setOpticalGlassStatic(false);
  return api;
}
function fixture() {
  const listeners = new Map();
  const observers = [];
  const attrs = new Map();
  const classes = new Set();
  const factoryCalls = [];
  let destroyed = 0;
  const root = { getAttribute: name => attrs.get(name) || null };
  const media = { matches: false, addListener(fn) { this.listener = fn; }, removeListener(fn) { if (this.listener === fn) this.listener = null; } };
  const doc = { documentElement: root, hidden: false,
    createElement: () => ({ style: {}, setAttribute(name, value) { this[name] = value; } }),
    addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  const win = { CSS: { supports: () => true }, matchMedia: () => media,
    getComputedStyle: el => el === element ? { position: 'static', borderTopLeftRadius: '999px', getPropertyValue: () => '.5' } : {},
    MutationObserver: class { constructor(fn) { this.fn = fn; observers.push(this); } observe() {} disconnect() { this.stopped = true; } } };
  const element = { ownerDocument: doc, style: {}, clientWidth: 160, clientHeight: 48, children: [],
    classList: { add: key => classes.add(key), remove: key => classes.delete(key) },
    appendChild(node) { this.children.push(node); node.parentNode = this; },
    removeChild(node) { this.children.splice(this.children.indexOf(node), 1); node.parentNode = null; } };
  const factory = (target, options) => { factoryCalls.push({ target, options }); return { update(value) { factoryCalls.push({ update: value }); }, destroy() { destroyed++; } }; };
  doc.defaultView = win;
  return { element, doc, win, media, attrs, classes, listeners, observers, factoryCalls, factory, get destroyed() { return destroyed; } };
}

test('折射只作用于独立装饰背景，正文、图标和可点击内容不进入位移滤镜', () => {
  const { createOpticalGlassController } = load();
  const f = fixture();
  const control = createOpticalGlassController(f.element, { createGlass: f.factory });
  assert.equal(f.element.children.length, 1);
  assert.equal(f.element.children[0]['aria-hidden'], 'true');
  assert.notEqual(f.factoryCalls[0].target, f.element);
  assert.equal(f.factoryCalls[0].options.mode, 'backdrop');
  assert.equal(f.factoryCalls[0].options.radius, 24);
  assert.equal(f.element.style.filter, undefined);
  control.destroy();
  assert.equal(f.destroyed, 1);
  assert.equal(f.element.children.length, 0);
  assert.equal(f.classes.size, 0);
  assert.equal(f.listeners.size, 0);
  assert.ok(f.observers.every(item => item.stopped));
});

test('低性能/降低透明度停止光学绘制；恢复后重建，减少动态不会冒充降低透明度', () => {
  const { createOpticalGlassController } = load();
  const f = fixture();
  const control = createOpticalGlassController(f.element, { createGlass: f.factory });
  f.attrs.set('data-perf', 'low'); control.refresh();
  assert.equal(f.destroyed, 1);
  f.attrs.delete('data-perf'); control.refresh();
  assert.equal(f.factoryCalls.filter(call => call.target).length, 2);
  f.media.matches = true; f.media.listener();
  assert.equal(f.destroyed, 2);
  f.media.matches = false; f.attrs.set('data-no-motion', 'true'); control.refresh();
  assert.equal(f.factoryCalls.filter(call => call.target).length, 3);
  control.destroy(); control.destroy();
  assert.equal(f.destroyed, 3, '释放必须幂等');
});

test('浏览器不支持背景SVG滤镜时保留CSS玻璃，不把文字改为内容滤镜', () => {
  const { createOpticalGlassController } = load();
  const f = fixture(); f.win.CSS.supports = () => false;
  const control = createOpticalGlassController(f.element, { createGlass: f.factory });
  assert.equal(f.factoryCalls.length, 0);
  assert.equal(f.element.children[0].style.filter, undefined);
  control.destroy();
});

test('Dock的Clear与阅读控件的Regular区分，仍共用一套光学几何与清理规则', () => {
  const { createOpticalGlassController } = load();
  const f = fixture();
  const controller = createOpticalGlassController(f.element, { variant: 'clear', createGlass: f.factory });
  assert.ok(f.factoryCalls[0].options.blur < 4);
  assert.ok(f.classes.has('ci-optical-surface--clear'));
  f.classes.clear();
  controller.refresh();
  assert.ok(f.classes.has('ci-optical-surface--clear'), 'Vue2 更新动态class后必须恢复材质标记');
  assert.ok(f.classes.has('ci-optical-surface'));
  controller.destroy();
  assert.equal(f.classes.size, 0);
});

test('Vue重渲染清除行内定位后恢复玻璃包含块，折射底板不能逃到全屏', () => {
  const { createOpticalGlassController } = load();
  const f = fixture();
  const controller = createOpticalGlassController(f.element, { createGlass: f.factory });
  f.element.style.position = '';
  controller.refresh();
  assert.equal(f.element.style.position, 'relative');
  f.element.style.position = '';
  f.attrs.set('data-perf', 'low');
  controller.refresh();
  assert.equal(f.element.style.position, 'relative', 'CSS回退同样需要正确的包含块');
  controller.destroy();
});

test('原生按钮textContent更新后重接原有背景层，不能永久丢失液态玻璃', () => {
  const f=fixture();
  const control=load().createOpticalGlassController(f.element,{createGlass:f.factory});
  const layer=f.element.children[0];
  f.element.removeChild(layer);
  control.refresh();
  assert.deepEqual(f.element.children,[layer]);
  assert.equal(f.factoryCalls.filter(call=>call.target).length,1,'不重复创建折射引擎');
  control.refresh();assert.equal(f.element.children.length,1);
  control.destroy();assert.equal(f.element.children.length,0);
});

test('静态材质模式：不创建折射镜片，只保留着色底板', () => {
  const api = (() => {
    const source = readFileSync(path, 'utf8').replace(/^import .*;\r?$/gm, '').replace(/export /g, '');
    const mod = Function('createGlass', source + '\nreturn { createOpticalGlassController, setOpticalGlassStatic };')(() => { throw new Error('静态模式不应调用绘制工厂'); });
    mod.setOpticalGlassStatic(true);
    return mod;
  })();
  const f = fixture();
  api.createOpticalGlassController(f.element, { createGlass: f.factory });
  assert.equal(f.factoryCalls.length, 0, '静态模式下不得创建折射镜片');
  assert.equal(f.element.children.length, 1, '底板仍要插入（承担着色与噪点）');
  assert.equal(f.element.children[0].className, 'ci-optical-backdrop');
});
