-- 0026 — a subscription has a life: it can be frozen, extended, and it ends by itself.
-- Until now the only way to move an end date was editing numbers by hand, and a package that
-- ran out kept saying "active" until somebody noticed.

-- 1) the fourth state ---------------------------------------------------------------------
alter type public.subscription_status add value if not exists 'paused';

-- 2) every freeze is a row, so extending is computed and not typed ------------------------
create table if not exists public.subscription_pauses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  days integer not null check (days > 0),
  reason text not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

alter table public.subscription_pauses enable row level security;
grant select, insert, update, delete on public.subscription_pauses to authenticated;

drop policy if exists sp_select on public.subscription_pauses;
create policy sp_select on public.subscription_pauses
  for select to authenticated using (public.is_org_member(org_id));

drop policy if exists sp_write on public.subscription_pauses;
create policy sp_write on public.subscription_pauses
  for all to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- the reason is mandatory, at the table as well as in the form
alter table public.subscription_pauses drop constraint if exists subscription_pauses_reason_check;
alter table public.subscription_pauses add constraint subscription_pauses_reason_check
  check (length(btrim(reason)) >= 3);

-- 3) one reading of a subscription, used by every screen --------------------------------
create or replace function public.subscription_state(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (select * from public.subscriptions where id = p_id),
  paused_days as (
    select coalesce(sum(p.days), 0)::int as total,
           max(p.ends_on) filter (where p.ends_on >= current_date) as until
    from public.subscription_pauses p
    where p.subscription_id = p_id and p.starts_on <= current_date
  )
  select jsonb_build_object(
    'id', s.id,
    'status', s.status,
    'sessions_total', s.sessions_total,
    'sessions_used', s.sessions_used,
    'left', greatest(s.sessions_total - s.sessions_used, 0),
    'exhausted', s.sessions_used >= s.sessions_total,
    'starts_on', s.starts_on,
    'ends_on', s.ends_on,
    'paused_days', (select total from paused_days),
    -- a freeze pushes the end by exactly the days it took, never by a hand-typed number
    'ends_on_effective', case when s.ends_on is null then null
                              else s.ends_on + (select total from paused_days) end,
    'frozen_until', case when s.status = 'paused' then (select until from paused_days) else null end
  )
  from s;
$$;

revoke all on function public.subscription_state(uuid) from public, anon;
grant execute on function public.subscription_state(uuid) to authenticated;

-- 4) the end that moves by itself ---------------------------------------------------------
-- no pg_cron on this project, so the sweep is called when the app opens: a paused package
-- whose freeze is over comes back, and a package whose end has passed becomes expired.
create or replace function public.sweep_subscriptions()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_resumed int := 0;
  v_expired int := 0;
begin
  perform set_config('aquanex.balance_auto', '1', true);

  update public.subscriptions s
     set status = 'active'
   where s.status = 'paused'
     and not exists (select 1 from public.subscription_pauses p
                      where p.subscription_id = s.id and p.ends_on >= current_date);
  get diagnostics v_resumed = row_count;

  update public.subscriptions s
     set status = 'expired'
   where s.status = 'active'
     and s.ends_on is not null
     and s.ends_on + coalesce((select sum(p.days)::int from public.subscription_pauses p
                                where p.subscription_id = s.id), 0) < current_date;
  get diagnostics v_expired = row_count;

  return v_resumed + v_expired;
end $$;

revoke all on function public.sweep_subscriptions() from public, anon;
grant execute on function public.sweep_subscriptions() to authenticated;

-- 5) the actions, all through one door ----------------------------------------------------
create or replace function public.subscription_action(
  p_id uuid, p_action text, p_days integer default null,
  p_ends_on date default null, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_pause uuid;
  v_ends date;
begin
  select org_id into v_org from public.subscriptions where id = p_id;
  if v_org is null then raise exception 'subscription_not_found'; end if;
  if not public.has_org_role(v_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if length(v_reason) < 3 then raise exception 'reason_required'; end if;

  perform set_config('aquanex.adjust_reason', v_reason, true);

  if p_action = 'freeze' then
    if coalesce(p_days, 0) <= 0 then raise exception 'days_required'; end if;
    insert into public.subscription_pauses (org_id, subscription_id, starts_on, ends_on, days, reason, created_by)
    values (v_org, p_id, current_date, current_date + p_days, p_days, v_reason, auth.uid())
    returning id into v_pause;
    update public.subscriptions set status = 'paused' where id = p_id;

  elsif p_action = 'resume' then
    -- the freeze ends today, and only the days that actually passed are counted
    update public.subscription_pauses p
       set ends_on = current_date,
           days = greatest(current_date - p.starts_on, 1)
     where p.id = (select id from public.subscription_pauses
                    where subscription_id = p_id and ends_on >= current_date
                    order by starts_on desc limit 1);
    update public.subscriptions set status = 'active' where id = p_id;

  elsif p_action = 'extend' then
    select ends_on into v_ends from public.subscriptions where id = p_id;
    update public.subscriptions
       set ends_on = coalesce(p_ends_on, v_ends + coalesce(p_days, 0), current_date + coalesce(p_days, 0))
     where id = p_id;

  elsif p_action = 'cancel' then
    update public.subscriptions set status = 'cancelled' where id = p_id;

  elsif p_action = 'reactivate' then
    update public.subscriptions set status = 'active' where id = p_id;

  else
    raise exception 'unknown_action';
  end if;

  return public.subscription_state(p_id);
end $$;

revoke all on function public.subscription_action(uuid, text, integer, date, text) from public, anon;
grant execute on function public.subscription_action(uuid, text, integer, date, text) to authenticated;

-- 6) the adjustment log carries what kind of move it was ---------------------------------
alter table public.subscription_adjustments add column if not exists action text;
