-- 0076: the swimmers screen, on the shared contract
--
-- The swimmers screen wrote swimmers and group memberships straight at the
-- tables: add, edit, delete, join a group, leave a group. Same shape as
-- 0072-0075: one key per action, the screen's own capability check, coded
-- refusals.

create or replace function public.api_add_swimmer(
  p_org uuid, p_name text, p_birth date, p_gender text, p_level text,
  p_branch uuid, p_group uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_name text := btrim(coalesce(p_name, ''));
  v_swimmer public.swimmers;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');

  v_cached := public.api_lookup(p_org, 'add_swimmer', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
  if length(v_name) > 120 then return public.api_error('name_too_long'); end if;
  if p_gender is not null and btrim(p_gender) <> '' and btrim(p_gender) not in ('male', 'female') then
    return public.api_error('bad_gender');
  end if;
  if p_birth is not null and p_birth <= date '1990-01-01' then return public.api_error('bad_birth_date'); end if;
  if p_branch is not null and not exists (
    select 1 from public.branches where id = p_branch and org_id = p_org
  ) then
    return public.api_error('branch_not_found');
  end if;
  if p_group is not null and not exists (
    select 1 from public.groups where id = p_group and org_id = p_org
  ) then
    return public.api_error('group_not_found');
  end if;

  insert into public.swimmers (org_id, branch_id, full_name, birth_date, gender, level)
  values (p_org, p_branch, v_name, p_birth, nullif(btrim(coalesce(p_gender, '')), ''),
          nullif(btrim(coalesce(p_level, '')), ''))
  returning * into v_swimmer;

  if p_group is not null then
    insert into public.group_members (org_id, group_id, swimmer_id, joined_on)
    values (p_org, p_group, v_swimmer.id, current_date)
    on conflict (group_id, swimmer_id) do update set left_on = null;
  end if;

  v_response := public.api_ok(jsonb_build_object(
    'swimmer_id', v_swimmer.id, 'full_name', v_swimmer.full_name, 'duplicate', false));
  perform public.api_store(p_org, 'add_swimmer', p_key,
    jsonb_build_object('name', v_name), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_swimmer(uuid, text, date, text, text, uuid, uuid, text) from public, anon;
grant execute on function public.api_add_swimmer(uuid, text, date, text, text, uuid, uuid, text) to authenticated;

create or replace function public.api_update_swimmer(
  p_org uuid, p_swimmer uuid, p_patch jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.swimmers;
  v_name text;
  v_response jsonb;
  v_allowed text[] := array['full_name', 'birth_date', 'gender', 'level', 'medical_notes', 'is_active', 'branch_id'];
  v_key text;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');

  v_cached := public.api_lookup(p_org, 'update_swimmer', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.swimmers where id = p_swimmer and org_id = p_org for update;
  if not found then return public.api_error('swimmer_not_found'); end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then return public.api_error('nothing_to_save'); end if;

  -- one whitelist, checked here: a field outside it is refused, not silently dropped
  for v_key in select jsonb_object_keys(p_patch) loop
    if not (v_key = any (v_allowed)) then
      return public.api_error('field_not_allowed');
    end if;
  end loop;

  if p_patch ? 'full_name' then
    v_name := btrim(coalesce(p_patch ->> 'full_name', ''));
    if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
    if length(v_name) > 120 then return public.api_error('name_too_long'); end if;
  end if;
  if p_patch ? 'gender' and nullif(p_patch ->> 'gender', '') is not null
     and (p_patch ->> 'gender') not in ('male', 'female') then
    return public.api_error('bad_gender');
  end if;
  if p_patch ? 'birth_date' and nullif(p_patch ->> 'birth_date', '') is not null
     and (p_patch ->> 'birth_date')::date <= date '1990-01-01' then
    return public.api_error('bad_birth_date');
  end if;
  if p_patch ? 'branch_id' and p_patch ->> 'branch_id' is not null and not exists (
    select 1 from public.branches where id = (p_patch ->> 'branch_id')::uuid and org_id = p_org
  ) then
    return public.api_error('branch_not_found');
  end if;

  update public.swimmers s set
    full_name = case when p_patch ? 'full_name' then v_name else s.full_name end,
    birth_date = case when p_patch ? 'birth_date' then nullif(p_patch ->> 'birth_date', '')::date else s.birth_date end,
    gender = case when p_patch ? 'gender' then nullif(p_patch ->> 'gender', '') else s.gender end,
    level = case when p_patch ? 'level' then nullif(p_patch ->> 'level', '') else s.level end,
    medical_notes = case when p_patch ? 'medical_notes' then nullif(p_patch ->> 'medical_notes', '') else s.medical_notes end,
    is_active = case when p_patch ? 'is_active' then (p_patch ->> 'is_active')::boolean else s.is_active end,
    branch_id = case when p_patch ? 'branch_id' then nullif(p_patch ->> 'branch_id', '')::uuid else s.branch_id end
  where s.id = v_row.id
  returning * into v_row;

  v_response := public.api_ok(jsonb_build_object(
    'swimmer_id', v_row.id, 'full_name', v_row.full_name, 'duplicate', false));
  perform public.api_store(p_org, 'update_swimmer', p_key,
    jsonb_build_object('swimmer', p_swimmer, 'fields', (select jsonb_agg(k) from jsonb_object_keys(p_patch) k)), v_response);
  return v_response;
end $$;
revoke all on function public.api_update_swimmer(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_swimmer(uuid, uuid, jsonb, text) to authenticated;

create or replace function public.api_delete_swimmer(
  p_org uuid, p_swimmer uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.swimmers;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');

  v_cached := public.api_lookup(p_org, 'delete_swimmer', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.swimmers where id = p_swimmer and org_id = p_org for update;
  if not found then return public.api_error('swimmer_not_found'); end if;

  delete from public.swimmers where id = v_row.id;

  v_response := public.api_ok(jsonb_build_object('swimmer_id', v_row.id, 'deleted', true, 'duplicate', false));
  perform public.api_store(p_org, 'delete_swimmer', p_key,
    jsonb_build_object('swimmer', p_swimmer), v_response);
  return v_response;
end $$;
revoke all on function public.api_delete_swimmer(uuid, uuid, text) from public, anon;
grant execute on function public.api_delete_swimmer(uuid, uuid, text) to authenticated;

create or replace function public.api_set_swimmer_group(
  p_org uuid, p_swimmer uuid, p_group uuid, p_join boolean, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_member public.group_members;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');

  v_cached := public.api_lookup(p_org, 'set_swimmer_group', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if p_join is null then return public.api_error('invalid_state'); end if;
  if not exists (select 1 from public.swimmers where id = p_swimmer and org_id = p_org) then
    return public.api_error('swimmer_not_found');
  end if;
  if p_group is null or not exists (
    select 1 from public.groups where id = p_group and org_id = p_org
  ) then
    return public.api_error('group_not_found');
  end if;

  select * into v_member from public.group_members
   where group_id = p_group and swimmer_id = p_swimmer for update;

  if p_join then
    if found and v_member.left_on is null then
      null;                                   -- already in: nothing to change
    elsif found then
      update public.group_members set left_on = null, joined_on = current_date where id = v_member.id;
    else
      insert into public.group_members (org_id, group_id, swimmer_id, joined_on)
      values (p_org, p_group, p_swimmer, current_date)
      returning * into v_member;
    end if;
  else
    if not found or v_member.left_on is not null then
      return public.api_error('not_in_group');
    end if;
    update public.group_members set left_on = current_date where id = v_member.id;
  end if;

  v_response := public.api_ok(jsonb_build_object(
    'swimmer_id', p_swimmer, 'group_id', p_group, 'joined', p_join, 'duplicate', false));
  perform public.api_store(p_org, 'set_swimmer_group', p_key,
    jsonb_build_object('swimmer', p_swimmer, 'group', p_group, 'join', p_join), v_response);
  return v_response;
end $$;
revoke all on function public.api_set_swimmer_group(uuid, uuid, uuid, boolean, text) from public, anon;
grant execute on function public.api_set_swimmer_group(uuid, uuid, uuid, boolean, text) to authenticated;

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
    ('set_capability', 'api_set_capability'),
    ('create_subscription', 'api_create_subscription'),
    ('adjust_subscription', 'api_adjust_subscription'),
    ('subscription_action', 'api_subscription_action'),
    ('import_preview', 'api_import_preview'),
    ('import_families', 'api_import_families'),
    ('add_branch', 'api_add_branch'),
    ('add_package', 'api_add_package'),
    ('add_group', 'api_add_group'),
    ('add_group_full', 'api_add_group_full'),
    ('edit_slot', 'api_edit_slot'),
    ('delete_slot', 'api_delete_slot'),
    ('add_swimmer', 'api_add_swimmer'),
    ('update_swimmer', 'api_update_swimmer'),
    ('delete_swimmer', 'api_delete_swimmer'),
    ('set_swimmer_group', 'api_set_swimmer_group')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
