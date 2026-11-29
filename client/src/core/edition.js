// 版本轨道（edition）客户端镜像。
// 服务端唯一出口 = server/src/core/edition.js，经 GET /api/system/app-control
// 的 data.edition 随管控数据同一下发（spec: docs/atrium-edition-spec.md §4）。
//
// 缺省 standard：服务端不可达的降级路径按 standard 处理（宁多勿少——
// edu 侧闸门如市场准入过滤宁可少放开）。
var current = 'standard';

function setEdition(value) {
  current = value === 'edu' ? 'edu' : 'standard';
  return current;
}

function getEdition() {
  return current;
}

function isEdu() {
  return current === 'edu';
}

export { setEdition, getEdition, isEdu };
