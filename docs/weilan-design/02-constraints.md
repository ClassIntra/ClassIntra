# 02 · 硬约束

本篇列的是**物理事实与平台契约**。它们不可协商；任何设计、任何实现与这里冲突，一律以这里为准。每条后面注明依据，实现前可以自行核对。

---

## 1. 设备与视口

| 项 | 定值 | 依据 |
|---|---|---|
| 目标设备 | 安卓 9.0 横屏平板，Chrome 80+ WebView 或腾讯 X5（约 Chrome 89） | 项目既有基线 |
| 逻辑视口 | **960×564**（屏幕物理 960×600，浏览器自身占 36 像素） | 真机实测；一切「够不够放」按 564 算高度 |
| 像素比 | 设备 DPR 为 2；**游戏内 DPR 封顶 1** | 旧版实测：DPR 2 时 1920×1128 全量重绘只有 22 帧/秒，封顶后回到 60 |
| 触摸 | 多点触控；手指落点误差按 ±12 像素考虑 | 经验值 |
| 性能探针 | 所有性能测试必须用 960×564@DPR1 的真实几何；无头浏览器默认 1100×700 得到的帧率无效 | 旧版踩坑 |

【必须】应用挂载时容器可能是 0×0：画布尺寸用 `ResizeObserver` 跟随容器，并用低频 `setInterval`（900ms）兜底，两者都登记到 `context.app.onDestroy`。
【必须】`canvas.width/height` 只在尺寸变化时赋值（赋值会清空画布并重置变换）。

## 2. 语言基线：保守 ES5

市场应用不参与 Vite 构建，前端是**运行时注入的原生脚本**，不转译。

**【必须】遵守**

- 全文件 `var` / `function` / 单引号 / 2 空格缩进；文件名 kebab-case。
- 字符串一律单引号；对象字面量键在需要时加引号。
- 回调用 `function`，需要绑定 `this` 时用 `that`/`self` 变量，不用 `.bind` 在热路径上。

**【不做】（Chrome 80 上报错或静默失效）**

| 禁用 | 原因 |
|---|---|
| `let`、`const`、箭头函数、`class`、模板字符串、解构、展开、`for...of`、生成器、`async/await` | 保守基线（部分 Chrome 80 原生支持，但项目统一不用） |
| 可选链 `?.`、空值合并 `??`、逻辑赋值 `??=` | Chrome 80 不支持 |
| `Element.replaceChildren()`、`Element.append/prepend` 之外的新增节点方法中的 `replaceChildren` | Chrome 86+ |
| `Array.prototype.at`、`structuredClone`、`Object.hasOwn` | 92+/94+ |
| `Intl` 新特性（`Intl.Segmenter`、`displayNames`） | 87+/89+ |
| 顶层 `await`、模块 `<script type="module">` | 不符合直出契约 |

**可以用的内置能力**（Chrome 80 原生支持）：`Promise`、`Map`、`Set`、`WeakMap`、`Array.isArray`、`Object.keys/assign`、`JSON`、类型化数组、`requestAnimationFrame`、`ResizeObserver`、`OfflineAudioContext`（M6 再评估）。用之前在 `context.compat.has()` 没有对应项时，直接做 `typeof` 判断并准备降级。

体检命令：`node scripts/diag.js compat <name>`（装前预检的一部分）。

## 3. CSS 与资源基线

【必须】零外链：字体、图标、样式、脚本全部进包。中文字体用系统栈 `-apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif`；需要像素字体时只内嵌子集的 woff2（见 §8 预算）。图标用内联 SVG 或像素图，不用 emoji 当图标（产品负责人明确反感）。

【不做】的 CSS：

| 禁用 | 原因 / 替代 |
|---|---|
| flex `gap` | Chrome 84 才支持且**静默失效** → 用 `>*+*{margin-left:N}` 等相邻选择器 |
| `inset` 简写 | 87+ → 写全 `top/right/bottom/left` |
| `backdrop-filter` | X5 上锁屏再解锁会整页黑屏 → 不用 |
| `:is()`、`:has()`、`aspect-ratio`、`dvh` | 基线不支持 |
| `accent-color` | 93+ |
| `:focus-visible` 与其他选择器写在同一条规则里 | 86+，会连累整条规则 |

游戏画面全部画在一张 Canvas 上；DOM 只用于少量面板。DOM 面板用 `position: fixed` 时，应用根元素要自带定位上下文（旧版教训：根元素无定位时用 `absolute` 会散架）。

## 4. 市场应用契约

权威文档：`docs/market-dev-guide.md`、`devkit/SDK.md`、`devkit/COMPAT.md`、`devkit/types/sdk.d.ts`。实现前通读。

### 4.1 包结构

```
apps/weilan/                    # 市场源仓库里的应用目录
  manifest.json
  icon.svg  preview.png
  README.md  CHANGELOG.md  DESIGN.md -> docs/
  frontend/
    entry.js                   # 只由构建脚本生成，禁止手改
    style.css
    src/                       # 源模块，按文件名排序拼接成 entry.js
    build.mjs                  # 构建脚本（无第三方依赖）
    assets/                    # 图集、音频、字体
  backend/
    routes.js                  # express 路由，挂 /api/weilan
    cleanup.js                 # 卸载清理钩子（必须提供）
    schema.sql
    v1/                        # 世界模拟、数据、生成器
  test/                        # 单测、接口测、浏览器探针
  docs/                        # 本设计文档集
```

- 应用自己的 `package.json`、开发依赖放在市场包目录**之外**；包内不得有 `node_modules`。
- 白名单不含 `.vue`、`.ts`；`.d.ts` 不进入载荷。

### 4.2 安装限制（宿主硬校验）

| 项 | 上限 |
|---|---|
| 文件数 | ≤ 300 |
| 单文件 | ≤ 60 MB |
| 总量 | ≤ 80 MB |

本作自定的更紧预算见 §8。

### 4.3 manifest

```json
{
  "name": "weilan",
  "type": "app",
  "version": "0.1.0",
  "sdk": "1",
  "minHostVersion": "1.8.0",
  "label": "绳伴",
  "description": "全班同在维兰大陆：和一个路伴用一根绳系在一起，沿旧帝国的驰道穿过八个国家——白天种田、赶路、做买卖，黄昏和黎明守住桥，每年秋天替回不来的人答一声「到」。俯视角像素动作冒险 + 农场经营 + 全班同服。",
  "author": "ClassIntra",
  "icon": "./icon.svg",
  "color": "#b8894a",
  "category": "desktop",
  "order": 31,
  "defaultEnabled": true,
  "canDisable": true,
  "capabilities": ["data.http", "data.realtime", "data.storage"],
  "visibleRoles": ["classAdmin", "admin", "officer", "student"],
  "layout": { "mode": "fullscreen", "navbar": "none" },
  "frontend": {
    "route": "/weilan",
    "routeName": "Weilan",
    "entry": "./frontend/entry.js",
    "style": "./frontend/style.css"
  },
  "backend": { "mountPath": "/api/weilan", "entry": "./backend/routes.js" }
}
```

硬校验：`frontend.route` 以 `/` 开头；`frontend.entry` 必填；`backend.mountPath` 以 `/api/` 开头；`sdk` 主版本 ≤ 当前系统版本；`visibleRoles` 只能是 `classAdmin / admin / officer / student`；manifest 的 `name`、目录名、`define().name` 三者必须一致。

说明：

- `layout.mode: "fullscreen"` 时宿主会把桌宠等常驻悬浮层隐藏，**不需要给桌宠留底部安全区**。
- `navbar: "none"` 表示全屏沉浸，**应用必须自己提供可见的退出入口**（见 `07` §11.4）。
- 若接入学元赠送，需要追加的能力声明以 `shared/src/manifest-schema.js` 的枚举为准，实现前核对；不接入则不加。
- `eduVisible` 缺省 `false`，是否改为 `true` 见 `10-roadmap.md` 待拍板 #12。

### 4.4 入口与生命周期

```js
(function () {
  var NAME = 'weilan';
  function mount(container, context) {
    // context：ui / data / system / device / theme / app / compat / host
    // 在这里创建画布、启动游戏；一切定时器、监听、订阅登记到 onDestroy
  }
  function unmount(container) { container.innerHTML = ''; }
  window.ClassIntraMarket.define({ name: NAME, mount: mount, unmount: unmount });
})();
```

【必须】

- `mount` 里拿到的 `context` 只属于这次挂载；不要在模块顶层缓存一个全局 context 给别处共用。
- 定时器、DOM 监听、订阅全部登记 `context.app.onDestroy`；它返回的注销函数只撤销登记，不执行清理。
- `onPause / onResume` 对应浏览器页面进后台与回前台：进后台必须停掉游戏循环并暂停本地计时（但世界时钟在服务端继续走）。
- 包内资源地址一律用 `context.app.assetUrl('frontend/assets/xxx')`，不硬编路径。
- 接口路径相对 `/api`：`context.data.get('/weilan/state')`，**不要再写 `/api`**（多写一层不会报错，只会 404）。
- HTTP 用 `context.data.request`（成功解包业务值，失败返回统一错误），调用前 `context.host.supports('data.request')`；不支持时退回 `data.get/post`。
- `data.storage` 是本机缓存（换设备丢、同设备换账号不隔离）：只放设置、上次所在区域；**存档一律在应用后端**。敏感数据不放这里。
- 提供 `backend/cleanup.js`：卸载时删干净自建表与 kv；钩子失败会中止卸载，所以里面只做清理。

## 5. 实时通道

三条路线与适用范围：

| 路线 | 通道 | 本作用途 |
|---|---|---|
| 全局广播 | `context.data.realtime.publish(event, payload)` | 【不做】任何高频；本作完全不用它做同步 |
| 频道 | `context.data.channels.*`（房间名自动补成 `app:weilan:<房间>`） | 区域内的低频事件：聊天快捷语、表情、交易请求、组队邀请 |
| 后端定向推送 | 应用后端 `realtimeBus.publishToUsersNow(ids, event, payload)`（宿主已升级时；否则自动退回 `publishToUsers`） | **下行状态快照（30Hz）、潮汛事件、点名** |

硬限制：

- 房间名 1–40 位，只允许字母数字与 `._:-`；单进程 64 个频道、单频道 300 人；超限 429。
- 频道**不持久化**：服务重启即清空；客户端重连、刷新、从后台回来后必须重新 `join`（幂等，可无脑调）。
- 服务器之间的中继隧道有 **60 秒硬上限**（长寿连接会被 1006 掐断）；中继只承载聊天与跨班同步，**本作的状态同步不经过中继**，所以不受影响。排查「卡」时不要先怀疑中继。
- 平台 WS 只认聊天协议，**没有通用的应用上行入口**；上行走 HTTP（教室实测上行中位延迟 1.4ms，不是瓶颈）。

## 6. 服务端权威与限流

【必须】

- **客户端发意图，服务端发结论。** 服务端拒绝时必须回传当前真实状态（位置、数值），不能只回 `rejected`。
- 高频校验失败**不要用 4xx**：用 `200 + { ok: false, reason }`。撞墙、出界是玩法的一部分。
- 高频接口**不要配 `backend.rateLimit`**（限流键是 `req.ip + path`，全班在同一个 NAT 出口后面会被一起锁死）。需要限流时在应用内按 `user_id` 做。
- 服务端定时器一律 `setInterval(...).unref()`，回调里 `try/catch`，遇到 `no such table` 自我停用（卸载后 `cleanup.js` 会删表）。
- 广播按窗口合并，不逐动作直发；「一次揭开上百格」这类大包单独成事件，不塞进周期快照。
- 前端的 `context.system.role` 只用于展示；后端鉴权用平台中间件自己校验。
- 所有写接口对输入做类型、范围、长度校验；所有「给东西」的接口在服务端幂等。

## 7. 性能预算

| 指标 | 目标 | 上限（低于即不达标） |
|---|---|---|
| 帧率（真机 960×564@DPR1，同屏 20 人） | 60 帧/秒 | 50 人时不低于 30 帧/秒 |
| 单帧脚本时间 | ≤ 6 ms | 8 ms |
| 首屏可操作（校园内网） | ≤ 3 秒 | 5 秒 |
| 进入区域到可走动 | ≤ 1.5 秒 | 3 秒 |
| 内存占用 | ≤ 150 MB | 200 MB |
| 服务端 CPU（50 人在线） | ≤ 20% 单核 | 30% |
| 上行 | 20Hz（每包 ≤ 1.5KB） | — |
| 下行快照 | 30Hz（每包 ≤ 4KB，gzip 后 ≤ 1.5KB） | 单玩家下行 ≤ 60KB/秒 |

已知有效的做法（旧版验证）：DPR 封顶 1；地形按块离屏缓存；视口裁剪；只重绘脏区；不要在循环里 `getImageData`（需要读像素的画布设 `willReadFrequently`，并把结果缓存）；实体用对象池。

## 8. 包体预算

| 部分 | 预算 | 说明 |
|---|---|---|
| 代码（entry.js + style.css） | ≤ 1.5 MB | 源模块拼接产物 |
| 图集与贴图 | ≤ 14 MB | PNG；像素图集按国家分包，进区域时才加载 |
| 音频 | ≤ 24 MB | 音乐用 ogg（单轨 ≤ 1.6MB，共 ≤ 10 轨）；音效用短 wav/ogg（单条 ≤ 60KB） |
| 字体 | ≤ 1.2 MB | 只嵌像素字体子集（数字、常用汉字约 3500 字）；缺字回退系统字体 |
| 其余（文档、截图、图标） | ≤ 4 MB | 截图不进安装载荷则不计 |
| 文件数 | ≤ 280 | 给 300 上限留余量 |

## 9. 安全与隐私

- 前端不保存 token、不读 `localStorage` 里的凭据；一切请求经 SDK。
- 玩家自定义的文本只有角色昵称一处：长度 1–12 个字符，服务端过滤控制字符与 `<>&"`，前端渲染一律 `textContent`，不用 `innerHTML` 拼接用户输入。
- 不采集位置、通讯录、设备标识。
- 经济写操作（交易、奖励、赠送）全部在服务端事务里完成，并写流水表 `weilan_ledger`。

## 10. 项目禁区的重申

以下操作在 `CLAUDE.md` 里属于必须获得用户明确确认才能做的事，本应用的开发过程中同样适用：任何递归删除（`rm -rf`）；`git reset --hard`、`git clean -fd`；修改 `.git/hooks/`；修改 `package.json` 依赖版本；修改 `server/config/`；数据库结构变更；`npm install -g`、`pnpm add -g`；修改 `pnpm-workspace.yaml`。

动手前 `git save`，完成后 `git health`。并行会话可能在同一仓库工作：提交时只 `git add <自己的文件>`。

## 11. 交付前检查（每次发包前逐条跑）

```bash
node frontend/build.mjs                         # 生成 entry.js
node scripts/diag.js market weilan              # 装前预检（与安装时同一校验器）
node scripts/market-review.mjs market-apps/weilan   # ES5 / CSS / 资源回收
node scripts/market-lifecycle-probe.mjs         # 安装→使用→卸载→重装 全链路（需本地服务器运行）
classintra-devkit check  <包目录> --json
classintra-devkit preview <包目录>              # 免安装挂进真实宿主看首屏
classintra-devkit pack   <包目录> --write <市场源>/index.json   # 必须带 --write
git health
```

**打完包一定要在真的宿主里看一眼首屏**：`/api/api/...` 这类错误在离线沙盘里永远测不出来。

## 12. 已知坑清单（旧版踩过，本作直接规避）

| 坑 | 规避 |
|---|---|
| 无头默认几何测出假 60 帧 | 性能探针一律 960×564@DPR1 |
| 交互时服务端坐标落后约 1 格被误拒 | 发起开箱/进门/传送请求前先即时上报一次位置；服务端距离容差放宽到 3.4–4.0 格 |
| 弱网下旧快照被判停摆而反复重进世界 | RTT 自时钟 + 阈值随 RTT 伸缩（`08` §5） |
| 动画计时依赖帧时间戳，在垫片环境里不动 | 用单调墙钟，不用 `requestAnimationFrame` 回调参数 |
| 「看起来像半径」的参数其实是步长 | 改数值前先读函数体 |
| 改完市场应用直接跑端到端测试，被还原成旧版 | 先全量同步市场源，再跑端到端 |
| 探针留下的临时库与浏览器 profile 堆到几十 GB | 探针退出前显式删除自己创建的临时目录 |
| 改了 `server/.env` 不生效 | `pm2 restart ecosystem.config.js --update-env` |
| 两台服务器共用代码目录（Syncthing） | 改完两端各自 `pm2 restart` |
| 同一 App 两份拷贝改了一份 | 本作只有市场源 `apps/weilan/` 一份真源；`market-apps/weilan/` 是安装落点，不改 |
| 用户脚本把字母 b 批量换成 o | 提交前 `git health` |
