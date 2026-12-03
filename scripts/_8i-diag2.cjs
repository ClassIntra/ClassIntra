// 8i 诊断：找出证券应用被禁用的操作来源
// 用法：cd D:\NetWork\ClassIntra\server && node node_modules\_ci-diag2.cjs
var db = require('better-sqlite3')('./database/classintra.db', { readonly: true });

var tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(function (r) { return r.name; });
var logTables = tables.filter(function (n) { return /log|audit/i.test(n); });
console.log('日志表:', logTables.join(', ') || '(无)');

logTables.forEach(function (t) {
  var cols = db.prepare('PRAGMA table_info(' + t + ')').all().map(function (c) { return c.name; });
  if (!cols.length) return;
  var hasApp = cols.indexOf('target') !== -1 || cols.indexOf('detail') !== -1 || cols.indexOf('app_name') !== -1;
  if (!hasApp) return;
  try {
    var rows = db.prepare('SELECT * FROM ' + t + ' ORDER BY rowid DESC LIMIT 30').all();
    var hit = rows.filter(function (r) {
      var s = JSON.stringify(r);
      return s.indexOf('stock') !== -1 && (s.indexOf('disable') !== -1 || s.indexOf('app_control') !== -1 || s.indexOf('enable') !== -1);
    });
    if (hit.length) {
      console.log('=== ' + t + ' ===');
      hit.forEach(function (r) { console.log(JSON.stringify(r)); });
    }
  } catch (e) { console.log(t, 'ERR', e.message); }
});

// 同时看看 23:59 前后还有哪些开关被改（判断是不是批量操作）
console.log('=== app_control 全部（按更新时间）===');
db.prepare('SELECT app_name, enabled, updated_by, updated_at FROM app_control ORDER BY updated_at DESC').all()
  .forEach(function (r) { console.log(r.updated_at, r.app_name, 'enabled=' + r.enabled, 'by', r.updated_by); });