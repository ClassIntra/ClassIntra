<p align="center">
  <img src="https://img.shields.io/badge/deploy-Windows%20%7C%20Linux-blue" alt="Deploy: Windows/Linux">
  <img src="https://img.shields.io/badge/node-18%2B-brightgreen?logo=nodedotjs" alt="Node 18+">
  <img src="https://img.shields.io/badge/database-SQLite-003b57?logo=sqlite" alt="SQLite">
  <img src="https://img.shields.io/badge/Vibe_Coding-AI_%2B_%E4%BA%BA%E5%B7%A5-ff6b6b" alt="Vibe Coding">
</p>

# 📡 ClassIntra 部署文档

> 从零搭建到多机中继的完整指南

## 1. 系统要求

### 硬件要求

- CPU: 2核心及以上
- 内存: 2GB 及以上
- 硬盘: 1GB 可用空间
- 网络: 局域网环境，支持 TCP 9001/10001/10011/9443 端口

### 软件要求

| 组件 | 最低版本 | 推荐版本 |
|------|---------|---------|
| Node.js | 18.0+ | 20.x LTS |
| pnpm | 8.0+ | 10.x |
| 操作系统 | Windows 10 / Linux | Windows 11 / Ubuntu 22.04 |

***

## 2. 安装步骤

### 2.1 获取项目

```bash
git clone <repository-url> ClassIntra
cd ClassIntra
```

项目目录结构：

```
ClassIntra/
├── apps/                 # 应用（前端页面 + 可选后端 + 小组件）
│   ├── <app-name>/
│   │   ├── frontend/     # 前端页面（.vue）
│   │   ├── backend/      # 可选后端路由（routes.js）
│   │   ├── widgets/      # 可选桌面小组件
│   │   └── manifest.json # 应用清单（type/name/icon）
│   └── package.json      # 应用后端依赖
├── plugins/              # 插件（独立后端扩展，无前端页面）
│   ├── <plugin-name>/
│   │   ├── backend/      # 后端路由
│   │   ├── shared/       # 前后端共享契约
│   │   └── manifest.json # 插件清单
│   └── package.json      # 插件后端依赖
├── server/                # 后端服务（Express + SQLite + WebSocket）
│   ├── src/
│   │   ├── app.js         # Express 入口
│   │   ├── ws/            # WebSocket 服务
│   │   ├── routes/        # REST API 路由
│   │   ├── core/          # 核心（manifest-loader, route-aggregator）
│   │   ├── utils/         # 工具函数（数据库初始化、经验系统等）
│   │   ├── services/      # 业务服务（天气、中继总线等）
│   │   ├── config/        # 配置模块
│   │   └── middleware/    # 中间件（认证、限流）
│   ├── config/
│   │   └── pre-records.example.json  # 预注册名单模板
│   ├── public/            # 静态资源（setup.html + icons/，不存放前端产物）
│   ├── database/          # SQLite 数据库（自动创建，已 gitignore）
│   └── .env.example       # 环境变量模板
├── client/                # 前端项目（Vue 2 + Vite）
│   ├── src/
│   │   ├── views/         # 核心页面（Desktop, Login, Register...）
│   │   ├── components/    # 通用组件（ios/, island/, ...）
│   │   ├── core/          # 核心模块（manifest-loader, theme-engine...）
│   │   ├── store/         # Vuex 状态管理
│   │   ├── router/        # 路由配置
│   │   ├── utils/         # 工具函数
│   │   └── styles/        # 全局样式
│   ├── dist/              # 构建产物（pnpm build 生成，app.js 直接读取）
│   └── vite.config.mjs
├── themes/               # 内置主题（light/dark）
├── theme-extensions/     # 可选扩展主题（如 material-you）
├── shared/               # 前后端共享层（manifest-schema, theme-tokens...）
├── Resources/             # 资源文件（已 gitignore，需自行准备）
│   └── public/
│       ├── level/         # 等级图标
│       ├── wallpaper/     # 壁纸
│       ├── weather-icons/ # 天气图标
│       ├── pdfjs/         # PDF 预览
│       └── music/         # 音乐文件
├── ecosystem.config.js   # PM2 进程配置
├── start.bat             # Windows 启动脚本
├── start.sh              # Linux 启动脚本
├── build.bat             # 生产构建脚本
├── pnpm-workspace.yaml   # pnpm monorepo 配置
└── package.json          # monorepo 根配置
```

### 2.2 安装依赖

```bash
# 安装 pnpm（如未安装）
npm install -g pnpm

# 安装所有依赖（monorepo）
cd ClassIntra
pnpm install
```

### 2.3 配置环境变量

复制 `server/.env.example` 为 `server/.env` 并修改：

```env
PORT=9001
WS_PORT=10001
HTTPS_PORT=9443
# JWT 默认 RS256：私钥首次启动自动生成到 server/keys/，无需手动配置
# 需要指定自己的私钥时设 JWT_PRIVATE_KEY（PEM 文本或文件路径）
JWT_EXPIRES_IN=7d
ADMIN_USER_IDS=250100,250800
# 班管不预创建账号 — 学生用预注册名单中的真实姓名注册后自动获得管理员权限
# DEV_PASSWORD 用于创建开发测试账号 (ID: 999999)，可选
# DEV_PASSWORD=dev123456
QWEATHER_KEY=<和风天气API密钥>
QWEATHER_LOCATION=<经度,纬度，如 116.41,39.92>
```

> 完整环境变量说明见下方 [3.1 环境变量详解](#31-环境变量详解)

### 2.4 配置预注册名单（可选）

如需限制注册用户，创建 `server/config/pre-records.json`：

```bash
cp server/config/pre-records.example.json server/config/pre-records.json
```

编辑 `pre-records.json`，填入允许注册的用户信息：

```json
{
  "class08": [
    { "real_name": "张三", "user_id": "0801", "gender": "男" }
  ],
  "class18": [
    { "real_name": "李四", "user_id": "1801", "gender": "女" }
  ]
}
```

> 此文件包含个人信息，已被 `.gitignore` 排除，不会提交到仓库。

### 2.5 初始化数据库

```bash
cd server
node src/utils/init-db.js
```

数据库将自动创建 `database/classintra.db`，包含：

- 数据表结构
- 预注册记录（如已配置 pre-records.json）
- 班管权限（用户注册后，若其 ID 匹配 `ADMIN_USER_IDS`，自动获得管理员权限）
- 默认广播消息

### 2.6 开发模式启动

```bash
# 方式一：使用根目录脚本（同时启动前后端）
pnpm dev

# 方式二：分别启动
pnpm dev:server   # 后端 :9001
pnpm dev:client   # 前端 :20001（Vite 开发服务器，自动代理 API）

# 方式三：使用启动脚本
# Windows
start.bat
# Linux/Mac
chmod +x start.sh && ./start.sh
```

### 2.7 生产构建与部署

```bash
# 方式一：使用构建脚本（Windows）
build.bat

# 方式二：手动构建
pnpm build                    # 构建前端（产物输出到 client/dist/）

# 启动生产服务
cd server
NODE_ENV=production node src/app.js
```

生产环境下，Express 同时提供 API 和前端静态文件，只需暴露一个端口。
app.js 直接从 `client/dist/` 提供前端产物（无需拷贝到 `server/public/`），
`server/public/` 仅保留 `setup.html`（初始化向导页）与静态图标资源。

***

## 3. 配置说明

### 3.1 环境变量详解

| 变量 | 说明 | 默认值 | 必填 |
|------|------|--------|------|
| PORT | HTTP 服务端口 | 9001 | 否 |
| WS_PORT | WebSocket 端口 | 10001 | 否 |
| HTTPS_PORT | HTTPS 服务端口 | 9443 | 否 |
| JWT_PRIVATE_KEY | JWT 签名私钥（PEM 文本或路径） | 空（缺省时首次启动自动生成密钥对到 server/keys/） | 否 |
| JWT_SECRET | JWT 过渡验签密钥（兼容旧版 HS256 token） | 空（私钥不可用且为空时拒绝签发） | 否 |
| JWT_EXPIRES_IN | Token 有效期 | 7d | 否 |
| ADMIN_USER_IDS | 班管ID（逗号分隔，格式YYCC00） | 无 | 否 |
| DEV_PASSWORD | 开发者账号密码（ID: 999999） | 空 | 否 |
| COHORT | 届数（毕业年份后两位） | 自动推断 | 否 |
| RELAY_PORT | 中继服务端口 | 10011 | 否 |
| HTTPS | 启用 secure cookie（生产环境建议 true） | false | 否 |
| VERBOSE_LOG | 详细活动日志（1=启用） | 0 | 否 |
| TAILSCALE_STATUS_CMD | Tailscale 状态命令路径 | tailscale status --json | 否 |
| QWEATHER_KEY | 和风天气 API Key | 空 | 否* |
| QWEATHER_LOCATION | 天气位置（经度,纬度） | 空 | 否* |
| QWEATHER_API_HOST | 和风天气 API 地址 | devapi.qweather.com | 否 |
| QWEATHER_KID | 和风天气 JWT KID | 空 | 否 |
| QWEATHER_SUB | 和风天气 JWT SUB | 空 | 否 |
| QWEATHER_PRIVATE_KEY | 和风天气 JWT 私钥 | 空 | 否 |
| RESOURCES_DIR | 资源目录路径 | ../Resources | 否 |
| DB_PATH | 数据库文件路径 | ./database/classintra.db | 否 |
| RELAY_SERVERS | 中继服务器地址（逗号分隔） | 空 | 否 |
| RELAY_SECRET | 中继认证密钥 | 空 | 否 |
| RELAY_SERVER_ID | 本服务器标识 | 空 | 否 |
| CORS_ORIGINS | CORS 允许的源 | 空 | 否 |
| SYNCTHING_HOST | Syncthing 主机 | localhost | 否 |
| SYNCTHING_PORT | Syncthing 端口 | 8384 | 否 |
| SYNCTHING_API_KEY | Syncthing API Key | 空 | 否 |
| TAILSCALE_ENABLED | 是否启用 Tailscale | false | 否 |
| TAILSCALE_RELAY_IP | Tailscale 中继 IP | 空 | 否 |

\*天气功能需要配置对应API Key才能使用

HTTPS 服务由 PM2 进程 `classintra-https` 提供，默认监听 **9443**（不再占用 443，避免与机器上其他服务冲突；确需 443 时在 `.env` 显式设置 `HTTPS_PORT=443`）。证书配置详见 [docs/HTTPS-配置说明.md](docs/HTTPS-配置说明.md)。

### 3.2 管理员与班干配置

**班管（班级管理员）**：通过 `ADMIN_USER_IDS` 配置（逗号分隔），ID 格式为 YYCC00（如 250100）。
班管拥有班级全部管理权限，包括：用户管理、广播管理、班干设置、系统设置等。

**班干（班级干部）**：由班管在"系统管理"面板中从注册用户中指定，可分配具体权限（如管理用户、管理广播等），并设置头衔（如"班长""学习委员"）。班干的权限由班管灵活配置。

班管账号**不预创建**：学生通过预注册名单中的真实姓名注册后，若其 user_id 匹配 `ADMIN_USER_IDS`，自动获得 `is_admin=1` 管理员权限。因此配置流程为：先在 `.env` 中设置 `ADMIN_USER_IDS`，再在 `/setup` 向导中导入名单并勾选对应学生为班管（ID 末两位为 00）。

***

## 4. 数据库说明

### 4.1 数据表结构

| 表名 | 说明 | 关键字段 |
|------|------|---------|
| users | 注册用户 | user_id, net_name, real_name, is_admin |
| pre_records | 预注册名单 | real_name, user_id, gender |
| broadcasts | 系统广播 | content, priority |
| chat_messages | 公共聊天消息 | room_id, sender_id, content |
| private_messages | 私信 | sender_id, receiver_id, content |
| groups | 群组 | id, name, creator_id, is_class_group |
| group_messages | 群消息 | group_id, sender_id, content |
| conversations | AI对话 | user_id, title, messages_json |
| user_settings | 用户设置 | user_id, theme, wallpaper |
| admin_logs | 管理日志 | admin_id, action, target |
| user_experience | 用户经验 | user_id, level, exp, login_streak |
| community_posts | 社区帖子 | author_id, title, content |
| community_comments | 社区评论 | post_id, author_id, content |
| user_kv_store | 用户键值存储 | user_id, key, value |
| weather_alert_settings | 天气预警设置 | schedule_time, enabled |

### 4.2 数据库备份

::: danger WAL 模式下不能直接 cp
本库启用了 `journal_mode=WAL`（`server/src/utils/db.js`），直接复制 `.db` 会漏掉尚未 checkpoint 到主文件的提交，得到**不一致快照**。必须用 SQLite 的 `VACUUM INTO` 或 Online Backup API 生成原子一致副本。
:::

```bash
# 一致快照：VACUUM INTO 会连同 WAL 中的提交一起写入目标文件
mkdir -p backup
node -e "const D=require('better-sqlite3');const db=new D('server/database/classintra.db',{readonly:true});const dst='backup/classintra_'+new Date().toISOString().slice(0,10)+'.db';db.exec('VACUUM INTO \''+dst+'\'');db.close()"

# 同时备份配置与密钥（不含在 .db 里），权限设为仅管理员可读
cp server/.env server/keys backup/ 2>/dev/null || true
```

恢复前必须**停掉所有 PM2 进程**，替换 `classintra.db` 并删除同目录残留的 `classintra.db-wal` / `classintra.db-shm`，再启动服务由 SQLite 重建。完整步骤见 [运维手册](./docs/ops.md)。

***

## 5. 测试验证

### 5.1 服务启动验证

```bash
# 检查后端服务
curl http://localhost:9001/api/assets/wallpapers

# 检查前端页面
curl http://localhost:9001
```

### 5.2 功能验证清单

- [ ] 用户注册：使用预注册名单中的姓名注册
- [ ] 用户登录：使用姓名/学号/网名登录
- [ ] 聊天系统：公共聊天室、群聊、私聊
- [ ] 天气系统：查看天气信息（需配置API Key）
- [ ] AI聊天：发起对话（需配置API Key）
- [ ] 社区系统：发帖、评论、点赞
- [ ] 资源仓库：浏览文件、搜索、预览、下载
- [ ] 音乐播放：播放音乐、歌词显示
- [ ] 笔记系统：创建和管理笔记
- [ ] 设置页面：修改主题、壁纸、个人信息
- [ ] 管理后台：用户管理、广播管理（仅管理员）

### 5.3 管理员验证

1. 使用预注册名单中的真实姓名注册（ID 匹配 `ADMIN_USER_IDS` 即自动获得管理员权限）
2. 登录后访问 `/admin` 路径
3. 验证用户管理、广播管理功能

### 5.4 模块化验证（插件独立 / 无模块可用）

ClassIntra 采用「核心 + 模块」分层：apps/（应用）、plugins/（插件）、
market-apps/（市场应用）都是可选模块，删除后核心仍须可构建、可启动、核心功能可用。

```bash
pnpm verify:modules           # 全量：L1（无 plugins）+ L2（无业务应用/插件）
pnpm verify:modules:plugins   # 仅 L1
pnpm verify:modules:apps      # 仅 L2
```

自测在系统临时目录建快照（junction/零删除，不触碰生产目录与运行进程），
对快照执行前端构建 + 隔离端口冷启动 + 核心端点冒烟。详见
`docs/modular-architecture.md` 与 `scripts/modularity-verify.js`。

***

## 6. 故障排除

### 6.1 常见问题

**Q: JWT_SECRET 是否必须设置？**
A: 2.0.0 起 JWT 一律 RS256 签发：首次启动自动生成 RSA-2048 密钥对到 `server/keys/`，
`JWT_SECRET` **可以留空**（仅用于过渡期验旧 HS256 token）。若仍看到旧的
"FATAL: JWT_SECRET must be set" 报错，说明运行的是老版本代码，请重新拉取并重启。
生产建议在确认旧 token 全部过期后清空该值，关闭 HS256 过渡后门。

**Q: 启动报错 "Cannot find module 'better-sqlite3'"**
A: 运行 `pnpm install` 重新安装依赖。better-sqlite3 需要原生编译，确保已安装 Node.js 构建工具。

**Q: 前端页面空白**
A: 检查是否已执行 `pnpm build`，确认 `client/dist/index.html` 存在。app.js 直接从 `client/dist/` 提供前端产物。

**Q: WebSocket 连接失败**
A: 检查 `WS_PORT`（默认10001）是否被占用，确认防火墙允许该端口。

**Q: 天气功能不工作**
A: 需要在 `.env` 中配置 `QWEATHER_KEY`。

**Q: 登录后提示"登录已过期"**
A: 检查 `server/keys/` 下的 JWT 密钥文件是否丢失或被替换（密钥变了，旧 token 全部失效）。

**Q: 资源仓库无法加载文件**
A: 确认 `Resources` 目录存在且路径正确。默认路径为项目根目录下的 `Resources`。

### 6.2 端口冲突

```bash
# Windows 查看端口占用
netstat -ano | findstr :9001
netstat -ano | findstr :10001

# Linux 查看端口占用
lsof -i :9001
lsof -i :10001
```

***

## 7. 系统架构

```
浏览器 → :9001 (Express)
           ├── /api/*        → REST API
           ├── /resources/*  → 静态资源
           └── /*            → Vue SPA
         :10001 (WebSocket)
           ├── /ws           → 聊天实时通信（客户端）
           └── :10011 (Relay) → 服务器间中继（跨班级联动）
```

***

## 8. 跨班级聊天联动部署

### 8.1 功能说明

通过 WebSocket 中继（Relay）机制，可以让部署在不同网络的多个 ClassIntra 实例的公共聊天室消息实时同步。

### 8.2 中继环境变量

| 变量 | 说明 | 默认值 | 必填 |
|------|------|--------|------|
| RELAY_SERVERS | 对端服务器中继地址（逗号分隔） | 空 | 是* |
| RELAY_SECRET | 中继认证密钥（两台服务器必须相同） | 空 | 是* |
| RELAY_SERVER_ID | 本服务器标识（用于区分消息来源） | 空 | 否 |

\*仅需要跨班级联动时配置

### 8.3 同一局域网部署

**A 班服务器** (`server/.env`)：

```env
RELAY_SERVERS=ws://192.168.1.100:10011/relay
RELAY_SECRET=your-relay-secret-here
RELAY_SERVER_ID=class-a
```

**B 班服务器** (`server/.env`)：

```env
RELAY_SERVERS=ws://192.168.2.100:10011/relay
RELAY_SECRET=your-relay-secret-here
RELAY_SERVER_ID=class-b
```

> **注意**：`RELAY_SECRET` 在两台服务器上必须完全相同，否则认证会失败。

### 8.4 跨网络部署（推荐 Tailscale）

如果两个班级在不同网络，使用 **Tailscale** 创建虚拟组网：

1. 在两台服务器上安装 Tailscale：`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`
2. 获取 Tailscale IP：`tailscale ip -4`（类似 `100.64.0.1`）
3. 验证连通性：`ping <对端Tailscale IP>`
4. 配置中继：

**A 班服务器**：
```env
RELAY_SERVERS=ws://100.64.0.2:10011/relay
RELAY_SECRET=your-relay-secret-here
RELAY_SERVER_ID=class-a
```

**B 班服务器**：
```env
RELAY_SERVERS=ws://100.64.0.1:10011/relay
RELAY_SECRET=your-relay-secret-here
RELAY_SERVER_ID=class-b
```

5. 重启服务器，观察控制台输出 `[Relay] Authenticated with` 即表示成功

### 8.5 中继工作原理

```
A班服务器                          B班服务器
┌─────────────┐    WebSocket     ┌─────────────┐
│  Express     │    Relay连接     │  Express     │
│  WS :10001   │◄──────────────►│  WS :10001   │
│  SQLite DB   │  /relay 路径    │  SQLite DB   │
│  clients{}   │                  │  clients{}   │
└──────┬───────┘                  └──────┬───────┘
       │                                 │
  A班平板们                           B班平板们
  连接 /ws                            连接 /ws
```

### 8.6 跨班级功能支持

| 功能 | 跨班级支持 | 说明 |
|------|-----------|------|
| 公共聊天室消息 | 支持 | 实时同步 |
| 消息历史记录 | 支持 | 中继消息存入双方数据库 |
| 表情消息 | 支持 | 实时同步 |
| 私聊 | 不支持 | 暂不支持跨服务器私聊 |
| 群聊 | 不支持 | 暂不支持跨服务器群聊 |

---

## 9. 组网学元管理（xy-mesh，可选）

多个班级实例可以结成「学元组网」：指定一个**主班**，其班管在自家管控中心即可同时管理
各班的线下充值、充值撤回、退款、教师发放/扣减、提现审批与班级小铺（商品/订单）；
从班班管的学元管理随之隐藏并封锁，其余班级管理不受影响。学元账本始终留在各班本地，
不经中继同步；命令通道复用 `RELAY_SECRET` 做 HMAC 验签，配置在管理端可视化完成、
即时生效，无需改配置文件或重启。

完整步骤、行为变化、安全模型与故障排查见 **[docs/xy-mesh.md](docs/xy-mesh.md)**。
不配置时此功能完全不生效，单班部署无需任何改动。
