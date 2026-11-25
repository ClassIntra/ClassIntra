import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const postcss = require('postcss');
const sass = require('sass');
const library = new URL('../src/styles/ios27-lib/components/', import.meta.url);
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const imports = [...main.matchAll(/import ['"]\.\/styles\/ios27-lib\/components\/([^'"]+\.css)['"]/g)].map(match => match[1]);
const sheets = new Map(imports.map(file => [file, postcss.parse(readFileSync(new URL(file, library), 'utf8'))]));
// Exercise the real global !important motion overrides before the imported library.
const globalMotion = postcss.parse(sass.compileString(readFileSync(new URL('../src/styles/_motion.scss', import.meta.url), 'utf8')).css);
const audit = readFileSync(new URL('../../scripts/motion-verify.js', import.meta.url), 'utf8');
const auditEase = Function('return ' + audit.match(/^const EASE = (.+);$/m)[1])();
const normalize = value => value.replace(/["']/g, '').replace(/\s+/g, ' ').trim();
const modes = ['reduce', 'no-motion', 'low'];

function normalRules(sheet, callback) {
  sheet.walkRules(rule => { if (rule.parent.type === 'root') callback(rule); });
}

function declarations(file, selector) {
  const values = {};
  normalRules(sheets.get(file), rule => {
    if (rule.selectors.map(normalize).includes(normalize(selector))) {
      rule.nodes.filter(node => node.type === 'decl').forEach(node => { values[node.prop] = node.value; });
    }
  });
  return values;
}

// Focused cascade for the library's exact state selectors and global motion gate.
// This resolves shorthand/longhand importance instead of treating a later `none`
// as sufficient when _motion.scss still has an !important longhand.
function computed(file, targets, mode = 'normal') {
  const values = {};
  const winners = {};
  let order = 0;
  for (const sheet of [globalMotion, sheets.get(file)]) {
    sheet.walkRules(rule => {
      for (let parent = rule.parent; parent.type !== 'root'; parent = parent.parent) {
        if (parent.type !== 'atrule' || parent.name !== 'media' || parent.params !== '(prefers-reduced-motion: reduce)' || mode !== 'reduce') return;
      }
      const matching = rule.selectors.filter(selector => {
        let normalized = normalize(selector);
        const attribute = normalized.match(/^\[data-(no-motion=true|perf=low)\]\s+/);
        if (attribute) {
          if (mode !== (attribute[1] === 'perf=low' ? 'low' : 'no-motion')) return false;
          normalized = normalized.slice(attribute[0].length);
        }
        return targets.includes(normalized) || (normalized === '*' && !targets.some(value => value.includes('::')));
      });
      if (!matching.length) return;
      const specificity = Math.max(...matching.map(selector => (selector.match(/\.|\[|:(?!:)/g) || []).length));
      for (const node of rule.nodes.filter(node => node.type === 'decl')) {
        const expanded = { [node.prop]: node.value };
        if (node.prop === 'transition') {
          const segments = postcss.list.comma(node.value);
          expanded['transition-property'] = segments.map(segment => segment.split(/\s/)[0]).join(', ');
          expanded['transition-duration'] = node.value === 'none' ? '0s' : segments.map(segment => segment.match(/var\(--duration-[^)]+\)/)?.[0] || '0s').join(', ');
        }
        if (node.prop === 'animation') expanded['animation-name'] = node.value.split(/\s/)[0];
        const rank = [node.important ? 1 : 0, specificity, ++order];
        for (const [property, value] of Object.entries(expanded)) {
          const previous = winners[property];
          if (!previous || rank[0] > previous[0] || (rank[0] === previous[0] && (rank[1] > previous[1] || (rank[1] === previous[1] && rank[2] > previous[2])))) {
            winners[property] = rank;
            values[property] = value;
          }
        }
      }
    });
  }
  return values;
}

test('motion coverage follows all component CSS imports in the running client', () => {
  assert.deepEqual([...imports].sort(), readdirSync(library).filter(file => file.endsWith('.css')).sort());
  assert.ok(main.indexOf("import './styles/ios27-lib/animations.css'") < main.indexOf("import './styles/ios27-lib/components/Button.css'"));
  assert.ok(main.indexOf("import './styles/global.scss'") < main.indexOf("import './styles/ios27-lib/components/Button.css'"));
});

test('all transition segments satisfy the unchanged E2 audit and resolve existing host curves', () => {
  const host = readFileSync(new URL('../src/styles/global.scss', import.meta.url), 'utf8');
  const errors = [];
  for (const [file, sheet] of sheets) {
    sheet.walkDecls('transition', declaration => {
      if (declaration.value === 'none') return;
      for (const segment of postcss.list.comma(declaration.value)) {
        if (!auditEase.test(segment)) errors.push(file + ': ' + segment);
        for (const match of segment.matchAll(/var\((--ease-[\w-]+)/g)) {
          assert.ok(host.includes(match[1] + ':'), file + ' references an existing host curve: ' + match[1]);
        }
      }
    });
  }
  assert.deepEqual(errors, []);
});

test('normal transitions and keyframes animate only transform or opacity, never Toolbar geometry', () => {
  const errors = [];
  for (const [file, sheet] of sheets) {
    sheet.walkDecls('transition', declaration => {
      if (declaration.value === 'none') return;
      for (const segment of postcss.list.comma(declaration.value)) {
        if (!/^(?:transform|opacity)\s/.test(segment)) errors.push(file + ': ' + segment);
      }
    });
    sheet.walkAtRules('keyframes', keyframes => {
      keyframes.walkDecls(declaration => assert.ok(['transform', 'opacity'].includes(declaration.prop), file + ': ' + declaration.prop));
    });
  }
  assert.deepEqual(errors, []);
  assert.equal(declarations('Toolbar.css', '.ios27-toolbar').width, '100%');
  assert.equal(declarations('Toolbar.css', '.ios27-toolbar-bar').padding, '0 var(--space-4)');
});

const motionTargets = [
  ['Button.css', ['.ios27-btn']],
  ['SegmentedControl.css', ['.ios27-segmented-item']],
  ['TabBar.css', ['.ios27-tabbar-item']],
  ['Toggle.css', ['.ios27-toggle']],
  ['Toggle.css', ['.ios27-toggle-thumb', '.ios27-toggle.is-checked .ios27-toggle-thumb']],
  ['TextField.css', ['.ios27-textfield-input']],
  ['TextField.css', ['.ios27-textfield-clear']],
  ['SearchBar.css', ['.ios27-searchbar-field']],
  ['SearchBar.css', ['.ios27-searchbar-cancel']],
  ['ListRow.css', ['.ios27-list-row--interactive']],
  ['Toolbar.css', ['.ios27-toolbar']],
  ['Slider.css', ['.ios27-slider-input::-webkit-slider-thumb']],
  ['Slider.css', ['.ios27-slider-input::-moz-range-thumb']],
  ['Sheet.css', ['.ios27-sheet']],
  ['Sheet.css', ['.ios27-sheet', '.ios27-sheet.is-dragging']],
  ['Sheet.css', ['.ios27-sheet-backdrop']],
  ['Alert.css', ['.ios27-alert']],
  ['Alert.css', ['.ios27-alert-backdrop']],
  ['Alert.css', ['.ios27-alert-action']],
  ['ContextMenu.css', ['.ios27-context-menu']],
  ['ContextMenu.css', ['.ios27-context-menu-item']]
];

test('state fixtures cover every normal transition and animation target', () => {
  for (const [file, sheet] of sheets) {
    const covered = motionTargets.filter(([name]) => name === file).flatMap(([, selectors]) => selectors);
    normalRules(sheet, rule => {
      if (/\[data-(?:no-motion|perf)=/.test(rule.selector)) return;
      if (!rule.nodes.some(node => node.type === 'decl' && /^(?:transition|animation)$/.test(node.prop))) return;
      for (const selector of rule.selectors) assert.ok(covered.includes(normalize(selector)), file + ': ' + selector);
    });
  }
});

for (const mode of modes) {
  test(mode + ' stops component motion despite global important longhands', () => {
    const errors = [];
    for (const [file, selectors] of motionTargets) {
      const values = computed(file, selectors, mode);
      if (values['transition-property'] && values['transition-property'] !== 'none' && values['transition-duration'] !== '0s') errors.push(file + ': ' + selectors[0] + ' still transitions');
      if (values['animation-name'] && values['animation-name'] !== 'none') errors.push(file + ': ' + selectors[0] + ' still animates');
    }
    assert.deepEqual(errors, []);
  });

  test(mode + ' suppresses decorative presses while retaining checked, disabled and focus states', () => {
    for (const [file, selectors] of [
      ['Button.css', ['.ios27-btn', '.ios27-btn:active:not(:disabled)']],
      ['SegmentedControl.css', ['.ios27-segmented-item', '.ios27-segmented-item:active']],
      ['TabBar.css', ['.ios27-tabbar-item', '.ios27-tabbar-item:active']],
      ['TextField.css', ['.ios27-textfield-clear', '.ios27-textfield-clear:active']],
      ['Slider.css', ['.ios27-slider-input::-webkit-slider-thumb', '.ios27-slider-input:active:not(:disabled)::-webkit-slider-thumb']],
      ['Slider.css', ['.ios27-slider-input::-moz-range-thumb', '.ios27-slider-input:active:not(:disabled)::-moz-range-thumb']]
    ]) assert.equal(computed(file, selectors, mode).transform, 'none', file);

    const checked = computed('Toggle.css', ['.ios27-toggle-thumb', '.ios27-toggle.is-checked .ios27-toggle-thumb'], mode);
    assert.equal(checked.transform, 'translateX(20px)', 'checked thumb must stay on the on side');
    assert.equal(computed('Toggle.css', ['.ios27-toggle-thumb'], mode).transform, undefined, 'unchecked thumb stays at its normal origin');
    assert.equal(computed('Button.css', ['.ios27-btn', '.ios27-btn:disabled'], mode).opacity, '0.4');
    assert.equal(computed('Toggle.css', ['.ios27-toggle', '.ios27-toggle.is-checked'], mode)['background-color'], 'var(--color-green)');
    assert.equal(computed('TabBar.css', ['.ios27-tabbar-item', '.ios27-tabbar-item.is-active'], mode).color, 'var(--color-blue)');
    assert.equal(computed('TextField.css', ['.ios27-textfield-input', '.ios27-textfield-input:focus-visible'], mode)['box-shadow'], undefined, '焦点态不得再用蓝色光晕提示');
    assert.equal(computed('Sheet.css', ['.ios27-sheet'], mode).transform, undefined, 'CSS must not override the inline drag/dismiss transform');
    assert.equal(computed('Sheet.css', ['.ios27-sheet', '.ios27-sheet.is-dragging'], mode).transform, undefined);
  });
}

test('normal pressed feedback, sheet dragging and entry animation endpoints stay intact', () => {
  assert.equal(computed('Button.css', ['.ios27-btn'])['transition-duration'], 'var(--duration-fast), var(--duration-fast)');
  assert.equal(computed('Sheet.css', ['.ios27-sheet'])['transition-duration'], 'var(--duration-sheet-dismiss)');
  assert.equal(computed('Button.css', ['.ios27-btn', '.ios27-btn:active:not(:disabled)']).transform, 'scale(0.97)');
  assert.equal(computed('TabBar.css', ['.ios27-tabbar-item', '.ios27-tabbar-item:active']).transform, 'scale(0.94)');
  assert.equal(computed('Slider.css', ['.ios27-slider-input::-webkit-slider-thumb', '.ios27-slider-input:active:not(:disabled)::-webkit-slider-thumb']).transform, 'scale(1.06)');
  assert.equal(computed('Sheet.css', ['.ios27-sheet', '.ios27-sheet.is-dragging'])['transition-property'], 'none');
  for (const [file, name, transform] of [
    ['Sheet.css', 'ios27-sheet-slide', 'translateY(0)'],
    ['Alert.css', 'ios27-alert-pop', 'scale(1)'],
    ['ContextMenu.css', 'ios27-context-menu-open', 'scale(1)'],
    ['SearchBar.css', 'ios27-searchbar-cancel-in', 'translateX(0)']
  ]) {
    let endpoint;
    sheets.get(file).walkAtRules('keyframes', rule => {
      if (rule.params === name) endpoint = rule.nodes.find(node => node.selector === 'to');
    });
    assert.ok(endpoint, name + ' still exists');
    assert.equal(endpoint.nodes.find(node => node.prop === 'transform').value, transform);
    assert.ok(!endpoint.nodes.some(node => node.prop === 'opacity' && node.value !== '1'));
  }
});
