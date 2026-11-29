# KataGo 引擎目录（可选覆盖）

围棋应用自 **1.6.0** 起已随市场包自带 KataGo 引擎与模型（应用内 `backend/engine/`），
**大多数部署无需在本目录放任何东西**。本目录只在你想用自定义引擎/模型时作为覆盖位置。

## 放什么

- 引擎：`katago.exe`（OpenCL）或 `katago-eigen.exe`（CPU 后备）
- 配置：`analysis.cfg` 或 `analysis_example.cfg`
- 运行库：随引擎附带的 DLL（OpenSSL / VC++ Runtime / zlib / bzip2 等）
- 模型（按优先级）：`model.bin.gz` → `model-b10c128.bin.gz` → `model-fast.bin.gz` → `model-b6c96.bin.gz`

## 谁读 / 覆盖顺序

`market-apps/weiqi/backend/engine.js` 查找顺序：

1. 环境变量 `WEIQI_KATAGO_DIR`
2. `<服务器根>/Resources/engines/katago/`（本目录）
3. `<仓库根>/Resources/engines/katago/`
4. 应用内 `backend/engine/`（随包自带，默认命中）

## 缺失后果

只影响围棋的 AI：当前一手降级本地 AI 并显示「KataGo（重试中）」，10 秒后重检；
服务端候选分析、胜率曲线与整盘复盘不可用。**其它功能不受影响。**

出处与许可见仓库根 `NOTICE.md`（KataGo MIT、权重许可按来源页）。
