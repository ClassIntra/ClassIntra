// 迁移 v52：teacher 角色（合规版 ClassIntra Atrium 的老师身份）
//
// 背景（2026-11-22，docs/atrium-edition-spec.md §6.1）：
//   users.role 为 TEXT，新增取值 'teacher' 无需任何 DDL——本迁移是版本锚点，
//   记录「teacher 开始成为合法角色值」的时间点：
//   - is_class_admin 仍由 user_id 尾号 00 派生（constants.isClassAdmin），
//     运行时扩展：role='teacher' 视同班管级（middleware/auth.js requireAuth）。
//   - 不做数据回填：主仓没有天然的老师账号来源（Atrium 部署时由学校导入，
//     届时直接 INSERT role='teacher'），尾号 00 班管维持原判定不变。
//
// 幂等性：无 DDL、无 DML，重复执行无副作用。

function up(db) {
  var row = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'teacher'").get();
  console.log('[migration v52] teacher 角色值就绪（当前 teacher 账号数：' + row.n + '）');
}

module.exports = {
  version: 52,
  name: 'add_teacher_role',
  up: up
};
