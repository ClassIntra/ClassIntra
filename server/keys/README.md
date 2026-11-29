# JWT 密钥目录（自动生成，不要手动放）

本目录**不需要部署者放文件**：首次启动会自动生成 RSA-2048 密钥对：

- `jwt-private.pem` —— 签名私钥，权限 0600，**不出本机、不提交、不同步**
- `jwt-public.pem` —— 公钥，可交给 Cluss 等其它服务验 CI token

## 注意

- 私钥丢失或被删除 → 下次启动重新生成，**所有已签发的 token 立即失效**（大家要重新登录）。
- 想自带密钥：在 `server/.env` 用 `JWT_PRIVATE_KEY` 指向 PEM 文本或文件路径。
- `JWT_SECRET` 仅用于过渡期验旧 HS256 token，生产稳定后可留空。
- 实现见 `server/src/utils/jwt.js`。
