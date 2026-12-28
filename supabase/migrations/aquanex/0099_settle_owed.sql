-- 0099 — owed sessions close by a named person, and the sheet remembers who and when.
--
-- A settlement writes to the row without touching the mark itself, so the charge rule has
-- to leave such an edit alone: it recomputes only when the mark (status or swimmer) changed.
-- Without that guard a settled row is flipped straight back to owed, because by then the
-- subscription is full — which is exactly what happened the first time this was tried.

create or replace function public.charge_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_sub uuid;
begin
  if tg_op = 'UPDATE' and old.status = new.status and old.swimmer_id = new.swimmer_id then
    return new;
  end if;

  if not public.attendance_costs_session(new.status) then
    new.subscription_id := null;
    new.owed := false;
    return new;
  end if;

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

  select s.id into v_sub from public.subscriptions s
   where s.swimmer_id = new.swimmer_id and s.status = 'active'
     and s.sessions_used < s.sessions_total
   order by s.starts_on asc, s.created_at asc
   limit 1;
  new.subscription_id := v_sub;
  new.owed := v_sub is null;
  return new;
end $$;
--
-- «مفيش حصة مجانا»: a session a family owes is settled only by the office's own decision,
-- only as far as there is balance, and never beyond what is owed. A smaller balance settles
-- what it can and the rest stays owed — visible, not forgotten.
--
-- The row keeps the settlement itself: who closed it and when, so the day's log can say it
-- without reading the audit trail apart.

alter table public.attendance add column if not exists settled_at timestamptz;
alter table public.attendance add column if not exists settled_by uuid references auth.users(id);

create or replace function public.api_settle_owed(p_org uuid, p_swimmer uuid, p_key text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row record;
  v_sub uuid;
  v_settled int := 0;
  v_left int;
  v_owed_before int;
  v_response jsonb;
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

  select count(*) into v_owed_before from public.attendance
   where org_id = p_org and swimmer_id = p_swimmer and owed;

  -- oldest owed session first, each one taking the oldest subscription with room.
  -- The loop ends when the balance does: a smaller balance settles what it can.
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

    -- the balance moves by the row's own trigger, not here: writing the subscription onto
    -- the session is the charge, and doing both would count the session twice
    update public.attendance
       set owed = false, subscription_id = v_sub, settled_at = now(), settled_by = auth.uid()
     where id = v_row.id and owed;          -- only a row that is still owed can be settled
    if found then v_settled := v_settled + 1; end if;
  end loop;

  select count(*) into v_left from public.attendance
   where org_id = p_org and swimmer_id = p_swimmer and owed;

  v_response := public.api_ok(jsonb_build_object(
    'owed_before', v_owed_before, 'settled', v_settled, 'remaining_owed', v_left,
    'settled_by', auth.uid(), 'settled_at', now()));
  perform public.api_store(p_org, 'settle_owed', p_key,
    jsonb_build_object('swimmer', p_swimmer), v_response);
  return v_response;
end $$;
