-- 0095 — the day itself: a report the office can read, a seat a substitute can take,
-- a make-up that remembers the session it replaces, and owed sessions that close only
-- when the office says so.
--
-- Everything here is additive; no existing row changes shape.

-- ١) a make-up session points at the session it replaces
alter table public.attendance add column if not exists makeup_for uuid references public.attendance(id);
create index if not exists attendance_makeup_idx on public.attendance(makeup_for);

-- ٢) marking attendance can carry that link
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
                      where g.id = (r ->> 'group_id')::uuid
                        and g.org_id = p_org)
   limit 1;
  if v_bad is not null then return public.api_error('group_not_found', null, jsonb_build_object('group', v_bad)); end if;

  select r ->> 'swimmer_id' into v_bad from jsonb_array_elements(p_rows) r
   where not exists (select 1 from public.swimmers s
                      where s.id = (r ->> 'swimmer_id')::uuid
                        and s.org_id = p_org)
   limit 1;
  if v_bad is not null then return public.api_error('swimmer_not_found', null, jsonb_build_object('swimmer', v_bad)); end if;

  insert into public.attendance (org_id, group_id, swimmer_id, session_date, status, note, recorded_by, makeup_for)
  select p_org, (r ->> 'group_id')::uuid, (r ->> 'swimmer_id')::uuid,
         (r ->> 'session_date')::date, (r ->> 'status')::public.attendance_status,
         nullif(btrim(coalesce(r ->> 'note', '')), ''), auth.uid(),
         nullif(btrim(coalesce(r ->> 'makeup_for', '')), '')::uuid
    from jsonb_array_elements(p_rows) r
  on conflict (group_id, swimmer_id, session_date) do update
    set status = excluded.status,
        note = excluded.note,
        makeup_for = coalesce(excluded.makeup_for, public.attendance.makeup_for),
        updated_by = auth.uid(),
        updated_at = now();
  get diagnostics v_written = row_count;

  v_response := public.api_ok(jsonb_build_object('rows', v_count, 'written', v_written, 'duplicate', false));
  perform public.api_store(p_org, 'mark_attendance', p_key,
    jsonb_build_object('rows', v_count), v_response);
  return v_response;
end $function$;

-- ٣) the day in one read: who came, who did not, who is running out, what came in.
--    The office opens this instead of adding up three screens.
create or replace function public.api_daily_report(p_org uuid, p_date date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_totals jsonb;
  v_income jsonb;
  v_groups jsonb;
  v_ending jsonb;
  v_owed jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if not public.is_org_staff(p_org) then return public.api_error('not_allowed'); end if;

  select jsonb_build_object(
           'present', count(*) filter (where a.status = 'present'),
           'absent',  count(*) filter (where a.status = 'absent'),
           'excused', count(*) filter (where a.status = 'excused'),
           'sick',    count(*) filter (where a.status = 'sick'),
           'owed',    count(*) filter (where a.owed),
           'marked',  count(*))
    into v_totals
    from public.attendance a
   where a.org_id = p_org and a.session_date = p_date;

  select jsonb_build_object('total', coalesce(sum(p.amount), 0), 'count', count(*))
    into v_income
    from public.payments p
   where p.org_id = p_org and p.paid_on = p_date;

  -- a seat is open when the group is not full of swimmers who actually came today:
  -- an absence frees the seat it would have used
  select coalesce(jsonb_agg(g_row order by g_row ->> 'name'), '[]'::jsonb) into v_groups
    from (
      select jsonb_build_object(
               'group_id', g.id,
               'name', g.name,
               'capacity', g.capacity,
               'enrolled', (select count(*) from public.group_members m
                             where m.group_id = g.id and m.left_on is null),
               'present', (select count(*) from public.attendance a
                            where a.group_id = g.id and a.session_date = p_date and a.status = 'present'),
               'absent',  (select count(*) from public.attendance a
                            where a.group_id = g.id and a.session_date = p_date and a.status = 'absent'),
               'excused', (select count(*) from public.attendance a
                            where a.group_id = g.id and a.session_date = p_date and a.status = 'excused'),
               'sick',    (select count(*) from public.attendance a
                            where a.group_id = g.id and a.session_date = p_date and a.status = 'sick'),
               'seats_free', case when g.capacity is null then null
                                  else greatest(0, g.capacity - (select count(*) from public.attendance a
                                     where a.group_id = g.id and a.session_date = p_date and a.status = 'present'))
                             end
             ) as g_row
        from public.groups g
       where g.org_id = p_org
    ) t;

  select coalesce(jsonb_agg(e_row order by e_row ->> 'ends_on'), '[]'::jsonb) into v_ending
    from (
      select jsonb_build_object(
               'subscription_id', s.id,
               'swimmer_id', s.swimmer_id,
               'swimmer', sw.full_name,
               'sessions_total', s.sessions_total,
               'sessions_used', s.sessions_used,
               'remaining', greatest(0, s.sessions_total - s.sessions_used),
               'ends_on', s.ends_on
             ) as e_row
        from public.subscriptions s
        join public.swimmers sw on sw.id = s.swimmer_id
       where s.org_id = p_org and s.status = 'active'
         and (greatest(0, s.sessions_total - s.sessions_used) <= 2
              or (s.ends_on is not null and s.ends_on <= p_date + 7))
    ) t;

  select coalesce(jsonb_agg(o_row order by o_row ->> 'swimmer'), '[]'::jsonb) into v_owed
    from (
      select jsonb_build_object('swimmer_id', a.swimmer_id, 'swimmer', sw.full_name, 'owed', count(*)) as o_row
        from public.attendance a
        join public.swimmers sw on sw.id = a.swimmer_id
       where a.org_id = p_org and a.owed
       group by a.swimmer_id, sw.full_name
    ) t;

  return public.api_ok(jsonb_build_object(
    'date', p_date, 'totals', v_totals, 'income', v_income,
    'groups', v_groups, 'ending_soon', v_ending, 'owed', v_owed));
end $$;

-- ٤) owed sessions close only by the office's own confirmation, and only as far as there
--    is balance: "مفيش حصه مجانا" — a smaller balance settles what it can, the rest stays owed
create or replace function public.api_settle_owed(p_org uuid, p_swimmer uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb; v_row record; v_sub uuid; v_settled int := 0; v_left int; v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'settle_owed', p_key);
  if v_cached is not null then return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb); end if;

  if not exists (select 1 from public.swimmers where id = p_swimmer and org_id = p_org) then
    return public.api_error('swimmer_not_found');
  end if;

  -- oldest owed session first, each one taking the oldest subscription with room
  for v_row in select a.id from public.attendance a
                where a.org_id = p_org and a.swimmer_id = p_swimmer and a.owed
                order by a.session_date, a.recorded_at, a.id
  loop
    select s.id into v_sub from public.subscriptions s
     where s.org_id = p_org and s.swimmer_id = p_swimmer and s.status = 'active'
       and s.sessions_used < s.sessions_total
     order by s.starts_on, s.created_at
     limit 1;
    exit when v_sub is null;

    perform set_config('aquanex.balance_auto', '1', true);
    update public.subscriptions set sessions_used = sessions_used + 1 where id = v_sub;
    update public.attendance set owed = false, subscription_id = v_sub where id = v_row.id;
    v_settled := v_settled + 1;
  end loop;

  select count(*) into v_left from public.attendance
   where org_id = p_org and swimmer_id = p_swimmer and owed;

  v_response := public.api_ok(jsonb_build_object('settled', v_settled, 'remaining_owed', v_left));
  perform public.api_store(p_org, 'settle_owed', p_key,
    jsonb_build_object('swimmer', p_swimmer), v_response);
  return v_response;
end $$;

-- ٥) who a substitute may join today: the group, its seats, and the swimmers already
--    marked for that date, so the screen can show a freed seat instead of a full group
create or replace function public.api_session_roster(p_org uuid, p_group uuid, p_date date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_group public.groups; v_rows jsonb; v_present int;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if not public.is_org_staff(p_org) then return public.api_error('not_allowed'); end if;

  select * into v_group from public.groups where id = p_group and org_id = p_org;
  if not found then return public.api_error('group_not_found'); end if;

  select coalesce(jsonb_agg(r order by r ->> 'name'), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object(
               'swimmer_id', m.swimmer_id,
               'name', s.full_name,
               'status', a.status,
               'owed', coalesce(a.owed, false),
               'subscription_id', a.subscription_id,
               'makeup_for', a.makeup_for
             ) as r
        from public.group_members m
        join public.swimmers s on s.id = m.swimmer_id
        left join public.attendance a
               on a.group_id = m.group_id and a.swimmer_id = m.swimmer_id and a.session_date = p_date
       where m.group_id = p_group and m.left_on is null
    ) t;

  select count(*) into v_present from public.attendance
   where group_id = p_group and session_date = p_date and status = 'present';

  return public.api_ok(jsonb_build_object(
    'group_id', v_group.id, 'name', v_group.name, 'capacity', v_group.capacity,
    'present', v_present,
    'seats_free', case when v_group.capacity is null then null
                       else greatest(0, v_group.capacity - v_present) end,
    'roster', v_rows));
end $$;
