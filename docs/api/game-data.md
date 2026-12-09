# 游戏数据接口

工具箱的图鉴数据源，前缀 `/api/game`，只支持 `GET` 与 `OPTIONS`。数据经上游适配器实时读取并做服务端缓存，工坊不对外暴露上游地址。

## 通用

| 项   | 规则                                                                                        |
| ---- | ------------------------------------------------------------------------------------------- |
| 实体 | `character` / `weapon` / `echo` / `echo-set`；未知实体返回 `404`                             |
| 语言 | `?lang=zh` / `en` / `ja` / `ko`，缺省 `zh`；上游无该语言目录时回退中文                        |
| CORS | `Access-Control-Allow-Origin: *`，允许 `GET, OPTIONS`                                        |
| 版本 | 响应里的 `version` 取上游 manifest 的 `ww.latest`                                            |
| 缓存 | 列表 / 详情 / 版本 `public, s-maxage=600, stale-while-revalidate=86400`；图片映射 `s-maxage=86400` |
| 错误 | `{ "error": "…" }`，`Cache-Control: no-store`；`400` 参数错、`404` 实体不存在、`502` 上游不可用 |

## 列表

```
GET /api/game/list/character?lang=zh
```

```json
{
  "entity": "character",
  "lang": "zh",
  "version": "4.0.0+2",
  "items": [{ "name": "散华", "star": 4, "element": "冷凝", "weaponType": "迅刀" }]
}
```

| 实体        | `items[]` 字段                        |
| ----------- | ------------------------------------- |
| `character` | `name` `star` `element` `weaponType`  |
| `weapon`    | `name` `star` `weaponType`            |
| `echo`      | `name` `sets` `cost`                  |
| `echo-set`  | `name` `pieces`                       |

## 详情

```
GET /api/game/info/character/%E6%95%A3%E5%8D%8E?lang=zh
```

`name` 用 `encodeURIComponent`。

| 字段                 | 说明                                                                       |
| -------------------- | -------------------------------------------------------------------------- |
| `entity` / `name` / `lang` | 请求回显                                                             |
| `version`            | 数据版本                                                                   |
| `source`             | `upstream` 上游实时计算；`workshop` 数据库覆盖行                             |
| `info`               | 完整实体对象（角色 / 武器 / 声骸 / 套装），类型见 `src/lib/upstream/types.ts` |
| `icon`               | 实体图标；找不到为空串                                                     |
| `portrait`           | 角色立绘；非角色或找不到为空串                                             |
| `recommendedWeapons` | 仅角色返回                                                                 |

| 情况                               | 行为                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------ |
| 有覆盖行                           | `source: "workshop"`，`info` 整份取行内对象，不做字段合并                  |
| 无覆盖行                           | `source: "upstream"`，实时计算默认 info                                   |
| 覆盖行存在但上游已无该实体         | 仍返回 `200`，`icon` 与 `version` 留空                                     |
| 覆盖表未建 / 数据库不可用           | 回退上游默认 info，返回 `source: "upstream"`，不报 5xx                     |
| 上游不可用且无覆盖行                | `502`                                                                    |

角色 `info.skills[].damageTypes` 与 `values` 逐行对齐；声骸取 `info.skill.damageTypes`。

## 批量图片

```
GET /api/game/batch-images
GET /api/game/batch-images?entity=character
```

不带 `entity` 返回全部映射；带 `entity` 时 `images` 只含该键。允许的键：`character` / `weapon` / `echo` / `echo-set` / `tags` / `character-portrait`，其它值返回 `400`。

```json
{
  "version": "4.0.0+2",
  "images": {
    "character": { "散华": "https://…webp" },
    "tags": { "SP_RoleLabelI8": "https://…webp" },
    "character-portrait": { "散华": "https://…webp" }
  }
}
```

## 版本

```
GET /api/game/version/available
GET /api/game/version/avaliable
```

`avaliable` 是拼写别名，响应与 `available` 一致：

```json
{ "latest": "4.0.0+2", "available": ["3.8", "4.0.0", "4.0.0+2"] }
```

工具箱用 `latest` 记录数据版本，`available` 供诊断。
