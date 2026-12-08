// 在 8i 本机通过**正规接口**重新启用「学元证券」
//
// 与 _8i-enable-stock.cjs（直接 UPDATE 库）的区别：
//   admin 的 PUT /app-control/:appName 除了写库，还会
//     1) 按 manifest 重建应用的定时任务（津贴/结算等）；
//     2) 向所有在线学生端广播 market_app_control_changed，桌面图标立刻恢复；
//     3) 写 admin_logs 审计 + 出站 Webhook。
//   直接改库只会让「下一个请求能进来」，但前端入口和定时任务不会自愈，
//   表现为「接口通了、桌面还是灰的」或「津贴不发了」。
//
// 用法（在 8i）：node D:\NetWork\ClassIntra\scripts\_8i-enable-stock-via-api.cjs
const http = require('http');
const jwtUtil = require('D:/NetWork/ClassIntra/server/src/utils/jwt.js');

const UID = process.env.CI_OP_UID || '250800';   // 8i 班管（is_admin=1）
const token = jwtUtil.generateToken({
  user_id: UID, is_admin: 1, is_class_admin: 1, role: 'admin'
});

function call(method, path, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : '';
    const req = http.request({
      host: '127.0.0.1', port: 9001, path, method,
      headers: Object.assign({
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json'
      }, payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
    }, (res) => {
      const ch = [];
      res.on('data', (c) => ch.push(c));
      res.on('end', () => resolve({ code: res.statusCode, text: Buffer.concat(ch).toString('utf8') }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

(async () => {
  console.log('operator =', UID);
  const r = await call('PUT', '/api/admin/app-control/stock', { enabled: true });
  console.log('PUT /api/admin/app-control/stock ->', r.code, r.text.slice(0, 300));

  const check = await call('GET', '/api/stock/market');
  console.log('GET /api/stock/market ->', check.code, check.text.slice(0, 200));
})();