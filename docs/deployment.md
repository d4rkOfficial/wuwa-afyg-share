# 部署与运维

本页是椰果工坊的部署、环境配置与运维说明。项目介绍与功能见 [README](../README.md)，接口清单见 [api.md](api.md)。

## 部署到 Cloudflare Workers

基于 `@opennextjs/cloudflare`（支持 Next.js 16，Node runtime）。提交 `master` 后由 Cloudflare **Workers Builds**（连接 GitHub）自动构建部署。

```bash
pnpm install
pnpm preview      # 本地 wrangler 预览（workerd 运行时）
pnpm deploy       # 构建并直接部署
pnpm upload       # 构建并上传新版本
```

关键配置：

- `wrangler.jsonc` — Worker 名 `wuwa-afyg-share`，`nodejs_compat` + `global_fetch_strictly_public`，静态资源 assets 绑定
- `open-next.config.ts` — OpenNext 默认配置
- `NEXT_PRIVATE_MINIMAL_MODE=1`（`wrangler.jsonc` vars）— 规避 Next `getMiddlewareManifest()` 在 workerd 的动态 `require` 报错（OpenNext 已知问题 #1232）
- **不使用 Node proxy/middleware**：OpenNext 暂不支持 Node middleware（Next 16 `proxy.ts` / `middleware.ts` 均强制 Node runtime）。登录保护与首次设用户名校验已下沉到 `/me`、`/upload` 页面 server 组件；Supabase session 过期后需重新登录
- `public/_headers` — `/_next/static` 静态资源长缓存

环境变量（Cloudflare Dashboard → Worker → Settings → Variables）：

- **Build 变量**：`NEXT_PUBLIC_SUPABASE_URL`、`NEXT_PUBLIC_SUPABASE_ANON_KEY`、`NEXT_PUBLIC_SITE_URL=https://wuwa-afyg-share.200503.xyz`
- **Runtime 变量**：同上 + `SUPABASE_SERVICE_ROLE_KEY`

自定义域名：`wuwa-afyg-share.200503.xyz`（Worker → Domains & Routes；DNS 在阿里云，CNAME 指向 Worker 端点）。

## 数据库初始化与升级

在 [Supabase](https://supabase.com/dashboard) 创建项目后，在 **SQL Editor** 执行：

```
supabase/migrations/init.sql
```

> 单文件全量脚本（建表 + RLS + 策略 + RPC + 定时清理），**全部语句幂等，可重复执行**：
>
> - **全新库**：执行一次即完成初始化。
> - **已初始化的库**：直接重跑同一个文件就是升级（正常无需增量脚本）。
>
> 唯一需要单独执行的是「设置首个管理员」这类一次性人工操作（见下）。
>
> 例外：`supabase/migrations/edit-locks.sql` 是**编辑锁**功能的增量脚本（与 `init.sql` 末尾第 12 节完全一致、
> 同样幂等）。已经部署过的库若不想整份重跑 `init.sql`，只执行这一个文件即可。
> 没执行时站点会自动退回「仅管理员可编辑」（读不到锁表按锁定处理），不会误放开写权限。
>
> **实体 info 覆盖**：`supabase/migrations/entity-infos.sql` 是增量脚本（与 `init.sql` 末尾第 13 节完全一致、
> 同样幂等）。它依赖 `edit_locks` 与 `domain_edit_locked`，需在 `init.sql` 或 `edit-locks.sql` 之后执行。
> 未执行时 `/api/game/info` 读不到覆盖表，按「无覆盖」回退上游默认 info，不返回 5xx。
>
> **Buff 文件夹 / 全名 / 快照 v2**：`init.sql` 之后必须执行 `supabase/migrations/buff-folders-v2.sql`。
> 线上旧数据迁移先跑 `scripts/buff-migration/buff-migration.mjs backup / preview`，审阅映射后再执行
> `.tmp/backups/migrate-buff-folders-*.sql`（预演脚本先跑 `*-dryrun-*.sql`）。
>
> 跑完后若 PostgREST 仍报 `Could not find the function public.xxx in the schema cache`，
> 是 schema 缓存未刷新：在 SQL Editor 执行 `notify pgrst, 'reload schema';`，或等几秒重试。

## 编辑锁

首页底部（全站 footer）有管理员可见的「编辑锁」开关，两个域各一把：

- **开启**（默认）：Buff 集 / 标准词条集仅管理员可编辑 —— 与历史行为完全一致。
- **关闭**：登录用户都能编辑；被管理员**逐个条目**锁定的实体 / 角色仍然只有管理员能改。
  （条目级锁：Buff 集在实体网格卡片上点锁图标；标准词条集在编辑页的已保存方案列表里点锁图标。）
- **快照**（根 + 版本链）创建 / 对比 / 恢复 / 删除始终仅管理员。
- **实体 info 覆盖**（`entity_infos`）：写操作走服务端 Action，当前仅管理员；库级策略同时接受
  `edit_locks.entity_infos` 关闭后的登录用户，管理页接入后再提供开关。

## Auth 配置

开启 Auth 提供商（Dashboard → Authentication → Providers）：

- GitHub（可选）
- Email（邮箱魔法链接，必须）

在 **URL Configuration** 中把 `Site URL` 设为你的站点地址，并把 `http://localhost:3000` 加入 `Redirect URLs`。

## 本地开发

```bash
cp .env.example .env.local
pnpm install
pnpm dev
```

`.env.local` 需要填写：

| 变量 | 说明 |
| ---- | ---- |
| `NEXT_PUBLIC_SUPABASE_URL` | Dashboard → Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Dashboard → Settings → API |
| `NEXT_PUBLIC_SITE_URL` | 站点地址（本地默认 `http://localhost:3000`） |

## 设置首个管理员

执行后立即生效：

```sql
update public.profiles p set is_admin = true
from auth.users u
where u.id = p.id and u.email = 'you@example.com';

-- 若需其成为根管理员（不可被页面撤销），执行回填语句：
insert into public.admin_grants (grantee_id, granted_by)
select id, null from public.profiles
where is_admin and id not in (select grantee_id from public.admin_grants)
on conflict do nothing;
```

## 免费档注意事项

- Supabase 免费项目闲置 **1 周** 会自动暂停，建议配置定时任务（如 GitHub Actions）定期发起一次请求保活。
- Cloudflare Workers **免费档 Worker 体积上限 3 MiB（gzip）**，付费档 10 MiB；构建后 `wrangler deploy` 会显示 gzip 体积，超限需升级付费档或精简依赖。
- 匿名上传的工程默认短有效期（10 分钟），正式分享请登录后上传。
