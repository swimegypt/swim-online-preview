-- 0042 - the owner can take the academy's data out, and can close the academy down.
create or replace function public.export_organization(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then raise exception 'not_allowed'; end if;
  select jsonb_build_object(
    'exported_at', now(),
    'organization', (select to_jsonb(o) from public.organizations o where o.id = p_org),
    'branches', coalesce((select jsonb_agg(to_jsonb(x)) from public.branches x where x.org_id = p_org), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(to_jsonb(x)) from public.packages x where x.org_id = p_org), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(to_jsonb(x)) from public.groups x where x.org_id = p_org), '[]'::jsonb),
    'swimmers', coalesce((select jsonb_agg(to_jsonb(x)) from public.swimmers x where x.org_id = p_org), '[]'::jsonb),
    'subscriptions', coalesce((select jsonb_agg(to_jsonb(x)) from public.subscriptions x where x.org_id = p_org), '[]'::jsonb),
    'attendance', coalesce((select jsonb_agg(to_jsonb(x)) from public.attendance x where x.org_id = p_org), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(x)) from public.payments x where x.org_id = p_org), '[]'::jsonb),
    'parent_messages', coalesce((select jsonb_agg(to_jsonb(x)) from public.parent_messages x where x.org_id = p_org), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'full_name', m.full_name, 'role', m.role, 'is_active', m.is_active)) from public.org_members m where m.org_id = p_org), '[]'::jsonb)
  ) into v;
  return v;
end $$;
revoke all on function public.export_organization(uuid) from public, anon;
grant execute on function public.export_organization(uuid) to authenticated;

create or replace function public.delete_organization(p_org uuid, p_confirm text)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then raise exception 'not_allowed'; end if;
  select name into v_name from public.organizations where id = p_org;
  if v_name is null then raise exception 'org_not_found'; end if;
  if btrim(coalesce(p_confirm, '')) <> v_name then raise exception 'confirm_mismatch'; end if;
  delete from public.organizations where id = p_org;
end $$;
revoke all on function public.delete_organization(uuid, text) from public, anon;
grant execute on function public.delete_organization(uuid, text) to authenticated;
