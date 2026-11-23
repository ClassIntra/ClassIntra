# ClassIntra Atrium 合规版规格书

> **状态**:动工中。第 1-4 步完成;**2026-11-23 收敛:原版合规模式(EDITION=edu)= 市场最小模式**(新装拦截 + 已装有效启用禁用,实测可逆),A 档/红包//browser 归 Atrium 导出期;第 6 步 export-edu.mjs 排队;verify 全过。
> **生命周期**:本文件是 Atrium 的唯一规格真源;`classintra-atrium` 仓库创建时整体迁入该仓库 `docs/`,主仓此文件替换为一行指针。
> **仓库**:主仓 `ClassIntra`(唯一真源)→ 导出产物 `classintra-atrium`。

## 1. 定位

- **ClassIntra Atrium** = ClassIntra 的合规发行轨道,面向老师/学校正式部署场景。
- 原版定位「突破讯飞学生机限制」,Atrium 的价值主张相反:**内容可审、老师可控、未成年人数据合规**。
- 合规的关键动作是**物理剔除而非隐藏**:突破限制类代码在 Atrium 仓库中不存在,不存在「开关一开就变原版」的隐患。仓库本身即可面对审查。
- 品牌叙事:Intra(内,藏在里面)→ Atrium(中庭,建筑中敞亮的开放大厅)=「不再藏着掖着」。

## 2. 品牌与版本规范

| 项 | 规范 |
|---|---|
| 产品名 | ClassIntra Atrium(全大写 SaaS 场景 `CLASSINTRA ATRIUM`) |
| 仓库 | `classintra-atrium`,独立 git 仓库,非 fork 非 subtree,首个 commit = 导出脚本初始化产物 |
| 版本线 | 独立 semver,起始 `1.0.0`,与主仓版本、插件版本互不关联(参照 `scripts/sync-market.ps1:12` 的独立版本先例) |
| 品牌资产 | `scripts/brand-assets.cjs` 按 Atrium 替换表重新生成 `Resources/public/brand/`,禁止手改生成物 |
| 变更守则 | **禁止在 atrium 仓库直接改代码**。所有变更主仓先做 → 跑导出脚本;atrium 仓库发现的 bug 回主仓修 |

## 3. manifest 新增字段规范

### 3.1 `eduVisible`(核心字段)

- 类型 `boolean`,**默认 `false`,选入制**:作者在 manifest 主动声明 → 主仓 review 合入。默认姿态是「审过的才上架」,不是「没标坏的都算好」。
- 语义:仅控制「是否可出现在 Atrium 的市场目录/安装面」,对主版行为零影响。
- 校验位置(双副本必须同步改,两份文件头注释已声明同步义务):
  - `server/src/core/manifest-schema.js`(FIELD_DEFS 区)
  - `shared/src/manifest-schema.js`
- 校验规则:缺省 = `false`;非布尔值报 schema 错误;不参与 `visibleRoles` 逻辑(两者正交)。

### 3.2 `eduNote`(辅助字段)

- 类型 `string`,建议 ≤ 100 字,一句话合规说明(为什么适合校园)。
- 用途:主仓 review 参考 + Atrium 老师端「审核视角」展示。

### 3.3 示例

```json
{
  "name": "timetable-plus",
  "eduVisible": true,
  "eduNote": "课程表增强,无社交与内容社区功能"
}
```

### 3.4 已知初始审核结论

游戏类市场应用(桌宠对战、拾光群岛等)**默认 `eduVisible: false`**,待作者/维护者过审后才可进 Atrium 目录。Atrium 目录初始为空集是合法状态。

### 3.5 标记如何流动到目录(catalog)

目录来自外部 market 仓 `index.json`(files + sha256 + group),远程应用安装前本地无 manifest。方案:**同一 market 仓双版本共用**,`sync-market.ps1` 同步时把 `eduVisible`/`eduNote` 写入 `index.json` 每个条目;**旧条目未携带标记按 `false` 处理**(向后兼容)。安装落盘后(`market-service.js:1239`)本地 manifest 自带标记,展示层读本地。

## 4. EDITION 基建规范

| 项 | 规范 |
|---|---|
| 环境变量 | `EDITION=standard`(默认)`\| edu`,入 `server/.env.example` |
| 服务端出口 | 单一出口:挂现有系统配置/信息接口下发,**禁止**各路由自行读 env 判断 |
| 客户端感知 | 启动引导获取 edition;无服务端降级路径(`client/src/router/index.js:21` 的 fallback)按 `standard` 处理(宁多勿少) |
| devkit | 预览不受 edition 影响,开发者始终用 standard 视角 |
| UI 继承 | Atrium 视觉整体继承主仓 UI 体系(当前为 iPadOS 27 对齐线),**无独立 UI 分叉**;主仓 UI 升级随导出自动带入 |

**两种合规形态的分层**(2026-11-23 按用户决策收敛):

- **原版系统合规模式(`EDITION=edu`,轻量)**:**只作用于应用市场**——F1 目录过滤 / F2 学生列表过滤 / F3 新装拦截 / F2′ 已装未过审应用「有效启用」禁用;其余系统行为零变化(系统应用不禁、红包不动、/browser 不动)。面向「在原版上直接开合规模式」的部署,`.env` 一行切换。
- **ClassIntra Atrium(独立仓库,全量)**:物理剔除 + A 档种子 + 红包剔除 + /browser 政策 + teacher 全量权限——面向正式学校部署。A 档种子改为**导出期行为**(export-edu.mjs 按 config `defaultDisabledApps` 处理),不依赖主仓运行时。

## 5. 服务端强制过滤规范(`EDITION=edu` 时)

三处强制 + 一处兜底,缺一处即漏洞:

| # | 位置 | 行为 |
|---|---|---|
| F1 | `GET /api/market/catalog`(`routes/market.js:89`) | 过滤 `index.json`:非 `eduVisible` 条目不返回 |
| F2 | `GET /api/market/installed`(`routes/market.js:70`) | 返回列表二次过滤非 `eduVisible` 已装应用(学生视角) |
| F3 | `POST install`(`routes/market.js:122`) | **任何角色(含管理员/老师)安装非 `eduVisible` 应用 → 403**,防直接指定 ID 绕过 |
| F4 | `Desktop.vue` marketRegistry 合并处(`:834`) | 客户端兜底过滤,防降级/缓存路径漏出 |

配套策略:

- **更新**(`update :137`):允许(安全修复优先);若新版 manifest 失去标记,F1/F2 即时生效。
- **已装应用失去标记(有效启用禁用,F2′)**:桌面描述符报 `enabled=false`(学生端隐藏)、后端挂载/独立进程闸门拒绝、应用 API(app-permissions)与实时通道(realtime)拒绝——三处经 `market-service.isAppEffectivelyEnabled` 同语义;老师端可见(「待处理」);**不写 app_control,切回 standard 立即恢复**;实现 = eduBlocked 缓存集,install/uninstall 时失效。
- **错误码**:F3 使用专用错误码 `EDU_APP_NOT_APPROVED`,i18n 与 UI 提示按码处理。
- **老师端 UI**:应用管理增加「合规」列,展示每应用的 `eduVisible` 状态与 `eduNote`;**老师无提权开关**(老师能解锁游戏 = 合规承诺破功)。

## 6. 角色与权限规范

### 6.1 teacher 角色

- `users.role` 增加 `'teacher'`:新装走 `000_baseline.js` 追加(role 区 `:478`),老库走迁移 `052_add_teacher_role.js`(沿用 baseline+迁移双轨惯例;048-051 已被活动页/公告系列占用,2026-11-22 校准)。
- `isClassAdmin` 判定扩展(`middleware/auth.js:66`):`role === 'teacher' || user_id 尾号 '00'`,旧约定向后兼容。
- `visibleRoles` 受众枚举(`manifest-schema.js:37-43`)增加 `'teacher'`,应用可定向给老师。注意该枚举是受众令牌,与 `users.role` 是两套体系,注释里已有声明。

### 6.2 鉴权栈

```
requireAuth < requireTeacher(teacher/admin) < requireAdmin(admin)
```

- `requireAdmin` 当前放行 officer(`auth.js:102`)——**主仓保持不变**;Atrium 中「应用管理/市场安装」类路由升到 requireTeacher 层。
- 班干 officer 细粒度权限(`requirePermission :141`)不变。

### 6.3 老师权限清单(Atrium)

| 权限 | 说明 |
|---|---|
| 应用管理 | 开关系统应用(app_control)、从合规目录安装 |
| 学元发放 | 「班管发放」(`wallet.js:138`)正式化为老师发放;**红包通道剔除** |
| 内容审计 | 关键词预警 + 举报处理;**明确不做私聊全量镜像**(最小必要原则,对学校法律上更稳、对学生更可信) |
| 使用报告 | 后期版本 |

### 6.4 数据合规

- 学籍来源:学校导入;告知同意流程写入合规手册(部署文档层)。
- `real_name` 等个人信息字段最小化使用,不在非必要接口透出。

## 7. 系统应用精简规范(两档制)

### 7.1 A 档:默认关(代码保留,**导出期实施**)

**2026-11-23 收敛:A 档不走主仓运行时**(原版合规模式不碰系统应用,见 §4 分层),改为 export-edu.mjs 导出期按 config `defaultDisabledApps` 在 atrium 仓落 `app_control enabled=0` 行;老师可在应用管理里开。适用范围 = Atrium:

| 应用 | 理由 | 老师可开 |
|---|---|---|
| music | 版权风险 | 是 |
| community | 公开社区 = 内容审核压力 | 是(做班内讨论区) |
| cluss | 外部平台通道 | 是(按校配置) |
| wallet 的红包功能 | 「手气最佳」随机抽奖在校园场景 = 博彩变体,**功能级剔除非应用级** | 否 |

学元 + 班级集市保留并强化为老师奖励工具(xy_ledger 基础设施现成)。

### 7.2 B 档:物理剔除(代码不存在)

- `/browser` 硬编码路由(`client/src/router/index.js:15`)——内置浏览器不受应用管控,是学校场景最大的口子。Atrium 必须:老师白名单管控 **或** 剔除(见 §13 待定项)。
- 破解类代码:见 §8 审计产出。

## 8. 破解功能审计规范

判定标准(满足其一即入剔除清单):

1. **价值依赖绕过**:功能核心价值来自绕过厂商/系统管控,离开受限设备场景即无意义。
2. **采购障碍**:技术中立,但在正式采购/审查场景会成为减分项(如强制共享劫持类「治理」手段)。

审计产出 = `edu-edition.config.json`,它是导出脚本的**唯一输入**:

```json
{
  "edition": "edu",
  "brand": { "product": "ClassIntra Atrium", "repo": "classintra-atrium" },
  "remove": ["<被剔除的路径/glob,含破解类模块与 /browser 视待定项>"],
  "defaultDisabledApps": ["music", "community", "cluss"],
  "featureRemovals": [{ "app": "wallet", "features": ["redpacket"] }],
  "browserPolicy": "teacher-allowlist | removed"
}
```

> 审计已于 2026-11-22 完成(证据底稿带 file:line),落地草案在 `scripts/edu-edition.config.json`(待审后定稿)。要点:
> - **remove**:R1 ZXW 宿主桥五件套(唯一真「绕过」:宿主 JS 桥落盘负载页 + OTP 反阅读产物,整链无客户端牵连可整体删)、R2 web-proxy 插件(无黑白名单开放代理 + headless 渲染)、R4 隧道网关 + 私有 frpc、R5 netease-music(逆向协议 + 风控探针)、8i 部署私用脚本、约 150+ dev-only 探针(通配符)。
> - **内核澄清**:「共享劫持」实为第三方应用定时器/监听器引用计数治理(`runtime-kernel.js` ResourceGovernor),**保留**并写入审查说明。
> - **browserPolicy 决定 R3 走向**(§13 待定项 1):teacher-allowlist → 只做免管控改造;removed → 物理删 + 摘 7 处引用。
> - featureRemovals 首项 = wallet 红包(含跨班红包与皮肤);**cross-pay 跨班转账是独立通道,勿误删**。
> - 审查敏感点备忘:cluss-bridge `/verify` 返回 `password_hash`(Cluss 离线登录用);跨班信任域(interclass/peers/bridge)去留待定。

## 9. 导出规范(`scripts/export-edu.mjs`)

- **输入**:`edu-edition.config.json`;**输出**:直接写入 `classintra-atrium` 工作区。
- **行为**:复制 → 按 `remove` 剔除 → 应用 `featureRemovals` → 品牌替换表 → 注入 `EDITION=edu` 默认配置 → 生成 `version.json` 与首版本号。
- **可重复**:同主仓 commit + 同 config ⇒ 输出逐字节一致(LF 归一化,吸取 visualize 导出哈希教训),附校验和自检。
- **幂等**:对已存在的 atrium 工作区安全重跑(不追加、不残留)。
- **合规自检门**(导出后自动执行,失败退出非零):
  1. `remove` 清单目标在产物中确实不存在;
  2. `featureRemovals` 对应功能入口/路由在产物中不可达;
  3. `eduVisible` 缺省行为 = false;
  4. 产物中无未替换的品牌残留(扫旧产品名字符串)。

## 10. 落地顺序(修订版,审计已提前)

1. **破解功能审计**(已完成 2026-11-22) → 草案 `scripts/edu-edition.config.json` 待用户定稿
2. **`eduVisible` 全链路**(已落地 2026-11-22):schema 双副本 → `market-index-gen.mjs` 写 `index.json` 条目(实测 index.json 的写入方是生成器而非 sync-market.ps1,spec 初稿有误,校准) → F1/F2/F3 → `devkit/types/sdk.d.ts`、`docs/market-dev-guide.md`(SDK.md 无字段总表,未动)
3. **EDITION 基建**(已完成 2026-11-22):服务端单一出口 `server/src/core/edition.js`;经 `GET /api/system/app-control` 的 `data.edition` 下发(与 enabled_apps/lock_screen 同一次请求);客户端镜像 `client/src/core/edition.js` + Desktop F4 兜底(`eduFilterApps`);市场管理面经 `requireMarketAdmin` 在 edu 下收紧到 requireTeacher(standard 行为不变)
4. **teacher 角色**(已完成 2026-11-22):052 迁移(版本锚点,role 为 TEXT 无 DDL,不回填)+ `auth.js` requireTeacher / teacher≈班管级 + 双副本 KNOWN_ROLES 加 teacher + Desktop 令牌映射
5. **Atrium 默认名单**:A 档种子改导出期(2026-11-23 最小合规模式收敛,主仓运行时实现已回退)+ 红包剔除(待做,仅 Atrium)+ /browser 政策(待做,仅 Atrium,取决于待定项 1);**原版合规模式的市场四闸门(F1/F2/F2′/F3)已全量落地并实测**
6. **`export-edu.mjs`** + `classintra-atrium` 初始化 + 本文件迁入

> 第 2 步可独立先行发布:默认 `false`、未设 `EDITION` 时主仓行为零变化。

## 11. 质量门(每步验收标准)

| 步骤 | 验收 |
|---|---|
| eduVisible | 主仓既有测试全过;sync 后 index.json 携带标记;未设 EDITION 时 catalog/installed/install 响应与现状一致 |
| teacher | 老库迁移后尾号 "00" 班管权限不变;visibleRoles 加 teacher 不破坏既有 manifest 校验 |
| 精简 | A 档默认名单与 §7.1 一致;红包入口在 edu 会话不可达 |
| 导出 | 合规自检门 4 项全过;atrium 仓库可启动;合规目录空集是合法初始态 |

## 12. 文档联动

- 新字段/新角色进:`devkit/SDK.md`、`devkit/types/sdk.d.ts`、`docs/market-dev-guide.md`,并同步对外文档站(遵循文档去留约定)。
- 部署面变化(EDITION 变量、端口无新增)按文档站事实校准清单过一遍。

## 13. 待定项

| # | 事项 | 当前倾向 |
|---|---|---|
| 1 | `browserPolicy`:`teacher-allowlist` 还是 `removed` | teacher-allowlist(浏览器对学校有正当用途,管控比删除更实用) |
| 2 | F3 错误码命名 | `EDU_APP_NOT_APPROVED` |
| 3 | `eduNote` 长度上限 | 100 字(schema 不硬限,UI 截断) |
| 4 | teacher 与既有 officer 在「应用管理」上的边界 | 应用管理升 teacher 层,officer 保持日常管理类细粒度权限 |
| 5 | 品牌 logo 策略:沿用还是重画 | **沿用图形标记 + 换「中庭色」版本色板**(同形异色,VS Code Insiders 先例;层叠卡图形本身可读作中庭阶梯);`brand-assets.cjs` 渐变色参数化成色板表,Atrium 档草案 `#34C39B → #0E8F68`(青绿),定稿等 ios27 色板稳定后一并调 |
| 6 | 广播 priority 字段去留 | 让「紧急」语义独占大字广播通道;priority 要么接通(urgent 强制弹通知)要么删除 |
| 7 | 「大字广播」更名 | 候选「紧急插播」「课堂强提醒」;校园正式场景回避「大字报」语感 |

## 14. 关联工作线:信息发布三合一(已定方向,未实施)

2026-11-21 用户认可收敛方向。调研结论:三功能接收端语义不重复——公告待办式 / 广播播报式 / 大字广播强插屏,重复感全部来自发送端 UX(两个同形态 tab,分界只在接收端可见)。

- **后端三链路保留**:公告(拉取+本地已读)、广播(relay 跨班中继互通)、大字广播(设备指令信箱必达+撤回,与封禁共用通道),基建各有不可替代性。
- **发送侧收敛为单入口**:强度选择器(常规=公告 / 播报=广播 / 强插屏=大字广播),选强插屏自动进二次确认。
- **实施时机**:主仓库 UI 视觉升级(iPadOS 27 线)完成后,搭发送界面重设计的车。
- **Atrium 影响**:老师端「信息发布」单入口直接衔接 §6.3 老师权限清单——一个入口覆盖全部通知场景,贴合老师心智。
- 文档已同步:`docs/systems/管理系统.md` 新增「4. 信息发布系统」三通道定位表,`超能岛系统.md` 补边界说明。
