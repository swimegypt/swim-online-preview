-- 0081: the groups screen writes through the layer
--
-- Editing a group and adding its weekly times wrote straight at the tables, so
-- a change left no record of who made it, and a bad capacity, a branch from
-- another club or a slot that ends before it starts were all accepted. Editing
-- now goes through one operation and adding times through another, both
-- validated, both audited. Removing or moving a single time already went
-- through api_delete_slot / api_edit_slot.

create or replace function public.api_update_group(
  p_org uuid, p_group uuid, p_patch jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.groups;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_name text;
  v_before jsonb;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'update_group', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.groups where id = p_group and org_id = p_org for update;
  if not found then return public.api_error('group_not_found'); end if;
  v_before := to_jsonb(v_row);

  if v_patch ? 'name' then
    v_name := btrim(coalesce(v_patch->>'name', ''));
    if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
  end if;
  if v_patch ? 'capacity' and coalesce((v_patch->>'capacity')::int, 0) <= 0 then
    return public.api_error('bad_capacity');
  end if;
  if v_patch ? 'branch_id' and v_patch->>'branch_id' is not null
     and not exists (select 1 from public.branches where id = (v_patch->>'branch_id')::uuid and org_id = p_org) then
    return public.api_error('branch_not_found');
  end if;
  if v_patch ? 'coach_member_id' and v_patch->>'coach_member_id' is not null
     and not exists (select 1 from public.org_members where id = (v_patch->>'coach_member_id')::uuid and org_id = p_org) then
    return public.api_error('coach_not_found');
  end if;

  update public.groups g set
    name = case when v_patch ? 'name' then v_name else g.name end,
    level = case when v_patch ? 'level' then nullif(btrim(v_patch->>'level'), '') else g.level end,
    capacity = case when v_patch ? 'capacity' then (v_patch->>'capacity')::int else g.capacity end,
    branch_id = case when v_patch ? 'branch_id' then (v_patch->>'branch_id')::uuid else g.branch_id end,
    coach_member_id = case when v_patch ? 'coach_member_id' then (v_patch->>'coach_member_id')::uuid else g.coach_member_id end
  where g.id = p_group and g.org_id = p_org
  returning * into v_row;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'group_updated', 'groups', v_row.id,
          jsonb_build_object(
            'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(v_patch) k),
            'before', v_before, 'after', to_jsonb(v_row)));

  v_response := public.api_ok(jsonb_build_object(
    'group_id', v_row.id, 'name', v_row.name, 'capacity', v_row.capacity,
    'branch_id', v_row.branch_id, 'coach_member_id', v_row.coach_member_id, 'duplicate', false));
  perform public.api_store(p_org, 'update_group', p_key,
    jsonb_build_object('group', p_group), v_response);
  return v_response;
end $$;
revoke all on function public.api_update_group(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_group(uuid, uuid, jsonb, text) to authenticated;

create or replace function public.api_add_slots(
  p_org uuid, p_group uuid, p_slots jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_slot jsonb;
  v_day int;
  v_start time;
  v_end time;
  v_ids uuid[] := array[]::uuid[];
  v_id uuid;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;
  if p_slots is null or jsonb_typeof(p_slots) <> 'array' or jsonb_array_length(p_slots) = 0 then
    return public.api_error('no_slots');
  end if;

  v_cached := public.api_lookup(p_org, 'add_slots', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if not exists (select 1 from public.groups where id = p_group and org_id = p_org) then
    return public.api_error('group_not_found');
  end if;

  for v_slot in select * from jsonb_array_elements(p_slots) loop
    v_day := coalesce((v_slot->>'day_of_week')::int, -1);
    if v_day < 0 or v_day > 6 then return public.api_error('bad_day'); end if;
    begin
      v_start := (v_slot->>'starts_at')::time;
      v_end := (v_slot->>'ends_at')::time;
    exception when others then
      return public.api_error('bad_time');
    end;
    if v_start is null or v_end is null or v_start >= v_end then return public.api_error('bad_time'); end if;

    insert into public.group_sessions (org_id, group_id, day_of_week, starts_at, ends_at)
    values (p_org, p_group, v_day, v_start, v_end)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'slots_added', 'group_sessions', p_group,
          jsonb_build_object('count', array_length(v_ids, 1), 'slot_ids', to_jsonb(v_ids)));

  v_response := public.api_ok(jsonb_build_object(
    'group_id', p_group, 'count', array_length(v_ids, 1), 'slot_ids', to_jsonb(v_ids), 'duplicate', false));
  perform public.api_store(p_org, 'add_slots', p_key,
    jsonb_build_object('group', p_group, 'slots', p_slots), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_slots(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_add_slots(uuid, uuid, jsonb, text) to authenticated;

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
    ('set_branch_hours', 'api_set_branch_hours'),
    ('delete_expense', 'api_delete_expense'),
    ('update_package', 'api_update_package'),
    ('set_active', 'api_set_active'),
    ('update_group', 'api_update_group'),
    ('add_slots', 'api_add_slots')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
