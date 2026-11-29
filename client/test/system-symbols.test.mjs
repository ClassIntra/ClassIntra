import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(new URL('../package.json', import.meta.url));
var Vue = require('vue/dist/vue.runtime.common.js');
var symbolsUrl = new URL('../src/utils/system-symbols.js', import.meta.url);
var componentUrl = new URL('../src/components/SystemSymbol.vue', import.meta.url);
var requiredNames = [
  'back', 'close', 'plus', 'minus', 'search', 'gear', 'info', 'check',
  'chevron-right', 'chevron-left', 'chevron-up', 'chevron-down', 'left', 'up', 'down',
  'person', 'people', 'bell', 'lock', 'pin', 'photo', 'cloud', 'folder', 'document',
  'trash', 'clock', 'calendar', 'arrow-up-right', 'sign-out', 'refresh', 'download',
  'upload', 'link', 'copy', 'more', 'sliders', 'heart', 'play', 'pause', 'share',
  'bookmark', 'shield', 'grid', 'list', 'calculator', 'sun', 'moon'
];
var frequentControlAliases = {
  'fa-music': 'music', 'fa-star': 'star',
  'fa-rotate-left': 'rotate-left', 'fa-rotate-right': 'rotate-right', 'fa-rotate': 'rotate',
  'fa-video': 'video', 'fa-palette': 'palette', 'fa-film': 'film', 'fa-utensils': 'utensils',
  'fa-fire': 'fire', 'fa-store': 'store', 'fa-clock-rotate-left': 'clock-rotate-left',
  'fa-cloud-arrow-up': 'cloud-arrow-up', 'fa-cloud-arrow-down': 'cloud-arrow-down',
  'fa-calendar-day': 'calendar-day', 'fa-microphone': 'microphone', 'fa-gift': 'gift',
  'fa-key': 'key', 'fa-face-smile': 'face-smile', 'fa-plug': 'plug',
  'fa-chart-line': 'chart-line', 'fa-right-left': 'right-left', 'fa-cake-candles': 'cake-candles',
  'fa-globe': 'globe', 'fa-envelope-open-text': 'envelope-open-text',
  'fa-user-pen': 'user-pen', 'fa-database': 'database', 'fa-circle-exclamation': 'circle-exclamation',
  'fa-square-poll-vertical': 'poll', 'fa-chart-bar': 'chart-bar', 'fa-clipboard-list': 'checklist',
  'fa-camera': 'camera', 'fa-magnifying-glass-plus': 'zoom-in', 'fa-magnifying-glass-minus': 'zoom-out', 'fa-expand': 'expand'
};
requiredNames = requiredNames.concat(Object.keys(frequentControlAliases).map(function(alias) {
  return frequentControlAliases[alias];
}));

function sourceUrl(source) {
  return 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
}

function loadSymbols(suffix) {
  assert.ok(existsSync(symbolsUrl), 'system-symbols.js must provide the new symbol API');
  return import(sourceUrl(readFileSync(symbolsUrl, 'utf8') + (suffix || '')));
}

async function loadComponent() {
  assert.ok(existsSync(componentUrl), 'SystemSymbol.vue must provide the Vue 2 component');
  var source = readFileSync(componentUrl, 'utf8');
  var script = source.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(script, 'component must contain an executable script');
  var moduleUrl = sourceUrl(readFileSync(symbolsUrl, 'utf8'));
  var code = script[1].replace(/from\s+'[^']*system-symbols(?:\.js)?'/g, 'from ' + JSON.stringify(moduleUrl));
  return (await import(sourceUrl(code))).default;
}

function renderComponent(component, props, prepare) {
  var instance = new (Vue.extend(component))({ propsData: props || {} });
  try {
    if (prepare) prepare(instance);
    return instance._render();
  } finally {
    instance.$destroy();
  }
}

// 只替换文档边界；安装函数仍生成实际使用的 CSS，不改写内容节点。
function createDocument() {
  var elements = [];
  var created = [];
  return {
    elements: elements,
    created: created,
    head: {
      appendChild: function(element) {
        elements.push(element);
        return element;
      }
    },
    createElement: function(tag) {
      assert.equal(tag, 'style', 'installer must not add scripts, links or SVG DOM');
      var element = { tagName: 'STYLE', id: '', textContent: '' };
      created.push(element);
      return element;
    },
    getElementById: function(id) {
      return elements.find(function(element) { return element.id === id; }) || null;
    },
    addEventListener: function() { assert.fail('installer must not retain document listeners'); },
    querySelectorAll: function() { assert.fail('installer must not scan or rewrite content'); }
  };
}

function withDocument(doc, callback) {
  var previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  if (doc === undefined) delete globalThis.document;
  else globalThis.document = doc;
  function restore() {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  }
  try {
    var result = callback();
    if (result && typeof result.finally === 'function') return result.finally(restore);
    restore();
    return result;
  } catch (error) {
    restore();
    throw error;
  }
}

function installedCss(symbols) {
  return withDocument(createDocument(), function() {
    return symbols.installSystemSymbols().textContent;
  });
}

function cssRule(css, alias, context) {
  var selector = '#app ' + (context ? context + ' ' : '') + '.fa-solid.' + alias + '::before';
  var rules = css.match(/[^{}]+\{[^{}]*\}/g) || [];
  return rules.find(function(rule) {
    var selectors = rule.slice(0, rule.indexOf('{')).split(',').map(function(value) { return value.trim(); });
    return selectors.indexOf(selector) !== -1 && rule.indexOf('data:image/svg+xml,') !== -1;
  });
}

function svgInRule(rule) {
  assert.ok(rule, 'expected an explicitly mapped system control');
  var match = rule.match(/url\(["']?(data:image\/svg\+xml,[^"')\s]+)["']?\)/);
  assert.ok(match, 'control must use a self-contained encoded SVG mask');
  return decodeURIComponent(match[1].slice('data:image/svg+xml,'.length));
}

test('all required names have distinct authored geometry with one 24px round stroke system', async function() {
  var symbols = await loadSymbols();
  var unique = new Set();
  var fallback = symbols.systemSymbolSvg('missing-symbol');
  requiredNames.forEach(function(name) {
    var svg = symbols.systemSymbolSvg(name);
    assert.equal(typeof svg, 'string');
    assert.match(svg, /^<svg\s/);
    assert.match(svg, /viewBox="0 0 24 24"/);
    assert.match(svg, /fill="none"/);
    assert.match(svg, /stroke="white"/);
    assert.match(svg, /stroke-linecap="round"/);
    assert.match(svg, /stroke-linejoin="round"/);
    var widths = Array.from(svg.matchAll(/stroke-width="([\d.]+)"/g));
    assert.equal(widths.length, 1, name + ' inherits a single stroke width');
    assert.ok(Number(widths[0][1]) >= 1.65 && Number(widths[0][1]) <= 1.8);
    assert.equal(widths[0][1], '1.75');
    assert.match(svg, /<path d="[MmLlHhVvCcSsQqTtAaZz\d.,\s-]+"\/>/);
    assert.doesNotMatch(svg, /<(?!\/?svg\b|path\b)[a-z]|\b(?:href|style|on\w+)\s*=|url\(/i);
    if (name !== 'info') assert.notEqual(svg, fallback, name + ' must not silently fall back');
    unique.add(svg);
  });
  assert.ok(unique.size >= 40, 'unrelated controls must not share generic placeholder geometry');
});

test('unknown, inherited, malformed and hostile names return the fixed info fallback without coercion', async function() {
  var symbols = await loadSymbols();
  var fallback = symbols.systemSymbolSvg('info');
  var coerced = false;
  var malicious = { toString: function() { coerced = true; throw new Error('must not coerce names'); } };
  var names = [
    undefined, null, true, 12, [], malicious, '', 'unknown', 'constructor', '__proto__',
    'toString', 'hasOwnProperty', 'SEARCH', ' search ', 'fa-solid fa-search', 'a'.repeat(10000),
    '<script>globalThis.symbolInjected = true</script>',
    '" onload="globalThis.symbolInjected = true',
    'https://example.invalid/icon.svg', 'data:image/svg+xml,<svg onload="alert(1)"/>',
    'search);background:url(https://example.invalid)', 'search\u0000'
  ];
  names.forEach(function(name) { assert.equal(symbols.systemSymbolSvg(name), fallback); });
  assert.equal(coerced, false);
  assert.equal(globalThis.symbolInjected, undefined);
});

test('shared definitions cannot be mutated to inject geometry into later component or mask output', async function() {
  var symbols = await loadSymbols();
  var before = symbols.systemSymbolSvg('search');
  var definition = symbols.systemSymbolDefinition('search');
  assert.ok(Object.isFrozen(definition));
  assert.ok(Object.isFrozen(definition.paths));
  assert.throws(function() { definition.paths[0] = '"><script>alert(1)</script>'; }, TypeError);
  assert.throws(function() { definition.strokeWidth = 9; }, TypeError);
  assert.equal(symbols.systemSymbolSvg('search'), before);
  assert.equal(symbols.systemSymbolDefinition('__proto__'), symbols.systemSymbolDefinition('info'));
});

test('direction shorthand resolves to the same safe chevron geometry', async function() {
  var symbols = await loadSymbols();
  ['left', 'right', 'up', 'down'].forEach(function(name) {
    assert.equal(symbols.systemSymbolSvg(name), symbols.systemSymbolSvg('chevron-' + name));
  });
});

test('Vue 2 renders decorative SVG paths with currentColor and the default size of 20', async function() {
  var component = await loadComponent();
  assert.equal(component.props.name.type, String);
  assert.deepEqual(component.props.size.type, [Number, String]);
  assert.equal(component.props.size.default, 20);
  var vnode = renderComponent(component, { name: 'search' });
  assert.equal(vnode.tag, 'svg');
  assert.equal(vnode.data.attrs['aria-hidden'], 'true');
  assert.equal(vnode.data.attrs.focusable, 'false');
  assert.equal(vnode.data.attrs.width, 20);
  assert.equal(vnode.data.attrs.height, 20);
  assert.equal(vnode.data.attrs.viewBox, '0 0 24 24');
  assert.equal(vnode.data.attrs.stroke, 'currentColor');
  assert.equal(vnode.data.attrs.fill, 'none');
  assert.equal(vnode.data.attrs['stroke-width'], 1.75);
  assert.equal(vnode.data.attrs['stroke-linecap'], 'round');
  assert.equal(vnode.data.attrs['stroke-linejoin'], 'round');
  assert.ok(vnode.children.length > 0);
  assert.equal(vnode.data.domProps, undefined);
  assert.equal(component.inheritAttrs, false, 'inherited attrs must not override decorative SVG semantics');
});

test('component and serialized SVG use exactly the same path definitions for every required name', async function() {
  var symbols = await loadSymbols();
  var component = await loadComponent();
  requiredNames.forEach(function(name) {
    var vnode = renderComponent(component, { name: name });
    var paths = vnode.children.map(function(child) {
      assert.equal(child.tag, 'path');
      assert.deepEqual(Object.keys(child.data.attrs), ['d']);
      assert.equal(child.data.domProps, undefined);
      return child.data.attrs.d;
    });
    assert.deepEqual(paths, Array.from(symbols.systemSymbolSvg(name).matchAll(/<path d="([^"]+)"\/>/g), function(match) { return match[1]; }));
  });
});

test('component never creates executable nodes or external references from hostile names or slots', async function() {
  var component = await loadComponent();
  var safe = renderComponent(component, { name: 'info' });
  ['<svg onload="alert(1)">', '<script>alert(1)</script>', 'https://example.invalid/icon.svg', '__proto__', 'missing'].forEach(function(name) {
    var vnode = renderComponent(component, { name: name }, function(instance) {
      instance.$slots.default = [instance.$createElement('script', { attrs: { src: 'https://example.invalid/payload.js' } })];
    });
    assert.deepEqual(vnode.children.map(function(child) { return child.data.attrs; }), safe.children.map(function(child) { return child.data.attrs; }));
    assert.equal(vnode.tag, 'svg');
    assert.equal(vnode.data.domProps, undefined);
    assert.doesNotMatch(JSON.stringify(vnode.data), /onload|https:|script|innerHTML/);
  });
  assert.doesNotMatch(readFileSync(componentUrl, 'utf8'), /v-html|innerHTML|outerHTML/);
});

test('component accepts numeric and CSS sizes while rejecting malformed or injected sizes', async function() {
  var component = await loadComponent();
  [24, 18.5, '24', '1.25em', '2rem', '32px', '100%'].forEach(function(size) {
    var attrs = renderComponent(component, { name: 'plus', size: size }).data.attrs;
    assert.equal(attrs.width, size);
    assert.equal(attrs.height, size);
  });
  [0, -2, NaN, Infinity, '', '0', '-3px', 'auto', 'calc(2px + 1em)', '20" onload="alert(1)', 'url(https://example.invalid)'].forEach(function(size) {
    var attrs = renderComponent(component, { name: 'plus', size: size }).data.attrs;
    assert.equal(attrs.width, 20);
    assert.equal(attrs.height, 20);
  });
});

test('installer is safe before a DOM exists and installs normally when a document becomes available', async function() {
  var symbols = await loadSymbols();
  withDocument(undefined, function() { assert.equal(symbols.installSystemSymbols(), null); });
  withDocument({ head: null }, function() { assert.equal(symbols.installSystemSymbols(), null); });
  var doc = createDocument();
  withDocument(doc, function() {
    assert.equal(symbols.installSystemSymbols(), doc.elements[0]);
    assert.equal(doc.elements.length, 1);
  });
});

test('repeated installation, including another module instance, retains exactly one stable style', async function() {
  var symbols = await loadSymbols();
  var reloaded = await loadSymbols('\n// 独立加载的模块实例');
  var doc = createDocument();
  withDocument(doc, function() {
    var first = symbols.installSystemSymbols();
    var css = first.textContent;
    for (var i = 0; i < 100; i++) assert.equal(symbols.installSystemSymbols(), first);
    assert.equal(reloaded.installSystemSymbols(), first);
    assert.equal(doc.created.length, 1);
    assert.equal(doc.elements.length, 1);
    assert.equal(first.textContent, css);
    assert.ok(first.id);
  });
  withDocument(createDocument(), function() { assert.ok(symbols.installSystemSymbols()); });
});

test('importing the symbol module does not touch the document or automatically install styles', async function() {
  var doc = createDocument();
  await withDocument(doc, function() { return loadSymbols('\n// 只导入，不应产生文档副作用'); });
  assert.equal(doc.created.length, 0);
  assert.equal(doc.elements.length, 0);
});

test('explicit Font Awesome control aliases map both solid and regular classes to the shared SVG', async function() {
  var symbols = await loadSymbols();
  var css = installedCss(symbols);
  var aliases = {
    'fa-gear': 'gear', 'fa-cog': 'gear', 'fa-search': 'search', 'fa-magnifying-glass': 'search',
    'fa-xmark': 'close', 'fa-times': 'close', 'fa-close': 'close',
    'fa-arrow-left': 'back', 'fa-chevron-left': 'chevron-left', 'fa-chevron-right': 'chevron-right',
    'fa-chevron-up': 'chevron-up', 'fa-chevron-down': 'chevron-down',
    'fa-plus': 'plus', 'fa-minus': 'minus', 'fa-check': 'check',
    'fa-info-circle': 'info', 'fa-circle-info': 'info', 'fa-user': 'person', 'fa-users': 'people',
    'fa-bell': 'bell', 'fa-lock': 'lock', 'fa-thumbtack': 'pin', 'fa-image': 'photo',
    'fa-folder': 'folder', 'fa-file': 'document', 'fa-file-lines': 'document',
    'fa-trash': 'trash', 'fa-trash-can': 'trash', 'fa-clock': 'clock',
    'fa-calendar': 'calendar', 'fa-calendar-days': 'calendar',
    'fa-right-from-bracket': 'sign-out', 'fa-sign-out-alt': 'sign-out',
    'fa-refresh': 'refresh', 'fa-arrows-rotate': 'refresh',
    'fa-download': 'download', 'fa-upload': 'upload', 'fa-link': 'link', 'fa-copy': 'copy',
    'fa-ellipsis': 'more', 'fa-ellipsis-h': 'more', 'fa-sliders': 'sliders',
    'fa-heart': 'heart', 'fa-play': 'play', 'fa-pause': 'pause',
    'fa-share-from-square': 'share', 'fa-bookmark': 'bookmark', 'fa-shield': 'shield',
    'fa-table-cells-large': 'grid', 'fa-list': 'list', 'fa-list-ul': 'list', 'fa-calculator': 'calculator'
  };
  Object.keys(aliases).forEach(function(alias) {
    var rule = cssRule(css, alias);
    assert.ok(rule, alias + ' is an explicit control alias');
    assert.ok(rule.indexOf('#app .fa-regular.' + alias + '::before') !== -1, alias + ' also supports regular');
    assert.equal(svgInRule(rule), symbols.systemSymbolSvg(aliases[alias]));
  });
});

test('高频控制别名均解析到新增的语义几何，不能用 info 或其他通用图占位', async function() {
  var symbols = await loadSymbols();
  var css = installedCss(symbols);
  var fallback = symbols.systemSymbolSvg('info');
  var unique = new Set();
  Object.keys(frequentControlAliases).forEach(function(alias) {
    var name = frequentControlAliases[alias];
    var svg = symbols.systemSymbolSvg(name);
    assert.notEqual(svg, fallback, alias + ' 必须有自己的定义');
    unique.add(svg);
    var rule = cssRule(css, alias);
    assert.equal(svgInRule(rule), svg, alias + ' 必须映射到对应语义');
    assert.ok(rule.indexOf('#app .fa-regular.' + alias + '::before') !== -1);
    var definition = symbols.systemSymbolDefinition(name);
    assert.ok(Object.isFrozen(definition));
    assert.ok(Object.isFrozen(definition.paths));
    assert.equal(definition.strokeWidth, 1.75);
  });
  assert.equal(unique.size, Object.keys(frequentControlAliases).length, '不同高频语义不能混用占位几何');
  [
    ['rotate-left', 'rotate-right'], ['rotate-left', 'refresh'], ['clock-rotate-left', 'clock'],
    ['clock-rotate-left', 'rotate-left'], ['cloud-arrow-up', 'upload'], ['cloud-arrow-down', 'download'],
    ['cloud-arrow-up', 'cloud-arrow-down'], ['calendar-day', 'calendar'],
    ['circle-exclamation', 'info'], ['circle-exclamation', 'warning'],
    ['user-pen', 'person'], ['envelope-open-text', 'mail'], ['film', 'video']
  ].forEach(function(pair) {
    assert.notEqual(symbols.systemSymbolSvg(pair[0]), symbols.systemSymbolSvg(pair[1]), pair.join(' / ') + ' 应保留语义区别');
  });
  assert.equal(symbols.systemSymbolSvg('rotate'), symbols.systemSymbolSvg('refresh'), '双向循环保留刷新语义');
});

test('旧名和同义控制别名保留撤销、重做、历史及错误提示语义', async function() {
  var symbols = await loadSymbols();
  var css = installedCss(symbols);
  var aliases = {
    'fa-undo': 'rotate-left', 'fa-undo-alt': 'rotate-left', 'fa-arrow-rotate-left': 'rotate-left',
    'fa-redo': 'rotate-right', 'fa-redo-alt': 'rotate-right', 'fa-arrow-rotate-right': 'rotate-right',
    'fa-history': 'clock-rotate-left', 'fa-cloud-upload-alt': 'cloud-arrow-up',
    'fa-cloud-download-alt': 'cloud-arrow-down', 'fa-exclamation-circle': 'circle-exclamation',
    'fa-user-edit': 'user-pen', 'fa-exchange-alt': 'right-left', 'fa-smile': 'face-smile',
    'fa-birthday-cake': 'cake-candles'
  };
  Object.keys(aliases).forEach(function(alias) {
    assert.equal(svgInRule(cssRule(css, alias)), symbols.systemSymbolSvg(aliases[alias]), alias);
  });
});

test('撤销与重做的圆弧分别逆时针、顺时针，端点不能回折穿过箭头', async function() {
  var symbols = await loadSymbols();
  [
    { name: 'rotate-left', sweep: '0' },
    { name: 'rotate-right', sweep: '1' }
  ].forEach(function(expected) {
    var path = symbols.systemSymbolDefinition(expected.name).paths[0];
    var tokens = path.match(/[a-zA-Z]|-?(?:\d+(?:\.\d+)?|\.\d+)/g);
    var arc = tokens.indexOf('a');
    assert.ok(arc !== -1, expected.name + ' 使用圆弧表示旋转');
    assert.equal(tokens[arc + 1], tokens[arc + 2], '圆弧应保持圆形');
    assert.equal(tokens[arc + 4], '1', '旋转控件应保留长圆弧');
    assert.equal(tokens[arc + 5], expected.sweep, expected.name + ' 方向必须与操作一致');
    assert.equal(Number(tokens[arc + 6]), 0, '两端保持同侧，避免圆弧回折穿过箭头');
    assert.ok(Number(tokens[arc + 7]) < 0, '圆弧在上侧箭头处结束');
  });
});

test('cloud、sun、moon 仅在按钮与导航控制上下文替换，并共享同一组 mask 样式', async function() {
  var symbols = await loadSymbols();
  var css = installedCss(symbols);
  var commonRule = (css.match(/[^{}]+\{[^{}]*\}/g) || []).find(function(rule) {
    return rule.indexOf('background-color: currentColor') !== -1;
  });
  assert.ok(commonRule);
  var commonSelectors = commonRule.slice(0, commonRule.indexOf('{')).split(',').map(function(value) { return value.trim(); });
  ['cloud', 'sun', 'moon'].forEach(function(name) {
    var alias = 'fa-' + name;
    assert.equal(cssRule(css, alias), undefined, alias + ' 不得全局替换');
    ['button', '[role="button"]', '.sidebar-nav'].forEach(function(context) {
      var rule = cssRule(css, alias, context);
      assert.equal(svgInRule(rule), symbols.systemSymbolSvg(name));
      ['solid', 'regular'].forEach(function(weight) {
        var selector = '#app ' + context + ' .fa-' + weight + '.' + alias + '::before';
        assert.ok(rule.indexOf(selector) !== -1);
        assert.ok(commonSelectors.indexOf(selector) !== -1, selector + ' 必须同时启用 mask 样式');
      });
    });
    ['button', '[role="button"]'].forEach(function(context) {
      ['solid', 'regular'].forEach(function(weight) {
        var selector = '#app ' + context + '.fa-' + weight + '.' + alias + '::before';
        assert.ok(commonSelectors.indexOf(selector) !== -1, '图标本身作为按钮时也应覆盖');
      });
    });
  });
});

test('installed mask uses encoded white-alpha geometry and currentColor, including the Chrome 80 prefix', async function() {
  var symbols = await loadSymbols();
  var css = installedCss(symbols);
  assert.match(css, /\/\*[^]*?(?:self-drawn|自绘)[^]*?\*\//);
  assert.match(css, /@supports/);
  assert.match(css, /content:\s*['"]{2}/);
  assert.match(css, /background(?:-color)?:\s*currentColor/);
  assert.match(css, /-webkit-mask(?:-image)?:/);
  assert.match(css, /(?:[;\s])mask(?:-image)?:/);
  assert.match(css, /mask-mode:\s*alpha/);
  var svg = svgInRule(cssRule(css, 'fa-search'));
  assert.match(svg, /stroke="white"/);
  assert.doesNotMatch(css, /@font-face|https?:\/\/|<svg|<script|!important.*color:/);
});

test('CSS affects only the #app control allowlist and leaves image, emoji, brand and weather assets alone', async function() {
  var symbols = await loadSymbols();
  var css = installedCss(symbols);
  var selectors = css.match(/#app[^{}]*::before/g) || [];
  assert.ok(selectors.length > 0);
  selectors.forEach(function(group) {
    group.split(',').forEach(function(selector) {
      assert.match(selector.trim(), /^#app (?:(?:button|\[role="button"\]|\.sidebar-nav) ?)?\.fa-(?:solid|regular)\.fa-[a-z0-9-]+::before$/);
    });
  });
  [
    'fa-brands', 'fa-qq', 'fa-weixin', 'fa-robot', 'fa-wand-magic-sparkles',
    'fa-cloud', 'fa-sun', 'fa-moon', 'fa-cloud-sun', 'fa-cloud-bolt',
    'fa-cloud-showers-heavy', 'fa-snowflake', 'fa-smog', 'fa-coins', 'fa-circle', 'fa-circle-dot',
    'fa-spinner', 'fa-circle-notch'
  ].forEach(function(name) { assert.equal(cssRule(css, name), undefined, name + ' must retain its own content styling'); });
  assert.doesNotMatch(css, /\bimg\b|\bemoji\b|\.app-icon|meteocons|\[class[*^$]?=/);
});

test('production files use the requested var/function syntax without dependencies or dynamic code execution', async function() {
  await loadSymbols();
  await loadComponent();
  var moduleSource = readFileSync(symbolsUrl, 'utf8');
  var componentSource = readFileSync(componentUrl, 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  [moduleSource, componentSource].forEach(function(source) {
    assert.doesNotMatch(source, /\b(?:const|let)\s|=>|\?\.|\?\?|\beval\s*\(|\bnew\s+Function\b|\bfetch\s*\(/);
  });
  assert.doesNotMatch(moduleSource, /^\s*import\s/m);
});
