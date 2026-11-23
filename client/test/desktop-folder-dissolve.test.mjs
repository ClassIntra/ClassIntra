import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 桌面空文件夹（悬空槽位）回归：管控清空文件夹后不再产生解散不掉的空 tile，
// 历史遗留悬空槽位加载时兜底清理，DELETE_FOLDER 对悬空引用也能解散。
var source = readFileSync(new URL('../src/store/modules/desktop.js', import.meta.url), 'utf8');
source = source.replace(/^import .*;\s*$/gm, '').replace(/^export default/m, 'var __default =').replace(/^export \{[^}]*\};\s*$/m, '');
var store = Function('api', 'getWidget', 'APP_REGISTRY', source + '; return { mutations: mutations, getters: getters, normalizeLayout: normalizeLayout };')(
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
