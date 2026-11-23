// 滑动期间的光学降级：动效窗口里必须真的把 backdrop-filter 停掉。
// 背景：Chromium 80 WebView 上，滚动容器旁边/上面只要有 backdrop-filter 层，
// 每帧都要重新采样滚动内容，滚动会退化为主线程重绘（手指走了、画面不跟）。
// 所以降级档不是「折射换模糊」，而是按 docs/ecosystem-design.md §5.5.3 换成纯色。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sass = require('sass');
const postcss = require('postcss');

// 材质降级规则住在 _tablet-ui.scss；滑动状态由 desktop-gestures / perf-policy 挂到 <html>。
const tablet = postcss.parse(
  sass.compileString(readFileSync(new URL('../src/styles/_tablet-ui.scss', import.meta.url), 'utf8'), { style: 'expanded' }).css
);

const MOTION_STATES = ['[data-dragging=1]', '[data-page-moving=true]', '[data-scrolling=1]'];

function normalize(selector) {
  return selector.replace(/["']/g, '').replace(/\s+/g, ' ');
}

// 三种动效状态各自的「全站关模糊」规则
function universalRules(root) {
  const found = [];
  root.walkRules(rule => {
    for (const selector of rule.selectors) {
      const text = normalize(selector);
      for (const state of MOTION_STATES) {
        if (text.indexOf(state + ' ') !== 0) continue;
        if (!/(^|\s)\*$/.test(text)) continue;
        let decl = null;
        rule.walkDecls('backdrop-filter', d => { decl = d; });
        if (decl) found.push({ state, selector: text, decl });
      }
    }
  });
  return found;
}

test('滑页 / 应用切换 / 滚动三种进行态都整站停掉 backdrop-filter', () => {
  const rules = universalRules(tablet);
  for (const state of MOTION_STATES) {
    const hit = rules.filter(rule => rule.state === state);
    assert.ok(hit.length, '动效状态没有覆盖：' + state);
    assert.equal(hit[0].decl.value, 'none', state + ' 必须直接置 none，不能留模糊中间档');
    assert.equal(hit[0].decl.important, true, state + ' 压不过行内 backdrop-filter，必须 !important');
  }
});

test('Clear 档在动效窗口里补一层同色底，避免 Dock 变成透明描边', () => {
  let hit = 0;
  tablet.walkRules(rule => {
    const matched = rule.selectors.find(selector => {
      const text = normalize(selector);
      return MOTION_STATES.some(state => text.includes(state)) &&
        text.includes('.ci-optical-surface--clear') &&
        text.includes('.ci-optical-backdrop');
    });
    if (!matched) return;
    rule.walkDecls('background', decl => {
      if (!decl.important) return;
      if (!/var\(--ios27-glass-transparency/.test(decl.value)) return;
      hit++;
    });
  });
  assert.ok(hit >= 2, '明暗两套主题都要给 Clear 档补底色');
});

test('不再往 .dock-bar 上写不会生效的 backdrop-filter', () => {
  const dead = [];
  tablet.walkRules(rule => {
    rule.walkDecls(['backdrop-filter', '-webkit-backdrop-filter'], decl => {
      if (rule.selectors.some(selector => /\.dock-bar\s*$/.test(normalize(selector)))) dead.push(decl.prop);
    });
  });
  assert.deepEqual(dead, [], '折射在 .ci-optical-backdrop 子层上，写在 .dock-bar 上既压不过行内声明也不会被继承');
});

test('滚动静止迟滞足够长，避免慢速拖动时材质反复横跳', () => {
  const source = readFileSync(new URL('../src/core/perf-policy.js', import.meta.url), 'utf8');
  const m = /SCROLL_IDLE_MS\s*=\s*(\d+)/.exec(source);
  assert.ok(m, 'perf-policy 里应有 SCROLL_IDLE_MS');
  assert.ok(Number(m[1]) >= 200, '120ms 会让「玻璃⇄纯色」在慢速拖动时来回切，至少 200ms');
});
