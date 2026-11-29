import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Vue = require('vue');
const compiler = require('vue/compiler-sfc');
const postcss = require('postcss');
const viteRequire = createRequire(require.resolve('vite'));
const esbuild = viteRequire('esbuild');

// Compile the real Vue 2 templates, scripts and scoped CSS without a Vite build or DOM.
function load(name, dependencies = {}) {
  const filename = `../../apps/community/frontend/${name}.vue`;
  const source = readFileSync(new URL(filename, import.meta.url), 'utf8');
  const descriptor = compiler.parse({ source, filename });
  const template = compiler.compileTemplate({ source: descriptor.template.content, filename });
  const style = compiler.compileStyle({ source: descriptor.styles[0].content, filename, id: 'community-test', scoped: true });
  const deps = {
    AppNavBar: {}, MarketStreet: {}, UserAvatar: {}, ConfirmDialog: {},
    CloudImagePicker: {}, ImagePreview: {}, FollowListSheet: {}, cloudPickerReceiver: {},
    filterRenderable: value => value,
    markdownToPreview: value => value,
    replaceAppCardMarkers: value => value,
    ...dependencies
  };
  const options = Function(...Object.keys(deps), 'return (' +
    descriptor.script.content.split('export default ')[1].replace(/;\s*$/, '') + ');'
  )(...Object.values(deps));
  const render = Function(template.code.replace(/export \{ render, staticRenderFns \}/, '') +
    '; return { render, staticRenderFns };')();
  return { source, descriptor, template, style, options, render, css: postcss.parse(descriptor.styles[0].content) };
}

const calls = [];
const api = {
  get: async (url, data) => { calls.push(['get', url, data]); return { data: { data: {} } }; },
  post: async (url, data) => { calls.push(['post', url, data]); return { data: { data: { id: 73 } } }; }
};
const community = load('Community');
const market = load('MarketStreet', { api, STATUS: { paid: '已支付', fulfilled: '待收货', refunding: '退款中' }, CRIES: ['逛逛同学的摊位'] });

function walk(node, predicate) {
  if (!node) return [];
  const children = node.componentOptions ? node.componentOptions.children : node.children;
  return (predicate(node) ? [node] : []).concat((children || []).flatMap(child => walk(child, predicate)));
}
function textOf(node) {
  return (node.text || '') + ((node.componentOptions ? node.componentOptions.children : node.children) || []).map(textOf).join('');
}
function attrs(node) { return (node.data && node.data.attrs) || {}; }
function button(tree, label) {
  const found = walk(tree, node => node.tag === 'button' && (attrs(node)['aria-label'] === label || textOf(node).trim() === label))[0];
  assert.ok(found, label);
  return found;
}
function rule(component, selector) {
  let found; const values = {};
  component.css.walkRules(item => { if (item.selector === selector && item.parent.type === 'root') { found = item; item.walkDecls(d => { values[d.prop] = d.value; }); } });
  assert.ok(found, selector);
  return values;
}

const posts = [
  { id: 1, user_id: 'u1', net_name: '林同学', title: '放学后的操场', content: '今天的天空很好看。', created_at: '2026-11-21T12:00:00Z', tags: ['校园'] },
  { id: 2, user_id: 'u2', net_name: '不得公开的名字', is_anonymous: 1, admin_net_name: '管理员可见姓名', title: '一段匿名想法', content: '只显示匿名身份。', created_at: '2026-11-21T12:00:00Z', tags: [] }
];
function forumVm(data = {}, user = { user_id: 'me', net_name: '我' }) {
  return new Vue({
    data: () => ({ ...community.options.data(), forumView: 'list', ...data }),
    computed: community.options.computed,
    methods: { ...community.options.methods, renderMarkdown: value => value },
    components: community.options.components,
    ...community.render,
    beforeCreate() {
      this.$store = {
        state: { auth: { user }, community: { posts, currentPost: posts[0], comments: [], groups: [], tags: [], bookmarks: [], canteens: [], myPosts: [], foodRanking: [], hotRanking: [] } },
        getters: { 'auth/canManage': () => false }, dispatch: async () => {}, commit() {}
      };
    }
  });
}
function marketVm(data = {}) {
  return new Vue({
    data: () => ({ ...market.options.data(), loading: false, ...data }),
    computed: market.options.computed, methods: market.options.methods, ...market.render,
    beforeCreate() { this.$store = { state: { auth: { user: { user_id: 'me' } } } }; }
  });
}

test('Vue 2 templates, complete module scripts and scoped CSS compile independently', () => {
  for (const component of [community, market]) {
    assert.deepEqual(component.template.errors, []);
    assert.deepEqual(component.style.errors, []);
    assert.doesNotThrow(() => esbuild.transformSync(component.descriptor.script.content, { loader: 'js', target: 'chrome80' }));
    assert.doesNotThrow(() => esbuild.transformSync(component.template.code, { loader: 'js', target: 'chrome80' }));
  }
});

test('960×600 keeps a 216–224px sidebar and two readable feed columns without losing posts', () => {
  const sidebar = Number.parseFloat(rule(community, '.community-sidebar').width);
  assert.ok(sidebar >= 216 && sidebar <= 224, `sidebar is ${sidebar}px`);
  const previous = globalThis.window;
  try {
    for (const width of [960, 1024, 1440]) {
      globalThis.window = { innerWidth: width, innerHeight: 600 };
      const columns = community.options.computed.waterfallColumns.call({ viewportTick: 0, forumView: 'waterfall', displayPosts: posts });
      assert.equal(columns.length, 2, `${width}px should not produce narrow 3/4-column cards`);
      assert.deepEqual(columns.flat().map(post => post.id).sort(), [1, 2]);
    }
    globalThis.window = { innerWidth: 390, innerHeight: 844 };
    assert.equal(community.options.computed.waterfallColumns.call({ forumView: 'waterfall', displayPosts: posts }).length, 1);
    assert.deepEqual(community.options.computed.waterfallColumns.call({ forumView: 'list', displayPosts: posts }), [posts]);
  } finally { globalThis.window = previous; }
});

test('forum has one publish action, real bylines and no generated text-image cover', () => {
  globalThis.window = { innerWidth: 960, innerHeight: 600 };
  const vm = forumVm();
  try {
    const tree = vm._render();
    const publish = walk(tree, node => node.tag === 'button' && node.data.on && node.data.on.click === vm.openCreatePost);
    assert.equal(publish.length, 1);
    assert.equal(walk(tree, node => node.tag === 'h2' && textOf(node) === '论坛').length, 0);
    assert.ok(walk(tree, node => node.data && /post-byline/.test(node.data.staticClass || '')).length >= 2);
    assert.ok(textOf(tree).includes('林同学'));
    assert.ok(textOf(tree).includes('匿名用户'));
    assert.ok(!textOf(tree).includes('管理员可见姓名'));
    assert.ok(!textOf(tree).includes('不得公开的名字'));
    assert.ok(!community.descriptor.template.content.includes('textCoverUrl(post)'));
    assert.ok(!community.descriptor.template.content.includes('tagPillStyle(tag)'));
  } finally { vm.$destroy(); delete globalThis.window; }
});

test('view preference stays user-controlled and sorting still uses the existing handler', () => {
  const writes = [];
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => 'list', setItem: (...args) => writes.push(args) };
  const data = community.options.data();
  try {
    assert.equal(data.forumView, 'list');
    community.options.methods.setForumView.call(data, 'waterfall');
    assert.deepEqual(writes, [['classintra_community_forum_view', 'waterfall']]);
    const vm = forumVm();
    const selected = [];
    vm.changeSort = value => selected.push(value);
    const select = walk(vm._render(), node => node.tag === 'select' && attrs(node)['aria-label'] === '帖子排序')[0];
    assert.ok(select, 'one compact sort control');
    select.data.on.change({ target: { value: 'featured' } });
    assert.deepEqual(selected, ['featured']);
    vm.$destroy();
  } finally { globalThis.localStorage = previous; }
});

test('loading and paging real text posts never schedule decorative Canvas covers', async () => {
  const vm = forumVm();
  let generated = 0;
  vm._prepareFirstScreenCovers = () => generated++;
  vm.loadUserLevels = () => {};
  try {
    vm.initData();
    await Vue.nextTick();
    assert.equal(generated, 0, 'no invisible Canvas work after the feed switches to real text');
    assert.ok(!community.descriptor.script.content.includes("from '@/utils/cover-generator'"));
  } finally { vm.$destroy(); }
});

test('detail uses one reading document with discussion below, retaining reply, collection and permission gates', () => {
  const vm = forumVm({ showFullDetail: true, currentPostId: 1 });
  try {
    const tree = vm._render();
    assert.equal(walk(tree, node => node.tag === 'article').length, 1);
    assert.ok(walk(tree, node => node.tag === 'section' && attrs(node)['aria-label'] === '帖子评论').length);
    button(tree, '收藏');
    assert.equal(walk(tree, node => attrs(node)['aria-label'] === '删除帖子').length, 0);
    assert.equal(walk(tree, node => attrs(node)['aria-label'] === '发送评论').length, 1);
    const input = walk(tree, node => node.tag === 'input' && attrs(node)['aria-label'] === '写评论...')[0];
    input.data.on.input({ target: { value: '保留评论内容', composing: false } });
    assert.equal(vm.commentText, '保留评论内容');
  } finally { vm.$destroy(); }
});

test('detail has one scrolling document and a separate bottom composer, never a permanent empty discussion column', () => {
  assert.equal(rule(community, '.full-detail-layout').display, 'block');
  assert.equal(rule(community, '.full-detail-layout')['overflow-y'], 'auto');
  assert.equal(rule(community, '.full-detail-article')['overflow-y'], 'visible');
  assert.equal(rule(community, '.full-detail-article').background, 'transparent');
  const vm = forumVm({ showFullDetail: true, currentPostId: 1 });
  try {
    const tree = vm._render();
    const overlay = walk(tree, node => (node.data?.staticClass || '').includes('full-detail-overlay'))[0];
    assert.ok(overlay.children.some(node => (node.data?.staticClass || '').includes('full-detail-comment-bar')), '输入区是详情直接子级，不被评论滚动容器裁掉');
  } finally { vm.$destroy(); }
});

test('详情顶部可直接跳到评论，减少动态时不强制平滑滚动', () => {
  const before = globalThis.window;
  const calls = [];
  try {
    globalThis.window = { matchMedia: () => ({ matches: true }) };
    assert.equal(typeof community.options.methods.scrollToComments, 'function');
    community.options.methods.scrollToComments.call({ $refs: { postComments: { scrollIntoView: options => calls.push(options) } } });
    assert.equal(calls[0].behavior, 'auto');
    assert.equal(calls[0].block, 'start');
  } finally { globalThis.window = before; }
});

test('论坛控件悬浮于真实滚动内容之上，首屏留出触控空间且不嵌套模糊', () => {
  assert.equal(rule(community, '.forum-toolbar').position, 'absolute');
  assert.equal(rule(community, '.forum-toolbar')['backdrop-filter'], 'none');
  assert.equal(rule(community, '.forum-panel .content-list')['padding-top'], '84px');
  assert.match(community.descriptor.template.content, /v-optical-glass class="search-box"/);
});

test('poll, survey and anonymous publishing retain their actual drafts and validation', () => {
  const vm = forumVm({ showPostModal: true });
  try {
    let tree = vm._render();
    button(tree, '投票').data.on.click();
    assert.equal(vm.newPost.type, 'poll');
    vm.newPost.pollForm.title = '周五活动';
    vm.newPost.pollForm.options = ['运动', '电影'];
    assert.ok(vm.canSubmitPost);
    tree = vm._render();
    button(tree, '问卷').data.on.click();
    vm.newPost.surveyForm.title = '活动反馈';
    vm.newPost.surveyForm.questions[0].question = '有什么建议？';
    vm.newPost.isAnonymous = true;
    vm.newPost.groupIds = [7];
    assert.ok(vm.canSubmitPost);
    button(vm._render(), '预览').data.on.click();
    assert.equal(vm.showPostPreview, true);
    assert.equal(vm.newPost.isAnonymous, true);
    assert.deepEqual(vm.newPost.groupIds, [7]);
    assert.equal(vm.newPost.pollForm.options[0], '运动');
  } finally { vm.$destroy(); }
});

test('products use two columns and order actions retain their status-specific paths', () => {
  assert.equal(rule(market, '.ms-grid')['grid-template-columns'], 'repeat(2, minmax(0, 1fr))');
  const vm = marketVm({ sales: [{ id: 11, goods_name: '贴纸', status: 'paid' }], myOrders: [{ id: 12, goods_name: '书签', status: 'fulfilled' }] });
  try {
    const actions = [];
    vm.sellerAct = (...args) => actions.push(['seller', ...args]);
    vm.buyerConfirm = order => actions.push(['buyer', order.id]);
    vm.askRefund = order => actions.push(['refund', order.id]);
    const tree = vm._render();
    button(tree, '已交付').data.on.click();
    button(tree, '确认收货').data.on.click();
    button(tree, '申请退款').data.on.click();
    assert.equal(actions[0][2], 'fulfill');
    assert.deepEqual(actions.slice(1), [['buyer', 12], ['refund', 12]]);
  } finally { vm.$destroy(); }
});

test('checkout retains balance/stock guards, note binding and create-then-pay contract', async () => {
  calls.length = 0;
  const quote = { name: '手绘贴纸', goods_id: 4, qty: 2, unit_price_cent: 250, face_cent: 500, stock_qty: 3, enough: true, balance_cash_cent: 900 };
  const vm = marketVm({ quote });
  vm.toast = () => {};
  vm.load = () => {};
  try {
    let tree = vm._render();
    const note = walk(tree, node => node.tag === 'input' && attrs(node)['aria-label'] === '给卖家留言（可选）')[0];
    note.data.on.input({ target: { value: '周五取货', composing: false } });
    assert.equal(vm.buyNote, '周五取货');
    assert.equal(button(tree, '付钱拿下').data.attrs.disabled, false);
    vm.quote.enough = false;
    assert.equal(button(vm._render(), '余额不足').data.attrs.disabled, true);
    vm.quote.enough = true;
    vm.quote.stock_qty = 0;
    assert.equal(button(vm._render(), '已售罄').data.attrs.disabled, true);
    vm.quote.stock_qty = 3;
    market.options.methods.confirmBuy.call(vm);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls[0][1], '/xy/orders');
    assert.deepEqual({ ...calls[0][2], ref: undefined }, { goods_id: 4, qty: 2, note: '周五取货', ref: undefined });
    assert.equal(calls[1][1], '/xy/orders/73/pay');
    assert.equal(vm.quote, null);
  } finally { vm.$destroy(); }
});

test('listing still converts yuan to cents and preserves unlimited inventory', async () => {
  calls.length = 0;
  const vm = marketVm({ form: { name: '书签', price: '2.35', kind: 'physical', description: '手作', cover: '🌿', stock: '', busy: false } });
  vm.toast = () => {};
  vm.load = () => {};
  try {
    market.options.methods.createSale.call(vm);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls[0].slice(0, 2), ['post', '/xy/market/goods']);
    assert.equal(calls[0][2].price_cent, 235);
    assert.equal(calls[0][2].stock_qty, -1);
    assert.equal(calls[0][2].cover, '🌿');
  } finally { vm.$destroy(); }
});

test('集市排在热事榜下方，顶部工具区不再重复摆摊入口', () => {
  const keys = community.options.data().tabs.map(tab => tab.key);
  assert.deepEqual(keys, ['forum', 'food', 'hot', 'market', 'mine']);
  const marketTemplate = market.descriptor.template.content;
  const gate = marketTemplate.slice(marketTemplate.indexOf('class="ms-tools"'), marketTemplate.indexOf('</header>'));
  assert.doesNotMatch(gate, /摆摊|focusStand/);
  assert.match(marketTemplate, /class="ms-vacant"[^>]*@click="focusStand"/, '空摊位引导仍是发布入口');
  const hotAt = community.descriptor.template.content.indexOf("activeTab === 'hot'");
  const marketAt = community.descriptor.template.content.indexOf("activeTab === 'market'");
  assert.ok(hotAt < marketAt, '集市面板须排在热事榜面板之后');
});

test('complex overlays inherit Regular material; content and inner controls never add blur layers', () => {
  for (const [component, selector] of [[community, '.results-modal'], [community, '.confirm-box'], [market, '.ms-counter']]) {
    assert.ok(new RegExp(`class="[^"]*modal-box[^"]*${selector.slice(1)}|class="[^"]*${selector.slice(1)}[^"]*modal-box`).test(component.descriptor.template.content), `${selector} should inherit shared Regular material`);
  }
  for (const component of [community, market]) {
    component.css.walkDecls(decl => {
      if (/backdrop-filter/.test(decl.prop)) assert.match(decl.value, /var\(--ci-(glass|panel)-blur\)|^none$/);
    });
  }
});
