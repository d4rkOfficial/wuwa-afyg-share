<div align="center">

<img src="public/favicon.svg" alt="椰果工坊" width="110" />

<h1>椰果工坊</h1>

<p><i>《鸣潮》排轴拉表工程的分享平台与共享数据中心</i></p>

<p>
<img src="https://img.shields.io/badge/Next.js%2016-000000?logo=nextdotjs&logoColor=white" alt="Next.js" />
<img src="https://img.shields.io/badge/React%2019-61DAFB?logo=react&logoColor=black" alt="React" />
<img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
<img src="https://img.shields.io/badge/TailwindCSS-06B6D4?logo=tailwindcss&logoColor=white" alt="TailwindCSS" />
<img src="https://img.shields.io/badge/Supabase-3FCF8E?logo=supabase&logoColor=white" alt="Supabase" />
<img src="https://img.shields.io/badge/Cloudflare%20Workers-F38020?logo=cloudflare&logoColor=white" alt="Cloudflare Workers" />
<img src="https://img.shields.io/badge/OpenNext-111111" alt="OpenNext" />
<a href="https://wuwa-afyg-share.200503.xyz"><img src="https://img.shields.io/badge/%E5%9C%A8%E7%BA%BF%E8%AE%BF%E9%97%AE-200503.xyz-4c6ef5" alt="在线访问" /></a>
</p>

</div>

---

玩家把 [椰果工具箱](https://github.com/d4rkOfficial/wuwa-afyg-tool) 导出的工程 JSON 上传到工坊，得到一条带有效期的分享链接；其他玩家浏览、克隆这些排轴拉表工程，并一键导入自己的工具箱。

工坊同时托管 **Buff 集** 与 **标准词条集** 两套共享数据，供工具箱整份同步，让全站的 Buff 库与声骸词条保持一致。

### 访问

[主站](https://wuwa-afyg-share.200503.xyz) | [启动器下载页](https://wuwa-afyg-share.200503.xyz/launcher)

### 生态

[椰果工具箱](https://github.com/d4rkOfficial/wuwa-afyg-tool) | [工具箱启动器](https://github.com/d4rkOfficial/coconut-app) | [插件开发 SDK](https://github.com/d4rkOfficial/coconut-app-plugin-sdk)

## 功能

### 工程分享

| 能力         | 内容                                                                                    |
| ------------ | --------------------------------------------------------------------------------------- |
| **工程广场** | 按最新、最热排序，搜索覆盖标题、简介、作者、标签与角色；失效工程不展示                  |
| **分享码**   | 每个工程一个短链，可设到期日或永久；非匿名工程到期后宽限一周                            |
| **分享直链** | 选工具箱实例（主站、副站、本地、自定义），生成 `#import_project=<下载直链>`，打开即导入 |
| **详情预览** | 配队、武器、套装、声骸元数据直接可读，未登录也能下载原始 JSON                           |
| **我的工程** | 搜索、改简介与标签（≤8）、改期、换码、换源、保护、删除                                  |
| **工程管理** | 管理员在 `/admin/projects` 搜索、改标题、作者、到期时间，保护、删除与按用户清空工程     |
| **工程保护** | 作者或管理员保护后豁免过期清理与删除，需先解除保护                                      |

### 共享数据

| 能力           | 内容                                                                                                       |
| -------------- | ---------------------------------------------------------------------------------------------------------- |
| **Buff 集**    | 角色、武器、声骸、套装的固定增益；公开页按「类型 → 实体」浏览，编辑页内含弹窗 IDE 与 AI 协作               |
| **标准词条集** | 特殊角色的整份声骸方案：5 个部位的主词条 + 副主词条 + 共 14 条副词条，数值由工坊归一化到满级上限与合法档位 |
| **实体信息**   | 角色、武器、声骸、套装的图鉴资料；展示页可查看上游默认或工坊覆盖结果，登录后从展示页进入编辑          |
| **快照**       | 根 + 版本链：根存全量、版本存差异，可对比、恢复到任意版本、合并到根                                        |
| **SQL 导出**   | 全量 SQL 公开下载，优先导出最新快照状态                                                                    |
| **恢复默认**   | 三个编辑页管理员可整体还原；确认弹窗列出全部变化（Buff 条目与分组、词条字段差异、图鉴字段差异）             |

### 站点

| 能力          | 内容                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| **登录**      | GitHub、邮箱魔法链接；浏览与克隆免登录，上传与「我的工程」需登录                              |
| **编辑锁**    | 三个数据域各一把全局锁（Buff 集、标准词条集、实体数据），可再锁单个条目；读不到锁表按锁定处理 |
| **管理员**    | 按用户名授权；权限链：仅授出者可撤销自己的授权，撤销时连坐收回                                |
| **公告**      | 管理员在首页顶栏发布公告                                                                      |
| **AI 控制台** | 站内 agent：可查数据与工程，写操作逐条人工审批（带 diff），会话存在浏览器                     |

### 启动器下载页

首页刊头按钮 → `/launcher` 落地页：特性、Windows、macOS、Linux 下载卡片、三步上手说明，以及插件 SDK 的 `git clone` 指引。安装包全部指向 [coconut-app Releases](https://github.com/d4rkOfficial/coconut-app/releases/latest)，由 coconut-app 的 GitHub Actions 构建并发布，本站只做引导。

| 发布资产                                                      | 平台        |
| ------------------------------------------------------------- | ----------- |
| `coconut-app-windows-x64.exe`、`coconut-app-windows-x64.msi`  | Windows x64 |
| `coconut-app-macos-aarch64.dmg`、`coconut-app-macos-x64.dmg`  | macOS       |
| `coconut-app-linux-x64.deb`、`coconut-app-linux-x64.AppImage` | Linux x64   |

## 与工具箱联动

| 方向         | 做法                                                                            |
| ------------ | ------------------------------------------------------------------------------- |
| 上传工程     | 工具箱「导出」工程 JSON → 工坊「上传工程」，或从工具箱 iframe 内直接选取工程    |
| 克隆工程     | 工坊下载工程 JSON → 工具箱「导入项目」；或用分享直链自动导入                    |
| 同步 Buff 集 | 工具箱「Buff 集 → 从工坊同步」拉取 `GET /api/buff-sets`                         |
| 同步词条集   | 工具箱「词条方案 → 工坊同步」拉取 `GET /api/substat-sets`（首次进入时合并询问） |

两边使用完全一致的工程文件格式，无需改造工具箱本体。

## 文档

| 分类     | 文档                                               | 内容                                                               |
| -------- | -------------------------------------------------- | ------------------------------------------------------------------ |
| **总览** | [docs/api.md](docs/api.md)                         | 接口分类、通用约定、端点总览、接入工具箱的最小集                   |
| **接口** | [docs/api/projects.md](docs/api/projects.md)       | 列出工程、下载工程、匿名上传                                       |
| **接口** | [docs/api/shared-data.md](docs/api/shared-data.md) | Buff 集（含条件判据）、标准词条集、SQL 导出                        |
| **接口** | [docs/api/game-data.md](docs/api/game-data.md)     | 图鉴列表、详情、批量图片、版本                                     |
| **接口** | [docs/api/site.md](docs/api/site.md)               | 角色属性速查、AI 流式代理、下载入口                                |
| **桥接** | [docs/toolbox-bridge.md](docs/toolbox-bridge.md)   | iframe 上传工程的 `postMessage` 协议                               |
| **部署** | [docs/deployment.md](docs/deployment.md)           | Cloudflare Workers 部署、Supabase 初始化、环境变量、编辑锁、免费档 |

## 接口

| 分类         | 接口                                                                                                                                       | 说明                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| **工程**     | `GET /api/public/projects`<br>`GET /share/{code}/download`<br>`POST /api/public/projects`                                                  | 前两个是最小集，自建工坊实现即可接入工具箱；上传为匿名，有效期 10 分钟 |
| **共享数据** | `GET /api/buff-sets`<br>`GET /api/substat-sets`<br>`GET /api/buff-sets/export`                                                             | 前两个是扩展集，工具箱启动时同步；SQL 导出为全量快照                   |
| **游戏数据** | `GET /api/game/list/{entity}`<br>`GET /api/game/info/{entity}/{name}`<br>`GET /api/game/batch-images`<br>`GET /api/game/version/available` | 工具箱的图鉴数据源，实体数据一律中文（不支持 `?lang=`）                |
| **站点服务** | `GET /api/char-elements`<br>`POST /api/ai/stream`                                                                                          | 角色属性速查、AI 流式代理                                              |
| **桥接**     | `coconut:*`（`postMessage`）                                                                                                               | 工坊 iframe 内从工具箱直接取工程                                       |

## 技术栈

| 层   | 技术                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------ |
| 框架 | [Next.js](https://nextjs.org) 16（App Router，React 19）                                               |
| 样式 | [TailwindCSS](https://tailwindcss.com) v4                                                              |
| 后端 | [Supabase](https://supabase.com)（Postgres + Auth + RLS）                                              |
| 部署 | [Cloudflare Workers](https://workers.cloudflare.com)（[OpenNext](https://opennext.js.org/cloudflare)） |

## 部署

提交 `master` 后由 Cloudflare Workers Builds 自动构建部署。本地命令、环境变量与数据库初始化见 [docs/deployment.md](docs/deployment.md)。

## 声明

本项目与 [椰果工具箱](https://github.com/d4rkOfficial/wuwa-afyg-tool) 同源协作，许可与原作者补充声明见工具箱仓库的 [LICENSE](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/main/LICENSE)。
