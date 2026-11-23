import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 桌面空文件夹（悬空槽位）回归：管控清空文件夹后不再产生解散不掉的空 tile，
// 历史遗留悬空槽位加载时兜底清理，DELETE_FOLDER 对悬空引用也能解散。
var source = readFileSync(new URL('../src/store/modules/desktop.js', import.meta.url), 'utf8');
source = source.replace(/^import .*;\s*$/gm, '').replace(/^export default/m, 'var __default =').replace(/^export \{[^}]*\};\s*$/m, '');
var store = Function('api', 'getWidget', 'APP_REGISTRY', source + '; return { mutations: mutations, getters: getters, normalizeLayout: normalizeLayout, actions: actions };')(
  {}, function() { return null; }, []
);

function clone(o) { return JSON.parse(JSON.stringify(o)); }

test('管控禁用文件夹全部应用后，pages 槽位引用随文件夹一并清理', function() {
  var saved = {
    version: 2, rows: 4,
    pages: [{ id: 'page-0', slots: [{ type: 'app', name: 'chat' }, { type: 'folder', id: 'f1' }, null, { type: 'app', name: 'calc' }] }],
    dock: [], pinnedApps: [],
    folders: { f1: { id: 'f1', name: '游戏', apps: ['gameA', 'gameB'] } },
    widgets: {}
  };
  var layout = store.normalizeLayout(clone(saved), ['chat', 'calc']);
  assert.equal(layout.folders.f1, undefined, '空文件夹对象被删除');
  assert.equal(layout.pages[0].slots[1], null, '悬空文件夹槽位被清理，不再渲染空文件夹 tile');
});

test('历史遗留悬空文件夹槽位（folders 无对象）加载时兜底清理', function() {
  var legacy = {
    version: 2, rows: 4,
    pages: [{ id: 'page-0', slots: [{ type: 'folder', id: 'ghost' }, { type: 'app', name: 'chat' }] }],
    dock: [], pinnedApps: [], folders: {}, widgets: {}
  };
  var layout = store.normalizeLayout(clone(legacy), ['chat']);
  assert.equal(layout.pages[0].slots[0], null, '悬空槽位被置空');
  assert.equal(layout.pages[0].slots[1].name, 'chat', '正常应用槽位不受影响');
});

test('DELETE_FOLDER 可解散悬空空文件夹 tile，并收起展开层', function() {
  var state = {
    layout: {
      version: 2, rows: 4,
      pages: [{ id: 'page-0', slots: [{ type: 'folder', id: 'ghost' }, { type: 'app', name: 'chat' }] }],
      dock: [], pinnedApps: [], folders: {}, widgets: {}
    },
    currentPage: 0, openFolderId: 'ghost', enabledApps: null, isEditMode: false
  };
  store.mutations.DELETE_FOLDER(state, { folderId: 'ghost' });
  assert.equal(state.layout.pages[0].slots[0], null, '悬空空文件夹 tile 槽位被清空');
  assert.equal(state.openFolderId, null, '展开层同步收起');
});

test('DELETE_FOLDER 解散正常文件夹：对象删除、槽位清理、应用放回空槽', function() {
  var state = {
    layout: {
      version: 2, rows: 4,
      pages: [
        { id: 'page-0', slots: [{ type: 'folder', id: 'f9' }, { type: 'app', name: 'chat' }, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null] },
        { id: 'page-1', slots: new Array(24).fill(null) }
      ],
      dock: [], pinnedApps: [],
      folders: { f9: { id: 'f9', name: '工具', apps: ['calc', 'notes'] } },
      widgets: {}
    },
    currentPage: 0, openFolderId: null, enabledApps: null, isEditMode: false
  };
  store.mutations.DELETE_FOLDER(state, { folderId: 'f9' });
  assert.equal(state.layout.folders.f9, undefined, 'folders 对象删除');
  var names = [];
  state.layout.pages.forEach(function(p) {
    p.slots.forEach(function(s) { if (s && s.type === 'app') names.push(s.name); });
  });
  assert.ok(names.indexOf('chat') !== -1, '原有应用保留');
  assert.ok(names.indexOf('calc') !== -1 && names.indexOf('notes') !== -1, '文件夹内应用放回空槽');
  var folderSlots = 0;
  state.layout.pages.forEach(function(p) {
    p.slots.forEach(function(s) { if (s && s.type === 'folder' && s.id === 'f9') folderSlots++; });
  });
  assert.equal(folderSlots, 0, '文件夹槽位引用清理干净');
});

test('DELETE_FOLDER 未知 folderId 不产生布局变更', function() {
  var layout = {
    version: 2, rows: 4,
    pages: [{ id: 'page-0', slots: [{ type: 'app', name: 'chat' }] }],
    dock: [], pinnedApps: [], folders: {}, widgets: {}
  };
  var state = { layout: clone(layout), currentPage: 0, openFolderId: null, enabledApps: null, isEditMode: false };
  store.mutations.DELETE_FOLDER(state, { folderId: 'nope' });
  assert.deepEqual(state.layout, layout, '未知 id 不触碰布局');
});

// ===== 溢出分页（reflowOverflow）：短屏或小组件占格把图标挤出可视区时，顺延到下一页 =====
function makeApps(count) {
  var slots = [];
  for (var i = 0; i < count; i++) slots.push({ type: 'app', name: 'app' + i });
  return slots;
}
function reflowContext(layout) {
  var state = { layout: clone(layout), currentPage: 0 };
  var commits = [];
  return {
    state: state,
    commits: commits,
    commit: function(type, payload) { commits.push(type); state.layout = payload; }
  };
}
function slotNames(page) {
  return page.slots.filter(Boolean).map(function(s) { return s.type === 'folder' ? 'folder:' + s.id : s.name; });
}

test('可视行数不足时，每页放不下的图标按顺序顺延到下一页', function() {
  var context = reflowContext({
    version: 2, rows: 4,
    pages: [{ id: 'page-0', slots: makeApps(24) }],
    dock: [], pinnedApps: [], folders: {}, widgets: {}
  });
  var moved = store.actions.reflowOverflow(context, 3);
  assert.equal(moved, 6, '第 4 行的 6 个图标被移走');
  assert.equal(context.state.layout.pages.length, 2, '自动新建第二页');
  assert.deepEqual(slotNames(context.state.layout.pages[0]), [
    'app0', 'app1', 'app2', 'app3', 'app4', 'app5',
    'app6', 'app7', 'app8', 'app9', 'app10', 'app11',
    'app12', 'app13', 'app14', 'app15', 'app16', 'app17'
  ]);
  assert.deepEqual(slotNames(context.state.layout.pages[1]), ['app18', 'app19', 'app20', 'app21', 'app22', 'app23']);
  assert.deepEqual(context.commits, ['SET_LAYOUT']);
});

test('小组件占格把图标挤出可视容量时，超出部分同样顺延到下一页', function() {
  var context = reflowContext({
    version: 2, rows: 4,
    pages: [{ id: 'page-0', slots: makeApps(24) }],
    dock: [], pinnedApps: [], folders: {},
    widgets: { 'page-0': [{ id: 'w1', type: 'calendar', w: 2, h: 2 }] }
  });
  var moved = store.actions.reflowOverflow(context, 4);
  assert.equal(moved, 4, '2×2 小组件占 4 格 → 最后 4 个图标移走');
  assert.equal(slotNames(context.state.layout.pages[0]).length, 20);
  assert.deepEqual(slotNames(context.state.layout.pages[1]), ['app20', 'app21', 'app22', 'app23']);
});

test('大文件夹跨越可视行边界时整块顺延，不留下半截覆盖', function() {
  var slots = new Array(24).fill(null);
  slots[0] = { type: 'app', name: 'chat' };
  slots[12] = { type: 'folder', id: 'f1' };  // 第 3 行起 2×2，可视 3 行时跨到第 4 行
  var context = reflowContext({
    version: 2, rows: 4,
    pages: [{ id: 'page-0', slots: slots }],
    dock: [], pinnedApps: [],
    folders: { f1: { id: 'f1', name: '工具', apps: ['a', 'b'], size: '2x2' } },
    widgets: {}
  });
  var moved = store.actions.reflowOverflow(context, 3);
  assert.equal(moved, 1);
  assert.equal(context.state.layout.pages[0].slots[12], null, '原槽位清空');
  assert.deepEqual(slotNames(context.state.layout.pages[1]), ['folder:f1']);
  assert.equal(context.state.layout.pages[0].slots[0].name, 'chat', '未溢出的图标保持原位');
});

test('容量充足时 reflowOverflow 不改动布局，也不产生提交', function() {
  var layout = {
    version: 2, rows: 4,
    pages: [{ id: 'page-0', slots: makeApps(24) }],
    dock: [], pinnedApps: [], folders: {}, widgets: {}
  };
  var context = reflowContext(layout);
  var before = JSON.stringify(context.state.layout);
  var moved = store.actions.reflowOverflow(context, 4);
  assert.equal(moved, 0);
  assert.equal(JSON.stringify(context.state.layout), before);
  assert.deepEqual(context.commits, []);
});
