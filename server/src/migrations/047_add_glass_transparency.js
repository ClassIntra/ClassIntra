// 迁移 v47：iOS 27 Liquid Glass 透明度滑块持久化
// 在 user_settings 表添加 glass_transparency 列，支持跨设备同步
// 取值与 CSS 端 --ios27-glass-transparency 五档对应：
//   fully-tinted(0) / tinted(0.25) / default(0.5) / clear(0.75) / ultra-clear(1)
//
// 幂等性：使用 PRAGMA table_info 检查列是否存在后再 ALTER TABLE

function up(db) {
  var tableInfo = db.prepare("PRAGMA table_info(user_settings)").all();
  var hasColumn = false;
  for (var i = 0; i < tableInfo.length; i++) {
    if (tableInfo[i].name === 'glass_transparency') {
      hasColumn = true;
      break;
    }
  }

  if (!hasColumn) {
    db.exec("ALTER TABLE user_settings ADD COLUMN glass_transparency TEXT DEFAULT ''");
    console.log('[migration v47] 已添加 user_settings.glass_transparency 列');
  } else {
    console.log('[migration v47] glass_transparency 列已存在，跳过');
  }
}

module.exports = {
  version: 47,
  name: 'add_glass_transparency',
  up: up
};
