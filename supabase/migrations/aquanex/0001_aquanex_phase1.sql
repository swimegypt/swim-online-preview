-- AQUANEX — phase 1 schema
-- Additive only: nothing existing in this project is dropped or altered.
-- Every table is multi-tenant from the first row: org_id is NOT NULL and the
-- policies read membership through public.has_org_role / public.is_org_member.

begin;

-- ---------------------------------------------------------------- types ----
do $$ begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'org_role') then
    create type public.org_role as enum ('owner', 'manager', 'coach', 'parent', 'swimmer');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'attendance_status') then
    create type public.attendance_status as enum ('present', 'absent', 'excused');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'payment_method') then
    create type public.payment_method as enum ('cash', 'transfer');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'subscription_status') then
    create type public.subscription_status as enum ('active', 'expired', 'cancelled');
  end if;
end $$;

-- --------------------------------------------------------------- tables ----
create table if not exists public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 2 and 120),
  slug        text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,40}$'),
  country     text,
  timezone    text not null default 'Africa/Cairo',
  locale      text not null default 'ar' check (locale in ('ar', 'en')),
  created_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default now()
);

create table if not exists public.org_members (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        public.org_role not null,
  full_name   text,
  phone       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, user_id, role)
);
create index if not exists org_members_user_idx on public.org_members (user_id) where is_active;
create index if not exists org_members_org_idx on public.org_members (org_id) where is_active;

create table if not exists public.branches (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 120),
  address     text,
  phone       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, name)
);

create table if not exists public.groups (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  branch_id     uuid not null references public.branches(id) on delete restrict,
  name          text not null check (length(btrim(name)) between 1 and 120),
  level         text,
  capacity      integer not null check (capacity between 1 and 500),
  coach_member_id uuid references public.org_members(id) on delete set null,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (org_id, branch_id, name)
);
create index if not exists groups_org_idx on public.groups (org_id);

-- weekly schedule: one row per recurring slot
create table if not exists public.group_sessions (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  group_id     uuid not null references public.groups(id) on delete cascade,
  day_of_week  smallint not null check (day_of_week between 0 and 6), -- 0 = Sunday
  starts_at    time not null,
  ends_at      time not null,
  check (ends_at > starts_at),
  unique (group_id, day_of_week, starts_at)
);

create table if not exists public.swimmers (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  branch_id   uuid references public.branches(id) on delete set null,
  user_id     uuid references auth.users(id) on delete set null, -- optional own login
  full_name   text not null check (length(btrim(full_name)) between 2 and 120),
  birth_date  date check (birth_date is null or birth_date > '1990-01-01'),
  gender      text check (gender in ('male', 'female')),
  level       text,
  medical_notes text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists swimmers_org_idx on public.swimmers (org_id);

create table if not exists public.guardians (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  swimmer_id  uuid not null references public.swimmers(id) on delete cascade,
  member_id   uuid not null references public.org_members(id) on delete cascade,
  relation    text not null check (relation in ('mother', 'father', 'guardian')),
  is_primary  boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (swimmer_id, member_id)
);

create table if not exists public.group_members (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  group_id    uuid not null references public.groups(id) on delete cascade,
  swimmer_id  uuid not null references public.swimmers(id) on delete cascade,
  joined_on   date not null default current_date,
  left_on     date,
  check (left_on is null or left_on >= joined_on),
  unique (group_id, swimmer_id)
);

create table if not exists public.attendance (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  group_id     uuid not null references public.groups(id) on delete cascade,
  swimmer_id   uuid not null references public.swimmers(id) on delete cascade,
  session_date date not null,
  status       public.attendance_status not null,
  note         text,
  recorded_by  uuid not null references auth.users(id),
  recorded_at  timestamptz not null default now(),
  updated_by   uuid references auth.users(id),
  updated_at   timestamptz,
  unique (group_id, swimmer_id, session_date)
);
create index if not exists attendance_swimmer_idx on public.attendance (swimmer_id, session_date desc);
create index if not exists attendance_org_date_idx on public.attendance (org_id, session_date desc);

create table if not exists public.packages (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  name          text not null check (length(btrim(name)) between 1 and 120),
  sessions_count integer not null check (sessions_count between 1 and 400),
  price         numeric(10,2) not null check (price >= 0),
  validity_days integer check (validity_days is null or validity_days between 1 and 730),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (org_id, name)
);

create table if not exists public.subscriptions (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  swimmer_id     uuid not null references public.swimmers(id) on delete cascade,
  package_id     uuid not null references public.packages(id) on delete restrict,
  sessions_total integer not null check (sessions_total >= 0),
  sessions_used  integer not null default 0 check (sessions_used >= 0),
  starts_on      date not null default current_date,
  ends_on        date,
  status         public.subscription_status not null default 'active',
  created_by     uuid not null references auth.users(id),
  created_at     timestamptz not null default now(),
  check (sessions_used <= sessions_total),
  check (ends_on is null or ends_on >= starts_on)
);
create index if not exists subscriptions_swimmer_idx on public.subscriptions (swimmer_id, status);

-- manual payments only: cash or transfer, recorded by a person, no gateway
create table if not exists public.payments (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  swimmer_id      uuid not null references public.swimmers(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  amount          numeric(10,2) not null check (amount > 0),
  method          public.payment_method not null,
  paid_on         date not null default current_date,
  reference       text,
  note            text,
  recorded_by     uuid not null references auth.users(id),
  created_at      timestamptz not null default now()
);
create index if not exists payments_swimmer_idx on public.payments (swimmer_id, paid_on desc);

create table if not exists public.audit_events (
  id         bigserial primary key,
  org_id     uuid not null references public.organizations(id) on delete cascade,
  actor      uuid,
  action     text not null,
  entity     text not null,
  entity_id  uuid,
  detail     jsonb,
  at         timestamptz not null default now()
);
create index if not exists audit_org_at_idx on public.audit_events (org_id, at desc);

-- ------------------------------------------------------------ functions ----
create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.org_members m
     where m.org_id = p_org and m.user_id = auth.uid() and m.is_active
  );
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.org_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.org_members m
     where m.org_id = p_org and m.user_id = auth.uid() and m.is_active and m.role = any (p_roles)
  );
$$;

create or replace function public.is_org_staff(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_org_role(p_org, array['owner', 'manager', 'coach']::public.org_role[]);
$$;

create or replace function public.is_guardian_of(p_swimmer uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.guardians g
      join public.org_members m on m.id = g.member_id
     where g.swimmer_id = p_swimmer and m.user_id = auth.uid() and m.is_active
  );
$$;

create or replace function public.is_swimmer_user(p_swimmer uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.swimmers s where s.id = p_swimmer and s.user_id = auth.uid()
  );
$$;

-- one call that creates the organization and its first owner atomically
create or replace function public.create_organization(p_name text, p_slug text, p_locale text default 'ar')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_name is null or length(btrim(p_name)) < 2 then
    raise exception 'org_name_invalid' using errcode = '22023';
  end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{2,40}$' then
    raise exception 'org_slug_invalid' using errcode = '22023';
  end if;
  if p_locale is not null and p_locale not in ('ar', 'en') then
    raise exception 'org_locale_invalid' using errcode = '22023';
  end if;
  if exists (select 1 from public.organizations o where o.slug = p_slug) then
    raise exception 'org_slug_taken' using errcode = '23505';
  end if;

  insert into public.organizations (name, slug, locale, created_by)
  values (btrim(p_name), p_slug, coalesce(p_locale, 'ar'), v_uid)
  returning id into v_org;

  insert into public.org_members (org_id, user_id, role)
  values (v_org, v_uid, 'owner');

  return v_org;
end $$;

-- group capacity is a database rule, not a UI rule
create or replace function public.enforce_group_capacity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_capacity integer;
  v_taken    integer;
begin
  select g.capacity into v_capacity from public.groups g where g.id = new.group_id;
  if v_capacity is null then
    raise exception 'group_not_found' using errcode = '23503';
  end if;
  select count(*) into v_taken
    from public.group_members gm
   where gm.group_id = new.group_id and gm.left_on is null;
  if v_taken >= v_capacity then
    raise exception 'group_full' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists trg_group_capacity on public.group_members;
create trigger trg_group_capacity
  before insert on public.group_members
  for each row when (new.left_on is null)
  execute function public.enforce_group_capacity();

-- attendance always carries the real recorder, never a client-supplied id
create or replace function public.stamp_attendance()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.recorded_by := auth.uid();
    new.recorded_at := now();
    new.updated_by := null;
    new.updated_at := null;
  else
    new.recorded_by := old.recorded_by;
    new.recorded_at := old.recorded_at;
    new.updated_by := auth.uid();
    new.updated_at := now();
  end if;
  return new;
end $$;

drop trigger if exists trg_attendance_stamp on public.attendance;
create trigger trg_attendance_stamp
  before insert or update on public.attendance
  for each row execute function public.stamp_attendance();

-- a present session spends one session from the swimmer's active subscription
create or replace function public.apply_attendance_to_balance()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_sub uuid;
begin
  if tg_op = 'INSERT' then
    if new.status = 'present' then
      select s.id into v_sub from public.subscriptions s
       where s.swimmer_id = new.swimmer_id and s.status = 'active'
         and s.sessions_used < s.sessions_total
       order by s.starts_on desc limit 1;
      if v_sub is not null then
        update public.subscriptions set sessions_used = sessions_used + 1 where id = v_sub;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and new.status <> old.status then
    if new.status = 'present' then
      select s.id into v_sub from public.subscriptions s
       where s.swimmer_id = new.swimmer_id and s.status = 'active'
         and s.sessions_used < s.sessions_total
       order by s.starts_on desc limit 1;
      if v_sub is not null then
        update public.subscriptions set sessions_used = sessions_used + 1 where id = v_sub;
      end if;
    elsif old.status = 'present' then
      select s.id into v_sub from public.subscriptions s
       where s.swimmer_id = new.swimmer_id and s.sessions_used > 0
       order by s.starts_on desc limit 1;
      if v_sub is not null then
        update public.subscriptions set sessions_used = sessions_used - 1 where id = v_sub;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_attendance_balance on public.attendance;
create trigger trg_attendance_balance
  after insert or update on public.attendance
  for each row execute function public.apply_attendance_to_balance();

-- audit trail for the operations that touch money or access
create or replace function public.write_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_id  uuid;
begin
  if tg_op = 'DELETE' then
    v_org := old.org_id; v_id := old.id;
  else
    v_org := new.org_id; v_id := new.id;
  end if;
  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, null);
  return null;
end $$;

drop trigger if exists trg_audit_payments on public.payments;
create trigger trg_audit_payments
  after insert or update or delete on public.payments
  for each row execute function public.write_audit();

drop trigger if exists trg_audit_subscriptions on public.subscriptions;
create trigger trg_audit_subscriptions
  after insert or update or delete on public.subscriptions
  for each row execute function public.write_audit();

drop trigger if exists trg_audit_org_members on public.org_members;
create trigger trg_audit_org_members
  after insert or update or delete on public.org_members
  for each row execute function public.write_audit();

-- ------------------------------------------------------------------ RLS ----
alter table public.organizations   enable row level security;
alter table public.org_members     enable row level security;
alter table public.branches        enable row level security;
alter table public.groups          enable row level security;
alter table public.group_sessions  enable row level security;
alter table public.swimmers        enable row level security;
alter table public.guardians       enable row level security;
alter table public.group_members   enable row level security;
alter table public.attendance      enable row level security;
alter table public.packages        enable row level security;
alter table public.subscriptions   enable row level security;
alter table public.payments        enable row level security;
alter table public.audit_events    enable row level security;

revoke all on public.organizations, public.org_members, public.branches, public.groups,
  public.group_sessions, public.swimmers, public.guardians, public.group_members,
  public.attendance, public.packages, public.subscriptions, public.payments,
  public.audit_events from anon;

grant select, insert, update, delete on public.organizations, public.org_members, public.branches,
  public.groups, public.group_sessions, public.swimmers, public.guardians, public.group_members,
  public.attendance, public.packages, public.subscriptions, public.payments
  to authenticated;
grant select on public.audit_events to authenticated;
grant usage, select on sequence public.audit_events_id_seq to authenticated;

-- organizations
drop policy if exists org_select on public.organizations;
create policy org_select on public.organizations
  for select to authenticated using (public.is_org_member(id));

drop policy if exists org_update on public.organizations;
create policy org_update on public.organizations
  for update to authenticated
  using (public.has_org_role(id, array['owner']::public.org_role[]))
  with check (public.has_org_role(id, array['owner']::public.org_role[]));

-- org_members: people see their own row; owners and managers see the org roster
drop policy if exists om_select on public.org_members;
create policy om_select on public.org_members
  for select to authenticated
  using (user_id = auth.uid()
         or public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists om_insert on public.org_members;
create policy om_insert on public.org_members
  for insert to authenticated
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists om_update on public.org_members;
create policy om_update on public.org_members
  for update to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists om_delete on public.org_members;
create policy om_delete on public.org_members
  for delete to authenticated
  using (public.has_org_role(org_id, array['owner']::public.org_role[]));

-- branches
drop policy if exists br_select on public.branches;
create policy br_select on public.branches
  for select to authenticated using (public.is_org_member(org_id));

drop policy if exists br_write on public.branches;
create policy br_write on public.branches
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- groups
drop policy if exists gr_select on public.groups;
create policy gr_select on public.groups
  for select to authenticated using (public.is_org_member(org_id));

drop policy if exists gr_write on public.groups;
create policy gr_write on public.groups
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- group_sessions
drop policy if exists gs_select on public.group_sessions;
create policy gs_select on public.group_sessions
  for select to authenticated using (public.is_org_member(org_id));

drop policy if exists gs_write on public.group_sessions;
create policy gs_write on public.group_sessions
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- swimmers: staff of the org, the swimmer's own login, and their guardians
drop policy if exists sw_select on public.swimmers;
create policy sw_select on public.swimmers
  for select to authenticated
  using (public.is_org_staff(org_id)
         or user_id = auth.uid()
         or public.is_guardian_of(id));

drop policy if exists sw_insert on public.swimmers;
create policy sw_insert on public.swimmers
  for insert to authenticated
  with check (public.is_org_staff(org_id));

drop policy if exists sw_update on public.swimmers;
create policy sw_update on public.swimmers
  for update to authenticated
  using (public.is_org_staff(org_id))
  with check (public.is_org_staff(org_id));

drop policy if exists sw_delete on public.swimmers;
create policy sw_delete on public.swimmers
  for delete to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- guardians
drop policy if exists gu_select on public.guardians;
create policy gu_select on public.guardians
  for select to authenticated
  using (public.is_org_staff(org_id)
         or exists (select 1 from public.org_members m
                     where m.id = member_id and m.user_id = auth.uid()));

drop policy if exists gu_write on public.guardians;
create policy gu_write on public.guardians
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- group_members
drop policy if exists gm_select on public.group_members;
create policy gm_select on public.group_members
  for select to authenticated
  using (public.is_org_staff(org_id) or public.is_guardian_of(swimmer_id) or public.is_swimmer_user(swimmer_id));

drop policy if exists gm_write on public.group_members;
create policy gm_write on public.group_members
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- attendance: coaches record it; families read their own swimmer's record
drop policy if exists at_select on public.attendance;
create policy at_select on public.attendance
  for select to authenticated
  using (public.is_org_staff(org_id) or public.is_guardian_of(swimmer_id) or public.is_swimmer_user(swimmer_id));

drop policy if exists at_insert on public.attendance;
create policy at_insert on public.attendance
  for insert to authenticated
  with check (public.is_org_staff(org_id));

drop policy if exists at_update on public.attendance;
create policy at_update on public.attendance
  for update to authenticated
  using (public.is_org_staff(org_id))
  with check (public.is_org_staff(org_id));

-- packages
drop policy if exists pk_select on public.packages;
create policy pk_select on public.packages
  for select to authenticated using (public.is_org_member(org_id));

drop policy if exists pk_write on public.packages;
create policy pk_write on public.packages
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- subscriptions
drop policy if exists su_select on public.subscriptions;
create policy su_select on public.subscriptions
  for select to authenticated
  using (public.is_org_staff(org_id) or public.is_guardian_of(swimmer_id) or public.is_swimmer_user(swimmer_id));

drop policy if exists su_insert on public.subscriptions;
create policy su_insert on public.subscriptions
  for insert to authenticated
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists su_update on public.subscriptions;
create policy su_update on public.subscriptions
  for update to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- payments: families see their child's payments, only owners and managers record them
drop policy if exists pa_select on public.payments;
create policy pa_select on public.payments
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
         or public.is_guardian_of(swimmer_id) or public.is_swimmer_user(swimmer_id));

drop policy if exists pa_insert on public.payments;
create policy pa_insert on public.payments
  for insert to authenticated
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
              and recorded_by = auth.uid());

drop policy if exists pa_update on public.payments;
create policy pa_update on public.payments
  for update to authenticated
  using (public.has_org_role(org_id, array['owner']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner']::public.org_role[]));

-- audit
drop policy if exists au_select on public.audit_events;
create policy au_select on public.audit_events
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

commit;
