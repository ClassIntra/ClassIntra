# 声明与致谢 / Notices & Attributions

## Logo 使用声明 / Logo Disclaimer

> The logo used in this project is sourced from a public domain asset library and is used for non-commercial, educational purposes. All rights belong to their respective owners. Any resemblance to other projects' logos is purely coincidental.

本项目使用的 LOGO 来源于公共素材库，仅用于非商业教育目的。所有权利归其各自所有者。与其他项目 LOGO 的相似纯属巧合。

本声明适用于本项目仓库内所有品牌标识类素材，包括但不限于 `logo/`、`Banner.png`、`Resources/` 以及各应用与插件中引用的图标文件。

This notice applies to all brand/identity assets in this repository, including but not limited to files under `logo/`, `Banner.png`, `Resources/`, and icon files referenced by apps and plugins.

---

## 开源许可 / License

本项目代码基于 [MIT 协议](LICENSE) 开源（Copyright © Nevino）。Logo 等品牌素材不在 MIT 协议授权范围内，其权利归原始素材所有者所有。

The source code of this project is released under the [MIT License](LICENSE) (Copyright © Nevino). Brand assets such as the logo are **not** covered by the MIT License; all rights to such assets belong to their respective owners.

---

## 第三方组件与出处 / Third-Party Components

> **约定：借鉴任何第三方成果（代码、算法、界面与交互设计、素材、数据、字体）都必须在仓库内标明出处。**
> 各应用/插件在自己的 `README.md`「出处与致谢」中登记本模块的引用；仓库级依赖与许可证在此登记。

| 组件 | 用途 | 来源 | 许可 | 是否随仓分发 |
|---|---|---|---|---|
| Pikafish | 象棋应用的「人机练习 / 局面分析」引擎（服务端 UCI 进程调用） | https://github.com/official-pikafish/Pikafish | GPL-3.0 | **否**（二进制与权重不入库，由 `scripts/chess-engine-setup.mjs` 在目标机按需下载；许可原文见 `market-apps/chess/backend/engine/`） |
| Pikafish NNUE 权重 | 引擎评估网络 | https://github.com/official-pikafish/Networks | 见其 `NNUE-License.md` | **否**（同上） |
| KataGo（v1.18.1，OpenCL 版） | 围棋应用的「人机练习 / AI 分析」引擎（服务端 `katago analysis` 子进程调用；CPU 后备为 Eigen 版） | https://github.com/lightvector/KataGo | MIT | **是**（自 1.6.0 起随市场包分发，位于 `apps/weiqi/backend/engine/`；也可用 `WEIQI_KATAGO_DIR` 覆盖；出处与许可登记见该目录 `THIRD-PARTY-LICENSE.md`） |
| KataGo b18c384nbt 权重 | 围棋引擎主评估网络（`model.bin.gz`，约 98MB） | https://katagotraining.org/networks/ | KataGo Neural Network License（MIT 式） | **是**（随市场包分发，同上目录） |
| KataGo 后备权重（b10c128 / b6c96） | `model-b10c128.bin.gz` / `model-fast.bin.gz`，低配与快速后备 | https://katagoarchive.org/g170/neuralnets/ | CC0（g170 系列） | **是**（随市场包分发，同上目录） |
| iOS 27 Design System（seunghan91） | Web UI 的基础令牌与控件 CSS；宿主适配与折射层由 ClassIntra 实现 | https://github.com/seunghan91/ios27-design-system | MIT；原文见 `client/src/styles/ios27-lib/LICENSE` | **是**（收录的 CSS；未收录 Apple 字体、SF Symbols 或 Figma 原始素材） |
| Liquidglass（gentpan） | 装饰背景层的 SVG 折射；生命周期和性能回退由宿主接入 | https://github.com/gentpan/liquidglass · https://liquidglass.dev/docs/ | MIT；原文见 `client/src/vendor/liquidglass/LICENSE` | **是**（固定提交 `d5db099` 的光学引擎，Chrome80 节点清理兼容修改；不引入整套组件） |
| Apple Design Skill（dickwu） | UI 审查方法参考；布局、导航、材质与无障碍原则，未复制代码或素材 | https://github.com/dickwu/apple-design-skill | 上游未提供独立 LICENSE；引用的 Apple HIG 仍由 Apple 保留权利 | **否**（仅设计方法参考） |
| Apple HIG Materials / SF Symbols 设计约定 | 内容与控制层分工、系统符号语义和一致几何参考；`SystemSymbol` 路径由 ClassIntra 自绘，玻璃由 Web 近似实现 | https://developer.apple.com/design/human-interface-guidelines/materials · https://developer.apple.com/design/human-interface-guidelines/sf-symbols | Apple 文档权利归 Apple；自绘 SVG 与实现遵循本仓 MIT | **否**（未分发 Apple 字体、SF Symbols 文件或原生材质；自绘路径随仓分发） |

### 内置桌面壁纸（使用者提供）

`Resources/public/wallpaper/` 下 10 张内置壁纸由系统使用者提供，按其要求随仓库分发。文件名保留提供者下载时的原始名称，便于回溯：

| 文件 | 画面 |
|---|---|
| `bessi-tree-736882_1920.jpg` | 月下孤树（默认） |
| `jplenio-sunset-7449868_1920.jpg` | 晨雾日出湖 |
| `htoh-ice-2381291_1920.jpg` | 蓝冰洞 |
| `couleur-water-3710420_1920.jpg` | 水面波光 |
| `smiling_vivian-spring-2322682_1920.jpg` | 春日樱花 |
| `photo-graphe-sky-3294543_1920.jpg` | 云海 |
| `ptnorbert-star-trails-2234343_1920.jpg` | 雪夜星轨 |
| `roshan_bhatia-flowers-7382926_1920.jpg` | 红色花树 |
| `florianhoellmueller-mountains-4950252_1920.jpg` | 秋山湖色 |
| `elg21-fog-4436636.jpg` | 雾中山峦 |

`thumbs/` 目录下是上述图片的 480px WebP 缩略图（由项目构建时本地生成），仅用于设置页预览；桌面仍加载原图。缩略图与原图同源，不引入新的第三方素材。

**版权说明**：本项目无法核验这些图片的原始授权与许可条款；素材由提供者交付并确认可用于本项目。如需对外分发或商用，请提供者自行核实并补充许可信息。早前的程序化版本与 Unsplash 版本均已移除。

各模块的详细出处（含界面参考、自研与第三方的边界说明）见对应应用 README，例如
`market-apps/chess/README.md`、`market-apps/weiqi/README.md`。
