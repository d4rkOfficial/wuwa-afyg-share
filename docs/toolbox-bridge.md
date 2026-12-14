# 工具箱桥接

工坊上传页在工具箱的 `<iframe title="椰果工坊">` 里打开时，可以直接取工具箱里的工程，不必先导出文件。这条通道走 `postMessage`，与 HTTP 接口无关。

## 消息

| 方向          | `type`                     | 载荷                                                    |
| ------------- | -------------------------- | ------------------------------------------------------- |
| 工坊 → 工具箱 | `coconut:hello`            | 无                                                      |
| 工坊 → 工具箱 | `coconut:request-projects` | 无                                                      |
| 工坊 → 工具箱 | `coconut:request-project`  | `id`                                                    |
| 工具箱 → 工坊 | `coconut:toolbox`          | 无                                                      |
| 工具箱 → 工坊 | `coconut:projects`         | `projects[]`：`id`、`name`、`createdAt`、`team`         |
| 工具箱 → 工坊 | `coconut:project`          | `id` 加 `payload{ name, fileText }`；失败时只带 `error` |

## 规则

| 项           | 规则                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| 工坊侧实现   | [`src/lib/toolbox-bridge.ts`](../src/lib/toolbox-bridge.ts)；只处理 `window.parent` 的消息，不在 iframe 里时不发 `hello`、不显示入口 |
| 工具箱侧实现 | 只应答本弹窗 iframe 的 `contentWindow`，应答的 `targetOrigin` 取请求的 `event.origin`                                                |
| 超时         | 工坊发出请求后 5 秒无应答，按「父窗口不是工具箱」处理                                                                                |
| 工程范围     | 工具箱只列未归档工程                                                                                                                 |
| 文件格式     | `fileText` 与「工具箱 → 导出工程」一致：`{ version, exportedAt, project }`                                                           |
| 解析         | 取到的文本交给上传页同一个解析器，与拖拽文件走同一条路径                                                                             |
| 协议文档     | 工具箱侧见 [docs/workshop-frame.md](https://github.com/d4rkOfficial/wuwa-afyg-tool/blob/main/docs/workshop-frame.md)                 |
