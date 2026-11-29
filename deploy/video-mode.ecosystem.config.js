// deploy/video-mode.ecosystem.config.js
// 视频通道（H.264 云游戏串流）上线配置：给 classintra-server / classintra-https
// 注入 WEB_PROXY_VIDEO_MODE=on 并重启。跑法：
//   pm2 start deploy/video-mode.ecosystem.config.js
// 之后用 pm2 save 固化，否则机器重启后环境变量会丢。
// 注意：这一步只是「总开关」；按账号的灰度名单在管理浮窗里配（默认 all = 全班可用）。
module.exports = {
  apps: [
    {
      name: 'classintra-server',
      script: 'D:/NetWork/Integration/ClassIntra/server/src/app.js',
      cwd: 'D:/NetWork/Integration/ClassIntra/server',
      interpreter: 'C:/Program Files/nodejs/node.exe',
      interpreter_args: '--max-old-space-size=768',
      env: {
        WEB_PROXY_VIDEO_MODE: 'on'
      }
    },
    {
      name: 'classintra-https',
      script: 'D:/NetWork/Integration/ClassIntra/server/src/app-https.js',
      cwd: 'D:/NetWork/Integration/ClassIntra/server',
      interpreter: 'C:/Program Files/nodejs/node.exe',
      interpreter_args: '--max-old-space-size=768',
      env: {
        // HTTPS 实例不再起一份代理：9101 端口由上面那个实例独占（否则 EADDRINUSE）
        WEB_PROXY_AUTOSTART: '0',
        WEB_PROXY_VIDEO_MODE: 'on'
      }
    }
  ]
};
