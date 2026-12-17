-- ─────────────────────────────────────────────────────────────
-- 共享数据版本函数（公开读取接口缓存用）。
-- 返回当前共享数据的 32 字节哈希；Worker 在缓存前比对版本，
-- 版本未变时直接返回边缘缓存，避免每次拉全量数据产生 Supabase egress。
-- 新库由 init.sql 一并创建；已有库执行本文件。
-- ─────────────────────────────────────────────────────────────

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
