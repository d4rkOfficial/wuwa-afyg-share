-- ─────────────────────────────────────────────────────────────
-- 实体 info 覆盖（增量脚本）：给已有的库补上 entity_infos 表与 entity_infos 编辑域。
-- 全新部署直接跑 init.sql 即可（末尾已包含同一段、同样幂等）。
--
-- 语义：
--   * 有行 = 使用行内 info（source: workshop）；无行 = 上游实时计算（source: upstream）
--   * 行数据损坏 / 读不到表 → 按无行处理，info 接口不返回 5xx
--   * 写入先按管理员实现；RLS 同时接受 edit_locks.entity_infos 关闭后的登录用户
-- ─────────────────────────────────────────────────────────────

-- ─────────────────────────────────────────────────────────────
-- 实体 info 覆盖（entity_infos）
--   上游默认 info 由服务端实时计算；本表存工坊覆盖行，有行即整份替换，
--   不再与默认 info 做字段合并。info 结构校验在 src/lib/entity-info/validate.ts。
--   写入策略与标准词条集同口径：管理员随时可写；edit_locks 的 entity_infos
--   关闭后，登录用户也可写。缺行 / 读不到锁表按「锁定」处理。
--
--   依赖 init.sql 或 edit-locks.sql 已建好 edit_locks 与 domain_edit_locked，
--   请在其后执行。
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

-- 写入：管理员，或 entity_infos 全局锁关闭时的登录用户
drop policy if exists entity_infos_admin_all on public.entity_infos;
drop policy if exists entity_infos_edit on public.entity_infos;
create policy entity_infos_edit on public.entity_infos
    for all to authenticated
    using (public.is_admin () or not public.domain_edit_locked ('entity_infos'))
    with check (public.is_admin () or not public.domain_edit_locked ('entity_infos'));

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

notify pgrst, 'reload schema';
