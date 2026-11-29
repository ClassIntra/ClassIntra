/**
 * 本地会话角色判定（与服务端闸门口径一致）
 *
 * 用途：前端在发请求之前先判断「这个接口我有没有权限」，
 * 避免每次启动都发一串注定 403 的请求（白占连接、刷服务端日志）。
 *
 * 与 server/src/routes/market.js 的 `auth.requireAdmin` 口径对齐：
 * `/market/catalog`、`/market/themes-installed`、`/market/dev-preview`
 * 仅 classAdmin（is_admin 或 is_class_admin）可用。
 *
 * 注意：只读 localStorage 的 `user`，不发起任何请求；判定失败时返回 true
 * （宁可多发一次被服务端拒绝，也不要误判导致功能缺失）。
 */
export function localSessionIsAdmin() {
  try {
    var user = JSON.parse(localStorage.getItem('user') || 'null');
    if (!user) return true;
    return user.is_admin === 1 || user.is_admin === true || user.is_class_admin === true;
  } catch (e) {
    return true;
  }
}

export default { localSessionIsAdmin: localSessionIsAdmin };
