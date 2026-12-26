-- 0029 — the subscription's life leaves a trail the office can read.
-- Freeze, resume, extend, exhaustion, cancellation and expiry each write one row here,
-- so the inbox shows what happened without inventing a message from a parent.

create table if not exists public.subscription_events (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  swimmer_id      uuid not null references public.swimmers(id) on delete cascade,
  kind            text not null check (kind in ('frozen', 'resumed', 'extended', 'exhausted', 'cancelled', 'expired')),
  text            text not null,
  event_key       text not null,
  at              timestamptz not null default now(),
  unique (subscription_id, event_key)
);
create index if not exists subscription_events_org_idx on public.subscription_events (org_id, at desc);

alter table public.subscription_events enable row level security;

drop policy if exists se_staff on public.subscription_events;
create policy se_staff on public.subscription_events
  for select to authenticated using (public.is_org_staff(org_id));

drop policy if exists se_guardian on public.subscription_events;
create policy se_guardian on public.subscription_events
  for select to authenticated
  using (exists (select 1 from public.guardians g join public.org_members m on m.id = g.member_id
                  where g.swimmer_id = subscription_events.swimmer_id and m.user_id = auth.uid()));

grant select on public.subscription_events to authenticated;

-- the reason a package is frozen, on the one row the whole screen reads
drop function if exists public.subscription_states();
create or replace function public.subscription_states()
returns table (
  subscription_id uuid, swimmer_id uuid, status public.subscription_status,
  sessions_total integer, sessions_used integer, left integer, exhausted boolean,
  starts_on date, ends_on date, ends_on_effective date, frozen_until date, paused_days integer,
  frozen_reason text
) language sql stable security definer set search_path = public as $$
  select s.id, s.swimmer_id, s.status, s.sessions_total, s.sessions_used,
         greatest(s.sessions_total - s.sessions_used, 0),
         s.sessions_used >= s.sessions_total,
         s.starts_on, s.ends_on,
         case when s.ends_on is null then null else s.ends_on + coalesce(pd.total, 0) end,
         case when s.status = 'paused' then pd.until else null end,
         coalesce(pd.total, 0),
         case when s.status = 'paused' then pd.reason else null end
  from public.subscriptions s
  left join lateral (
    select coalesce(sum(p.days), 0)::int as total,
           max(p.ends_on) filter (where p.ends_on >= current_date) as until,
           (array_agg(p.reason order by p.starts_on desc))[1] as reason
    from public.subscription_pauses p
    where p.subscription_id = s.id and p.starts_on <= current_date
  ) pd on true
  where public.is_org_member(s.org_id);
$$;
revoke all on function public.subscription_states() from public, anon;
grant execute on function public.subscription_states() to authenticated;

-- one notice per real change; the trigger knows the before and the after
create or replace function public.note_subscription_event(
  p_sub uuid, p_kind text, p_text text, p_key text
) returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_sw uuid;
begin
  select org_id, swimmer_id into v_org, v_sw from public.subscriptions where id = p_sub;
  if v_org is null then return; end if;
  insert into public.subscription_events (org_id, subscription_id, swimmer_id, kind, text, event_key)
  values (v_org, p_sub, v_sw, p_kind, p_text, p_key)
  on conflict (subscription_id, event_key) do nothing;
end $$;

create or replace function public.trg_note_subscription()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text; v_until date; v_reason text;
begin
  select full_name into v_name from public.swimmers where id = new.swimmer_id;
  v_name := coalesce(v_name, '');

  if new.status = 'paused' and old.status is distinct from new.status then
    select p.ends_on, p.reason into v_until, v_reason from public.subscription_pauses p
     where p.subscription_id = new.id order by p.starts_on desc limit 1;
    perform public.note_subscription_event(new.id, 'frozen',
      format('تم تجميد اشتراك %s لحد %s — السبب: %s', v_name, to_char(v_until, 'DD/MM/YYYY'), coalesce(v_reason, '—')),
      'frozen:' || coalesce(v_until::text, new.id::text));
  end if;

  if new.status = 'active' and old.status = 'paused' then
    perform public.note_subscription_event(new.id, 'resumed',
      format('تم استئناف اشتراك %s', v_name), 'resumed:' || current_date::text);
  end if;

  if new.status = 'cancelled' and old.status is distinct from new.status then
    perform public.note_subscription_event(new.id, 'cancelled',
      format('تم إلغاء اشتراك %s', v_name), 'cancelled:' || current_date::text);
  end if;

  if new.ends_on is not null and old.ends_on is distinct from new.ends_on and new.ends_on > coalesce(old.ends_on, new.ends_on) then
    perform public.note_subscription_event(new.id, 'extended',
      format('تم تمديد اشتراك %s لحد %s', v_name, to_char(new.ends_on, 'DD/MM/YYYY')),
      'extended:' || new.ends_on::text);
  end if;

  if new.sessions_total > 0 and new.sessions_used >= new.sessions_total
     and old.sessions_used < old.sessions_total then
    perform public.note_subscription_event(new.id, 'exhausted',
      format('اشتراك %s خلص تمارينه (%s من %s)', v_name, new.sessions_used, new.sessions_total),
      'exhausted:' || new.sessions_total::text);
  end if;

  return new;
end $$;

drop trigger if exists trg_note_subscription on public.subscriptions;
create trigger trg_note_subscription
  after update on public.subscriptions
  for each row execute function public.trg_note_subscription();

-- expiry is a date passing, not an update: the app calls this once per load and it is idempotent
create or replace function public.catch_up_subscription_notices(p_org uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer := 0; r record;
begin
  if not public.is_org_member(p_org) then raise exception 'not_allowed'; end if;
  for r in
    select st.subscription_id, st.ends_on_effective, sw.full_name
      from public.subscription_states() st
      join public.swimmers sw on sw.id = st.swimmer_id
     where st.status = 'active'
       and st.ends_on_effective is not null
       and st.ends_on_effective < current_date
       and not st.exhausted
  loop
    perform public.note_subscription_event(r.subscription_id, 'expired',
      format('اشتراك %s انتهى بتاريخ %s', coalesce(r.full_name, ''), to_char(r.ends_on_effective, 'DD/MM/YYYY')),
      'expired:' || r.ends_on_effective::text);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.catch_up_subscription_notices(uuid) from public, anon;
grant execute on function public.catch_up_subscription_notices(uuid) to authenticated;
