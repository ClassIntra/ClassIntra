# 机器人媒体缓存目录（外置，不入库）

AstrBot / 机器人生成的图片、音频、视频落在这里，由 `/resources/cloud/botmedia/remote/` 对外提供。

- 本地缺文件时，服务端会按 `PEER_MEDIA_BASES` / `RELAY_SERVERS` 从对端回源并写回本机
  （见 `server/src/services/bot-media-fallback.js`、`server/src/app.js`）。
- `remote/` 子目录被 `.stignore` 排除，**不做跨机同步**（体积大）。
- 目录不存在会自动创建；缺失只影响机器人媒体展示，不影响核心功能。
