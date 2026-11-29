# 棋类引擎目录（外置，不入库）

本目录放棋类引擎与模型权重。**二进制不提交仓库**，各机器按需安装；市场包里的应用通过
`CHESS_ENGINE_DIR` / `WEIQI_KATAGO_DIR` 覆盖路径，未覆盖时才回落到这里的子目录。

| 子目录 | 用途 | 放置说明 |
|---|---|---|
| `pikafish/` | 象棋（Pikafish 引擎 + NNUE 权重） | 见该目录 README；通常运行 `node scripts/chess-engine-setup.mjs` 自动安装 |
| `katago/` | 围棋（KataGo 引擎 + 模型） | 见该目录 README；围棋 1.6.0 起已随市场包自带，本机目录仅用于覆盖 |

目录缺失不影响系统启动：象棋/围棋都会自动回落到内置 AI，只是失去服务端强力分析。
