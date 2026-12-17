-- ═══════════════════════════════════════════════════════════════
-- 椰果工坊 · 数据库初始化 / 升级（单文件，可重复执行）
--
-- 内容：用户资料 / 管理员判定 / 工程表 / 计数器与搜索 RPC / 过期清理 /
--       Buff 集 / 标准词条集 / 实体 info 覆盖 / 公告 / Buff 集快照（根 + 版本链） /
--       管理员权限链 / 批量删除。
-- 评论功能已下线（不建 project_comments 表）。
--
-- 适用（两条路径共用本文件，没有增量脚本）：
--   · 全新库：执行一次即完成初始化。
--   · 已初始化的库：**直接重跑本文件即完成升级**。
-- 幂等性由以下写法保证，新增对象时请沿用：
--   · 建表 / 建索引 / 扩展 → `if not exists`
--   · 函数 / 触发器函数 → `create or replace`
--   · 触发器 → 先 `drop trigger if exists`
--   · **RLS 策略 → 必须先 `drop policy if exists`**（策略没有 `create or replace`，
--     漏掉这句会让整个文件在第二次执行时报 `policy ... already exists` 而中断，
--     后面的新函数（如 squash_buff_set_snapshot）就永远建不出来）
--   · 加约束 → 包在 `do $$ ... if not exists (select 1 from pg_constraint ...)` 里
--   · 数据播种/回填 → `on conflict do nothing`
--   · 唯一例外是「存量管理员回填」这类幂等 DML，见文末说明
-- ═══════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════
--
-- ⚠️ Buff 文件夹 / 全名 / 快照 v2：在本文件之后执行
--    supabase/migrations/buff-folders-v2.sql（新库与升级库都需要）。
--    工坊线上旧数据迁移另跑脚本生成的 migrate-buff-folders-*.sql。
-- ═══════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────
-- 1. 用户资料
-- ─────────────────────────────────────────────────────────────
create table if not exists public.profiles (
    id         uuid primary key references auth.users (id) on delete cascade,
    username   text not null,
    is_admin   boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- 用户名大小写不敏感唯一
create unique index if not exists profiles_username_lower_idx
    on public.profiles (lower(username));

-- updated_at 自动刷新
create or replace function public.set_updated_at ()
    returns trigger
    language plpgsql
    as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
    before update on public.profiles
    for each row
    execute function public.set_updated_at ();

alter table public.profiles enable row level security;

-- 用户名公开可见（供列表展示与页面查询）
drop policy if exists profiles_public_read on public.profiles;
create policy profiles_public_read on public.profiles
    for select
    using (true);

-- 仅本人可写入
drop policy if exists profiles_own_insert on public.profiles;
create policy profiles_own_insert on public.profiles
    for insert to authenticated
    with check (auth.uid () = id);

drop policy if exists profiles_own_update on public.profiles;
create policy profiles_own_update on public.profiles
    for update to authenticated
    using (auth.uid () = id)
    with check (auth.uid () = id);

grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.profiles to service_role;
grant update (is_admin) on public.profiles to service_role;

-- ─────────────────────────────────────────────────────────────
-- 2. 管理员判定（权限链版）
-- 存在授权边即管理员；兼容存量 profiles.is_admin（SQL 直改仍生效）。
-- security definer：内部查询不触发 RLS，无递归。
-- 依赖 admin_grants 表（见第 9 节）——函数体延迟解析，首次调用时才校验。
-- ─────────────────────────────────────────────────────────────
create or replace function public.is_admin ()
    returns boolean
    language sql
    security definer
    set search_path = public
as $$
    select exists (select 1 from public.admin_grants where grantee_id = auth.uid ())
        or coalesce ((select is_admin from public.profiles where id = auth.uid ()), false);
$$;

grant execute on function public.is_admin () to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 3. 工程表（匿名分享：author_id 可空）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.projects (
    id           uuid primary key default gen_random_uuid(),
    code         text not null unique,
    author_id    uuid references auth.users (id) on delete cascade,
    author_name  text not null default '匿名',
    title        text not null,
    description  text not null default '',
    tags         text[] not null default '{}',
    game_version text,
    team_preview jsonb,
    project_blob bytea not null, -- brotli 压缩后的完整工程文件（原始 ≤5MB，压缩后 ≤0.5MB）
    file_size    int not null default 0,
    published    boolean not null default true,
    expires_at   timestamptz,
    view_count   int not null default 0,
    clone_count  int not null default 0,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    protected    boolean not null default false -- 保护工程：批量/单条删除与过期清理均豁免
);

create index if not exists projects_created_idx on public.projects (created_at desc);
create index if not exists projects_clones_idx on public.projects (clone_count desc);
create index if not exists projects_expires_idx on public.projects (expires_at);
create index if not exists projects_tags_idx on public.projects using gin (tags);
-- 首页角色筛选使用 JSONB 包含查询
create index if not exists projects_team_preview_gin_idx
    on public.projects using gin (team_preview jsonb_path_ops);

alter table public.projects enable row level security;

-- 公开只读可见工程（未过期 + 已发布）
drop policy if exists projects_public_read on public.projects;
create policy projects_public_read on public.projects
    for select
    using (published = true and (expires_at is null or expires_at > now()));

-- 作者本人（删除豁免保护工程）
drop policy if exists projects_author_select on public.projects;
create policy projects_author_select on public.projects
    for select to authenticated
    using (auth.uid () = author_id);
drop policy if exists projects_author_insert on public.projects;
create policy projects_author_insert on public.projects
    for insert to authenticated
    with check (auth.uid () = author_id);
drop policy if exists projects_author_update on public.projects;
create policy projects_author_update on public.projects
    for update to authenticated
    using (auth.uid () = author_id)
    with check (auth.uid () = author_id);
drop policy if exists projects_author_delete on public.projects;
create policy projects_author_delete on public.projects
    for delete to authenticated
    using (auth.uid () = author_id and protected = false);

-- 管理员（删除豁免保护工程）
drop policy if exists projects_admin_select on public.projects;
create policy projects_admin_select on public.projects
    for select to authenticated
    using (public.is_admin ());
drop policy if exists projects_admin_insert on public.projects;
create policy projects_admin_insert on public.projects
    for insert to authenticated
    with check (public.is_admin ());
drop policy if exists projects_admin_update on public.projects;
create policy projects_admin_update on public.projects
    for update to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());
drop policy if exists projects_admin_delete on public.projects;
create policy projects_admin_delete on public.projects
    for delete to authenticated
    using (public.is_admin () and protected = false);

grant select on public.projects to anon, authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.projects to service_role;

-- ─────────────────────────────────────────────────────────────
-- 4. 计数器 RPC（匿名可调用，避免绕过 RLS 直接 UPDATE）
-- ─────────────────────────────────────────────────────────────
create or replace function public.bump_counter (p_id uuid, p_col text)
    returns void
    language plpgsql
    security definer
    set search_path = public as $$
begin
    if p_col = 'views' then
        update public.projects
        set view_count = view_count + 1
        where id = p_id;
    elsif p_col = 'clones' then
        update public.projects
        set clone_count = clone_count + 1
        where id = p_id;
    end if;
end;
$$;

grant execute on function public.bump_counter (uuid, text) to anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────
-- 5. 过期清理（pg_cron，每 5 分钟，跳过保护工程）
-- ─────────────────────────────────────────────────────────────
create extension if not exists pg_cron;

do $$
begin
    if exists (select 1 from cron.job where jobname = 'cleanup-expired-projects') then
        perform cron.unschedule ('cleanup-expired-projects');
    end if;
    perform cron.schedule (
        'cleanup-expired-projects',
        '*/5 * * * *',
        $cmd$ delete from public.projects
              where expires_at is not null and expires_at < now () and protected = false $cmd$
    );
end $$;

-- ─────────────────────────────────────────────────────────────
-- 6. Buff 集表（游戏内实体固定 buff 数值库）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.buff_sets (
    entity_type text not null,
    entity_name text not null,
    buff_name   text not null,
    buff_set    jsonb not null,
    scope       text not null default 'team',
    exclusive   boolean not null default false,
    condition   jsonb, -- 生效条件：实例级 {"chains":[{"charIdx":0,"min":3}]} / {"refinements":[...]}（链阶互斥，只判定链）；属性/类型见乘区级 condition
    primary key (entity_type, entity_name, buff_name),
    check (entity_type in ('character', 'weapon', 'echo', '1set', '2set', '3set', '4set', '5set')),
    check (scope in ('self', 'self_except', 'team', 'effect_only'))
);

alter table public.buff_sets enable row level security;

-- 公开只读
drop policy if exists buff_sets_public_read on public.buff_sets;
create policy buff_sets_public_read on public.buff_sets
    for select
    using (true);

-- 仅管理员可编辑（公开读策略不变；站点侧编辑同样仅管理员）
drop policy if exists buff_sets_admin_all on public.buff_sets;
create policy buff_sets_admin_all on public.buff_sets
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

grant select on public.buff_sets to anon, authenticated;
grant insert, update, delete on public.buff_sets to authenticated;
grant select, insert, update, delete on public.buff_sets to service_role;

-- ─────────────────────────────────────────────────────────────
-- 7. 标准词条集（鸣潮每个角色一套标准 14 条副词条声骸配置）
-- 大部分角色的方案由工具箱（wuwa-afyg-tool）本地按角色数据自动生成，
-- 工坊只保存「特殊角色」的整份方案（5 个部位的主词条 + 副主词条 + 副词条全覆盖），
-- 工具箱再从公开 API 拉取用于「一键改标准词条」。
--
-- plan 契约（JSON 由 src/lib/utils/echo-plan.ts 强校验，此处仅做形状兜底）：
--   {
--     "slots": [
--       {
--         "cost": 4,
--         "mainStat": { "type": "暴击率", "value": 22, "unit": "%" } | null,
--         "secondMainStat": { "type": "攻击", "value": 150, "unit": "" } | null,
--         "substats": [ { "type": "暴击率", "value": 10.5, "unit": "%" }, ... ]
--       }
--       // 恰好 5 个部位；cost 多重集合 = {4,3,3,1,1}；副词条合计恰好 14 条
--     ]
--   }
-- ─────────────────────────────────────────────────────────────
create table if not exists public.standard_substat_sets (
    id             uuid primary key default gen_random_uuid(),
    character_name text not null unique,
    plan           jsonb not null,
    note           text,
    updated_at     timestamptz not null default now()
);

-- 结构兜底：plan 必须是 { slots: [5 项] }（细粒度词条校验在服务端 actions 内）
do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'standard_substat_sets_plan_shape') then
        alter table public.standard_substat_sets add constraint standard_substat_sets_plan_shape check (
            jsonb_typeof (plan) = 'object'
            and jsonb_typeof (plan -> 'slots') = 'array'
            and jsonb_array_length (plan -> 'slots') = 5
        );
    end if;
end $$;

-- updated_at 自动刷新（复用上面的公共触发器函数）
drop trigger if exists standard_substat_sets_set_updated_at on public.standard_substat_sets;
create trigger standard_substat_sets_set_updated_at
    before update on public.standard_substat_sets
    for each row
    execute function public.set_updated_at ();

alter table public.standard_substat_sets enable row level security;

-- 公开只读（与 buff_sets 一致）
drop policy if exists standard_substat_sets_public_read on public.standard_substat_sets;
create policy standard_substat_sets_public_read on public.standard_substat_sets
    for select
    using (true);

-- 仅管理员可编辑（与 buff_sets 一致：公开读策略不变；站点侧编辑同样仅管理员）
drop policy if exists standard_substat_sets_admin_all on public.standard_substat_sets;
create policy standard_substat_sets_admin_all on public.standard_substat_sets
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

grant select on public.standard_substat_sets to anon, authenticated;
grant insert, update, delete on public.standard_substat_sets to authenticated;
grant select, insert, update, delete on public.standard_substat_sets to service_role;

-- ─────────────────────────────────────────────────────────────
-- 8. 公告表（公开读，管理员增删改）
-- ─────────────────────────────────────────────────────────────
create table if not exists public.announcements (
    id         uuid primary key default gen_random_uuid(),
    title      text not null default '',
    content    text not null,
    created_at timestamptz not null default now()
);

alter table public.announcements enable row level security;

drop policy if exists announcements_public_read on public.announcements;
create policy announcements_public_read on public.announcements
    for select
    using (true);

drop policy if exists announcements_admin_all on public.announcements;
create policy announcements_admin_all on public.announcements
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

grant select on public.announcements to anon, authenticated;
grant insert, update, delete on public.announcements to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 9. Buff 集快照（根 + 版本链）
-- 根快照：全量基准（state 完整复制整个 Buff 集），不可删除；
-- 版本快照：相对前一状态的差异（diff 只存差异），沿 prev_id 构成单向链；
-- 创建：无根 → 建根（全量复制）；有根 → 追加版本（diff = 相对最新状态）；
-- 恢复：可恢复到任意版本/根（级联删除比目标新的版本，git reset 语义）；
-- 删除：仅最新版本可删除（根与中间版本不可删）；
-- 合并：squash 到根——以链尾重建全量替换根 state，清空全部版本节点，
--       链压回单行。用于版本过多、历史 diff 不再需要时重置基准。
-- ─────────────────────────────────────────────────────────────
-- 兼容重跑：旧单例索引已废弃
drop index if exists buff_set_snapshot_singleton;

create table if not exists public.buff_set_snapshot (
    id         uuid primary key default gen_random_uuid(),
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    note       text not null default '',
    state      jsonb, -- 仅根快照：全量 BuffSetRow 数组
    diff       jsonb, -- 仅版本快照：相对前一状态的差异 {added, modified, removed}
    is_root    boolean not null default false,
    prev_id    uuid references public.buff_set_snapshot (id) on delete cascade, -- 链：指向前一快照
    check (
        (is_root and state is not null and diff is null and prev_id is null)
        or (not is_root and diff is not null and state is null and prev_id is not null)
    )
);

-- 单向链：每个快照至多一个后继
create unique index if not exists buff_set_snapshot_chain
    on public.buff_set_snapshot (prev_id) where prev_id is not null;

-- 根至多一个
create unique index if not exists buff_set_snapshot_root_one
    on public.buff_set_snapshot ((true)) where is_root;

alter table public.buff_set_snapshot enable row level security;

-- 公开只读（快照内容本身是公开 buff 数据）
drop policy if exists buff_set_snapshot_public_read on public.buff_set_snapshot;
create policy buff_set_snapshot_public_read on public.buff_set_snapshot
    for select
    using (true);

-- 仅管理员写（写入统一走 RPC，此策略为兜底）
drop policy if exists buff_set_snapshot_admin_write on public.buff_set_snapshot;
create policy buff_set_snapshot_admin_write on public.buff_set_snapshot
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

grant select on public.buff_set_snapshot to anon, authenticated;
grant insert, update, delete on public.buff_set_snapshot to authenticated;
grant select, insert, update, delete on public.buff_set_snapshot to service_role;

-- 保存快照：p_state 非空 → 创建根（全量复制）；p_diff 非空 → 追加版本（prev = 当前最新）
create or replace function public.save_buff_set_snapshot (p_state jsonb, p_diff jsonb, p_note text default '')
    returns text
    language plpgsql
    security definer
    set search_path = public
as $$
declare
    v_root_id uuid;
    v_latest_id uuid;
begin
    if not public.is_admin () then
        raise exception '无权限：仅管理员可执行该操作';
    end if;

    select id into v_root_id from public.buff_set_snapshot where is_root limit 1;

    if v_root_id is null then
        -- 无根：原原本本复制整个 Buff 集
        if p_state is null then
            raise exception '缺少全量状态';
        end if;
        insert into public.buff_set_snapshot (created_by, note, state, is_root)
        values (auth.uid (), coalesce (p_note, ''), p_state, true);
        return '已创建根快照';
    end if;

    -- 有根：追加版本（diff = 相对当前最新版本状态）
    if p_diff is null then
        raise exception '缺少版本差异';
    end if;
    select id into v_latest_id
    from public.buff_set_snapshot s
    where not exists (select 1 from public.buff_set_snapshot s2 where s2.prev_id = s.id)
    order by created_at desc
    limit 1;

    insert into public.buff_set_snapshot (created_by, note, diff, prev_id)
    values (auth.uid (), coalesce (p_note, ''), p_diff, v_latest_id);
    return '已创建版本快照';
end;
$$;

-- 恢复快照：p_state 为服务端重建的目标全量；单事务回写 +
-- 级联删除比目标新的版本（目标与根保留）
create or replace function public.restore_buff_set_snapshot (p_target uuid, p_state jsonb)
    returns table (restored int)
    language plpgsql
    security definer
    set search_path = public
as $$
declare
    v_count int := 0;
    v_exists boolean;
begin
    if not public.is_admin () then
        raise exception '无权限：仅管理员可执行该操作';
    end if;
    if p_target is null or p_state is null then
        raise exception '参数缺失';
    end if;

    select exists (select 1 from public.buff_set_snapshot where id = p_target) into v_exists;
    if not v_exists then
        raise exception '快照不存在';
    end if;

    -- 级联删除比目标新的版本（从链尾沿 prev_id 收集，排除目标与根）
    with recursive tail as (
        select id, prev_id
        from public.buff_set_snapshot
        where not exists (select 1 from public.buff_set_snapshot s2 where s2.prev_id = public.buff_set_snapshot.id)
        union all
        select s.id, s.prev_id
        from public.buff_set_snapshot s
        join tail t on s.id = t.prev_id
    )
    delete from public.buff_set_snapshot
    where id in (select id from tail)
      and id <> p_target
      and is_root = false;

    -- 单事务回写 Buff 集（显式 where true：平台会拦截无 WHERE 的 DELETE）
    delete from public.buff_sets where true;

    insert into public.buff_sets (entity_type, entity_name, buff_name, scope, exclusive, condition, buff_set)
    select
        el ->> 'entity_type',
        el ->> 'entity_name',
        el ->> 'buff_name',
        coalesce (el ->> 'scope', 'team'),
        coalesce ((el ->> 'exclusive')::boolean, false),
        el -> 'condition',
        coalesce (el -> 'buff_set', '[]'::jsonb)
    from jsonb_array_elements (p_state) el;

    get diagnostics v_count = row_count;
    return query select v_count;
end;
$$;

-- 删除版本快照：仅最新版本可删（根与中间版本拒绝）
create or replace function public.delete_buff_set_snapshot (p_id uuid)
    returns text
    language plpgsql
    security definer
    set search_path = public
as $$
declare
    v_is_root boolean;
begin
    if not public.is_admin () then
        raise exception '无权限：仅管理员可执行该操作';
    end if;

    select is_root into v_is_root from public.buff_set_snapshot where id = p_id;
    if v_is_root is null then
        raise exception '快照不存在';
    end if;
    if v_is_root then
        raise exception '根快照不可删除';
    end if;
    if exists (select 1 from public.buff_set_snapshot s2 where s2.prev_id = p_id) then
        raise exception '仅可删除最新版本快照';
    end if;

    delete from public.buff_set_snapshot where id = p_id;
    return '已删除版本快照';
end;
$$;

grant execute on function public.save_buff_set_snapshot (jsonb, jsonb, text) to authenticated;
grant execute on function public.restore_buff_set_snapshot (uuid, jsonb) to authenticated;
grant execute on function public.delete_buff_set_snapshot (uuid) to authenticated;

-- 合并快照（squash 到根）：以服务端重建的最新全量状态替换根 state，清空全部版本节点。
-- 链压回单行（根）。用于版本过多、历史 diff 不再需要时重置基准。
-- p_state = 链尾重建全量；p_note = null 时保留原根 note，否则覆盖。
create or replace function public.squash_buff_set_snapshot (p_state jsonb, p_note text default null)
    returns text
    language plpgsql
    security definer
    set search_path = public
as $$
declare
    v_root_id uuid;
    v_versions int;
begin
    if not public.is_admin () then
        raise exception '无权限：仅管理员可执行该操作';
    end if;
    if p_state is null then
        raise exception '缺少全量状态';
    end if;

    select id into v_root_id from public.buff_set_snapshot where is_root limit 1;
    if v_root_id is null then
        raise exception '暂无根快照';
    end if;

    select count(*) into v_versions
    from public.buff_set_snapshot
    where is_root = false;

    -- 删除全部版本节点（prev_id 链被 on delete cascade 自动清理级联引用）
    delete from public.buff_set_snapshot where is_root = false;

    -- 根以重建全量刷新基准；note 传入则覆盖，否则保留
    update public.buff_set_snapshot
    set state = p_state,
        diff = null,
        prev_id = null,
        note = coalesce (p_note, note)
    where id = v_root_id;

    return format ('已合并 %s 个版本到根', v_versions);
end;
$$;

grant execute on function public.squash_buff_set_snapshot (jsonb, text) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 10. 管理员权限链
-- admin_grants 记录「谁授予谁」的授权边；存在入边即管理员。
-- 根管理员（granted_by IS NULL，存量回填生成）不可经页面撤销，
-- 如需撤销请用 SQL：
--   delete from public.admin_grants where grantee_id = '<uuid>';
--   update public.profiles set is_admin = false where id = '<uuid>';
-- ─────────────────────────────────────────────────────────────
create table if not exists public.admin_grants (
    id         uuid primary key default gen_random_uuid(),
    grantee_id uuid not null references auth.users (id) on delete cascade,
    granted_by uuid references auth.users (id) on delete set null, -- null = 根管理员
    granted_at timestamptz not null default now()
);

-- 同一授权者 → 同一人 至多一条边（部分索引覆盖 NULL）
create unique index if not exists admin_grants_edge_unique
    on public.admin_grants (granted_by, grantee_id)
    where granted_by is not null;

-- 根授权至多一条
create unique index if not exists admin_grants_root_unique
    on public.admin_grants (grantee_id)
    where granted_by is null;

alter table public.admin_grants enable row level security;

-- 仅管理员可读（权限树展示）；写入仅走 definer RPC
drop policy if exists admin_grants_admin_read on public.admin_grants;
create policy admin_grants_admin_read on public.admin_grants
    for select to authenticated
    using (public.is_admin ());

grant select on public.admin_grants to authenticated;
grant select, insert, update, delete on public.admin_grants to service_role;

-- 授权（按用户名，大小写不敏感）
create or replace function public.grant_admin (p_username text)
    returns text
    language plpgsql
    security definer
    set search_path = public
as $$
declare
    v_profile public.profiles%rowtype;
begin
    if auth.uid () is null then
        raise exception '请先登录';
    end if;
    if not public.is_admin () then
        raise exception '无权限：仅管理员可执行该操作';
    end if;
    if p_username is null or length (trim (p_username)) = 0 then
        raise exception '用户名不能为空';
    end if;

    select * into v_profile
    from public.profiles
    where lower (username) = lower (trim (p_username))
    limit 1;
    if v_profile.id is null then
        raise exception '用户不存在或尚未设置用户名';
    end if;
    if v_profile.id = auth.uid () then
        raise exception '不能授予自己管理员权限';
    end if;

    insert into public.admin_grants (grantee_id, granted_by)
    values (v_profile.id, auth.uid ())
    on conflict do nothing;

    update public.profiles set is_admin = true where id = v_profile.id;

    return '已授予 ' || v_profile.username || ' 管理员权限';
end;
$$;

-- 撤销（仅授出者可收回自己的授权边；被撤者无其他入边时连坐收回其授出子树）
-- 级联：被撤者失去全部入边后，把所有「入边全部来自已判死集合」的受权者
-- 逐轮加入（不动点），随后删除该集合授出的全部授权边。
create or replace function public.revoke_admin (p_username text)
    returns text
    language plpgsql
    security definer
    set search_path = public
as $$
declare
    v_profile public.profiles%rowtype;
    v_doomed uuid[] := '{}';
    v_changed boolean;
    v_row record;
    v_count int;
begin
    if auth.uid () is null then
        raise exception '请先登录';
    end if;
    if not public.is_admin () then
        raise exception '无权限：仅管理员可执行该操作';
    end if;
    if p_username is null or length (trim (p_username)) = 0 then
        raise exception '用户名不能为空';
    end if;

    select * into v_profile
    from public.profiles
    where lower (username) = lower (trim (p_username))
    limit 1;
    if v_profile.id is null then
        raise exception '用户不存在或尚未设置用户名';
    end if;
    if v_profile.id = auth.uid () then
        raise exception '不能撤销自己的管理员权限';
    end if;

    -- 仅授出者可收回自己的授权边
    if not exists (
        select 1 from public.admin_grants
        where granted_by = auth.uid () and grantee_id = v_profile.id
    ) then
        raise exception '无权撤销该用户：仅其授权者（您）可撤销这份授权';
    end if;

    delete from public.admin_grants
    where granted_by = auth.uid () and grantee_id = v_profile.id;

    -- 被撤者仍持有其他管理员授予的权限 → 身份保留，仅收回自己这份
    if exists (select 1 from public.admin_grants where grantee_id = v_profile.id) then
        return '已收回您授予 ' || v_profile.username || ' 的管理员权限（其仍持有其他管理员授予的权限）';
    end if;

    -- 无其他入边 → 不动点级联：收回其授出的整棵子树
    v_doomed := array[v_profile.id];
    loop
        v_changed := false;
        for v_row in
            select distinct g.grantee_id
            from public.admin_grants g
            where g.granted_by = any (v_doomed)
              and not (g.grantee_id = any (v_doomed))
              and not exists (
                  select 1 from public.admin_grants o
                  where o.grantee_id = g.grantee_id
                    and not (o.granted_by = any (v_doomed))
              )
        loop
            v_doomed := v_doomed || v_row.grantee_id;
            v_changed := true;
        end loop;
        exit when not v_changed;
    end loop;

    delete from public.admin_grants
    where grantee_id = any (v_doomed) or granted_by = any (v_doomed);

    update public.profiles
    set is_admin = false
    where id = any (v_doomed);

    get diagnostics v_count = row_count;
    if v_count > 1 then
        return '已收回 ' || v_profile.username || ' 及其授出的 ' || (v_count - 1) || ' 位管理员的管理员权限';
    end if;
    return '已收回 ' || v_profile.username || ' 的管理员权限';
end;
$$;

grant execute on function public.grant_admin (text) to authenticated;
grant execute on function public.revoke_admin (text) to authenticated;

-- 存量管理员回填：现有 is_admin=true 的用户生成根授权边
insert into public.admin_grants (grantee_id, granted_by)
select id, null
from public.profiles
where is_admin
on conflict do nothing;

-- ─────────────────────────────────────────────────────────────
-- 11. 批量删除
-- 本人或管理员删除某用户全部工程（保护工程豁免；评论功能已下线）。
-- ─────────────────────────────────────────────────────────────
create or replace function public.delete_user_content (p_target uuid)
    returns table (deleted_projects int)
    language plpgsql
    security definer
    set search_path = public
as $$
declare
    v_projects int := 0;
begin
    if auth.uid () is null then
        raise exception '请先登录';
    end if;
    if auth.uid () <> p_target and not public.is_admin () then
        raise exception '无权限：仅本人或管理员可执行该操作';
    end if;

    delete from public.projects where author_id = p_target and protected = false;
    get diagnostics v_projects = row_count;

    return query select v_projects;
end;
$$;

grant execute on function public.delete_user_content (uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 12. 工程多字段模糊搜索 RPC
-- title / description / author_name / tags / team_preview.names
-- 逐行拼出可搜文本串 blob，按空白分词后要求每个非空 token 都在 blob 中以子串命中
-- （strpos 字面量匹配，天然规避 LIKE 的 % _ 转义问题；lower() 兼容英文大小写）。
-- security definer：统一在函数内施加 published / author_id 过滤，公开读取无需依赖 RLS。
-- 返回 setof public.projects，调用方可继续 .select() 投影 / .range() 分页 / count。
-- ─────────────────────────────────────────────────────────────
create or replace function public.search_projects (
    p_q text default '',
    p_character text default '',
    p_sort text default 'latest'
)
returns setof public.projects
language plpgsql
security definer
set search_path = public as $$
declare
    v_tokens text[] := string_to_array(btrim(p_q), ' ');
begin
    return query
    select pj.*
    from public.projects pj
    cross join lateral (
        select (
            coalesce(pj.title, '') || ' '
            || coalesce(pj.description, '') || ' '
            || coalesce(pj.author_name, '') || ' '
            || coalesce(array_to_string(pj.tags, ' '), '') || ' '
            || coalesce((
                select string_agg(elem, ' ')
                from jsonb_array_elements_text(coalesce(pj.team_preview -> 'names', '[]'::jsonb)) elem
            ), '')
        ) as blob
    ) s
    where pj.published
      and pj.author_id is not null
      and (p_character = '' or pj.team_preview @> jsonb_build_object('names', jsonb_build_array(p_character)))
      and (
          coalesce(array_length(v_tokens, 1), 0) = 0
          or not exists (
              select 1
              from unnest(v_tokens) as tok
              where btrim(tok) <> ''
                and strpos(lower(s.blob), lower(tok)) = 0
          )
      )
    order by
        case when p_sort = 'hot' then pj.clone_count end desc,
        pj.created_at desc;
end;
$$;

grant execute on function public.search_projects (text, text, text) to anon, authenticated, service_role;

-- 通知 PostgREST 重载 schema 缓存：新函数/新表要等缓存刷新后才能被 supabase.rpc() / REST 访问，
-- 否则会报 `Could not find the function public.xxx in the schema cache`。Supabase 的 DDL 事件触发器
-- 通常会自动重载，这里再显式发一次，保证用 psql / 其它通道执行时也立即生效（无监听者时是空操作）。
notify pgrst, 'reload schema';

-- ═══════════════════════════════════════════════════════════════
-- 使用说明
--  1. 全新库：本文件执行一次即完成初始化。
--  2. 已初始化的库：直接重跑本文件即完成升级（全部语句幂等，无增量脚本）。
--  3. 设置首个管理员（执行后立即生效）：
--     update public.profiles p set is_admin = true
--     from auth.users u where u.id = p.id and u.email = 'you@example.com';
--     需要其成为根管理员（不可被页面撤销）时，执行回填：
--     insert into public.admin_grants (grantee_id, granted_by)
--     select id, null from public.profiles
--     where is_admin and id not in (select grantee_id from public.admin_grants)
--     on conflict do nothing;
--  4. Buff 集 / 标准词条集：默认仅管理员可编辑（编辑锁开启）。
--     管理员可在站点首页底部切换「编辑锁」：关闭后登录用户都能编辑，并可逐个条目加锁。
--     已有库也可以只执行 supabase/migrations/edit-locks.sql（同一段、同样幂等）。
--  5. 快照（根 + 版本链）创建/对比/恢复/删除始终仅管理员。
-- ═══════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────
-- 12. 编辑锁（全局 + 条目级）
--     全局锁关闭 = 登录用户都能编辑对应域；条目级锁 = 该条目仍只允许管理员。
--     缺行 / 表不存在时一律按「锁定」处理（fail-closed），即保持原来的「仅管理员可编辑」。
--     语义：
--       * edit_locks.locked = false → 登录用户可以编辑该域
--       * buff_set_locks / substat_set_locks 里 locked = true 的条目 → 仍仅管理员
--       * 「删除整个实体 / 快照」仍由站点侧限制为管理员，这里只放开单条编辑的库级权限
--     本章节与 supabase/migrations/edit-locks.sql 完全一致（后者供已部署的库增量执行）。
-- ─────────────────────────────────────────────────────────────

-- 1. 全局开关（两个域各一行）
create table if not exists public.edit_locks (
    scope      text primary key,
    locked     boolean not null default true,
    updated_at timestamptz not null default now(),
    check (scope in ('buff_sets', 'substat_sets'))
);

insert into public.edit_locks (scope, locked)
values ('buff_sets', true), ('substat_sets', true)
on conflict (scope) do nothing;

drop trigger if exists edit_locks_set_updated_at on public.edit_locks;
create trigger edit_locks_set_updated_at
    before update on public.edit_locks
    for each row
    execute function public.set_updated_at ();

alter table public.edit_locks enable row level security;

drop policy if exists edit_locks_public_read on public.edit_locks;
create policy edit_locks_public_read on public.edit_locks
    for select
    using (true);

drop policy if exists edit_locks_admin_write on public.edit_locks;
create policy edit_locks_admin_write on public.edit_locks
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

grant select on public.edit_locks to anon, authenticated;
grant insert, update, delete on public.edit_locks to authenticated;
grant all on public.edit_locks to service_role;

-- 2. 条目级锁：buff 集按「实体」、标准词条集按「角色」
create table if not exists public.buff_set_locks (
    entity_type text not null,
    entity_name text not null,
    locked      boolean not null default true,
    primary key (entity_type, entity_name),
    check (entity_type in ('character', 'weapon', 'echo', '1set', '2set', '3set', '4set', '5set'))
);

create table if not exists public.substat_set_locks (
    character_name text primary key,
    locked         boolean not null default true
);

-- 实体 info 条目级锁：按「实体类型 + 实体名」
create table if not exists public.entity_info_locks (
    entity_type text not null check (entity_type in ('character', 'weapon', 'echo', 'echo-set')),
    entity_name text not null,
    locked      boolean not null default true,
    primary key (entity_type, entity_name)
);

alter table public.buff_set_locks enable row level security;
alter table public.substat_set_locks enable row level security;
alter table public.entity_info_locks enable row level security;

-- 公开只读：站点要渲染「哪些条目被锁」，RLS 策略里也要读它
drop policy if exists buff_set_locks_public_read on public.buff_set_locks;
create policy buff_set_locks_public_read on public.buff_set_locks
    for select
    using (true);

drop policy if exists substat_set_locks_public_read on public.substat_set_locks;
create policy substat_set_locks_public_read on public.substat_set_locks
    for select
    using (true);

drop policy if exists entity_info_locks_public_read on public.entity_info_locks;
create policy entity_info_locks_public_read on public.entity_info_locks
    for select
    using (true);

drop policy if exists buff_set_locks_admin_write on public.buff_set_locks;
create policy buff_set_locks_admin_write on public.buff_set_locks
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

drop policy if exists substat_set_locks_admin_write on public.substat_set_locks;
create policy substat_set_locks_admin_write on public.substat_set_locks
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

drop policy if exists entity_info_locks_admin_write on public.entity_info_locks;
create policy entity_info_locks_admin_write on public.entity_info_locks
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

grant select on public.buff_set_locks, public.substat_set_locks, public.entity_info_locks to anon, authenticated;
grant insert, update, delete on public.buff_set_locks, public.substat_set_locks, public.entity_info_locks to authenticated;
grant all on public.buff_set_locks, public.substat_set_locks, public.entity_info_locks to service_role;

-- 3. 判定函数：全局锁是否开启（security definer：策略里调用不触发 RLS 递归）
create or replace function public.domain_edit_locked (p_scope text)
    returns boolean
    language sql
    stable
    security definer
    set search_path = public
as $$
    select coalesce ((select locked from public.edit_locks where scope = p_scope), true);
$$;

grant execute on function public.domain_edit_locked (text) to anon, authenticated;

-- 4. 写入策略：管理员随时可写；全局锁关闭 + 该条目未被单独锁定时，登录用户也可写
drop policy if exists buff_sets_admin_all on public.buff_sets;
drop policy if exists buff_sets_edit on public.buff_sets;
create policy buff_sets_edit on public.buff_sets
    for all to authenticated
    using (
        public.is_admin ()
        or (
            not public.domain_edit_locked ('buff_sets')
            and not coalesce ((
                select l.locked
                from public.buff_set_locks l
                where l.entity_type = buff_sets.entity_type
                  and l.entity_name = buff_sets.entity_name
            ), false)
        )
    )
    with check (
        public.is_admin ()
        or (
            not public.domain_edit_locked ('buff_sets')
            and not coalesce ((
                select l.locked
                from public.buff_set_locks l
                where l.entity_type = buff_sets.entity_type
                  and l.entity_name = buff_sets.entity_name
            ), false)
        )
    );

drop policy if exists standard_substat_sets_admin_all on public.standard_substat_sets;
drop policy if exists standard_substat_sets_edit on public.standard_substat_sets;
create policy standard_substat_sets_edit on public.standard_substat_sets
    for all to authenticated
    using (
        public.is_admin ()
        or (
            not public.domain_edit_locked ('substat_sets')
            and not coalesce ((
                select l.locked
                from public.substat_set_locks l
                where l.character_name = standard_substat_sets.character_name
            ), false)
        )
    )
    with check (
        public.is_admin ()
        or (
            not public.domain_edit_locked ('substat_sets')
            and not coalesce ((
                select l.locked
                from public.substat_set_locks l
                where l.character_name = standard_substat_sets.character_name
            ), false)
        )
    );

-- 通知 PostgREST 重载 schema 缓存（新表 / 新函数要等缓存刷新后才能经 REST 访问）
notify pgrst, 'reload schema';

-- ─────────────────────────────────────────────────────────────
-- 13. 实体 info 覆盖（entity_infos）
--     有行 = 使用行内 info（source: workshop）；无行 = 上游实时计算（source: upstream）。
--     info 结构校验在 src/lib/entity-info/validate.ts；写入策略与标准词条集同口径。
--     本章节与 supabase/migrations/entity-infos.sql 完全一致（后者供已部署的库增量执行）。
-- ─────────────────────────────────────────────────────────────

create table if not exists public.entity_infos (
    entity_type text not null check (entity_type in ('character', 'weapon', 'echo', 'echo-set')),
    entity_name text not null,
    info        jsonb not null,
    updated_by  uuid references auth.users (id) on delete set null,
    updated_at  timestamptz not null default now(),
    primary key (entity_type, entity_name)
);

-- 管理页按更新时间倒序列出覆盖行
create index if not exists entity_infos_updated_idx on public.entity_infos (updated_at desc);

drop trigger if exists entity_infos_set_updated_at on public.entity_infos;
create trigger entity_infos_set_updated_at
    before update on public.entity_infos
    for each row
    execute function public.set_updated_at ();

alter table public.entity_infos enable row level security;

-- 公开只读：/api/game/info 与页面都要读覆盖行
drop policy if exists entity_infos_public_read on public.entity_infos;
create policy entity_infos_public_read on public.entity_infos
    for select
    using (true);

-- 写入：管理员，或 entity_infos 全局锁关闭且该实体未被单独锁定的登录用户
drop policy if exists entity_infos_admin_all on public.entity_infos;
drop policy if exists entity_infos_edit on public.entity_infos;
create policy entity_infos_edit on public.entity_infos
    for all to authenticated
    using (
        public.is_admin ()
        or (
            not public.domain_edit_locked ('entity_infos')
            and not coalesce ((
                select l.locked
                from public.entity_info_locks l
                where l.entity_type = entity_infos.entity_type
                  and l.entity_name = entity_infos.entity_name
            ), false)
        )
    )
    with check (
        public.is_admin ()
        or (
            not public.domain_edit_locked ('entity_infos')
            and not coalesce ((
                select l.locked
                from public.entity_info_locks l
                where l.entity_type = entity_infos.entity_type
                  and l.entity_name = entity_infos.entity_name
            ), false)
        )
    );

grant select on public.entity_infos to anon, authenticated;
grant insert, update, delete on public.entity_infos to authenticated;
grant all on public.entity_infos to service_role;

-- edit_locks 增加 entity_infos scope（初始锁定 = 仅管理员）
do $$
begin
    if exists (select 1 from pg_constraint where conname = 'edit_locks_scope_check') then
        alter table public.edit_locks drop constraint edit_locks_scope_check;
    end if;
end $$;

alter table public.edit_locks
    add constraint edit_locks_scope_check
    check (scope in ('buff_sets', 'substat_sets', 'entity_infos'));

insert into public.edit_locks (scope, locked)
values ('entity_infos', true)
on conflict (scope) do nothing;


-- 编辑域独立全量快照（标准词条集 / 实体信息）

create table if not exists public.edit_state_snapshot (
    id         uuid primary key default gen_random_uuid(),
    domain     text not null,
    note       text not null default '',
    state      jsonb not null,
    created_by uuid references auth.users (id) on delete set null,
    created_at timestamptz not null default now(),
    constraint edit_state_snapshot_domain_check check (domain in ('substat_sets', 'entity_infos'))
);

create index if not exists edit_state_snapshot_domain_idx
    on public.edit_state_snapshot (domain, created_at desc);

alter table public.edit_state_snapshot enable row level security;

drop policy if exists edit_state_snapshot_admin_all on public.edit_state_snapshot;
create policy edit_state_snapshot_admin_all on public.edit_state_snapshot
    for all to authenticated
    using (public.is_admin ())
    with check (public.is_admin ());

grant select, insert, update, delete on public.edit_state_snapshot to authenticated;
grant all on public.edit_state_snapshot to service_role;


-- 共享数据版本：公开接口只读 32 字节哈希，命中缓存时无需下发整表
create or replace function public.shared_data_revision (p_domain text)
    returns text
    language plpgsql
    stable
    security definer
    set search_path = public
as $$
declare
    v_hash text;
begin
    if p_domain = 'buff_sets' then
        v_hash := md5(
            coalesce((
                select string_agg(
                    row_to_json (t)::text,
                    E'\n'
                    order by t.entity_type, t.entity_name, t.buff_name
                )
                from public.buff_sets t
            ), '') ||
            E'\n--folders--\n' ||
            coalesce((
                select string_agg(
                    row_to_json (f)::text,
                    E'\n'
                    order by f.entity_type, f.entity_name, f.name
                )
                from public.buff_folders f
            ), '')
        );
    elsif p_domain = 'buff_export' then
        v_hash := md5(
            coalesce((
                select string_agg(
                    row_to_json (t)::text,
                    E'\n'
                    order by t.entity_type, t.entity_name, t.buff_name
                )
                from public.buff_sets t
            ), '') ||
            E'\n--folders--\n' ||
            coalesce((
                select string_agg(
                    row_to_json (f)::text,
                    E'\n'
                    order by f.entity_type, f.entity_name, f.name
                )
                from public.buff_folders f
            ), '') ||
            E'\n--snapshots--\n' ||
            coalesce((
                select string_agg(
                    row_to_json (s)::text,
                    E'\n'
                    order by s.created_at, s.id
                )
                from public.buff_set_snapshot s
            ), '')
        );
    elsif p_domain = 'substat_sets' then
        v_hash := md5(
            coalesce((
                select string_agg(
                    row_to_json (s)::text,
                    E'\n'
                    order by s.character_name
                )
                from public.standard_substat_sets s
            ), '')
        );
    else
        return null;
    end if;
    return v_hash;
end;
$$;

grant execute on function public.shared_data_revision (text) to anon, authenticated;

notify pgrst, 'reload schema';
