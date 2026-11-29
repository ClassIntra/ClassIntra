# HTTPS 证书目录（外置，不入库）

本目录放一对 HTTPS 证书：**证书文件（`*.pem`）与私钥绝不能提交或跨机同步**（`.gitignore` 已排除，`stignore` 也不同步）。

## 放什么 / 命名

- 一对文件，例如 `localhost+3.pem` + `localhost+3-key.pem`。
- 识别规则（`app-https.js`）：文件名含 `-key.pem` 的当私钥，另一个当证书。
- 证书 SAN **必须覆盖所有访问 IP**（局域网 IP、Tailscale 100.x、多网卡），否则平板访问会报证书错误。
- 生成方式见 `docs/HTTPS-配置说明.md`；脚本：`server/scripts/generate-certs.ps1`。

## 谁读 / 缺失后果

- `src/app-https.js`（9443 入口）、`src/detect-server.js`（浏览器探测）、`src/ws/chat-server.js`（`HTTPS_ENABLED=true` 时 wss）。
- **目录不存在**：HTTPS 入口与 detect 进程会直接退出（代码里 `readdirSync` 无兜底）；请先建好本空目录。
- **证书缺失**：HTTPS 入口打印「请运行 scripts/generate-certs.ps1」后退出；WS 在 `HTTPS_ENABLED=true` 时降级为 HTTP。

全新部署建议：先建空目录，再用 `generate-certs.ps1` 生成证书，再启动 PM2。详见 `docs/ops.md`。
