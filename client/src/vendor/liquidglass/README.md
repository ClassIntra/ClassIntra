# Liquidglass 光学引擎

- 来源：<https://github.com/gentpan/liquidglass>，对应 <https://liquidglass.dev/docs/>。
- 固定上游提交：`d5db099ef00828496aa2733e4f35542c05a0b1f8`。
- 许可：MIT，原文见同目录 `LICENSE`，引擎源文件随仓分发。
- 用途：仅在装饰层通过 SVG displacement 对真实 DOM 背景折射；不采样账号信息、不发送数据、不改变正文和图标的几何。
- 本地修改：`filter.replaceChildren()` 改为逐节点移除，兼容 Chrome80；其余上游代码保留。宿主生命周期、性能降级和材质令牌由 `utils/optical-glass.js` 适配。
- 不支持 SVG 背景滤镜的浏览器退回 CSS 模糊；不宣称所有内核都支持真实背景折射。
