# 工坊 API

工坊对外的 HTTP 接口。多数接口公开只读，响应带 CORS 头，浏览器可直接跨域调用；需要登录的接口单独标注。项目介绍见 [README](../README.md)，部署与环境变量见 [deployment.md](deployment.md)。

## 分类

| 分类         | 文档                                     | 接口                                                        |
| ------------ | ---------------------------------------- | ----------------------------------------------------------- |
| **工程**     | [api/projects.md](api/projects.md)       | 列出工程、下载工程、匿名上传                                |
| **共享数据** | [api/shared-data.md](api/shared-data.md) | Buff 集、标准词条集、Buff 集 SQL 导出                       |
| **游戏数据** | [api/game-data.md](api/game-data.md)     | 图鉴列表 / 详情 / 批量图片 / 版本                            |
| **站点服务** | [api/site.md](api/site.md)               | 角色属性速查、AI 流式代理、下载入口                          |
| **桥接**     | [toolbox-bridge.md](toolbox-bridge.md)   | 工坊 iframe 内从工具箱上传工程的 `postMessage` 协议          |

## 接入工具箱

| 层级         | 接口                                                                                                    | 说明                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **最小集**   | `GET /api/public/projects`<br>`GET /share/{code}/download`                                              | 「工程广场 + 一键导入」只需这两个接口                                  |
| **扩展集**   | `GET /api/buff-sets`<br>`GET /api/substat-sets`                                                         | 工具箱启动时整体替换 Buff 集，按角色拉取标准词条；工具箱不本地编辑      |
| **游戏数据** | `GET /api/game/*`                                                                                       | 工具箱的图鉴数据源，固定指向默认工坊                                    |
| **可选**     | `POST /api/public/projects`<br>`GET /api/buff-sets/export`<br>`GET /api/char-elements`<br>`POST /api/ai/stream` | 工坊自身业务，工具箱不依赖                                              |

最小集的响应字段见 [api/projects.md](api/projects.md)，扩展集的条件模型见 [api/shared-data.md](api/shared-data.md)。

最小集是稳定契约：字段可追加，工具箱只依赖这两个接口完成广场与导入。

## 通用约定

| 项     | 规则                                                                                              |
| ------ | ------------------------------------------------------------------------------------------------- |
| CORS   | `Access-Control-Allow-Origin: *`；预检 `OPTIONS` 返回 `204`；`POST /api/ai/stream` 仅同源          |
| 错误   | `{ "error": "…" }`；`400` 参数错、`404` 不存在、`429` 限频、`502` 上游不可用、`503` 未配置 Supabase |
| 语言   | 图鉴列表与详情支持 `?lang=zh` / `en` / `ja` / `ko`，缺省 `zh`，上游无该语言时回退中文              |
| 缓存   | 图鉴列表 / 详情 / 版本 `s-maxage=600`，图片映射 `s-maxage=86400`；`/api/char-elements` 为 `no-store`，其余接口不设缓存头 |
| 限频   | 匿名上传按来源 IP `20` 次 / 分钟                                                                   |
| 数据源 | 图鉴数据经上游适配器读取，工坊不对外暴露上游地址                                                  |

## 端点总览

| 方法 | 路径                            | 用途              | 鉴权       | 文档                                     |
| ---- | ------------------------------- | ----------------- | ---------- | ---------------------------------------- |
| GET  | `/api/public/projects`          | 工程列表          | 无         | [projects](api/projects.md)              |
| POST | `/api/public/projects`          | 匿名上传工程      | 无（限频） | [projects](api/projects.md)              |
| GET  | `/share/{code}/download`        | 按分享码下载工程  | 无         | [projects](api/projects.md)              |
| GET  | `/api/buff-sets`                | Buff 集           | 无         | [shared-data](api/shared-data.md)        |
| GET  | `/api/substat-sets`             | 标准词条集        | 无         | [shared-data](api/shared-data.md)        |
| GET  | `/api/buff-sets/export`         | Buff 集全量 SQL   | 无         | [shared-data](api/shared-data.md)        |
| GET  | `/api/game/list/{entity}`       | 图鉴列表          | 无         | [game-data](api/game-data.md)            |
| GET  | `/api/game/info/{entity}/{name}`| 图鉴详情          | 无         | [game-data](api/game-data.md)            |
| GET  | `/api/game/batch-images`        | 图标与立绘映射    | 无         | [game-data](api/game-data.md)            |
| GET  | `/api/game/version/available`   | 游戏数据版本      | 无         | [game-data](api/game-data.md)            |
| GET  | `/api/char-elements`            | 角色 → 元素速查   | 无         | [site](api/site.md)                      |
| POST | `/api/ai/stream`                | AI 流式代理       | 登录用户   | [site](api/site.md)                      |

`/api/game/version/avaliable` 是拼写别名，响应与 `available` 一致。
