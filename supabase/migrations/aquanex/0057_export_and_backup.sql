-- 0057 — a club has to be able to take its own data out.
--
-- The full JSON backup (0042) is owner-only and unreadable in a spreadsheet.
-- What a manager actually needs on a Monday morning is: the swimmer list, the
-- month's payments, the attendance sheet, and the live subscriptions — as a
-- file Excel opens, with the names in it, not ids.
--
-- export_rows() answers one dataset at a time, with the joined names, and is
-- open to the owner and the manager only. The full backup stays with the owner.

create or replace function public.export_rows(
  p_org uuid, p_what text, p_from date default null, p_to date default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.has_org_role(p_org, array['owner','manager']::public.org_role[]) then
    raise exception 'not_allowed_export';
  end if;

  if p_what = 'swimmers' then
    select coalesce(jsonb_agg(r order by r ->> 'full_name'), '[]'::jsonb) into v from (
      select to_jsonb(s) || jsonb_build_object(
        'branch_name', (select b.name from public.branches b where b.id = s.branch_id),
        'group_name', (select g.name from public.groups g
                        join public.group_members gm on gm.group_id = g.id
                       where gm.swimmer_id = s.id and gm.org_id = p_org limit 1),
        'guardian_name', (select m.full_name from public.guardians gu
                            join public.org_members m on m.id = gu.member_id
                           where gu.swimmer_id = s.id limit 1),
        'guardian_phone', (select m.phone from public.guardians gu
                            join public.org_members m on m.id = gu.member_id
                           where gu.swimmer_id = s.id limit 1)
      ) as r
      from public.swimmers s where s.org_id = p_org
    ) t;

  elsif p_what = 'payments' then
    select coalesce(jsonb_agg(r order by r ->> 'paid_on'), '[]'::jsonb) into v from (
      select to_jsonb(x) || jsonb_build_object(
        'swimmer_name', (select s.full_name from public.swimmers s where s.id = x.swimmer_id),
        'package_name', (select p.name from public.packages p
                          join public.subscriptions su on su.package_id = p.id
                         where su.id = x.subscription_id)
      ) as r
      from public.payments x
      where x.org_id = p_org
        and (p_from is null or x.paid_on >= p_from)
        and (p_to   is null or x.paid_on <= p_to)
    ) t;

  elsif p_what = 'attendance' then
    select coalesce(jsonb_agg(r order by r ->> 'session_date'), '[]'::jsonb) into v from (
      select to_jsonb(x) || jsonb_build_object(
        'swimmer_name', (select s.full_name from public.swimmers s where s.id = x.swimmer_id),
        'group_name', (select g.name from public.groups g where g.id = x.group_id)
      ) as r
      from public.attendance x
      where x.org_id = p_org
        and (p_from is null or x.session_date >= p_from)
        and (p_to   is null or x.session_date <= p_to)
    ) t;

  elsif p_what = 'subscriptions' then
    select coalesce(jsonb_agg(r order by r ->> 'starts_on'), '[]'::jsonb) into v from (
      select to_jsonb(x) || jsonb_build_object(
        'swimmer_name', (select s.full_name from public.swimmers s where s.id = x.swimmer_id),
        'package_name', (select p.name from public.packages p where p.id = x.package_id)
      ) as r
      from public.subscriptions x
      where x.org_id = p_org
        and (p_from is null or x.starts_on >= p_from)
        and (p_to   is null or x.starts_on <= p_to)
    ) t;

  else
    raise exception 'unknown_export';
  end if;

  return v;
end $$;

revoke all on function public.export_rows(uuid, text, date, date) from public, anon;
grant execute on function public.export_rows(uuid, text, date, date) to authenticated;

-- the full backup: the same file 0042 produces, now also for a manager
create or replace function public.backup_organization(p_org uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.has_org_role(p_org, array['owner','manager']::public.org_role[]) then
    raise exception 'not_allowed_backup';
  end if;

  select jsonb_build_object(
    'exported_at', now(),
    'version', 1,
    'organization', (select to_jsonb(o) from public.organizations o where o.id = p_org),
    'branches', coalesce((select jsonb_agg(to_jsonb(x)) from public.branches x where x.org_id = p_org), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(to_jsonb(x)) from public.packages x where x.org_id = p_org), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(to_jsonb(x)) from public.groups x where x.org_id = p_org), '[]'::jsonb),
    'group_members', coalesce((select jsonb_agg(to_jsonb(x)) from public.group_members x where x.org_id = p_org), '[]'::jsonb),
    'group_sessions', coalesce((select jsonb_agg(to_jsonb(x)) from public.group_sessions x where x.org_id = p_org), '[]'::jsonb),
    'swimmers', coalesce((select jsonb_agg(to_jsonb(x)) from public.swimmers x where x.org_id = p_org), '[]'::jsonb),
    'guardians', coalesce((select jsonb_agg(to_jsonb(x)) from public.guardians x where x.org_id = p_org), '[]'::jsonb),
    'subscriptions', coalesce((select jsonb_agg(to_jsonb(x)) from public.subscriptions x where x.org_id = p_org), '[]'::jsonb),
    'attendance', coalesce((select jsonb_agg(to_jsonb(x)) from public.attendance x where x.org_id = p_org), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(x)) from public.payments x where x.org_id = p_org), '[]'::jsonb),
    'assessments', coalesce((select jsonb_agg(to_jsonb(x)) from public.assessments x where x.org_id = p_org), '[]'::jsonb),
    'org_levels', coalesce((select jsonb_agg(to_jsonb(x)) from public.org_levels x where x.org_id = p_org), '[]'::jsonb),
    'coach_hours', coalesce((select jsonb_agg(to_jsonb(x)) from public.coach_hours x where x.org_id = p_org), '[]'::jsonb),
    'payroll_adjustments', coalesce((select jsonb_agg(to_jsonb(x)) from public.payroll_adjustments x where x.org_id = p_org), '[]'::jsonb),
    'role_permissions', coalesce((select jsonb_agg(to_jsonb(x)) from public.role_permissions x where x.org_id = p_org), '[]'::jsonb),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'full_name', m.full_name, 'role', m.role, 'is_active', m.is_active)) from public.org_members m where m.org_id = p_org), '[]'::jsonb)
  ) into v;
  return v;
end $$;

revoke all on function public.backup_organization(uuid) from public, anon;
grant execute on function public.backup_organization(uuid) to authenticated;
