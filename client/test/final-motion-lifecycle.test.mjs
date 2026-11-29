import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const compiler = require('vue/compiler-sfc');
const source = readFileSync(new URL('../src/mixins/island-gestures.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');
const pages = readFileSync(new URL('../src/core/page-motion.js', import.meta.url), 'utf8');
const { pageMotionSpec, createPageMotion } = await import('data:text/javascript;base64,' + Buffer.from(pages).toString('base64'));
function harness(attrs = {}, reduced = false) {
  const timers = new Map(), rafs = new Map(), ticks = [], animations = [];
  let key = 0;
  const root = { getAttribute: name => attrs[name] || null };
  const el = { nodeType: 1, style: {}, getBoundingClientRect: () => ({ width: 144, height: 44 }), animate(frames, options) {
    const a = { frames, options, cancel() { this.canceled = true; if (this.oncancel) this.oncancel(); } };
    animations.push(a); return a;
  } };
  const window = { matchMedia: () => ({ matches: reduced }), getComputedStyle: () => ({ getPropertyValue: () => '' }) };
  const options = Function('document', 'window', 'setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', source.replace('export default', 'return'))(
    { documentElement: root }, window, (fn, delay) => { const n = ++key; timers.set(n, { fn, delay }); return n; }, n => timers.delete(n),
    fn => { const n = ++key; rafs.set(n, fn); return n; }, n => rafs.delete(n)
  );
  const vm = { ...options.data(), ...options.methods, islandMode: 'actions', $el: { nodeType: 1, querySelector: () => el },
    $nextTick(fn) { ticks.push(() => fn.call(vm)); } };
  return { vm, el, animations, timers, rafs, ticks, attrs, flush() { while (ticks.length) ticks.shift()(); } };
}

test('岛销毁先保存动画句柄，不因_cleanup将它置空而抛错', () => {
  const f = harness(); let canceled = 0;
  f.vm._flipAnimation = { _cleanup() { f.vm._flipAnimation = null; }, cancel() { canceled++; } };
  assert.doesNotThrow(() => f.vm.cleanupGestureTimers());
  assert.equal(canceled, 1);
});

for (const mode of ['low', 'no-motion', 'reduced']) test('岛FLIP在'+mode+'下取消旧绘制并且不启动新的缩放', () => {
  const f = harness(mode === 'low' ? { 'data-perf': 'low' } : mode === 'no-motion' ? { 'data-no-motion': 'true' } : {}, mode === 'reduced');
  let canceled = 0;
  f.vm._flipAnimation = { cancel() { canceled++; } };
  f.vm.animateIslandHeight();
  f.el.getBoundingClientRect = () => ({ width: 280, height: 204 });
  f.flush();
  assert.equal(f.animations.length, 0);
  assert.equal(canceled, 1);
});

test('音乐上滑收起的迟到回调不能覆盖其后到达的紧急通知', () => {
  const f = harness();
  f.vm.islandMode = 'music-compact'; f.vm.swipeDy = -80;
  f.vm.onTouchEnd({ changedTouches: [{ clientX: 0 }] });
  f.vm.islandMode = 'notification';
  for (const job of [...f.timers.values()]) job.fn();
  assert.equal(f.vm.islandMode, 'notification');
  assert.notEqual(f.vm.musicIslandDismissed, true);
});

test('销毁取消上滑/复位定时器和排队的nextTick，不在卸载后复活动画', () => {
  const f = harness();
  f.vm.islandMode = 'music-compact'; f.vm.swipeDy = -80;
  f.vm.onTouchEnd({ changedTouches: [{ clientX: 0 }] });
  f.vm.animateIslandHeight();
  f.vm.cleanupGestureTimers();
  f.el.getBoundingClientRect = () => ({ width: 280, height: 204 }); f.flush();
  assert.equal(f.timers.size, 0);
  assert.equal(f.rafs.size, 0);
  assert.equal(f.animations.length, 0);
});

test('页面转场不淡化含玻璃的祖先，返回桌面不再从小图标缩放整个壁纸', () => {
  for (const kind of ['open', 'push', 'pop', 'home']) {
    const spec = pageMotionSpec(kind, { x: 20, y: 20, w: 60, h: 60 }, 960, 600);
    assert.ok(spec.frames.every(frame => frame.opacity === undefined || frame.opacity === 1));
  }
  let calls = 0;
  createPageMotion(() => {}).play({ animate() { calls++; } }, 'home');
  assert.equal(calls, 0);
  assert.match(app, /import \{ createPageMotion \} from '@\/core\/page-motion'/);
  assert.doesNotMatch(app, /function playZoomTransitionEl|function playSlideTransitionEl/);
});

test('App等待页面时持有路由代号且可取消，旧ready回调不能在新页面启动动画', () => {
  const parsed = compiler.parse({ source: app, filename: 'App.vue' });
  const helpers = parsed.script.content.split('export default')[0].replace(/^import .*;\s*$/gm, '');
  const jobs = new Map(); let seq = 0, played = 0;
  const win = { requestAnimationFrame(fn) { const n = ++seq; jobs.set(n, fn); return n; } };
  const waitPageReady = Function('window', helpers + ';return waitPageReady;')(win);
  const vm = { _routeMotionEpoch: 1, $route: { fullPath: '/music' }, $refs: {} };
  waitPageReady(vm, () => played++, 0, 1, '/music');
  vm._routeMotionEpoch = 2; vm.$route.fullPath = '/weather';
  vm.$refs.pageBoundary = { $el: { querySelector: () => ({}) } };
  for (const fn of jobs.values()) fn();
  assert.equal(played, 0);
});

test('真实App路由watcher接入取消器，快速导航只播放最后一个页面', () => {
  const script = compiler.parse({ source: app, filename: 'App.vue' }).script.content;
  const dependencies = {};
  for (const match of script.matchAll(/^import (.+) from .+;$/gm)) {
    for (const name of match[1].replace(/[{}]/g, '').split(',').map(s => s.trim())) dependencies[name] = {};
  }
  const rafs = new Map(), ticks = [], marks = new Map(); let seq = 0, canceled = 0, enabled = true;
  const win = { innerWidth: 960, innerHeight: 600, requestAnimationFrame(fn) { const n = ++seq; rafs.set(n, fn); return n; }, cancelAnimationFrame(n) { rafs.delete(n); } };
  dependencies.createPageMotion = createPageMotion;
  dependencies.appOpenTransition = { enabled: () => enabled };
  const options = Function(...Object.keys(dependencies), 'window', 'document', script.replace(/^import .+;\s*$/gm, '').replace('export default', 'return'))(
    ...Object.values(dependencies), win, { documentElement: { setAttribute(k, v) { marks.set(k, v); }, removeAttribute(k) { marks.delete(k); } } }
  );
  const vm = { ...options.methods, $route: { path: '/music' }, $refs: {}, $nextTick(fn) { ticks.push(() => fn.call(vm)); }, syncOverlayGate() {} };
  const watch = options.watch.$route;
  watch.call(vm, { path: '/music' }, { path: '/weather' });
  ticks.shift()();
  vm.$route = { path: '/calendar' };
  watch.call(vm, vm.$route, { path: '/music' });
  let played = 0;
  vm.$refs.pageBoundary = { $el: { querySelector: () => ({}), animate() { played++; return { cancel() { canceled++; } }; } } };
  ticks.shift()();
  for (const fn of rafs.values()) fn();
  assert.equal(played, 1);
  assert.equal(marks.get('data-page-moving'), 'true');
  enabled = false;
  watch.call(vm, { path: '/community' }, vm.$route);
  assert.equal(canceled, 1);
  assert.equal(marks.has('data-page-moving'), false);
});
