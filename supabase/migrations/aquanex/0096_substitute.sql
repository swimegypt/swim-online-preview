-- 0096 — a seat that frees up today can be taken today.
--
-- When a swimmer is out, the seat he does not use belongs to the group that day, so a
-- substitute may join even when the group is full on paper. The substitute pays for his
-- own session out of his own subscription, exactly like any other swimmer, and when he
-- has nothing left the session stands as owed — «مفيش حصة مجانا».
--
-- The row remembers which session it stands in for: attendance.makeup_for.

create or replace function public.api_add_substitute(
  p_org uuid, p_group uuid, p_swimmer uuid, p_date date, p_makeup_for uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_group public.groups;
  v_capacity int;
  v_present int;
  v_out int;
  v_row public.attendance;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.is_org_staff(p_org) then return public.api_error('not_allowed'); end if;

  v_cached := public.api_lookup(p_org, 'add_substitute', p_key);
  if v_cached is not null then return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb); end if;

  select * into v_group from public.groups where id = p_group and org_id = p_org;
  if not found then return public.api_error('group_not_found'); end if;

  if not exists (select 1 from public.swimmers s where s.id = p_swimmer and s.org_id = p_org) then
    return public.api_error('swimmer_not_found');
  end if;

  if p_date is null then return public.api_error('invalid_session_date'); end if;

  -- a seat exists when the group is not full of swimmers who actually came, or when
  -- someone is out today: his seat is the one the substitute takes
  v_capacity := v_group.capacity;
  select count(*) into v_present from public.attendance a
   where a.group_id = p_group and a.session_date = p_date and a.status = 'present';
  select count(*) into v_out from public.attendance a
   where a.group_id = p_group and a.session_date = p_date
     and a.status in ('absent', 'excused', 'sick');

  if v_capacity is not null and v_present >= v_capacity and v_out = 0 then
    return public.api_error('no_seat', null, jsonb_build_object('capacity', v_capacity, 'present', v_present));
  end if;

  if p_makeup_for is not null
     and not exists (select 1 from public.attendance a
                      where a.id = p_makeup_for and a.group_id = p_group and a.session_date = p_date) then
    return public.api_error('makeup_for_not_found');
  end if;

  insert into public.attendance (org_id, group_id, swimmer_id, session_date, status, recorded_by, makeup_for)
  values (p_org, p_group, p_swimmer, p_date, 'present', auth.uid(), p_makeup_for)
  on conflict (group_id, swimmer_id, session_date) do update
    set status = 'present',
        makeup_for = coalesce(excluded.makeup_for, public.attendance.makeup_for),
        updated_by = auth.uid(),
        updated_at = now()
  returning * into v_row;

  v_response := public.api_ok(jsonb_build_object(
    'attendance_id', v_row.id,
    'swimmer_id', v_row.swimmer_id,
    'subscription_id', v_row.subscription_id,
    'owed', v_row.owed,
    'makeup_for', v_row.makeup_for,
    'duplicate', false));
  perform public.api_store(p_org, 'add_substitute', p_key,
    jsonb_build_object('group', p_group, 'swimmer', p_swimmer, 'date', p_date), v_response);
  return v_response;
end $$;

-- the sheet shows today's substitutes next to the group's own swimmers
create or replace function public.api_session_roster(p_org uuid, p_group uuid, p_date date default current_date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_group public.groups; v_rows jsonb; v_present int;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if not public.is_org_staff(p_org) then return public.api_error('not_allowed'); end if;

  select * into v_group from public.groups where id = p_group and org_id = p_org;
  if not found then return public.api_error('group_not_found'); end if;

  select coalesce(jsonb_agg(r order by (r ->> 'substitute')::boolean, r ->> 'name'), '[]'::jsonb) into v_rows
    from (
      select jsonb_build_object(
               'swimmer_id', s.id,
               'name', s.full_name,
               'substitute', m.id is null,
               'status', a.status,
               'owed', coalesce(a.owed, false),
               'subscription_id', a.subscription_id,
               'makeup_for', a.makeup_for
             ) as r
        from public.swimmers s
        left join public.group_members m
               on m.swimmer_id = s.id and m.group_id = p_group and m.left_on is null
        left join public.attendance a
               on a.group_id = p_group and a.swimmer_id = s.id and a.session_date = p_date
       where s.org_id = p_org
         and (m.id is not null or a.id is not null)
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
