-- 0028 — the settings an academy actually runs on: when each branch is open, how many people
-- it holds, what each role is allowed to do, and how long a session lasts by default.

-- 1) branch hours ----------------------------------------------------------------------
create table if not exists public.branch_hours (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  branch_id uuid not null references public.branches(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null,
  created_at timestamptz not null default now(),
  unique (branch_id, weekday),
  check (closes_at > opens_at)
);

alter table public.branch_hours enable row level security;
grant select, insert, update, delete on public.branch_hours to authenticated;

drop policy if exists bh_select on public.branch_hours;
create policy bh_select on public.branch_hours
  for select to authenticated using (public.is_org_member(org_id));

drop policy if exists bh_write on public.branch_hours;
create policy bh_write on public.branch_hours
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- 2) how many swimmers a branch is built for -------------------------------------------
alter table public.branches add column if not exists capacity integer;

-- 3) how long a session lasts unless the group says otherwise --------------------------
alter table public.organizations add column if not exists session_minutes integer not null default 45;

-- 4) what each role may do -------------------------------------------------------------
-- the role checks in RLS stay as they are: this table drives the interface and the new
-- RPCs, and it starts from exactly today's behaviour so nothing changes until someone
-- opens the screen and moves a switch.
create table if not exists public.role_permissions (
  org_id uuid not null references public.organizations(id) on delete cascade,
  role public.org_role not null,
  capability text not null,
  allowed boolean not null default true,
  updated_at timestamptz not null default now(),
  primary key (org_id, role, capability)
);

alter table public.role_permissions enable row level security;
grant select, insert, update, delete on public.role_permissions to authenticated;

drop policy if exists rp_select on public.role_permissions;
create policy rp_select on public.role_permissions
  for select to authenticated using (public.is_org_member(org_id));

drop policy if exists rp_write on public.role_permissions;
create policy rp_write on public.role_permissions
  for all to authenticated
  using (public.has_org_role(org_id, array['owner']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner']::public.org_role[]));

create or replace function public.seed_role_permissions(p_org uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.role_permissions (org_id, role, capability, allowed)
  select p_org, r.role, c.capability, c.default_allowed
  from (values ('owner'::public.org_role), ('manager'::public.org_role), ('coach'::public.org_role)) r(role)
  cross join (values
    ('attendance', true),
    ('swimmers', true),
    ('subscriptions', true),
    ('payments_delete', true),
    ('reports', true),
    ('team', true),
    ('settings', true),
    ('messages', true)
  ) as c(capability, default_allowed)
  where r.role = 'owner'
  on conflict (org_id, role, capability) do nothing;

  insert into public.role_permissions (org_id, role, capability, allowed)
  select p_org, r.role, c.capability,
         case
           when r.role = 'manager' then true
           when r.role = 'coach' then c.capability in ('attendance', 'swimmers', 'messages')
           else false
         end
  from (values ('manager'::public.org_role), ('coach'::public.org_role)) r(role)
  cross join (values ('attendance'), ('swimmers'), ('subscriptions'), ('payments_delete'),
                     ('reports'), ('team'), ('settings'), ('messages')) as c(capability)
  on conflict (org_id, role, capability) do nothing;
$$;

revoke all on function public.seed_role_permissions(uuid) from public, anon;
grant execute on function public.seed_role_permissions(uuid) to authenticated;

-- an org that already exists gets today's defaults the first time it is read
create or replace function public.my_roles(p_org uuid)
returns public.org_role[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(m.role), '{}'::public.org_role[])
  from public.org_members m
  where m.org_id = p_org and m.user_id = auth.uid() and m.is_active;
$$;

revoke all on function public.my_roles(uuid) from public, anon;
grant execute on function public.my_roles(uuid) to authenticated;

create or replace function public.my_permissions(p_org uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(rp.capability, rp.allowed), '{}'::jsonb)
  from public.role_permissions rp
  where rp.org_id = p_org
    and rp.role = any(public.my_roles(p_org));
$$;

revoke all on function public.my_permissions(uuid) from public, anon;
grant execute on function public.my_permissions(uuid) to authenticated;

create or replace function public.set_role_permission(p_org uuid, p_role public.org_role, p_capability text, p_allowed boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  insert into public.role_permissions (org_id, role, capability, allowed, updated_at)
  values (p_org, p_role, p_capability, p_allowed, now())
  on conflict (org_id, role, capability) do update set allowed = excluded.allowed, updated_at = now();
end $$;

revoke all on function public.set_role_permission(uuid, public.org_role, text, boolean) from public, anon;
grant execute on function public.set_role_permission(uuid, public.org_role, text, boolean) to authenticated;

-- the capability check itself: the same question the interface asks, answered on the server
create or replace function public.can(p_org uuid, p_capability text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select bool_or(rp.allowed)
    from public.role_permissions rp
    where rp.org_id = p_org
      and rp.capability = p_capability
      and rp.role = any(public.my_roles(p_org))
  ), false);
$$;

revoke all on function public.can(uuid, text) from public, anon;
grant execute on function public.can(uuid, text) to authenticated;

-- the subscription edit door now asks it too, so a switch that is off is really off
create or replace function public.adjust_subscription(
  p_id uuid, p_total integer, p_used integer, p_status text, p_ends_on date, p_reason text
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select org_id into v_org from public.subscriptions where id = p_id;
  if v_org is null then raise exception 'subscription_not_found'; end if;
  if not public.has_org_role(v_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if not public.can(v_org, 'subscriptions') then raise exception 'not_allowed'; end if;
  perform set_config('aquanex.adjust_reason', coalesce(nullif(btrim(p_reason), ''), 'تعديل يدوي'), true);
  update public.subscriptions
     set sessions_total = greatest(p_total, 0),
         sessions_used  = least(greatest(p_used, 0), greatest(p_total, 0)),
         status         = p_status::public.subscription_status,
         ends_on        = p_ends_on
   where id = p_id;
end $$;

revoke all on function public.adjust_subscription(uuid, integer, integer, text, date, text) from public, anon;
grant execute on function public.adjust_subscription(uuid, integer, integer, text, date, text) to authenticated;

-- every existing organisation starts from today's behaviour, once
do $$
declare r record;
begin
  for r in select id from public.organizations loop
    perform public.seed_role_permissions(r.id);
  end loop;
end $$;
