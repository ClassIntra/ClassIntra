# 09 · 技术设计

> 本篇给实现者。所有规则来自 `02-constraints.md`；这里只说「怎么组织」。

---

## 1. 目录结构

```
apps/weilan/
  manifest.json
  icon.svg
  preview.png
  README.md                  # 出处与致谢（硬性约定）
  CHANGELOG.md
  frontend/
    entry.js                 # 构建产物，禁止手改
    style.css
    build.mjs                # 按文件名排序拼接 src/*.js → entry.js
    src/
      00_prelude.js          # 常量、工具、状态对象 S
      01_boot.js             # 挂载、画布、循环、暂停
      02_input.js            # 摇杆、键盘、触控
      03_map.js              # 区域加载、地形绘制、碰撞
      04_player.js           # 玩家移动、动画、交互
      05_combat.js           # 攻击、翻滚、命中、受击
      06_rope.js             # 绳
      07_entity.js           # 实体列表、绘制排序
      08_mobs.js             # 兽的客户端表现与插值
      09_npc.js              # NPC 作息与绘制
      10_net.js              # 上行/下行/插值/自愈
      11_camera.js           # 相机
      12_ui_hud.js           # HUD
      13_ui_panel.js         # 面板
      14_farm.js             # 种田与家园
      15_dialogue.js         # 对话系统
      16_story.js            # 剧情状态机
      17_politics.js         # 政治界面
      18_war.js              # 会战
      19_fx.js               # 特效、震屏、顿帧
      20_audio.js            # 音频
      21_debug.js            # 验收钩子（仅开发构建）
    assets/
      atlas/                 # 图集（按区域分包）
      audio/                 # bgm/ 与 sfx/
      fonts/
  backend/
    routes.js                # 路由汇总
    cleanup.js               # 卸载清理
    schema.sql
    v1/
      sim.js                 # 20Hz 模拟
      world.js               # 地形生成与区域数据
      state.js               # 玩家状态
      mobs.js                # 兽 AI
      farm.js                # 农田与家园
      trade.js               # 物价与交易
      war.js                 # 战争推进
      politics.js            # 国势、大会
      clock.js               # 世界时钟与天气
      dialogue.js            # 对话与剧情状态
      ws-push.js             # 30Hz 快照
      content/               # 内容数据（见 §9）
  test/
    unit.mjs  api.mjs  net.mjs  weaknet.mjs  war.mjs  visual.mjs
  docs/                      # 本设计文档集
```

---

## 2. 前端状态对象

单一状态对象 `S`，不用框架：

```js
var S = {
  mode: 'world',        // boot | world | town | interior | ruin | war | dialogue | panel | cinema
  me: { x: 0, y: 0, dir: 0, hp: 100, hpMax: 100, jin: 100, ... },
  players: {},          // id -> 其他玩家
  mobs: [],             // 兽
  npcs: [],
  zone: null,           // 当前区域数据
  clock: { day: 1, season: 0, hour: 6, min: 0 },
  net: { rtt: 0, snapN: 0, lastSnapAt: 0, ws: false },
  ui: { panel: null, prompt: null },
  story: { act: 1, flags: {}, bond: {} },
  fx: { shake: 0, hitstop: 0 }
};
```

【必须】

- 状态只在 `S` 上改，不把状态散在闭包里。
- 每帧按 `mode` 分发 update/render，避免 if 链。
- 顿帧只停「模拟推进」，不停「渲染与输入收集」。

---

## 3. 主循环

```js
function loop(now) {
  raf = requestAnimationFrame(loop);       // 用单调墙钟做插值，不用 now 做游戏时钟
  var dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (document.hidden) return;             // onPause 兜底
  input.flush();
  if (!S.fx.hitstop) update(dt);
  render(dt);
}
```

【必须】`requestAnimationFrame` 的回调参数在垫片环境里可能不存在；插值用 `Date.now()`/`performance.now()` 自己取。

---

## 4. 渲染

- 单张 Canvas 2D；`canvas.width = 逻辑宽 × 1`（DPR 封顶 1）。
- 地形按 32×32 格分块渲染到离屏 canvas，缓存；相机移动只 `drawImage` 拼块。
- 实体按 y 排序绘制（伪 3D）。
- 只在脏区重绘：相机不动且无实体变化时不重绘。
- 光照：夜间用一个 `globalCompositeOperation = 'destination-out'` 的挖洞层，不做逐像素模糊。

---

## 5. 数据库（表前缀 `weilan_`）

```sql
-- 玩家状态（每人一行）
CREATE TABLE IF NOT EXISTS weilan_players (
  user_id      INTEGER PRIMARY KEY,
  nation       TEXT NOT NULL,            -- hechuan | duanwan | ...
  partner      TEXT,                      -- 路伴 id（NPC）或 NULL（组队用同学）
  x REAL, y REAL, zone TEXT,
  hp INTEGER, hp_max INTEGER, jin INTEGER,
  level INTEGER, xp INTEGER,
  talent       TEXT,                      -- JSON: {sword:3, shadow:1, lamp:0}
  tools        TEXT,                      -- JSON: {hoe:1, can:1, axe:1, pick:1, sickle:1}
  house_lv     INTEGER DEFAULT 0,
  plot         TEXT,                      -- 地块 id
  family_name  TEXT,                      -- 家园显示名
  flags        TEXT,                      -- JSON: 剧情标记
  bond         TEXT,                      -- JSON: {lan:12, li:3}
  stamina      INTEGER, stamina_max INTEGER,
  coins        INTEGER,
  created_at   INTEGER, updated_at INTEGER
);

-- 背包
CREATE TABLE IF NOT EXISTS weilan_inventory (
  user_id INTEGER, slot INTEGER, item TEXT, count INTEGER,
  PRIMARY KEY (user_id, slot)
);

-- 世界时钟（每班一行）
CREATE TABLE IF NOT EXISTS weilan_world (
  class_id   INTEGER PRIMARY KEY,
  day INTEGER, season INTEGER, hour REAL,
  weather    TEXT,
  tide_day   INTEGER,                    -- 距下次潮汛的天数
  war_state  TEXT,                       -- JSON
  politics   TEXT,                       -- JSON: 国势、条约、票权
  updated_at INTEGER
);

-- 农田（每人一块地）
CREATE TABLE IF NOT EXISTS weilan_farm (
  user_id INTEGER, plot INTEGER, x INTEGER, y INTEGER,
  crop TEXT, growth INTEGER, watered INTEGER, day_planted INTEGER,
  PRIMARY KEY (user_id, plot)
);

-- 家园（共享村庄）
CREATE TABLE IF NOT EXISTS weilan_home (
  class_id INTEGER, nation TEXT, level INTEGER, contrib INTEGER,
  PRIMARY KEY (class_id, nation)
);

-- 委托
CREATE TABLE IF NOT EXISTS weilan_quests (
  id TEXT PRIMARY KEY, class_id INTEGER, issuer INTEGER,
  kind TEXT, payload TEXT, reward TEXT, taken_by INTEGER,
  created_at INTEGER, expires_at INTEGER
);

-- 点名册
CREATE TABLE IF NOT EXISTS weilan_roster (
  class_id INTEGER, day INTEGER, user_id INTEGER,
  answer TEXT,                           -- self | proxy | absent
  proxy_by INTEGER,
  PRIMARY KEY (class_id, day, user_id)
);

-- 碑
CREATE TABLE IF NOT EXISTS weilan_memorial (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER, zone TEXT, war TEXT, names TEXT, created_at INTEGER
);

-- 流水（所有铜贝变动）
CREATE TABLE IF NOT EXISTS weilan_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER, delta INTEGER, reason TEXT, ref TEXT, created_at INTEGER
);
```

【必须】

- 表结构变更属于项目禁区，需用户明确同意；本表是**初版设计**，落地前先确认。
- 所有写操作走事务；铜贝变动必须同时写 `weilan_ledger`。
- `cleanup.js` 删除全部 `weilan_*` 表与相关 kv。

---

## 6. 接口清单

全部挂 `/api/weilan`，均需登录态。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/bootstrap` | 首次进入：返回玩家、国籍、路伴、世界状态、所在区域 |
| POST | `/enter` | 进入某个区域：返回地形数据与初始快照 |
| POST | `/sync` | **20Hz 上行**：输入、位置、攻击；返回权威校正与事件 |
| POST | `/ws-register` | 注册 WS 推流；首次返回全量快照 |
| GET | `/zones` | 区域列表与解锁状态 |
| GET | `/zone/:id` | 单区域数据（带 version） |
| POST | `/interact` | 交互（开箱、进门、采集、挖矿） |
| POST | `/attack` | 命中上报（含轨迹重放） |
| POST | `/farm/:action` | 种田（plant/water/harvest/sleep/build） |
| POST | `/home/:action` | 家园（donate/build/visit） |
| POST | `/shop/:action` | 买卖（buy/sell/list） |
| POST | `/craft/:action` | 锻造（forge/reforge/enhance） |
| POST | `/quest/:action` | 委托（list/take/abandon/complete） |
| POST | `/story/:action` | 剧情（talk/choose/advance） |
| POST | `/politics/:action` | 政治（tax/petition/vote/charter） |
| POST | `/war/:action` | 战争（enlist/defend/report） |
| POST | `/rollcall/answer` | 点名应答 |
| GET | `/roster/:day` | 当日点名册 |
| GET | `/memorial` | 碑 |
| POST | `/trade/gift` | 面对面赠送 |
| GET | `/catalog` | 物品/装备/作物/兽图鉴数据 |

约定：

- 成功 `{ code: 200, data: {...} }`；业务失败 `{ code: 200, data: { ok: false, reason: '...' } }`。
- 错误码 `SDK_*` 由 SDK 统一；业务错误用 `reason` 字符串（前端按 `reason` 显示对应文案）。
- 所有接口对输入做类型/范围校验。
- 「给东西」的接口幂等（`ref` 去重）。

---

## 7. 剧本开关（让主线能分叉）

```js
// backend/v1/content/scripts.js
module.exports = {
  act3_war: {
    // 默认：禾川 vs 锻湾（石门扣押）
    default: 'he_vs_du',
    // 若第二幕结束时两国关系 >= +1，改为雪关 vs 长风
    alt: 'xu_vs_ch',
    // 若关系 >= +2 且玩家调停成功，改为「不战，改大灾」
    peace: 'flood'
  }
};
```

【必须】第三幕的战争剧本要可切换，避免「玩家把外交玩好了却还是打仗」。

---

## 8. 性能实现要点

| 项 | 做法 |
|---|---|
| 地形 | 32×32 块离屏缓存；只拼可见块 |
| 实体 | 视口裁剪；同屏上限（兽 40、玩家 50、粒子 200） |
| 插值 | 固定延迟 + 双快照 lerp；8 份历史 |
| 事件 | 批量处理，不逐条重绘 |
| 音效 | 同种音效 60ms 内不重播；最多 8 个并发 |
| 内存 | 区域切换时释放旧区域地形缓存（保留最近 2 张） |
| 启动 | 首屏只加载出生区域 + 公共 UI；其他区域按需 |

---

## 9. 内容数据组织

```js
// backend/v1/content/crops.js
module.exports = [
  { id: 'rice', name: '稻', season: [0,1], days: 5, price: 40, seed: 10, yield: 2 },
  ...
];
```

内容文件（只放数据，不放逻辑）：

`crops.js`、`items.js`、`equipment.js`、`skills.js`、`mobs.js`、`npcs.js`、`quests.js`、`dialogue/*.js`、`lore/*.js`、`prices.js`、`war.js`（参数）、`scripts.js`（剧本开关）。

【必须】数值只在这些文件里改；改完要同步 `10-content-tables.md`。

---

## 10. 美术与素材

- 素材以像素为主（16px 瓦片）。
- 已验证可用的 CC0 来源：Kenney tiny-farm / tiny-town / tiny-dungeon、OpenGameArt 上的 16px 包；itch.io 与 GitHub 在本机不可达（`02` §12）。
- 【必须】角色四向行走与九国服饰差异基本没有现成 CC0 包，需要**自绘**（M2 的美术工作量最大项）。
- 立绘（对话半身像）：九位伙伴 × 3 表情 = 27 张，自绘或外包。
- 所有第三方素材在 `README.md`「出处与致谢」写明名称、链接、许可、用途、是否分发。

---

## 11. 音频

- 音乐：`audio/bgm/`，ogg，单轨 ≤1.6MB，共 ≤10 轨（每国 1 轨 + 会战 + 终章）。
- 音效：`audio/sfx/`，单条 ≤60KB。
- 【必须】首次用户手势后才能播放（浏览器策略）；提供音量设置并持久化到 `data.storage`。
- 【必须】`onPause` 时暂停音乐；`onResume` 恢复（不自动播放新曲）。

---

## 12. 测试

| 测试 | 内容 | 门槛 |
|---|---|---|
| `unit.mjs` | 纯函数：伤害、生长、物价、时钟、关系值 | 覆盖率 ≥ 70% 的关键函数 |
| `api.mjs` | 每个接口的正反例、幂等、权限 | 全绿 |
| `net.mjs` | 双客户端同步、延迟、插值纯净度 | 见 `08` §12 |
| `weaknet.mjs` | 模拟 700ms/30% 丢包，不误判、不重进 | 全绿 |
| `war.mjs` | 战争推进、会战结算、碑 | 全绿 |
| `visual.mjs` | 960×564 截图对比（关键界面） | 人工复核 |

【必须】

- 探针/测试自己创建的临时目录（浏览器 profile、临时库）在退出前显式删除（旧版曾堆到 67GB）。
- 性能测试用真实几何 960×564@DPR1。

---

## 13. 构建与发布

```bash
node frontend/build.mjs                                   # 拼接 entry.js
node scripts/diag.js market weilan                        # 装前预检
node scripts/market-review.mjs market-apps/weilan         # ES5/CSS/资源检查
classintra-devkit check <dir> --json
classintra-devkit preview <dir>                           # 真宿主看首屏
classintra-devkit pack <dir> --write <市场源>/index.json  # 必须 --write
node scripts/market-index-gen.mjs
node scripts/market-sign.mjs
```

---

## 14. 版本与存档迁移

- 应用版本 SemVer：`0.x` 开发，`1.0.0` 首个完整版。
- **存档版本号** 存在 `weilan_world.meta` 与每个玩家的 `flags.v`：
  - 加字段：兼容（读时给默认值）。
  - 改语义（如经验曲线）：写迁移函数，按旧值等比换算（旧版踩过：不迁移会连跳几十级）。
  - 改地形：只升 `TERRAIN_CACHE_VERSION`，**不动坐标版本**（动坐标会把玩家传送回出生点）。
- 每次升级前 `git save`；升级后跑一遍 `api.mjs` 与 `visual.mjs`。

---

## 15. 开发顺序（技术视角）

1. 骨架：挂载、画布、循环、输入、一个区域能走。
2. 战斗：一段连击、翻滚、完美闪避、一只兽。
3. 联机：上行/下行、插值、两人同屏。
4. 种田与家园：地块、生长、共享村庄。
5. 剧情与对话：状态机、立绘、选项。
6. 世界：43 区域、旅行、驿传。
7. 政治与战争：国势、大会、会战。
8. 内容填充与打磨。
