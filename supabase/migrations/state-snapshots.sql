-- ─────────────────────────────────────────────────────────────
-- 标准词条集 / 实体信息的独立全量快照（管理员数据总控用）。
-- 每条快照保存该域编辑数据的完整状态；两个域各自查询、恢复、删除，互不影响。
-- ─────────────────────────────────────────────────────────────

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
