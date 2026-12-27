-- 0078: editing a branch and its opening hours, on the shared contract
--
-- The branch form updated the row straight from the screen, and the hours
-- editor deleted the week and inserted it again with no key and no check: a
-- failure between the delete and the insert left a branch with no hours.

create or replace function public.api_update_branch(
  p_org uuid, p_branch uuid, p_patch jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.branches;
  v_name text;
  v_response jsonb;
  v_allowed text[] := array['name', 'address', 'phone', 'capacity', 'is_active'];
  v_key text;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'update_branch', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.branches where id = p_branch and org_id = p_org for update;
  if not found then return public.api_error('branch_not_found'); end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then return public.api_error('nothing_to_save'); end if;

  for v_key in select jsonb_object_keys(p_patch) loop
    if not (v_key = any (v_allowed)) then return public.api_error('field_not_allowed'); end if;
  end loop;

  if p_patch ? 'name' then
    v_name := btrim(coalesce(p_patch ->> 'name', ''));
    if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
    if exists (select 1 from public.branches
                where org_id = p_org and id <> v_row.id and lower(name) = lower(v_name)) then
      return public.api_error('branch_exists');
    end if;
  end if;

  update public.branches b set
    name = case when p_patch ? 'name' then v_name else b.name end,
    address = case when p_patch ? 'address' then nullif(p_patch ->> 'address', '') else b.address end,
    phone = case when p_patch ? 'phone' then nullif(p_patch ->> 'phone', '') else b.phone end,
    capacity = case when p_patch ? 'capacity' then nullif(p_patch ->> 'capacity', '')::integer else b.capacity end,
    is_active = case when p_patch ? 'is_active' then (p_patch ->> 'is_active')::boolean else b.is_active end
  where b.id = v_row.id
  returning * into v_row;

  v_response := public.api_ok(jsonb_build_object(
    'branch_id', v_row.id, 'name', v_row.name, 'duplicate', false));
  perform public.api_store(p_org, 'update_branch', p_key,
    jsonb_build_object('branch', p_branch, 'fields', (select jsonb_agg(k) from jsonb_object_keys(p_patch) k)), v_response);
  return v_response;
end $$;
revoke all on function public.api_update_branch(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_branch(uuid, uuid, jsonb, text) to authenticated;

create or replace function public.api_set_branch_hours(
  p_org uuid, p_branch uuid, p_rows jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row jsonb;
  v_count int := 0;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'set_branch_hours', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if not exists (select 1 from public.branches where id = p_branch and org_id = p_org) then
    return public.api_error('branch_not_found');
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then return public.api_error('nothing_to_save'); end if;

  -- the whole week is checked before any of it is written
  for v_row in select * from jsonb_array_elements(p_rows) loop
    if (v_row ->> 'weekday') is null or (v_row ->> 'weekday')::int < 0 or (v_row ->> 'weekday')::int > 6 then
      return public.api_error('bad_day');
    end if;
    if (v_row ->> 'opens_at') is null or (v_row ->> 'closes_at') is null
       or (v_row ->> 'closes_at')::time <= (v_row ->> 'opens_at')::time then
      return public.api_error('bad_time');
    end if;
  end loop;

  delete from public.branch_hours where branch_id = p_branch and org_id = p_org;

  insert into public.branch_hours (org_id, branch_id, weekday, opens_at, closes_at)
  select p_org, p_branch, (r ->> 'weekday')::smallint, (r ->> 'opens_at')::time, (r ->> 'closes_at')::time
    from jsonb_array_elements(p_rows) r;
  get diagnostics v_count = row_count;

  v_response := public.api_ok(jsonb_build_object(
    'branch_id', p_branch, 'days', v_count, 'duplicate', false));
  perform public.api_store(p_org, 'set_branch_hours', p_key,
    jsonb_build_object('branch', p_branch, 'days', v_count), v_response);
  return v_response;
end $$;
revoke all on function public.api_set_branch_hours(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_set_branch_hours(uuid, uuid, jsonb, text) to authenticated;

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
    ('set_swimmer_group', 'api_set_swimmer_group'),
    ('delete_payment', 'api_delete_payment'),
    ('delete_refund', 'api_delete_refund'),
    ('update_branch', 'api_update_branch'),
    ('set_branch_hours', 'api_set_branch_hours')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
