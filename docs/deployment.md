# 部署与运维

工坊的部署、数据库初始化与运维。项目介绍见 [README](../README.md)，接口见 [api.md](api.md)。

## 部署到 Cloudflare Workers

基于 `@opennextjs/cloudflare`，Next.js 16，Node runtime。提交 `master` 后由 Cloudflare **Workers Builds**（连接 GitHub）自动构建部署。

| 命令           | 用途                                 |
| -------------- | ------------------------------------ |
| `pnpm install` | 安装依赖                             |
| `pnpm preview` | 本地 wrangler 预览（workerd 运行时） |
| `pnpm deploy`  | 构建并直接部署                       |
| `pnpm upload`  | 构建并上传新版本                     |

| 配置                        | 内容                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `wrangler.jsonc`            | Worker `wuwa-afyg-share`；`nodejs_compat` + `global_fetch_strictly_public`；静态资源绑定 `ASSETS`；自引用服务 `WORKER_SELF_REFERENCE` |
| `open-next.config.ts`       | OpenNext 默认配置                                                                                                                     |
| `NEXT_PRIVATE_MINIMAL_MODE` | `wrangler.jsonc` 的 vars 置 `1`，规避 Next `getMiddlewareManifest()` 在 workerd 的动态 `require` 报错（OpenNext #1232）               |
| `public/_headers`           | `/_next/static` 长缓存一年，`/icons` 缓存一周                                                                                         |

登录保护与首次设用户名校验在 `/me`、`/upload` 页面的 server 组件里完成：OpenNext 不支持 Node middleware，而 Next 16 的 `proxy.ts`、`middleware.ts` 强制 Node runtime。Supabase session 过期后需重新登录。

环境变量在 Cloudflare Dashboard → Worker → Settings → Variables 配置：

| 变量                            | 范围            | 来源                      |
| ------------------------------- | --------------- | ------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Build + Runtime | Supabase → Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Build + Runtime | Supabase → Settings → API |
| `NEXT_PUBLIC_SITE_URL`          | Build + Runtime | 站点地址                  |
| `SUPABASE_SERVICE_ROLE_KEY`     | 仅 Runtime      | Supabase → Settings → API |

`SUPABASE_SERVICE_ROLE_KEY` 只给服务端用（匿名上传写库），不下发到浏览器。

自定义域名 `wuwa-afyg-share.200503.xyz` 在 Worker → Domains & Routes 绑定，DNS 侧 CNAME 指向 Worker 端点。

## 数据库初始化

在 [Supabase](https://supabase.com/dashboard) 建项目后，按顺序在 **SQL Editor** 执行迁移脚本。`init.sql` 可重复执行，已初始化的库重跑即为升级。

| 脚本                             | 内容                                                               | 依赖                                  |
| -------------------------------- | ------------------------------------------------------------------ | ------------------------------------- |
| `migrations/init.sql`            | 建表 + RLS + 策略 + RPC + 定时清理，单文件全量                     | 无                                    |
| `migrations/edit-locks.sql`      | 编辑锁（与 `init.sql` 第 12 节一致），已跑过 `init.sql` 可单独执行 | 无                                    |
| `migrations/entity-infos.sql`    | 实体 info 覆盖表（与 `init.sql` 第 13 节一致）                     | 需 `edit_locks`、`domain_edit_locked` |
| `migrations/buff-folders-v2.sql` | Buff 文件夹、全名与快照 v2                                         | 需 `init.sql`                         |

| 情形                      | 做法                                                                     |
| ------------------------- | ------------------------------------------------------------------------ |
| 全新库                    | 执行一次 `init.sql` 完成初始化（建表 + RLS + RPC + 定时清理）            |
| 未执行 `edit-locks.sql`   | 站点按「仅管理员可编辑」运行：读不到锁表按锁定处理，不放开写权限         |
| 未执行 `entity-infos.sql` | `/api/game/info` 读不到覆盖表，按「无覆盖」回退上游默认 info，不返回 5xx |

线上已有数据的 Buff 文件夹结构迁移：先跑 `scripts/buff-migration/buff-migration.mjs backup / preview` 审阅映射，再执行 `.tmp/backups/migrate-buff-folders-*.sql`（预演脚本 `*-dryrun-*.sql` 先跑）。

PostgREST 报 `Could not find the function public.xxx in the schema cache` 时是 schema 缓存未刷新：在 SQL Editor 执行 `notify pgrst, 'reload schema';`，或等几秒重试。

## 编辑锁

顶栏右侧的锁图标（仅管理员可见）管理全局编辑锁，三个数据域各一把。

| 范围     | 规则                                                                                                      |
| -------- | --------------------------------------------------------------------------------------------------------- |
| 全局锁   | 三个域各一把；开启时仅管理员可编辑（默认），关闭后登录用户可编辑                                          |
| 条目级锁 | Buff 集按实体、标准词条集按角色；被单独锁定的条目仍只有管理员能改（入口：卡片与已保存方案列表上的锁图标） |
| 实体数据 | 写入按 `entity_infos` 这把锁判定；编辑页当前对非管理员呈现只读界面                                        |
| 快照     | 创建、对比、恢复、合并、删除始终仅管理员                                                                  |

## Auth

| 项            | 内容                                                                                            |
| ------------- | ----------------------------------------------------------------------------------------------- |
| 提供商        | GitHub（可选）、Email 邮箱魔法链接（必须）                                                      |
| Site URL      | 站点地址                                                                                        |
| Redirect URLs | 站点地址 + `http://localhost:3000`                                                              |
| 回调          | `/auth/callback`：`code` 走 OAuth 换会话，`token_hash` + `type` 走魔法链接校验，成功后跳 `next` |

## 本地开发

```bash
cp .env.example .env.local
pnpm install
pnpm dev
```

`.env.local` 需要填 `NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`NEXT_PUBLIC_SITE_URL`（本地默认 `http://localhost:3000`）。

## 首个管理员

执行后立即生效：

```sql
update public.profiles p set is_admin = true
from auth.users u
where u.id = p.id and u.email = 'you@example.com';

-- 根管理员不可被页面撤销：回填授权记录
insert into public.admin_grants (grantee_id, granted_by)
select id, null from public.profiles
where is_admin and id not in (select grantee_id from public.admin_grants)
on conflict do nothing;
```

其余管理员在 `/admin/users` 按用户名授权，撤销时连坐收回其授出的权限。管理员顶栏菜单提供「工程管理」（`/admin/projects`）。

## 免费档

| 项       | 说明                                                                                                 |
| -------- | ---------------------------------------------------------------------------------------------------- |
| Supabase | 免费项目闲置一周自动暂停；[keep-alive.yml](../.github/workflows/keep-alive.yml) 每天定时请求站点保活 |
| Workers  | 免费档 Worker 体积上限 3 MiB（gzip），付费档 10 MiB；`wrangler deploy` 会打印 gzip 体积              |
| 匿名上传 | 默认 10 分钟有效期，正式分享请登录后上传                                                             |

## 完成检查

| 序  | 命令             |
| --- | ---------------- |
| 1   | `pnpm lint`      |
| 2   | `pnpm check:all` |


## 数据总控快照表（增量）

- 已有数据库执行 `supabase/migrations/state-snapshots.sql`，创建 `edit_state_snapshot`（标准词条集 / 实体信息独立快照，仅管理员可读写）。
- 全新部署由 `supabase/migrations/init.sql` 一并创建。

## 共享数据版本函数（增量）

- 已有数据库执行 `supabase/migrations/data-revision.sql`，创建 `shared_data_revision`（公开读取接口的缓存版本校验，匿名可调用，仅返回数据哈希）。
- 全新部署由 `supabase/migrations/init.sql` 一并创建。
- 函数未创建时接口退回 5 分钟短时缓存，完整数据仍只在缓存失效时读取。
