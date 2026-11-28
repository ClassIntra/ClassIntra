import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';

var require = createRequire(import.meta.url);
var sass = require('sass');
var postcss = require('postcss');
var Vue = require('vue');
var compiler = require('vue/compiler-sfc');
var apps = ['chess', 'gomoku', 'weiqi', 'stock', 'pet', 'shiguang'];
// market-apps/ 是可选的第三方应用运行时目录（不是随仓库安装的固定清单）。
// 只校验本机已安装的应用，缺装的跳过，避免测试因部署形态不同而误报失败。
var installedApps = apps.filter(function(app) {
  return existsSync(new URL('../../market-apps/' + app + '/manifest.json', import.meta.url));
});
var adapter = readFileSync(new URL('../src/styles/_market-apps-ui.scss', import.meta.url), 'utf8');
var css = postcss.parse(sass.compileString(adapter, { style: 'expanded' }).css);
var shellSource = readFileSync(new URL('../src/components/AppShell.vue', import.meta.url), 'utf8');
var shell = compiler.parse({ source: shellSource, filename: 'AppShell.vue' });
var template = compiler.compileTemplate({ source: shell.template.content, filename: 'AppShell.vue' });
var rendered = Function(template.code + '\nreturn { render: render, staticRenderFns: staticRenderFns };')();
var options = Function('getTokenInjector', 'AppNavBar', shell.script.content.replace(/^import .+;\s*$/gm, '').replace('export default', 'return'))(
  function() { throw new Error('渲染测试不应触发宿主安装或注入'); },
  { name: 'AppNavBar', props: ['title', 'showBack', 'backText', 'managedBack'] }
);
var shellCss = postcss.parse(shell.styles[0].content);

test('证券侧栏的内联SVG和选中指示线也保持单色，不能只改按钮文字', function() {
  assert.equal(declarations(css, anchor('stock') + ' .ci-stock .nav-item.active svg').color, 'var(--ci-market-text)');
  assert.equal(declarations(css, anchor('stock') + ' .ci-stock .nav-item.active::before').background, 'var(--ci-market-text)');
});

function anchor(app) {
  return '#app .app-shell[data-app-name=' + app + ']';
}

function normalize(selector) {
  return selector.replace(/(["'])/g, '');
}

// 只读取指定选择器的有效声明；支持与普通规则分开核验，避免拿增强样式冒充降级。
function declarations(root, selector, support) {
  var values = {};
  var priorities = {};
  root.walkRules(function(rule) {
    if (!rule.selectors.some(function(item) { return normalize(item) === normalize(selector); })) return;
    var parent = rule.parent;
    var supported = false;
    while (parent && parent.type !== 'root') {
      if (parent.type === 'atrule' && parent.name === 'media') return;
      if (parent.type === 'atrule' && parent.name === 'supports') supported = true;
      parent = parent.parent;
    }
    if (supported !== !!support) return;
    rule.walkDecls(function(decl) {
      if (priorities[decl.prop] && !decl.important) return;
      values[decl.prop] = decl.value;
      priorities[decl.prop] = !!decl.important;
    });
  });
  return values;
}

test('悬浮宿主只在棋局主体和证券标题局部避让，不给整个正文加导航占位', function() {
  ['chess','gomoku'].forEach(function(app) {
    assert.equal(declarations(css,anchor(app)+'.app-shell--board .'+app+'-layout')['padding-top'],'52px');
    assert.equal(declarations(css,anchor(app)+' .'+app+'-actions').display,'flex','仅写flex-wrap不会让普通块容器变成工具行');
  });
  assert.equal(declarations(css,anchor('weiqi')+'.app-shell--board .weiqi-game')['padding-top'],'44px');
  assert.equal(declarations(css,anchor('stock')+' .ci-stock .top')['padding-left'],'76px');
  assert.ok(!declarations(shellCss,'.app-shell-body')['padding-top']);
});

test('窄屏象棋多操作行不覆盖棋盘，保留横向访问而非挤进落子区域', function() {
  let found=false;
  css.walkAtRules('media',function(media){
    if(media.params!=='(max-width: 600px)')return;
    media.walkRules(function(rule){
      if(normalize(rule.selector)===anchor('chess')+'.app-shell--board .chess-layout'){
        found=rule.nodes.some(d=>d.prop==='padding-top'&&d.value==='104px');
      }
    });
  });
  assert.ok(found);
});

function find(node, className) {
  if ((' ' + ((node.data || {}).staticClass || '') + ' ').indexOf(' ' + className + ' ') !== -1) return node;
  var children = node.children || [];
  for (var i = 0; i < children.length; i++) {
    var result = find(children[i], className);
    if (result) return result;
  }
  return null;
}

function renderShell(t, props) {
  var vm = new Vue(Object.assign({}, options, rendered, { propsData: props }));
  t.after(function() { vm.$destroy(); });
  vm.$slots.default = [vm.$createElement('div', { attrs: { 'data-runtime-content': props.appName } })];
  return { vm: vm, tree: vm._render() };
}

test('编译后每个选择器均限定一个已命名宿主，棋盘、画布、桌宠与玩法命中区不作为样式目标', function() {
  var protectedTarget = /\.(?:chess-(?:board|point|piece)|gomoku-(?:board|cell|stone)|weiqi-(?:board|canvas|stone)|ci-pet(?:-body|-sprite|-canvas)?|sg5-(?:cv|hud|dock|actions|farmbar|qte))(?![\w-])|\bcanvas\b/;
  css.walkRules(function(rule) {
    rule.selectors.forEach(function(selector) {
      var scope = selector.match(/#app\s+\.app-shell\[data-app-name=["']?([\w-]+)["']?\]/g) || [];
      assert.equal(scope.length, 1, selector + ' 缺少唯一宿主边界');
      assert.ok(apps.some(function(app) { return normalize(scope[0]) === anchor(app); }), selector);
      assert.doesNotMatch(selector, /\*|\[class[~*^$|]?=/, '禁止全后代和模糊类名重置：' + selector);
      var boardFrame = normalize(selector) === anchor('gomoku') + '.app-shell--board .gomoku-board';
      if (boardFrame) {
        rule.walkDecls(function(decl) { assert.ok(['width', 'padding-top'].includes(decl.prop), '棋盘外框只允许同步视口尺寸预算'); });
      } else assert.doesNotMatch(selector, protectedTarget, '不得直接命中游戏或桌宠内容：' + selector);
    });
    rule.walkDecls(function(decl) {
      if (decl.prop === 'filter') assert.equal(decl.value, 'none', '不得给文字或应用整体套滤镜');
    });
  });
});

test('六应用的普通导航与选中项使用单色，主操作独立使用可读的实心强调色', function() {
  var neutral = {
    chess: '.chess-actions button', gomoku: '.gomoku-actions button', weiqi: '.weiqi-btn-quiet',
    pet: '.ci-pethome .ci-pet-btn--ghost', stock: '.ci-stock .nav-item.active', shiguang: '.sg5-menubtn'
  };
  var primary = {
    chess: '.chess-chat-send', gomoku: '.gomoku-chat-send', weiqi: '.weiqi-btn-primary',
    pet: '.ci-pethome .ci-pet-beditor-save', stock: '.ci-stock .error-retry', shiguang: '.sg5-panel .sg5-btn-primary'
  };
  var common = { weiqi: '.weiqi-btn', shiguang: '.sg5-panel .sg5-btn' };
  apps.forEach(function(app) {
    var ordinary = declarations(css, anchor(app) + ' ' + neutral[app]);
    assert.equal(ordinary.color, 'var(--ci-market-text)', app + ' 普通控件不应泛蓝');
    var action = Object.assign({}, common[app] ? declarations(css, anchor(app) + ' ' + common[app]) : {}, declarations(css, anchor(app) + ' ' + primary[app]));
    assert.equal(action.background, 'var(--ci-action-fill)', app + ' 主操作需要独立的实心按钮色');
    assert.equal(action.color, '#fff', app + ' 主操作文字保持明确对比');
    assert.ok(parseFloat(action['min-height']) >= 44, app + ' 保留触控高度');
    // 选择器必须命中真实安装的第三方应用包；未安装的应用没有源码可校验
    if (installedApps.indexOf(app) === -1) return;
    var packageSource = readFileSync(new URL('../../market-apps/' + app + '/frontend/entry.js', import.meta.url), 'utf8') + readFileSync(new URL('../../market-apps/' + app + '/frontend/style.css', import.meta.url), 'utf8');
    (neutral[app] + ' ' + primary[app]).match(/\.[\w-]+/g).forEach(function(className) {
      assert.ok(packageSource.indexOf(className.substring(1)) !== -1, app + ' 目标必须来自真实的已安装应用：' + className);
    });
  });
});

test('四类实际对话框使用共享 Regular 材质，内层表单不重复模糊', function() {
  var panels = { weiqi: '.weiqi-modal', pet: '.ci-pethome .ci-pet-sheet', stock: '.ci-stock .sheet', shiguang: '.sg5-panel' };
  Object.keys(panels).forEach(function(app) {
    var selector = anchor(app) + ' ' + panels[app];
    assert.equal(declarations(css, selector).background, 'var(--ci-market-card)', app + ' 先提供稳定降级底色');
    var glass = declarations(css, selector, true);
    assert.equal(glass.background, 'var(--ci-market-panel-fill)', app);
    assert.equal(glass['backdrop-filter'], 'var(--ci-market-panel-filter)', app);
    assert.equal(declarations(css, selector)['min-width'], '0');
  });
  var field = declarations(css, anchor('weiqi') + ' .weiqi-input');
  assert.equal(field['backdrop-filter'], 'none');
  assert.equal(field['min-height'], '44px');
});

test('六应用材质降级与主题来自共享 token，页面移动不强制把材质变实心', function() {
  apps.forEach(function(app) {
    var root = declarations(css, anchor(app));
    assert.equal(root['--ci-market-panel-fill'], 'var(--ci-panel-fill)');
    assert.equal(root['--ci-market-panel-filter'], 'blur(var(--ci-panel-blur)) saturate(1.25)');
    ['data-glass=flat', 'data-perf=low', 'data-glass-transparency=fully-tinted'].forEach(function(state) {
      var flat = declarations(css, '[' + state + '] ' + anchor(app));
      assert.equal(flat['--ci-market-panel-fill'], 'var(--ci-market-card)');
      assert.equal(flat['--ci-market-panel-filter'], 'none');
      assert.equal(flat['--ci-market-nav-filter'], 'none');
    });
    assert.equal(declarations(css, '[data-page-moving=true] ' + anchor(app))['--ci-market-nav-filter'], undefined);
  });
});

test('只有明确导航或浮层拥有背景模糊，应用根节点与内容卡片保持稳定', function() {
  var allowed = /\.(?:ci-pet-tabs|ci-pet-sheet|ci-pet-cloudpick-panel|world-sheet|top|weiqi-modal|sheet|news-panel|tour-tip|sg5-panel|sg5-appmenu)(?=\s*$)/;
  css.walkRules(function(rule) {
    rule.walkDecls(function(decl) {
      if (!/^(?:-webkit-)?backdrop-filter$/.test(decl.prop) || decl.value === 'none') return;
      rule.selectors.forEach(function(selector) { assert.match(selector, allowed, '模糊只能属于限定控制面：' + selector); });
    });
  });
});

test('六个真实应用仍保留名字、导航模式、fullscreen/inset 标记和未改写的内容插槽', function(t) {
  installedApps.forEach(function(app) {
    var manifest = JSON.parse(readFileSync(new URL('../../market-apps/' + app + '/manifest.json', import.meta.url), 'utf8'));
    assert.equal(manifest.name, app);
    var provided = !manifest.layout || !['none', 'custom'].includes(manifest.layout.navbar);
    ['fullscreen', 'inset'].forEach(function(mode) {
      var renderedShell = renderShell(t, { appName: app, title: manifest.label, shellMode: mode, showNavbar: provided });
      assert.equal(renderedShell.tree.data.attrs['data-app-name'], app);
      assert.equal(renderedShell.tree.data.attrs['data-shell-mode'], mode);
      var nav = find(renderedShell.tree, 'app-shell-nav');
      assert.equal(!!nav, provided, app + ' 不应补出第二条自定义导航');
      if (nav) assert.equal(nav.componentOptions.propsData.managedBack, true);
      if (nav) assert.equal(nav.componentOptions.propsData.backText || '', '', '第三方与系统均只显示返回箭头');
      var host = find(renderedShell.tree, 'app-shell-host');
      assert.equal(host.children[0].data.attrs['data-runtime-content'], app);
    });
  });
});

test('宿主错误态和加载态具有语义，短视口可滚动，重试与返回事件保持原通路', function(t) {
  var loading = renderShell(t, { appName: 'stock', state: 'loading' });
  assert.equal(find(loading.tree, 'app-shell-skeleton').data.attrs.role, 'status');
  var error = renderShell(t, { appName: 'pet', state: 'error', errorMessage: '网络连接失败' });
  assert.equal(find(error.tree, 'app-shell-state').data.attrs.role, 'alert');
  var retries = 0;
  var destination;
  error.vm.$on('retry', function() { retries++; });
  error.vm.$router = { push: function(route) { destination = route.name; } };
  var actions = find(error.tree, 'app-shell-actions');
  actions.children.filter(function(node) { return node.tag === 'button'; })[0].data.on.click();
  assert.equal(retries, 1);
  find(error.tree, 'app-shell-secondary').data.on.click();
  assert.equal(destination, 'Desktop');
  assert.equal(declarations(shellCss, '.app-shell-state')['overflow-y'], 'auto');
  assert.equal(declarations(shellCss, '.app-shell-state')['min-height'], '100%');
  assert.equal(declarations(shellCss, '.app-shell-actions button')['min-height'], '44px');
  assert.equal(declarations(shellCss, '.app-shell-state')['justify-content'], 'flex-start', '超长错误信息不能从居中位置向上溢出');
});

test('宿主与六应用控件遵守 Chrome80、圆角与动画 token 约束', function() {
  [css, shellCss].forEach(function(root) {
    assert.doesNotMatch(root.toString(), /(?:aspect-ratio|\binset)\s*:|:has\(|\d+dvh\b|transition\s*:\s*all\b/);
    root.walkDecls(function(decl) {
      if (/^(?:gap|row-gap|column-gap)$/.test(decl.prop)) {
        assert.ok(decl.parent.nodes.some(function(node) { return node.prop === 'display' && node.value === 'grid'; }), '不得依赖 flex gap');
      }
      if (decl.prop === 'border-radius') assert.ok(/var\(|^(?:0|50%|inherit)$/.test(decl.value), decl.value);
      if (decl.prop === 'transition' && decl.value !== 'none') assert.match(decl.value, /var\(--duration-/);
    });
  });
  assert.deepEqual(shell.errors, []);
  assert.deepEqual(template.errors, []);
  assert.deepEqual(compiler.compileStyle({ source: shell.styles[0].content, filename: 'AppShell.vue', id: 'data-v-market-surface', scoped: true }).errors, []);
});
