// 版本轨道（edition）唯一出口 —— ClassIntra Atrium 合规版规范 docs/atrium-edition-spec.md §4
//
// 所有需要判断版本轨道的代码一律经本模块，禁止直接读 process.env.EDITION；
// 后续 EDITION 基建（系统配置接口下发 / 客户端感知）也以这里为唯一事实来源。
//
// 未知取值回退 standard：edu 侧的闸门（市场准入等）宁可少放开，
// 不能因环境变量拼错而把合规闸门整个打开。
var VALID_EDITIONS = ['standard', 'edu'];

function getEdition() {
  var raw = String(process.env.EDITION || '').trim().toLowerCase();
  return VALID_EDITIONS.indexOf(raw) !== -1 ? raw : 'standard';
}

function isEdu() {
  return getEdition() === 'edu';
}

module.exports = { getEdition: getEdition, isEdu: isEdu, VALID_EDITIONS: VALID_EDITIONS };
