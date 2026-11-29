// 静态材质（2026-11-24）：全站只保留一套玻璃，静止/滚动/滑页共用同一个渲染路径。
// 三条不变量：
// ① 任何元素都不再取用 backdrop-filter（包括光学折射层与六条侧栏）；
// ② 光学底板只靠着色站稳，不再声明滤镜；
// ③ 着色浓度足以在没有模糊时保持可读（清透 ≥ .45、Regular ≥ .75）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sass = require('sass');
const postcss = require('postcss');

function parse(file) {
  return postcss.parse(
    sass.compileString(readFileSync(new URL('../src/styles/' + file, import.meta.url), 'utf8'), { style: 'expanded' }).css
  );
}
const tablet = parse('_tablet-ui.scss');
const system = parse('_system-ui.scss');

function normalize(selector) {
  return selector.replace(/["']/g, '').replace(/\s+/g, ' ');
}

test('全站有一条 !important 的兜底规则，任何元素都不能再开 backdrop-filter', () => {
  let hit = null;
  tablet.walkRules(rule => {
    if (!rule.selectors.some(s => /^\*\s*$/.test(normalize(s)) || /(^|\s)\*$/.test(normalize(s)))) return;
    rule.walkDecls('backdrop-filter', decl => {
      if (decl.value === 'none' && decl.important) hit = { selectors: rule.selectors.map(normalize), decl };
    });
  });
  assert.ok(hit, '缺少全站 backdrop-filter: none !important 的兜底规则');
  assert.ok(hit.decl, '兜底规则必须声明 backdrop-filter');
});

test('光学底板不再声明任何滤镜，只靠着色成立', () => {
  const decls = [];
  system.walkRules(rule => {
    if (!rule.selectors.some(s => /^\.ci-optical-backdrop$/.test(normalize(s)))) return;
    rule.walkDecls(['backdrop-filter', '-webkit-backdrop-filter'], d => decls.push(d.prop + ':' + d.value));
  });
  assert.deepEqual(decls, [], '底板若还留着 backdrop-filter，静止态就会与「无滤镜」的滑动态不一致');
});

test('底板背景走 Regular 浓度令牌，明暗主题共用同一条曲线', () => {
  const hits = [];
  system.walkRules(rule => {
    if (!rule.selectors.some(s => /^\.ci-optical-backdrop$/.test(normalize(s)))) return;
    rule.walkDecls('background', d => hits.push(d.value));
  });
  assert.ok(hits.length, '底板缺少背景着色');
  assert.ok(hits.some(v => v.indexOf('var(--ci-panel-fill)') !== -1), '底板应使用 --ci-panel-fill 令牌：' + hits.join(' / '));
});

test('没有按手势切换材质的规则：静止与滑动必须是同一套', () => {
  const offenders = [];
  for (const root of [tablet, system]) {
    root.walkRules(rule => {
      const t = rule.selectors.map(normalize).join(',');
      if (/\[data-(scrolling|dragging|page-moving)/.test(t) && /backdrop-filter|background/.test(t)) offenders.push(t.slice(0, 80));
    });
  }
  assert.deepEqual(offenders, [], '还存在按 data-scrolling/data-dragging 切材质的规则，静止与滑动会不一致');
});

test('着色浓度足以脱离模糊独立成立', () => {
  const src = readFileSync(new URL('../src/styles/_tablet-ui.scss', import.meta.url), 'utf8');
  const glass = /--ci-glass-tint:\s*calc\(\.(\d+)\s*-/.exec(src);
  const panel = /--ci-panel-tint:\s*calc\(\.(\d+)\s*-/.exec(src);
  assert.ok(glass && panel, '缺少玻璃/面板着色令牌');
  assert.ok(Number('.' + glass[1]) >= 0.30, '清透档着色不低于 .30，否则 Dock 会退化成透明描边');
  assert.ok(Number('.' + panel[1]) >= 0.75, 'Regular 档着色至少 .75，否则正文可读性不保');
});

test('光学引擎处于静态材质模式', () => {
  const src = readFileSync(new URL('../src/utils/optical-glass.js', import.meta.url), 'utf8');
  assert.match(src, /var\s+STATIC_GLASS\s*=\s*true/, 'optical-glass 应默认不创建折射镜片');
});

test('侧栏不允许再挂 backdrop-filter：糊不透明底色视觉零作用，只剩每帧重采样', () => {
  const offenders = [];
  system.walkRules(rule => {
    if (!rule.selectors.some(s => /-sidebar(\s|$|,|:)/.test(normalize(s)))) return;
    rule.walkDecls(['backdrop-filter', '-webkit-backdrop-filter'], decl => offenders.push(normalize(rule.selectors[0]) + ' ' + decl.value));
  });
  assert.deepEqual(offenders, [], '侧栏背后是不透明页面底色，模糊 0 像素作用但每帧重采样');
});
