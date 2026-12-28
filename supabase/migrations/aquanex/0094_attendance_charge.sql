-- 0094 — a missed session still costs a session, and the balance remembers where it came from.
--
-- The academy's rules, as the club actually runs them: a session that is attended, or missed
-- without an excuse, is used up; an excused or sick absence is not. When a swimmer holds more
-- than one live subscription the session comes off the OLDEST one first. When nothing is left
-- to take it from, the row stays charged to nothing — that is a session the family owes.
--
-- The one new fact this file adds is attendance.subscription_id: which subscription paid for
-- this session. Without it a correction (absent -> excused) has to guess where to give the
-- session back, and guessing is how a child's balance drifts. With it the session returns to
-- the exact subscription it left.

-- ١) sickness is its own status, because it is corrected differently from an excuse
alter type public.attendance_status add value if not exists 'sick';

-- ٢) the session remembers the subscription it was charged to
alter table public.attendance add column if not exists subscription_id uuid references public.subscriptions(id);
create index if not exists attendance_subscription_idx on public.attendance(subscription_id);

-- a session with nothing to take it from is "مستحق": the child trained, no package paid for it.
-- Only sessions marked from now on are flagged; the club does not turn old attendance into debt.
alter table public.attendance add column if not exists owed boolean not null default false;
create index if not exists attendance_owed_idx on public.attendance(swimmer_id) where owed;

-- ٣) rows written before this migration have no link. Rebuild it the way the club counts:
--    walk each swimmer's charged sessions oldest-first, and give each one to the oldest
--    subscription whose dates cover it and which still has room. Sessions that fall outside
--    every subscription stay unlinked — those are the ones the family owes.
alter table public.attendance disable trigger user;

do $$
declare
  r record;
  v_sub uuid;
begin
  create temp table _room on commit drop as
    select s.id, s.swimmer_id, s.starts_on, s.ends_on, s.sessions_used,
           greatest(s.sessions_total - s.sessions_used, 0) as left_cap
      from public.subscriptions s;

  for r in select a.id, a.swimmer_id, a.session_date
             from public.attendance a
            where a.subscription_id is null
              and a.status in ('present', 'absent')
            order by a.swimmer_id, a.session_date, a.recorded_at, a.id
  loop
    select t.id into v_sub from _room t
     where t.swimmer_id = r.swimmer_id
       and t.left_cap > 0
       and r.session_date >= t.starts_on
       and (t.ends_on is null or r.session_date <= t.ends_on)
     order by t.starts_on, t.id
     limit 1;

    if v_sub is not null then
      update public.attendance set subscription_id = v_sub where id = r.id;
      update _room set left_cap = left_cap - 1, sessions_used = sessions_used + 1 where id = v_sub;
    end if;
  end loop;

  update public.subscriptions s set sessions_used = t.sessions_used
    from _room t where t.id = s.id and t.sessions_used <> s.sessions_used;

  drop table _room;
end $$;

alter table public.attendance enable trigger user;

-- ٤) which statuses cost a session
create or replace function public.attendance_costs_session(p_status public.attendance_status)
returns boolean language sql immutable set search_path = public as $$
  select p_status in ('present', 'absent');
$$;

-- ٥) before the row is written: decide which subscription pays for this session
create or replace function public.charge_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_sub uuid;
begin
  if not public.attendance_costs_session(new.status) then
    -- excused and sick never cost a session, so nothing is charged and nothing is owed
    new.subscription_id := null;
    new.owed := false;
    return new;
  end if;

  -- a row that is already charged keeps its subscription while that subscription still has
  -- room: moving a session between subscriptions on an unrelated edit rewrites history
  if tg_op = 'UPDATE' and old.subscription_id is not null
     and public.attendance_costs_session(old.status) then
    select s.id into v_sub from public.subscriptions s
     where s.id = old.subscription_id and s.sessions_used < s.sessions_total;
    if v_sub is not null then
      new.subscription_id := v_sub;
      new.owed := false;
      return new;
    end if;
  end if;

  -- otherwise the oldest live subscription with room, the way the club counts
  select s.id into v_sub from public.subscriptions s
   where s.swimmer_id = new.swimmer_id and s.status = 'active'
     and s.sessions_used < s.sessions_total
   order by s.starts_on asc, s.created_at asc
   limit 1;
  new.subscription_id := v_sub;
  -- nothing left anywhere: the session stands as owed until the family pays
  new.owed := v_sub is null;
  return new;
end $$;

drop trigger if exists trg_attendance_charge on public.attendance;
create trigger trg_attendance_charge before insert or update on public.attendance
  for each row execute function public.charge_attendance();

-- ٦) after the row is written: move the count by the difference, not by the event
create or replace function public.apply_attendance_to_balance()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_old_charged boolean := false;
  v_new_charged boolean := false;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    v_old_charged := public.attendance_costs_session(old.status) and old.subscription_id is not null;
  end if;
  if tg_op in ('UPDATE', 'INSERT') then
    v_new_charged := public.attendance_costs_session(new.status) and new.subscription_id is not null;
  end if;

  -- give back first, then take: a session moved between subscriptions is one out and one in
  if v_old_charged and (tg_op = 'DELETE' or not v_new_charged
                        or new.subscription_id is distinct from old.subscription_id) then
    perform set_config('aquanex.balance_auto', '1', true);
    update public.subscriptions set sessions_used = greatest(0, sessions_used - 1)
     where id = old.subscription_id;
  end if;

  if v_new_charged and (tg_op = 'INSERT' or not v_old_charged
                        or new.subscription_id is distinct from old.subscription_id) then
    perform set_config('aquanex.balance_auto', '1', true);
    update public.subscriptions set sessions_used = sessions_used + 1
     where id = new.subscription_id;
  end if;

  return null;
end $$;

-- ٧) the app may now send sickness as a status
CREATE OR REPLACE FUNCTION public.api_mark_attendance(p_org uuid, p_rows jsonb, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cached jsonb;
  v_response jsonb;
  v_count int;
  v_bad text;
  v_written int;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.is_org_staff(p_org) then return public.api_error('not_allowed'); end if;

  v_cached := public.api_lookup(p_org, 'mark_attendance', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then return public.api_error('rows_required'); end if;
  v_count := jsonb_array_length(p_rows);
  if v_count = 0 then return public.api_error('rows_required'); end if;
  if v_count > 500 then return public.api_error('too_many_rows', null, jsonb_build_object('max', 500)); end if;

  -- shapes first, so a malformed row is a coded refusal and not a cast error
  select r ->> 'group_id' into v_bad from jsonb_array_elements(p_rows) r
   where coalesce(r ->> 'group_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   limit 1;
  if v_bad is not null then return public.api_error('invalid_group_id'); end if;

  select r ->> 'swimmer_id' into v_bad from jsonb_array_elements(p_rows) r
   where coalesce(r ->> 'swimmer_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   limit 1;
  if v_bad is not null then return public.api_error('invalid_swimmer_id'); end if;

  select coalesce(r ->> 'session_date', '') into v_bad from jsonb_array_elements(p_rows) r
   where coalesce(r ->> 'session_date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   limit 1;
  if v_bad is not null then return public.api_error('invalid_session_date'); end if;

  select coalesce(r ->> 'status', '') into v_bad from jsonb_array_elements(p_rows) r
   where coalesce(r ->> 'status', '') not in ('present', 'absent', 'excused', 'sick')
   limit 1;
  if v_bad is not null then return public.api_error('invalid_status', null, jsonb_build_object('status', v_bad)); end if;

  -- and every row must belong to this club
  select r ->> 'group_id' into v_bad from jsonb_array_elements(p_rows) r
   where not exists (select 1 from public.groups g
                      where g.id = (r ->> 'group_id')::uuid and g.org_id = p_org)
   limit 1;
  if v_bad is not null then return public.api_error('group_not_found', null, jsonb_build_object('group_id', v_bad)); end if;

  select r ->> 'swimmer_id' into v_bad from jsonb_array_elements(p_rows) r
   where not exists (select 1 from public.swimmers s
                      where s.id = (r ->> 'swimmer_id')::uuid and s.org_id = p_org)
   limit 1;
  if v_bad is not null then return public.api_error('swimmer_not_found', null, jsonb_build_object('swimmer_id', v_bad)); end if;

  insert into public.attendance (org_id, group_id, swimmer_id, session_date, status, note, recorded_by)
  select p_org, (r ->> 'group_id')::uuid, (r ->> 'swimmer_id')::uuid,
         (r ->> 'session_date')::date, (r ->> 'status')::public.attendance_status,
         nullif(btrim(coalesce(r ->> 'note', '')), ''), auth.uid()
    from jsonb_array_elements(p_rows) r
  on conflict (group_id, swimmer_id, session_date) do update
    set status = excluded.status,
        note = excluded.note,
        updated_by = auth.uid(),
        updated_at = now();
  get diagnostics v_written = row_count;

  v_response := public.api_ok(jsonb_build_object('rows', v_count, 'written', v_written, 'duplicate', false));
  perform public.api_store(p_org, 'mark_attendance', p_key,
    jsonb_build_object('rows', v_count), v_response);
  return v_response;
end $function$
