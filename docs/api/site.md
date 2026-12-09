# 站点服务接口

工坊自身业务的接口，工具箱不依赖。

## 角色属性速查

```
GET /api/char-elements
```

返回角色名 → 元素的速查表，取自上游角色数据，服务端缓存 6 小时。

```json
{ "version": "4.0.0+2", "elements": { "散华": "冷凝" } }
```

| 项     | 规则                                                                     |
| ------ | ------------------------------------------------------------------------ |
| 缓存   | 成功结果在服务端缓存 6 小时；并发请求共用同一个在途请求                    |
| 响应头 | `Cache-Control: no-store`                                                |
| 失败   | 上游不可用时返回 `502` 与 `{ "error": "…" }`，不回退任何写死的数据         |

站内页面用它给角色打元素角标；工具箱自行从图鉴列表推导元素，不调用本接口。

## AI 流式代理

```
POST /api/ai/stream
Content-Type: application/json

{
  "baseUrl": "https://api.example.com/v1",
  "apiKey": "用户自己的密钥",
  "body": { "model": "…", "messages": [], "stream": true }
}
```

代理把请求转发到 `{baseUrl}/chat/completions`，按 `text/event-stream` 原样透传上游 SSE。密钥只随请求转发，工坊不落库。

| 项     | 规则                                                                                        |
| ------ | ------------------------------------------------------------------------------------------- |
| 鉴权   | 需登录；未登录返回 `401`                                                                     |
| 地址   | 默认只放行公网 `https`；本地网关 `http://localhost:11434`、`http://localhost:8000` 在显式白名单内 |
| 拦截   | 内网、回环、元数据等地址在拦截名单内，`baseUrl` 不合法返回 `400`                             |
| 上游错误 | 上游非 2xx 时透传其状态码与响应体                                                          |
| 时长   | 单次请求上限 300 秒                                                                          |
| CORS   | 不开放跨域，仅站内页面调用                                                                   |

## 下载入口

| 路径            | 行为                                                          |
| --------------- | ------------------------------------------------------------- |
| `/download`     | `302` 到 coconut-app Release 的 Windows 便携版 exe             |
| `/download/msi` | `302` 到 coconut-app Release 的 Windows 安装包 msi             |

安装包由 [coconut-app](https://github.com/d4rkOfficial/coconut-app) 的 GitHub Actions 构建发布，工坊只做重定向；下载卡片见 `/launcher`。
