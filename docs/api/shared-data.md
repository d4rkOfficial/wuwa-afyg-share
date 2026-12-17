# 共享数据接口

Buff 集与标准词条集是工具箱强制对接的两份共享数据，工具箱不提供本地编辑入口；Buff 集另有全量 SQL 导出。

## Buff 集

```
GET /api/buff-sets?entity_type=character&entity_name=散华&q=攻击
```

| 参数          | 必填 | 说明                                            |
| ------------- | ---- | ----------------------------------------------- |
| `entity_type` | 否   | `character`、`weapon`、`echo`、`1set` 至 `5set`；`echo-set` 或 `set` 表示全部套装类型 |
| `entity_name` | 否   | 实体名精确匹配                                  |
| `q`           | 否   | 模糊搜索实体名或 Buff 名                        |

响应：

```json
{
  "buffSets": [
    {
      "id": "uuid",
      "entity_type": "character",
      "entity_name": "散华",
      "buff_name": "锁 同奏\\1阶",
      "scope": "self",
      "exclusive": false,
      "condition": {
        "chains": [{ "charIdx": 0, "min": 3 }],
        "refinements": [{ "charIdx": 0, "min": 2 }],
        "rules": [
          { "kind": "damageNameRegex", "pattern": "共鸣解放|处决" },
          {
            "kind": "zoneCompare",
            "charIdx": -1,
            "zone": "critRate",
            "op": "ge",
            "value": 60
          },
          { "kind": "enemyType", "type": "BOSS" }
        ]
      },
      "buff_set": [
        {
          "zoneId": "critRate",
          "value": 15,
          "condition": { "damageTypes": ["共鸣解放伤害"] }
        },
        {
          "zoneId": "extraRatio",
          "value": 0,
          "ref": { "targetZoneId": "totalAtk", "pct": 50, "refOwner": "active" }
        }
      ],
      "sort_order": 0
    }
  ],
  "folders": [
    {
      "id": "uuid",
      "entity_type": "character",
      "entity_name": "散华",
      "name": "锁 同奏",
      "sort_order": 0
    }
  ],
  "total": 1
}
```

| 约定        | 规则                                                                                |
| ----------- | ----------------------------------------------------------------------------------- |
| 排序        | 按 `entity_type`、`entity_name`、`sort_order` 升序                                  |
| `buff_name` | 全名 `文件夹A\短名`；短名与文件夹名允许 `/`，禁止 `\`                               |
| `folders`   | 只返回响应中已出现实体的文件夹，负责空文件夹与排序；成员归属由 `buff_name` 前缀决定 |
| `buff_set`  | 乘区数值数组；带 `ref` 的条目 `value` 填 `0`，数值由转模算出                        |
| `exclusive` | 互斥标记；`effect_only` 作用域默认互斥，工具箱在 Buff 列表上标注「互斥」            |
| 工具箱用法  | 启动时请求本接口，成功即整体替换本地缓存，失败沿用上次缓存                          |

无筛选条件的全量请求返回 `ETag` 与 `Cache-Control`；带 `If-None-Match` 且版本未变时返回 `304`。服务端按 `shared_data_revision` 比对数据版本，版本未变时复用边缘缓存，不重新读取整表。

### 条件判据

`scope` 取值：

| 值            | 含义     |
| ------------- | -------- |
| `self`        | 自己     |
| `self_except` | 自己除外 |
| `team`        | 对全队   |
| `effect_only` | 效应专属 |

实例级 `condition`：

| 字段                      | 规则                                 |
| ------------------------- | ------------------------------------ |
| `chains`                  | 共鸣链硬性门槛，`charIdx` 指定角色位 |
| `refinements`             | 武器精炼硬性门槛，可与 `chains` 并存 |
| `rules`                   | 规则列表，之间全部 AND               |
| `elements`、`damageTypes` | 兼容读取的元素与伤害类型过滤         |

`condition.rules[].kind`：

| kind              | 判据                                                                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chain`           | 共鸣链                                                                                                                                                                      |
| `refinement`      | 武器精炼阶                                                                                                                                                                  |
| `damageNameRegex` | 伤害名正则包含匹配                                                                                                                                                          |
| `zoneCompare`     | 面板数值比较。`charIdx` 取 `0`（本角色）、`-1`（出伤者）；`zone` 取 `atk` `hp` `def` `recharge` `offTuneBuildupRate` `critRate` `critDmg`；`op` 取 `ge` `gt` `eq` `le` `lt` |
| `enemyType`       | 敌人类型，`BOSS`、`精英怪`、`小怪`                                                                                                                                          |

其余约束：

- 乘区级 `buff_set[].condition` 只允许 `elements`、`damageTypes`。
- `buff_set[].ref.refOwner`：`self`、`owner` 引用本角色面板（角色自身、装备者），`active` 引用出伤者面板。
- `buffActive`（依赖其它 Buff 生效）不入库：它引用工程内的 Buff id，Buff 集里没有该 id 空间。

## 标准词条集

```
GET /api/substat-sets?character_name=布兰特&q=布
```

| 参数             | 必填 | 说明           |
| ---------------- | ---- | -------------- |
| `character_name` | 否   | 角色名精确匹配 |
| `q`              | 否   | 角色名模糊搜索 |

响应：

```json
{
  "substatSets": [
    {
      "character_name": "布兰特",
      "plan": {
        "slots": [
          {
            "cost": 4,
            "mainStat": { "type": "暴击率", "value": 22, "unit": "%" },
            "secondMainStat": { "type": "攻击", "value": 150, "unit": "" },
            "substats": [
              { "type": "暴击率", "value": 8.1, "unit": "%" },
              { "type": "暴击伤害", "value": 16.2, "unit": "%" }
            ]
          }
        ]
      },
      "source": "workshop",
      "updated_at": "2026-01-01T00:00:00.000Z"
    }
  ],
  "total": 1
}
```

| 约定       | 规则                                                                                                                       |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| 槽位       | `slots` 恰好 5 项，顺序对应工具箱 5 个声骸槽位                                                                             |
| cost 组合  | 不限（不强制 43311）：每槽 `cost` ∈ `{1, 3, 4}`，5 槽合计 ≤ `12`                                                           |
| 副词条     | 每槽 1 至 5 条且同槽不重复，5 槽合计恰好 14 条                                                                             |
| 主词条     | 只认 `type`（须属于该 cost 的池子），数值一律取满级上限，单位固定 `%`                                                      |
| 副主词条   | 按 cost 推导：`4` → 攻击 150、`3` → 攻击 100、`1` → 生命 2280；请求里的取值被忽略                                          |
| 副词条数值 | 只认 `type`，数值吸附到最近的合法档位（档位表与工具箱 `SUBSTAT_TIERS` 一致）                                               |
| 白名单     | 副词条 13 项；主词条 12 项（6 种属性伤害加成 + 暴击率、暴击伤害、攻击%、生命%、防御%、共鸣效率），无「物理伤害加成」主词条 |
| `source`   | `workshop` 取自数据库；库里没有该角色时按上游角色 info 即时生成并返回 `generated`                                          |
| `note`     | 内部备注，不对外返回                                                                                                       |
| 工具箱用法 | 打开词条集或套用标准词条时按角色请求；标准方案只读，自定义方案在本地维护                                                   |

管理入口 `/edit/substat-sets`（管理员）：5 槽位编辑器，主词条数值与副主词条只读，副词条为档位下拉，支持 JSON 整体导入导出。

## SQL 导出

```
GET /api/buff-sets/export
```

返回 `application/sql` 附件 `buff-sets-YYYYMMDD.sql`，可在 PostgreSQL、Supabase 直接执行。

| 项     | 规则                                                              |
| ------ | ----------------------------------------------------------------- |
| 数据源 | 存在快照时按「根 + 版本链」重建到最新版本；没有快照时导出实时数据 |
| 鉴权   | 公开，无需登录                                                    |
| 503    | 未配置 Supabase                                                   |
