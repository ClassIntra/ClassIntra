import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(new URL('../package.json', import.meta.url));
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var postcss = require('postcss');
var esbuild = createRequire(require.resolve('vite'))('esbuild');
var source = readFileSync(new URL('../src/components/WeatherAnimation.vue', import.meta.url), 'utf8');
var particlesSource = readFileSync(new URL('../src/utils/weather-particles.js', import.meta.url), 'utf8');
var lightningSource = readFileSync(new URL('../src/utils/weather-lightning.js', import.meta.url), 'utf8');
var descriptor = compiler.parse({ source: source, filename: 'WeatherAnimation.vue' });
var template = compiler.compileTemplate({ source: descriptor.template.content, filename: 'WeatherAnimation.vue', id: 'weather-motion' });
var render = Function(template.code + '\nreturn { render: render, staticRenderFns: staticRenderFns };')();

function harness(props, preferences, realWatchers) {
  var nextId = 1;
  var now = 1000;
  var timers = new Map();
  var frames = new Map();
  var ticks = [];
  var listeners = {};
  var attributes = Object.assign({}, preferences && preferences.attributes);
  var mediaListeners = [];
  var observers = [];
  var animations = [];
  var draws = 0;
  var random = Object.create(Math);
  random.random = function() { return 0.1; };
  var media = {
    matches: !!(preferences && preferences.reduceMotion),
    addListener: function(handler) { mediaListeners.push(handler); },
    removeListener: function(handler) { mediaListeners = mediaListeners.filter(function(value) { return value !== handler; }); }
  };
  var doc = {
    hidden: false,
    documentElement: { getAttribute: function(name) { return attributes[name] || null; } },
    addEventListener: function(name, handler) { listeners['document:' + name] = handler; },
    removeEventListener: function(name) { delete listeners['document:' + name]; }
  };
  var win = {
    devicePixelRatio: 1,
    matchMedia: function() { return media; },
    addEventListener: function(name, handler) { listeners['window:' + name] = handler; },
    removeEventListener: function(name) { delete listeners['window:' + name]; },
    MutationObserver: function(handler) {
      var observer = { handler: handler, observing: false, observe: function() { this.observing = true; }, disconnect: function() { this.observing = false; } };
      observers.push(observer);
      return observer;
    }
  };
  function setTimer(handler, delay) { var id = nextId++; timers.set(id, { handler: handler, delay: delay }); return id; }
  function clearTimer(id) { timers.delete(id); }
  function requestFrame(handler) { var id = nextId++; frames.set(id, handler); return id; }
  function cancelFrame(id) { frames.delete(id); }
  var perf = { now: function() { return now; } };
  var particles = Function('window', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame', 'Math', particlesSource.replace('export default', 'return'))(win, perf, requestFrame, cancelFrame, random);
  var lightning = Function('setTimeout', 'clearTimeout', 'Math', lightningSource.replace('export default', 'return'))(setTimer, clearTimer, random);
  var script = descriptor.script.content.replace(/^import .+;\s*$/gm, '').replace('export default', 'return');
  var options = Function('ParticleEngine', 'LightningCtrl', 'window', 'document', 'setTimeout', 'clearTimeout', 'Math', script)(particles, lightning, win, doc, setTimer, clearTimer, random);
  var vm = new Vue({
    props: options.props, propsData: Object.assign({ category: 'rain', weatherCode: '306', isNight: false, paused: false }, props),
    data: options.data, computed: options.computed, methods: options.methods,
    watch: realWatchers ? options.watch : {},
    render: render.render, staticRenderFns: render.staticRenderFns
  });
  vm.$nextTick = function(handler) { ticks.push(handler.bind(vm)); };
  var context = new Proxy({}, { get: function(target, name) {
    if (name === 'clearRect') return function() { draws++; };
    if (name === 'createLinearGradient' || name === 'createRadialGradient') return function() { return { addColorStop: function() {} }; };
    return target[name] || function() {};
  } });
  function element() {
    return { style: {}, animate: function(keyframes, settings) {
      var animation = {
        keyframes: keyframes, settings: settings, playState: 'running', currentTime: 250,
        pause: function() { this.playState = 'paused'; },
        play: function() { this.playState = 'running'; },
        cancel: function() { this.playState = 'idle'; }, onfinish: null, oncancel: null
      };
      animations.push(animation);
      return animation;
    } };
  }
  function layer(selector, data) {
    return {
      querySelectorAll: function() { return (typeof data === 'function' ? data() : data).map(function() { return element(); }); },
      querySelector: function() { return element(); }
    };
  }
  vm.$refs = {
    animRoot: element(), canvas: { offsetWidth: 960, offsetHeight: 600, getContext: function() { return context; } },
    cloudLayer: layer('.cloud', function() { return vm.clouds; }), starsLayer: layer('.star', function() { return vm.stars; }),
    fogLayer: layer('.fog', [1, 2, 3, 4, 5, 6, 7]), fogParticles: layer('.fog-particle', function() { return vm.fogParticleList; }),
    moonEl: element(), sunnyGlow: element(), sunnyRays: element(), heatShimmer: element(), lensFlare: element(), lightningSvg: element()
  };
  function flush() { var limit = 200; while (ticks.length && limit-- > 0) ticks.shift()(); assert.ok(limit > 0, 'nextTick 不应递归重启场景'); }
  function runTimer(id) { var job = timers.get(id); if (!job) return; timers.delete(id); job.handler(); }
  function setPaused(value) {
    vm.paused = value;
    if (options.watch.animationPaused) options.watch.animationPaused.call(vm, vm.animationPaused);
    else options.watch.paused.call(vm, value);
  }
  function syncPreference() {
    if (options.watch.animationPaused) options.watch.animationPaused.call(vm, vm.animationPaused);
  }
  return {
    vm: vm, options: options, particles: particles, lightning: lightning, timers: timers, frames: frames,
    animations: animations, media: media, observers: observers, listeners: listeners,
    draws: function() { return draws; }, flush: flush, runTimer: runTimer, setPaused: setPaused,
    mount: function() { options.mounted.call(vm); flush(); },
    destroy: function() { options.beforeDestroy.call(vm); vm.$destroy(); },
    frame: function() { var entry = frames.entries().next().value; if (!entry) return; frames.delete(entry[0]); now += 16; entry[1](now); },
    attribute: function(name, value) { attributes[name] = value; observers.filter(function(value) { return value.observing; }).forEach(function(value) { value.handler([]); }); syncPreference(); },
    reduced: function(value) { media.matches = value; mediaListeners.slice().forEach(function(handler) { handler({ matches: value }); }); syncPreference(); },
    visibility: function(hidden) { doc.hidden = hidden; if (listeners['document:visibilitychange']) listeners['document:visibilitychange'](); syncPreference(); },
    listenerCount: function() { return Object.keys(listeners).length + mediaListeners.length + observers.filter(function(value) { return value.observing; }).length; }
  };
}

test('初始paused保留雨雪静态素材，但不启动粒子rAF、闪电或流星调度', function() {
  ['rain', 'snow', 'thunder'].forEach(function(category) {
    var env = harness({ category: category, paused: true, weatherCode: category === 'snow' ? '401' : '306' });
    env.mount();
    assert.equal(env.vm.particleEngine.paused, true, category + ' 初始粒子应暂停');
    assert.equal(env.frames.size, 0);
    assert.equal(env.timers.size, 0);
    assert.ok(env.vm.particleEngine.particles.length > 0, '静态雨雪素材保留');
    assert.ok(env.draws() > 0, '暂停状态仍绘制静态帧');
    env.destroy();
  });
});

test('初始paused同时覆盖云、星空、月亮、雾、光照的全部真实WAAPI', function() {
  ['cloudy', 'overcast', 'fog', 'sunny', 'rain', 'snow', 'thunder'].forEach(function(category) {
    [false, true].forEach(function(night) {
      var env = harness({ category: category, isNight: night, paused: true });
      env.mount();
      assert.ok(env.animations.length > 0, category + ' 素材不被删除');
      assert.ok(env.animations.every(function(animation) { return animation.playState === 'paused'; }), category + ' 的动画应全部暂停');
      assert.equal(env.timers.size, 0, '暂停时不再调度新装饰');
      assert.equal(env.vm._render().data.class['anim-paused'], true, 'CSS暂停标记与真实状态一致');
      env.destroy();
    });
  });
});

test('滚动暂停与恢复复用粒子、WAAPI及当前时间，暂停不残留绘制循环或新天气事件', function() {
  var env = harness({ category: 'thunder' });
  env.mount();
  var engine = env.vm.particleEngine;
  var particle = engine.particles[0];
  var animations = env.animations.slice();
  var times = animations.map(function(animation) { return animation.currentTime; });
  env.frame();
  env.setPaused(true);
  assert.equal(env.frames.size, 0);
  assert.equal(env.timers.size, 0);
  assert.ok(animations.every(function(animation) { return animation.playState === 'paused'; }));
  env.setPaused(false);
  assert.equal(env.vm.particleEngine, engine);
  assert.equal(engine.particles[0], particle);
  assert.deepEqual(animations.map(function(animation) { return animation.currentTime; }), times);
  assert.ok(animations.every(function(animation) { return animation.playState === 'running'; }));
  assert.equal(env.frames.size, 1);
  assert.equal(env.timers.size, 1, '恢复只有一个闪电主调度');
  env.destroy();
});

test('真实Vue的paused watcher同步全部动画，重复暂停恢复不增加粒子或定时循环', async function() {
  var env = harness({ category: 'rain' }, null, true);
  env.mount();
  var engine = env.vm.particleEngine;
  for (var i = 0; i < 3; i++) {
    env.vm.paused = true;
    await Vue.nextTick();
    assert.equal(env.frames.size, 0);
    assert.ok(env.animations.every(function(animation) { return animation.playState === 'paused'; }));
    env.vm.paused = false;
    await Vue.nextTick();
    assert.equal(env.frames.size, 1);
    assert.equal(env.vm.particleEngine, engine);
  }
  env.destroy();
  await Vue.nextTick();
  assert.equal(env.frames.size, 0);
  assert.equal(env.listenerCount(), 0);
});

test('闪电正在展示时暂停清除震动和闪光，暂停期间的闪电事件不能再创建资源', function() {
  var env = harness({ category: 'thunder' });
  env.mount();
  env.vm.triggerBolt(env.lightning.generateBolt());
  env.vm.triggerFlash();
  env.flush();
  assert.equal(env.vm.boltActive, true);
  assert.equal(env.vm.flashActive, true);
  assert.ok(env.vm.shakeAnimation);
  env.setPaused(true);
  assert.equal(env.vm.flashActive, false);
  assert.equal(env.vm.boltActive, false);
  assert.equal(env.vm.shakeAnimation, null);
  assert.equal(env.vm.boltAnimation, null);
  var count = env.animations.length;
  env.vm.lightningCtrl.onFlash();
  env.vm.lightningCtrl.onBolt(env.lightning.generateBolt());
  env.flush();
  assert.equal(env.animations.length, count);
  assert.equal(env.timers.size, 0);
  assert.ok(env.animations.every(function(animation) { return animation.playState === 'paused' || animation.playState === 'idle'; }));
  env.setPaused(false);
  assert.equal(env.timers.size, 1);
  env.destroy();
});

test('流星进行中冻结原动画，暂停时无新调度，恢复继续当前时刻', function() {
  var env = harness({ category: 'cloudy', isNight: true });
  env.mount();
  env.runTimer(env.vm.shootingStarTimer);
  env.flush();
  var star = env.vm.shootingStarAnimations[0];
  assert.ok(star);
  var time = star.currentTime;
  env.setPaused(true);
  assert.equal(star.playState, 'paused');
  assert.equal(env.timers.size, 0);
  env.setPaused(false);
  assert.equal(star.playState, 'running');
  assert.equal(star.currentTime, time);
  assert.equal(env.timers.size, 1);
  env.destroy();
  assert.equal(star.onfinish, null);
  assert.equal(star.playState, 'idle');
});

test('系统减动态、应用关闭动效、low和后台都在组件内冻结，恢复时不重复建循环', function() {
  [
    { reduceMotion: true },
    { attributes: { 'data-no-motion': 'true' } },
    { attributes: { 'data-perf': 'low' } }
  ].forEach(function(preferences) {
    var env = harness({ category: 'rain' }, preferences);
    env.mount();
    assert.equal(env.frames.size, 0);
    assert.ok(env.animations.every(function(animation) { return animation.playState === 'paused'; }));
    env.destroy();
  });
  var env = harness({ category: 'rain' });
  env.mount();
  env.reduced(true);
  assert.equal(env.frames.size, 0);
  env.reduced(false);
  assert.equal(env.frames.size, 1);
  env.attribute('data-no-motion', 'true');
  assert.equal(env.frames.size, 0);
  env.attribute('data-no-motion', 'false');
  env.attribute('data-perf', 'low');
  assert.equal(env.frames.size, 0);
  env.attribute('data-perf', 'high');
  env.visibility(true);
  assert.equal(env.frames.size, 0);
  env.visibility(false);
  assert.equal(env.frames.size, 1);
  env.destroy();
  assert.equal(env.listenerCount(), 0);
});

test('暂停中换天气和日夜仍更新静态素材，新WAAPI不会先播放再等待下一次paused变化', function() {
  var env = harness({ category: 'cloudy', paused: true });
  env.mount();
  env.vm.category = 'snow';
  env.options.watch.category.call(env.vm, 'snow', 'cloudy');
  env.flush();
  assert.equal(env.vm.currentCategory, 'snow');
  assert.ok(env.vm.particleEngine.particles.length > 0);
  assert.equal(env.vm.particleEngine.type, 'snow');
  assert.equal(env.frames.size, 0);
  env.vm.category = 'sunny';
  env.options.watch.category.call(env.vm, 'sunny', 'snow');
  env.flush();
  env.vm.isNight = true;
  env.options.watch.isNight.call(env.vm, true);
  env.flush();
  assert.ok(env.vm.stars.length > 0);
  assert.ok(env.vm.moonAnimation);
  assert.equal(env.vm.moonAnimation.playState, 'paused');
  env.vm.isNight = false;
  env.options.watch.isNight.call(env.vm, false);
  env.flush();
  assert.equal(env.vm.stars.length, 0);
  assert.ok(env.vm.sunnyAnimation);
  assert.equal(env.vm.sunnyAnimation.playState, 'paused');
  assert.equal(env.timers.size, 0);
  env.destroy();
});

test('快速多次天气切换仅最新场景生效，旧800ms回调和旧nextTick均失效', function() {
  var env = harness({ category: 'cloudy', isNight: true });
  env.mount();
  env.vm.category = 'rain';
  env.vm.transitionTo('rain');
  var first = Array.from(env.timers.values()).filter(function(job) { return job.delay === 800; })[0];
  env.vm.category = 'snow';
  env.vm.transitionTo('snow');
  var latest = Array.from(env.timers.entries()).filter(function(entry) { return entry[1].delay === 800; });
  assert.equal(latest.length, 1, '始终只有一个场景切换计时器');
  env.runTimer(latest[0][0]);
  first.handler();
  env.flush();
  assert.equal(env.vm.currentCategory, 'snow');
  assert.equal(env.vm.particleEngine.type, 'snow');
  env.destroy();
});

test('淡出过程中暂停立即呈现最新静态天气，不留下透明场景或等待800ms', function() {
  var env = harness({ category: 'cloudy' });
  env.mount();
  env.vm.category = 'rain';
  env.vm.transitionTo('rain');
  var old = Array.from(env.timers.values()).filter(function(job) { return job.delay === 800; })[0];
  assert.equal(env.vm.fading, true);
  env.setPaused(true);
  env.flush();
  assert.equal(env.vm.currentCategory, 'rain');
  assert.equal(env.vm.fading, false);
  assert.equal(env.vm.particleEngine.paused, true);
  assert.equal(env.timers.size, 0);
  old.handler();
  assert.equal(env.timers.size, 0);
  env.destroy();
});

test('上一场景的DOM安装nextTick在快速切换后失效，暂停resize只重绘静态帧', function() {
  var env = harness({ category: 'cloudy' });
  env.mount();
  env.vm.category = 'sunny';
  env.vm.transitionTo('sunny');
  env.runTimer(env.vm.transitionTimer);
  env.vm.category = 'snow';
  env.vm.transitionTo('snow');
  env.runTimer(env.vm.transitionTimer);
  env.flush();
  assert.equal(env.vm.sunnyAnimation, null);
  assert.equal(env.vm.particleEngine.type, 'snow');
  env.setPaused(true);
  var before = env.draws();
  env.listeners['window:resize']();
  env.runTimer(env.vm.resizeTimer);
  assert.ok(env.draws() > before);
  assert.equal(env.frames.size, 0);
  assert.equal(env.timers.size, 0);
  env.destroy();
});

test('销毁清掉切场景、resize、闪电、流星与rAF，强制执行已捕获的旧回调也不会复活', function() {
  var env = harness({ category: 'cloudy', isNight: true });
  env.mount();
  env.vm.category = 'thunder';
  env.vm.transitionTo('thunder');
  env.listeners['window:resize']();
  var stale = Array.from(env.timers.values()).map(function(job) { return job.handler; });
  var count = env.animations.length;
  env.destroy();
  stale.forEach(function(handler) { handler(); });
  env.flush();
  assert.equal(env.frames.size, 0);
  assert.equal(env.timers.size, 0);
  assert.equal(env.listenerCount(), 0);
  assert.equal(env.animations.length, count);
  assert.ok(env.animations.every(function(animation) { return animation.playState === 'idle'; }));
  var early = harness({ category: 'sunny' });
  early.options.mounted.call(early.vm);
  early.destroy();
  early.flush();
  assert.equal(early.animations.length, 0, '挂载nextTick晚到时不得启动');
});

test('闪电双击计时在暂停或销毁时彻底取消，恢复不执行上次的二次闪电', function() {
  var env = harness();
  var strikes = 0;
  var ctrl = env.lightning.create({ doubleStrike: 1, onFlash: function() { strikes++; } });
  env.lightning.start(ctrl);
  var primary = Array.from(env.timers.keys())[0];
  env.runTimer(primary);
  assert.equal(strikes, 1);
  var stale = Array.from(env.timers.values()).map(function(job) { return job.handler; });
  assert.equal(typeof env.lightning.setPaused, 'function');
  env.lightning.setPaused(ctrl, true);
  assert.equal(env.timers.size, 0);
  stale.forEach(function(handler) { handler(); });
  assert.equal(strikes, 1);
  env.lightning.setPaused(ctrl, false);
  assert.equal(env.timers.size, 1);
  env.lightning.destroy(ctrl);
  assert.equal(env.timers.size, 0);
});

test('粒子暂停取消rAF并保留静态帧，迟到帧无法在恢复后制造第二条循环', function() {
  var env = harness({ category: 'rain' });
  env.mount();
  var engine = env.vm.particleEngine;
  var stale = Array.from(env.frames.values())[0];
  var first = engine.particles[0];
  env.particles.setPaused(engine, true);
  assert.equal(env.frames.size, 0);
  env.particles.setPaused(engine, false);
  stale();
  assert.equal(env.frames.size, 1);
  assert.equal(engine.particles[0], first);
  env.particles.destroy(engine);
  stale();
  assert.equal(env.frames.size, 0);
  assert.equal(engine.canvas, null);
  env.destroy();
});

test('模板脚本scoped CSS与天气引擎仍通过Vue2 Chrome80编译，CSS暂停覆盖根和伪元素', function() {
  assert.deepEqual(descriptor.errors, []);
  assert.deepEqual(template.errors, []);
  assert.deepEqual(compiler.compileStyle({ source: descriptor.styles[0].content, filename: 'WeatherAnimation.vue', id: 'weather-motion', scoped: true }).errors, []);
  [descriptor.script.content, template.code, particlesSource, lightningSource].forEach(function(code) {
    assert.doesNotThrow(function() { esbuild.transformSync(code, { loader: 'js', target: 'chrome80' }); });
  });
  var css = postcss.parse(descriptor.styles[0].content);
  var paused = [];
  css.walkRules(function(rule) { if (rule.selector.indexOf('anim-paused') !== -1) paused.push(rule.selector); });
  assert.match(paused.join(','), /anim-paused\s*::before|anim-paused\s*\*::before/);
  assert.match(paused.join(','), /anim-paused\s*::after|anim-paused\s*\*::after/);
  assert.doesNotMatch(descriptor.styles[0].content, /:has\(|\binset\s*:|\baspect-ratio\s*:|\d+dvh\b/);
});
