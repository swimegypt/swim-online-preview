-- 0022 — the balance counter becomes trustworthy.
-- The counter stays the reference (rollovers and manual gifts are real), but:
--   * deletes and edits now move it (the actual drift bug),
--   * every manual change is recorded with who/why,
--   * the demo data is corrected once, and the correction is recorded,
--   * a read-only report shows counter vs recorded attendance per subscription.

-- ---------- 1. the counter follows the whole lifecycle of an attendance row ----------
create or replace function public.apply_attendance_to_balance()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_sub uuid;
begin
  -- a helper: charge one session to the newest active subscription that still has room
  -- refund one session from the newest active subscription that has been used
  if tg_op = 'INSERT' then
    if new.status = 'present' then
      select s.id into v_sub from public.subscriptions s
       where s.swimmer_id = new.swimmer_id and s.status = 'active' and s.sessions_used < s.sessions_total
       order by s.starts_on desc, s.created_at desc limit 1;
      if v_sub is not null then
        perform set_config('aquanex.balance_auto', '1', true);
        update public.subscriptions set sessions_used = sessions_used + 1 where id = v_sub;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.status = 'present' then
      select s.id into v_sub from public.subscriptions s
       where s.swimmer_id = old.swimmer_id and s.status = 'active' and s.sessions_used > 0
       order by s.starts_on desc, s.created_at desc limit 1;
      if v_sub is not null then
        perform set_config('aquanex.balance_auto', '1', true);
        update public.subscriptions set sessions_used = sessions_used - 1 where id = v_sub;
      end if;
    end if;
    return old;
  end if;

  -- UPDATE: a moved swimmer or a changed status both have to settle the old row first
  if old.swimmer_id <> new.swimmer_id or old.status <> new.status then
    if old.status = 'present' then
      select s.id into v_sub from public.subscriptions s
       where s.swimmer_id = old.swimmer_id and s.status = 'active' and s.sessions_used > 0
       order by s.starts_on desc, s.created_at desc limit 1;
      if v_sub is not null then
        perform set_config('aquanex.balance_auto', '1', true);
        update public.subscriptions set sessions_used = sessions_used - 1 where id = v_sub;
      end if;
    end if;
    if new.status = 'present' then
      select s.id into v_sub from public.subscriptions s
       where s.swimmer_id = new.swimmer_id and s.status = 'active' and s.sessions_used < s.sessions_total
       order by s.starts_on desc, s.created_at desc limit 1;
      if v_sub is not null then
        perform set_config('aquanex.balance_auto', '1', true);
        update public.subscriptions set sessions_used = sessions_used + 1 where id = v_sub;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_attendance_balance on public.attendance;
create trigger trg_attendance_balance
  after insert or update or delete on public.attendance
  for each row execute function public.apply_attendance_to_balance();

-- ---------- 2. every manual change of the counter is recorded ----------
create table if not exists public.subscription_adjustments (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  actor           uuid,
  before_used     integer not null,
  after_used      integer not null,
  reason          text,
  at              timestamptz not null default now()
);
create index if not exists subscription_adjustments_sub_idx on public.subscription_adjustments (subscription_id, at desc);

alter table public.subscription_adjustments enable row level security;

drop policy if exists sa_select on public.subscription_adjustments;
create policy sa_select on public.subscription_adjustments
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

create or replace function public.log_subscription_adjustment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- the attendance trigger sets this flag: automatic moves are not manual adjustments
  if coalesce(current_setting('aquanex.balance_auto', true), '') = '1' then
    return new;
  end if;
  if new.sessions_used is distinct from old.sessions_used then
    insert into public.subscription_adjustments (org_id, subscription_id, actor, before_used, after_used, reason)
    values (new.org_id, new.id, auth.uid(), old.sessions_used, new.sessions_used,
            nullif(current_setting('aquanex.adjust_reason', true), ''));
  end if;
  return new;
end $$;

drop trigger if exists trg_subscription_adjustment on public.subscriptions;
create trigger trg_subscription_adjustment
  after update on public.subscriptions
  for each row execute function public.log_subscription_adjustment();

grant select on public.subscription_adjustments to authenticated;

-- ---------- 3. the demo data is corrected once, and the correction is recorded ----------
do $$
begin
  perform set_config('aquanex.adjust_reason', 'تصحيح لمرة واحدة — 0022', true);
  update public.subscriptions s
     set sessions_used = least(s.sessions_total, (
       select count(*) from public.attendance a
        where a.swimmer_id = s.swimmer_id and a.status = 'present'
          and a.session_date >= s.starts_on
          and (s.ends_on is null or a.session_date <= s.ends_on)
     ))
   where s.status = 'active'
     and s.sessions_used <> least(s.sessions_total, (
       select count(*) from public.attendance a
        where a.swimmer_id = s.swimmer_id and a.status = 'present'
          and a.session_date >= s.starts_on
          and (s.ends_on is null or a.session_date <= s.ends_on)
     ));
  perform set_config('aquanex.adjust_reason', '', true);
end $$;

-- ---------- 4. a read-only diff report: counter vs recorded attendance ----------
create or replace function public.subscription_balance_diff()
returns table (
  swimmer_name text, subscription_id uuid, starts_on date, ends_on date,
  sessions_total integer, sessions_used integer, remaining integer,
  present_in_window integer, difference integer
) language sql stable security definer set search_path = public as $$
  select s.full_name, sub.id, sub.starts_on, sub.ends_on, sub.sessions_total, sub.sessions_used,
         sub.sessions_total - sub.sessions_used,
         (select count(*)::int from attendance a
           where a.swimmer_id = sub.swimmer_id and a.status = 'present'
             and a.session_date >= sub.starts_on
             and (sub.ends_on is null or a.session_date <= sub.ends_on)) as present_in_window,
         sub.sessions_used - (select count(*)::int from attendance a
           where a.swimmer_id = sub.swimmer_id and a.status = 'present'
             and a.session_date >= sub.starts_on
             and (sub.ends_on is null or a.session_date <= sub.ends_on)) as difference
  from public.subscriptions sub
  join public.swimmers s on s.id = sub.swimmer_id
  where sub.status = 'active'
    and public.has_org_role(sub.org_id, array['owner', 'manager']::public.org_role[])
  order by s.full_name;
$$;

revoke all on function public.subscription_balance_diff() from public, anon;
grant execute on function public.subscription_balance_diff() to authenticated;
