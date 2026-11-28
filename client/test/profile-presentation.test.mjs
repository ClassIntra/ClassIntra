import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const esbuild = createRequire(require.resolve('vite'))('esbuild');
const filename = '../../apps/profile/frontend/Profile.vue';
const source = readFileSync(new URL(filename, import.meta.url), 'utf8');
const descriptor = compiler.parse({ source, filename });
const compiled = compiler.compileTemplate({ source: descriptor.template.content, filename });
const css = postcss.parse(descriptor.styles[0].content);
const cropSource = readFileSync(new URL('../src/utils/avatar-crop.js', import.meta.url), 'utf8');
const { computeCropTransform, COVER_ASPECT } = await import('data:text/javascript;base64,' + Buffer.from(cropSource).toString('base64'));
const calls = [];
const api = Object.fromEntries(['get', 'post', 'delete'].map(method => [method, async (...args) => {
  calls.push([method, ...args]);
  return { data: { data: { posts: [], total: 0 } } };
}]));
const deps = {
  api, AppNavBar: {}, UserAvatar: {}, ImageCropper: {}, ProfileEditor: {}, FollowListSheet: {},
  computeCropTransform, COVER_ASPECT, coverGradient: () => 'linear-gradient(#ddd, #bbb)', seedAvatars() {},
  profileSkin: { toStyle: code => ({ style: code === 'mint' ? { '--ci-profile-accent': '#0FA394', '--ci-profile-surface': '#eef7f5' } : {} }) }
};
// Keep real module state and methods; replace only imported component/network boundaries.
const options = Function(...Object.keys(deps), descriptor.script.content.replace(/^import .*;\s*$/gm, '').replace('export default', 'return'))(...Object.values(deps));
const render = Function(compiled.code.replace(/export \{ render, staticRenderFns \}/, '') + '; return { render, staticRenderFns };')();
function walk(node, predicate) {
  if (!node) return [];
  const children = node.componentOptions ? node.componentOptions.children : node.children;
  return (predicate(node) ? [node] : []).concat((children || []).flatMap(child => walk(child, predicate)));
}
function textOf(node) { return (node.text || '') + ((node.componentOptions ? node.componentOptions.children : node.children) || []).map(textOf).join(''); }
function classes(node) { return (node.data && node.data.staticClass) || ''; }
function button(tree, label) {
  const found = walk(tree, node => node.tag === 'button' && textOf(node).replace(/\s+/g, '') === label)[0];
  assert.ok(found, label);
  return found;
}
function rule(selector) {
  let found; const values = {};
  css.walkRules(item => { if (item.selector === selector && item.parent.type === 'root') { found = item; item.walkDecls(d => { values[d.prop] = d.value; }); } });
  assert.ok(found, selector);
  return values;
}
function harness(data = {}, self = false) {
  return new Vue({
    data: () => ({ ...options.data(), loading: false, profile: { net_name: '林同学', signature: '今天也记录一点生活。' }, stats: { post_count: 24, like_count: 71 }, posts: [{ id: 7, title: '周末的校园散步', content: '树荫下的光很好看。', type: 'forum', like_count: 4, comment_count: 2 }], ...data }),
    computed: options.computed, methods: options.methods, components: options.components, ...render,
    beforeCreate() {
      this.$route = { params: { userId: 'student' }, query: {} };
      this.$router = { push: value => calls.push(['route', value]) };
      this.$store = { state: { auth: { user: { user_id: self ? 'student' : 'other' } } }, commit() {} };
    }
  });
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('real Vue2 template, scoped CSS and scripts compile for Chrome80 without building', () => {
  assert.deepEqual(compiled.errors, []);
  const style = compiler.compileStyle({ source: descriptor.styles[0].content, filename, id: 'profile-test', scoped: true });
  assert.deepEqual(style.errors, []);
  for (const code of [descriptor.script.content, compiled.code]) assert.doesNotThrow(() => esbuild.transformSync(code, { loader: 'js', target: 'chrome80' }));
});

test('post headings follow the profile h1 without skipping a heading level', () => {
  const vm = harness();
  try {
    const headings = walk(vm._render(), node => /^h[1-6]$/.test(node.tag));
    assert.equal(headings[0].tag, 'h1');
    for (let index = 1; index < headings.length; index++) {
      assert.ok(Number(headings[index].tag[1]) <= Number(headings[index - 1].tag[1]) + 1, 'heading order must not skip h2');
    }
    assert.equal(headings.find(node => classes(node) === 'profile-post-title').tag, 'h2');
  } finally { vm.$destroy(); }
});

test('cover preview and editing are sibling native buttons with independent keyboard activation', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { innerWidth: 960 };
  const vm = harness({ cover: { has_cover: true, url: '/cover', crop: { zoom: 1, ox: 0, oy: 0 } } }, true);
  try {
    const cover = walk(vm._render(), node => classes(node) === 'profile-cover')[0];
    assert.equal(cover.data.attrs && cover.data.attrs.role, undefined, 'cover wrapper cannot be an interactive ancestor');
    assert.equal(cover.data.attrs && cover.data.attrs.tabindex, undefined);
    assert.ok(!cover.data.on || !cover.data.on.click, 'clicks belong to the two native buttons');
    const preview = cover.children.find(node => node.tag === 'button' && node.data.attrs['aria-label'] === '放大查看封面');
    const edit = cover.children.find(node => node.tag === 'button' && classes(node) === 'profile-cover-edit');
    assert.ok(preview && edit, 'both entries must be siblings');
    for (const control of [preview, edit]) {
      assert.equal(control.data.attrs.type, 'button');
      assert.notEqual(control.data.attrs.tabindex, -1);
      assert.ok(!control.data.on.keydown, 'native Enter/Space activation must remain available');
      assert.equal(walk(control, node => node !== control && (node.tag === 'button' || (node.data && node.data.attrs && node.data.attrs.role === 'button'))).length, 0);
    }
    preview.data.on.click();
    assert.equal(vm.showCoverLarge, true);
    assert.equal(vm.showCoverCropper, false);
    vm.showCoverLarge = false;
    edit.data.on.click({ stopPropagation() {} });
    assert.equal(vm.showCoverCropper, true);
    assert.equal(vm.showCoverLarge, false);
    assert.equal(rule('.profile-cover-preview').background, 'transparent');
    assert.ok(Number(rule('.profile-cover-edit')['z-index']) > Number(rule('.profile-cover-preview')['z-index']), 'editing stays above the preview hit area');
  } finally { vm.$destroy(); globalThis.window = previousWindow; }
});

test('profile is one scrolling document with banner, inline identity and navigation before content', () => {
  assert.equal(rule('.profile-body').display, 'block');
  assert.equal(rule('.profile-body')['overflow-y'], 'auto');
  css.walkRules(item => {
    if (/^\.profile-(body|header|summary|panel|post-list)$/.test(item.selector)) {
      assert.ok(!item.nodes.some(decl => decl.prop === 'grid-template-columns'), 'no 300px identity column');
      if (item.selector !== '.profile-body') assert.ok(!item.nodes.some(decl => decl.prop === 'overflow-y' && decl.value === 'auto'), 'no nested document scrolling');
    }
  });
  const vm = harness();
  try {
    const tree = vm._render();
    const summary = walk(tree, node => classes(node) === 'profile-summary')[0];
    assert.ok(summary, 'avatar, identity, actions and stats share a horizontal summary');
    assert.ok(walk(summary, node => classes(node).includes('profile-avatar-slot')).length);
    assert.ok(walk(summary, node => classes(node) === 'profile-stats').length);
    assert.equal(rule('.profile-stat')['flex-direction'], 'row');
    assert.equal(walk(tree, node => node.tag === 'nav' && classes(node) === 'profile-navigation').length, 1);
    assert.ok(textOf(tree).includes('周末的校园散步'));
  } finally { vm.$destroy(); }
});

test('wide banner uses the cover aspect ratio and cover preview preserves its visible crop', () => {
  const vm = harness({ coverNatural: { w: 1600, h: 1000 }, cover: { has_cover: true, url: '/cover', crop: { zoom: 1.4, ox: .2, oy: -.3 } } });
  try {
    vm.applyCoverWidth(912);
    assert.ok(vm.coverBoxH >= 200 && vm.coverBoxH <= 320, `${vm.coverBoxH}px banner should show the cover properly`);
    assert.equal(vm.coverImgStyle.transform, 'translate(-50%, -50%) ' + computeCropTransform(1600, 1000, 912, vm.coverBoxH, vm.cover.crop));
    assert.ok(Math.abs(vm.lightboxCoverW / vm.lightboxCoverH - vm.coverBoxW / vm.coverBoxH) < .04, 'preview uses the banner framing');
    assert.deepEqual(vm.cover.crop, { zoom: 1.4, ox: .2, oy: -.3 });
  } finally { vm.$destroy(); }
});

test('ordinary buttons, categories and navigation are neutral; selected skin inputs still pass through', () => {
  for (const selector of ['.profile-btn', '.profile-tab.active', '.profile-filter.active', '.profile-copy-btn', '.profile-post-tag', '.profile-state-btn']) {
    const declarations = rule(selector);
    const paint = ['color', 'background', 'border', 'border-color'].map(key => declarations[key] || '').join(' ');
    assert.doesNotMatch(paint, /--pf-accent|--primary-|--ci-link-text|#[0-9a-f]{3,8}\b/i, selector);
  }
  assert.equal(rule('.profile-post-list').border, '0');
  assert.equal(rule('.profile-post').background, 'transparent');
  assert.equal(rule('.profile-post')['box-shadow'], 'none');
  const vm = harness({ profile: { net_name: '林同学', cosmetic: { profile_skin: 'mint' } } });
  try {
    assert.equal(vm.profileSkinStyle['--ci-profile-accent'], '#0FA394');
    assert.deepEqual(vm._render().data.style, vm.profileSkinStyle);
    assert.match(rule('.profile-custom-skin')['--profile-emphasis'], /--pf-accent/);
  } finally { vm.$destroy(); }
});

test('self edit, cover crop, avatar enlargement and follow list still use real state and permission gates', () => {
  const vm = harness({}, true);
  try {
    let tree = vm._render();
    const edit = button(tree, '编辑资料');
    assert.ok(!classes(edit).includes('profile-btn-primary'), 'self edit is a regular control');
    edit.data.on.click();
    assert.equal(vm.showEditor, true);
    button(tree, '设置封面').data.on.click({ stopPropagation() {} });
    assert.equal(vm.showCoverCropper, true);
    const avatar = walk(tree, node => classes(node) === 'profile-avatar-slot')[0];
    avatar.data.on.click();
    assert.equal(vm.showAvatarLarge, true);
    const following = walk(tree, node => node.tag === 'button' && classes(node).includes('profile-stat--action'))[0];
    following.data.on.click();
    assert.equal(vm.followDirection, 'following');
    assert.equal(vm.showFollowSheet, true);
    tree = vm._render();
    const cropper = walk(tree, node => node.componentOptions && node.componentOptions.tag === 'ImageCropper')[0];
    assert.equal(cropper.data.attrs.endpoint, '/user/cover');
    assert.equal(cropper.data.attrs.aspect, COVER_ASPECT);
  } finally { vm.$destroy(); }
  const visitor = harness({ showEditor: true });
  try { assert.equal(walk(visitor._render(), node => node.componentOptions && node.componentOptions.tag === 'ProfileEditor').length, 0); }
  finally { visitor.$destroy(); }
});

test('visitor like/follow/message keep API contracts, state and existing routes', async () => {
  calls.length = 0;
  const vm = harness();
  try {
    button(vm._render(), '点赞0').data.on.click();
    await flush();
    assert.deepEqual(calls[0], ['post', '/community/likes', { target_type: 'user', target_id: 'student' }]);
    assert.equal(vm.profile.liked_by_me, true);
    button(vm._render(), '关注').data.on.click();
    await flush();
    assert.deepEqual(calls[1], ['post', '/user/follow/student']);
    assert.equal(vm.followState.following, true);
    assert.equal(vm.followState.followers, 1);
    assert.equal(vm.followBusy, false);
    button(vm._render(), '已关注').data.on.click();
    await flush();
    assert.deepEqual(calls[2], ['delete', '/user/follow/student']);
    button(vm._render(), '发消息').data.on.click();
    assert.deepEqual(calls[3], ['route', '/chat?chat=student']);
    walk(vm._render(), node => classes(node) === 'profile-post')[0].data.on.click();
    assert.deepEqual(calls[4], ['route', '/community?post=7']);
  } finally { vm.$destroy(); }
});

test('post filters retain author/type/page requests and profile tab exposes only returned public fields', async () => {
  calls.length = 0;
  const vm = harness({ profile: { net_name: '林同学', qq: '123456', gender: 'female' } });
  try {
    button(vm._render(), '美食').data.on.click();
    await flush();
    assert.deepEqual(calls[0], ['get', '/community/posts', { params: { type: 'food', author_id: 'student', page: 1, limit: 10 } }]);
    button(vm._render(), '资料').data.on.click();
    assert.equal(vm.tab, 'info');
    const tree = vm._render();
    assert.ok(textOf(tree).includes('123456'));
    assert.ok(textOf(tree).includes('女'));
    assert.ok(!textOf(tree).includes('电话'));
    const copy = walk(tree, node => node.data && node.data.attrs && node.data.attrs['aria-label'] === '复制 QQ')[0];
    let copied;
    vm.copyField = (label, value) => { copied = [label, value]; };
    copy.data.on.click();
    assert.deepEqual(copied, ['QQ', '123456']);
  } finally { vm.$destroy(); }
});

test('loading, absent users, denied profiles and denied posts stay distinct from an empty feed', () => {
  for (const [data, expected] of [
    [{ loading: true }, '正在加载个人主页'], [{ notFound: true }, '用户不存在'],
    [{ loadError: { banned: true, title: '当前账号已被限制访问', detail: '限制原因', expiresAt: '2026-12-01' } }, '查看封禁详情'],
    [{ postsError: { title: '暂时无法查看 TA 的帖子', detail: '限制访问社区' }, posts: [] }, '限制访问社区'],
    [{ posts: [] }, 'TA 还没有发过公开的帖子']
  ]) {
    const vm = harness(data);
    try {
      const tree = vm._render();
      const accessible = textOf(tree) + walk(tree, node => node.data && node.data.attrs).map(node => node.data.attrs['aria-label'] || '').join(' ');
      assert.ok(accessible.includes(expected), expected);
      if (data.loadError || data.postsError) assert.ok(!accessible.includes('TA 还没有发过公开的帖子'));
    } finally { vm.$destroy(); }
  }
});
