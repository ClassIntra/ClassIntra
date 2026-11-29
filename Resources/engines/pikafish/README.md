# Pikafish 引擎目录（可选覆盖）

象棋应用的人机练习与局面分析使用 Pikafish。**推荐用脚本安装**，而不是手动放文件：

```bash
node scripts/chess-engine-setup.mjs          # 下载 + 解压 + UCI 握手自检
node scripts/chess-engine-setup.mjs --check  # 只检查是否已就绪
```

## 放什么 / 自定义路径

- `pikafish.exe`（引擎）与 `pikafish.nnue`（评估网络权重）
- 可用环境变量覆盖：
  - `CHESS_ENGINE_DIR` —— 引擎目录（默认应用内 `backend/engine/`）
  - `CHESS_ENGINE_FILE` / `CHESS_ENGINE_EXE` —— 可执行文件名
  - `CHESS_ENGINE_NNUE` —— 权重文件名
  - `CHESS_ENGINE_THREADS` / `CHESS_ENGINE_HASH` —— 线程与哈希表大小
  - `CHESS_ENGINE_DISABLE=1` —— 强制使用内置 AI

## 缺失后果

象棋自动回落到内置 AI（标题显示「内置引擎」），没有大师棋力与引擎分析面板。
**其它功能不受影响。**

出处与许可（GPL-3.0）见仓库根 `NOTICE.md` 与 `market-apps/chess/README.md`。
