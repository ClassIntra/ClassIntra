# 已安装市场主题目录（运行时生成，不入库）

本目录放通过应用市场安装的主题包，等同于 `node_modules`，不提交仓库。

## 怎么装

管理端「应用市场 → 主题」安装；服务端会合成 `pack.json` 并从
`/market-theme-static/<id>/pack.json` 提供给前端。也可手动放 `<id>/manifest.json` + `tokens.json`。

## 缺失后果

主题列表为空；**核心系统功能不受影响**，内置 light/dark 主题仍可用。安装时自动创建。
