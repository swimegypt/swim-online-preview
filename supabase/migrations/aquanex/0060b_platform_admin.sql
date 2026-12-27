-- 0060b — a platform administrator above the clubs, and a suspension that
-- really stops a club. Uses the role values added in 0060a.

-- ---------- the platform administrator ----------
create table if not exists public.platform_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now(),
  note       text
);

alter table public.platform_admins enable row level security;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins p where p.user_id = auth.uid());
$$;
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

drop policy if exists platform_admins_read on public.platform_admins;
create policy platform_admins_read on public.platform_admins
  for select to authenticated
  using (public.is_platform_admin());

revoke all on public.platform_admins from anon;
grant select on public.platform_admins to authenticated;

-- ---------- suspension ----------
alter table public.organizations add column if not exists suspended_at timestamptz;
alter table public.organizations add column if not exists suspended_reason text;
alter table public.organizations add column if not exists suspended_by uuid;

create or replace function public.platform_set_org_suspended(
  p_org uuid, p_suspended boolean, p_reason text default null
) returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed'; end if;
  select name into v_name from public.organizations where id = p_org;
  if v_name is null then raise exception 'org_not_found'; end if;

  update public.organizations
     set suspended_at = case when p_suspended then now() else null end,
         suspended_reason = case when p_suspended then nullif(btrim(coalesce(p_reason, '')), '') else null end,
         suspended_by = case when p_suspended then auth.uid() else null end
   where id = p_org;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(),
          case when p_suspended then 'platform.suspend' else 'platform.restore' end,
          'organization', p_org,
          jsonb_build_object('reason', p_reason, 'name', v_name));
end $$;
revoke all on function public.platform_set_org_suspended(uuid, boolean, text) from public, anon;
grant execute on function public.platform_set_org_suspended(uuid, boolean, text) to authenticated;

-- ---------- a suspended club is stopped in one place ----------
-- Every policy in the product asks is_org_member() or has_org_role(). Making
-- both answer "no" for a suspended club stops reads and writes everywhere at
-- once, instead of relying on each screen to remember.
create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.org_members m
    join public.organizations o on o.id = m.org_id
    where m.org_id = p_org
      and m.user_id = auth.uid()
      and m.is_active
      and o.suspended_at is null
  );
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.org_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.org_members m
    join public.organizations o on o.id = m.org_id
    where m.org_id = p_org
      and m.user_id = auth.uid()
      and m.is_active
      and m.role = any (p_roles)
      and o.suspended_at is null
  );
$$;

-- ---------- capability defaults for the new roles ----------
create or replace function public.seed_role_permissions(p_org uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.role_permissions (org_id, role, capability, allowed)
  select p_org, r.role, c.capability,
         case
           when r.role = 'owner' then true
           when r.role = 'manager' then c.capability <> 'settings'
           when r.role = 'coach' then c.capability in ('attendance', 'messages')
           -- an independent coach runs a small roster on their own
           when r.role = 'independent_coach' then c.capability in ('attendance', 'swimmers', 'subscriptions', 'reports')
           -- a facility manager books the pool, nothing financial
           when r.role = 'facility_manager' then c.capability in ('attendance', 'reports')
           -- a competition organiser reads, never edits club money
           when r.role = 'competition_organizer' then c.capability in ('reports')
           else false
         end
  from (values ('owner'::public.org_role), ('manager'::public.org_role), ('coach'::public.org_role),
               ('independent_coach'::public.org_role), ('facility_manager'::public.org_role),
               ('competition_organizer'::public.org_role)) r(role)
  cross join (values ('attendance'), ('swimmers'), ('subscriptions'), ('payments_delete'),
                     ('reports'), ('team'), ('settings'), ('messages')) as c(capability)
  on conflict (org_id, role, capability) do nothing;
$$;

-- existing clubs pick up the new rows without losing their own edits
do $$
declare o record;
begin
  for o in select id from public.organizations loop
    perform public.seed_role_permissions(o.id);
  end loop;
end $$;

-- ---------- the platform admin is above the club guards ----------
-- Suspending a club writes to organizations, which fires the settings guard.
-- The platform admin is not a club member, so the guard would refuse it. The
-- bypass is narrow: it only skips the capability check for a platform admin,
-- and the function itself has already checked is_platform_admin().
create or replace function public.guard_capability(p_org uuid, p_cap text, p_code text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;          -- service/maintenance context
  if current_setting('aquanex.org_purge', true) = 'on' then return; end if;
  if public.is_platform_admin() then return; end if;   -- platform level, not club level
  if not public.can(p_org, p_cap) then raise exception '%', p_code; end if;
end $$;
