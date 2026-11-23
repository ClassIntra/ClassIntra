import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const postcss = require('postcss');
const compiler = require('vue/compiler-sfc');
const shared = postcss.parse(readFileSync(new URL('../src/styles/_system-ui.scss', import.meta.url), 'utf8').replace(/^[ \t]*\/\/.*$/gm, ''));
function declarations(selector) {
  const values = {};
  shared.walkRules(rule => { if (rule.selectors.includes(selector)) rule.walkDecls(d => { values[d.prop] = d.value; }); });
  return values;
}
test('资料编辑、裁剪、关注名单、浏览器分享和播放菜单都接入同一Regular而非漏用实心旧卡', () => {
  for (const name of ['pe-sheet', 'ic-sheet', 'fl-sheet', 'capsule-inner', 'sleep-menu', 'announcement-float']) {
    const styles = declarations('#app .' + name);
    assert.equal(styles.background, 'var(--ci-panel-fill)', name);
    assert.match(styles['backdrop-filter'], /var\(--ci-panel-blur\)/);
    assert.equal(styles['--ci-secondary-text'], 'var(--ci-panel-secondary)');
  }
});
test('裁剪和名单入场只做位移，不在玻璃祖先用opacity破坏背景采样', () => {
  for (const name of ['ImageCropper', 'FollowListSheet']) {
    const source = readFileSync(new URL('../src/components/' + name + '.vue', import.meta.url), 'utf8');
    const descriptor = compiler.parse({ source, filename: name });
    const css = postcss.parse(descriptor.styles[0].content);
    css.walkAtRules('keyframes', rule => {
      if (!/SlideUp/.test(rule.params)) return;
      rule.walkDecls('opacity', () => assert.fail(name + '不能淡化玻璃层'));
    });
  }
});

test('桌面公告入场保留背景扩散，不在整块通知层做opacity动画', () => {
  const source = readFileSync(new URL('../src/views/Desktop.vue', import.meta.url), 'utf8');
  const descriptor = compiler.parse({ source, filename: 'Desktop.vue' });
  postcss.parse(descriptor.styles[0].content).walkRules(rule => {
    if (!/^\.announcement-float-(?:enter|leave)/.test(rule.selector)) return;
    rule.walkDecls('opacity', () => assert.fail('通知祖先不能淡化玻璃'));
  });
});

test('资料字段有明确可访问名称，不依赖重复的选填占位文字', () => {
  const source = readFileSync(new URL('../src/components/ProfileEditor.vue', import.meta.url), 'utf8');
  const descriptor = compiler.parse({ source, filename: 'ProfileEditor.vue' });
  const ast = compiler.compileTemplate({ source: descriptor.template.content, filename: 'ProfileEditor.vue' }).ast;
  const inputs = [];
  function visit(node) {
    if (node.tag === 'input') inputs.push(node);
    (node.children || []).forEach(visit);
    (node.ifConditions || []).slice(1).forEach(condition => visit(condition.block));
  }
  visit(ast);
  for (const [key, label] of [['birthday', '生日'], ['wechat', '微信号'], ['qq', 'QQ号'], ['phone', '电话'], ['address', '地址']]) {
    const input = inputs.find(node => node.attrsMap['v-model'] === 'form.' + key);
    assert.ok(input, key);
    assert.equal(input.attrsMap['aria-label'], label);
  }
});
