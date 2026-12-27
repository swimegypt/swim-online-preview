-- 0067 — attendance and the team, on the same contract.
--
-- Attendance is the highest-volume write in the app, so it is the one most
-- likely to be retried: a whole sheet goes in one call, one key, and a retry
-- rewrites the same rows instead of doubling them. The team operations are the
-- ones that decide who can do what, so they are owner/manager work and the
-- server refuses the two moves that would leave a club without an owner.

-- ---------- a sheet of attendance ----------
create or replace function public.api_mark_attendance(
  p_org uuid, p_rows jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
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
   where coalesce(r ->> 'status', '') not in ('present', 'absent', 'excused')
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
end $$;
revoke all on function public.api_mark_attendance(uuid, jsonb, text) from public, anon;
grant execute on function public.api_mark_attendance(uuid, jsonb, text) to authenticated;

-- ---------- clearing a wrong day ----------
create or replace function public.api_clear_attendance_day(
  p_org uuid, p_group uuid, p_date date, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_response jsonb;
  v_rows int;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'clear_attendance_day', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if not exists (select 1 from public.groups g where g.id = p_group and g.org_id = p_org) then
    return public.api_error('group_not_found');
  end if;
  if p_date is null then return public.api_error('invalid_session_date'); end if;

  begin
    v_rows := public.attendance_clear_day(p_group, p_date);
  exception when others then
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'clear_failed'));
  end;

  v_response := public.api_ok(jsonb_build_object('cleared', v_rows, 'duplicate', false));
  perform public.api_store(p_org, 'clear_attendance_day', p_key,
    jsonb_build_object('group_id', p_group, 'date', p_date), v_response);
  return v_response;
end $$;
revoke all on function public.api_clear_attendance_day(uuid, uuid, date, text) from public, anon;
grant execute on function public.api_clear_attendance_day(uuid, uuid, date, text) to authenticated;

-- ---------- inviting someone ----------
create or replace function public.api_invite_member(
  p_org uuid, p_email text, p_role public.org_role, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_response jsonb;
  v_result text;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'invite_member', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  begin
    v_result := public.invite_member(p_org, p_email, p_role);
  exception when others then
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'invite_failed'));
  end;

  v_response := public.api_ok(jsonb_build_object('result', v_result, 'duplicate', false));
  perform public.api_store(p_org, 'invite_member', p_key,
    jsonb_build_object('email', lower(btrim(p_email)), 'role', p_role), v_response);
  return v_response;
end $$;
revoke all on function public.api_invite_member(uuid, text, public.org_role, text) from public, anon;
grant execute on function public.api_invite_member(uuid, text, public.org_role, text) to authenticated;

-- ---------- switching a member off ----------
create or replace function public.api_set_member_active(
  p_org uuid, p_member uuid, p_active boolean, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_member public.org_members;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'set_member_active', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_member from public.org_members
   where id = p_member and org_id = p_org for update;
  if not found then return public.api_error('member_not_found'); end if;
  if p_active is null then return public.api_error('invalid_state'); end if;
  if v_member.user_id = auth.uid() and not p_active then
    return public.api_error('cannot_change_self');
  end if;
  if not p_active and v_member.role = 'owner' and (
    select count(*) from public.org_members
     where org_id = p_org and role = 'owner' and is_active and id <> v_member.id
  ) = 0 then
    return public.api_error('last_owner');
  end if;

  update public.org_members set is_active = p_active where id = v_member.id;

  v_response := public.api_ok(jsonb_build_object(
    'member_id', v_member.id, 'is_active', p_active, 'duplicate', false));
  perform public.api_store(p_org, 'set_member_active', p_key,
    jsonb_build_object('member_id', p_member, 'active', p_active), v_response);
  return v_response;
end $$;
revoke all on function public.api_set_member_active(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.api_set_member_active(uuid, uuid, boolean, text) to authenticated;

-- ---------- what a role may do ----------
create or replace function public.api_set_capability(
  p_org uuid, p_role public.org_role, p_capability text, p_allowed boolean, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'set_capability', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if btrim(coalesce(p_capability, '')) = '' then return public.api_error('capability_required'); end if;
  if length(p_capability) > 60 then return public.api_error('invalid_capability'); end if;
  if p_role = 'owner' then return public.api_error('owner_role_fixed'); end if;
  if p_allowed is null then return public.api_error('invalid_state'); end if;

  insert into public.role_permissions (org_id, role, capability, allowed, updated_at)
  values (p_org, p_role, btrim(p_capability), p_allowed, now())
  on conflict (org_id, role, capability) do update
    set allowed = excluded.allowed, updated_at = now();

  v_response := public.api_ok(jsonb_build_object(
    'role', p_role, 'capability', btrim(p_capability), 'allowed', p_allowed, 'duplicate', false));
  perform public.api_store(p_org, 'set_capability', p_key,
    jsonb_build_object('role', p_role, 'capability', p_capability), v_response);
  return v_response;
end $$;
revoke all on function public.api_set_capability(uuid, public.org_role, text, boolean, text) from public, anon;
grant execute on function public.api_set_capability(uuid, public.org_role, text, boolean, text) to authenticated;

-- ---------- the operation list ----------
create or replace function public.api_operations()
returns table (operation text, implemented boolean)
language sql stable security definer set search_path = public as $$
  select op.name,
         exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = op.fn)
  from (values
    ('record_payment', 'api_record_payment'),
    ('refund_payment', 'api_refund_payment'),
    ('record_expense', 'api_record_expense'),
    ('apply_discount', 'api_apply_discount'),
    ('renew_subscription', 'api_renew_subscription'),
    ('send_message', 'api_send_message'),
    ('reply_message', 'api_reply_message'),
    ('issue_invoice', 'api_invoice'),
    ('update_settings', 'api_update_settings'),
    ('record_sale', 'api_record_sale'),
    ('mark_attendance', 'api_mark_attendance'),
    ('clear_attendance_day', 'api_clear_attendance_day'),
    ('invite_member', 'api_invite_member'),
    ('set_member_active', 'api_set_member_active'),
    ('set_capability', 'api_set_capability')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
