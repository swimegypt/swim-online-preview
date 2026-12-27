-- 0080: the packages screen writes through the layer
--
-- Editing a package, picking the featured one, and switching a record on or
-- off all wrote straight at the tables: no record of who changed what, and two
-- featured packages were possible whenever the second write landed. One
-- function now carries a package edit (the featured flag clears the old one in
-- the same transaction), one carries the on/off switch for the three record
-- kinds the screens toggle.

create or replace function public.api_update_package(
  p_org uuid, p_package uuid, p_patch jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_pkg public.packages;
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

  v_cached := public.api_lookup(p_org, 'update_package', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_pkg from public.packages where id = p_package and org_id = p_org for update;
  if not found then return public.api_error('package_not_found'); end if;
  v_before := to_jsonb(v_pkg);

  if v_patch ? 'name' then
    v_name := btrim(coalesce(v_patch->>'name', ''));
    if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
    if exists (select 1 from public.packages
                where org_id = p_org and id <> p_package and lower(name) = lower(v_name)) then
      return public.api_error('package_exists');
    end if;
  end if;
  if v_patch ? 'name_en' and v_patch->>'name_en' is not null
     and length(btrim(v_patch->>'name_en')) < 2 then
    return public.api_error('name_too_short');
  end if;
  if v_patch ? 'sessions_count' and coalesce((v_patch->>'sessions_count')::int, 0) <= 0 then
    return public.api_error('bad_sessions');
  end if;
  if v_patch ? 'price' and coalesce((v_patch->>'price')::numeric, -1) < 0 then
    return public.api_error('bad_price');
  end if;
  if v_patch ? 'validity_days' and v_patch->>'validity_days' is not null
     and (v_patch->>'validity_days')::int <= 0 then
    return public.api_error('bad_validity');
  end if;

  -- one featured package at a time, decided inside the same transaction
  if coalesce((v_patch->>'is_featured')::boolean, false) then
    update public.packages set is_featured = false
     where org_id = p_org and id <> p_package and is_featured;
  end if;

  update public.packages p set
    name = case when v_patch ? 'name' then v_name else p.name end,
    name_en = case when v_patch ? 'name_en' then nullif(btrim(v_patch->>'name_en'), '') else p.name_en end,
    description = case when v_patch ? 'description' then nullif(btrim(v_patch->>'description'), '') else p.description end,
    description_en = case when v_patch ? 'description_en' then nullif(btrim(v_patch->>'description_en'), '') else p.description_en end,
    features = case when v_patch ? 'features'
      then coalesce((select array_agg(x) from jsonb_array_elements_text(v_patch->'features') x), array[]::text[])
      else p.features end,
    features_en = case when v_patch ? 'features_en'
      then coalesce((select array_agg(x) from jsonb_array_elements_text(v_patch->'features_en') x), array[]::text[])
      else p.features_en end,
    sessions_count = case when v_patch ? 'sessions_count' then (v_patch->>'sessions_count')::int else p.sessions_count end,
    price = case when v_patch ? 'price' then (v_patch->>'price')::numeric else p.price end,
    validity_days = case when v_patch ? 'validity_days' then nullif(v_patch->>'validity_days', '')::int else p.validity_days end,
    is_featured = case when v_patch ? 'is_featured' then (v_patch->>'is_featured')::boolean else p.is_featured end
  where p.id = p_package and p.org_id = p_org
  returning * into v_pkg;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'package_updated', 'packages', v_pkg.id,
          jsonb_build_object(
            'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(v_patch) k),
            'before', v_before, 'after', to_jsonb(v_pkg)));

  v_response := public.api_ok(jsonb_build_object(
    'package_id', v_pkg.id, 'name', v_pkg.name, 'sessions_count', v_pkg.sessions_count,
    'price', v_pkg.price, 'validity_days', v_pkg.validity_days,
    'is_featured', v_pkg.is_featured, 'is_active', v_pkg.is_active, 'duplicate', false));
  perform public.api_store(p_org, 'update_package', p_key,
    jsonb_build_object('package', p_package), v_response);
  return v_response;
end $$;
revoke all on function public.api_update_package(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_package(uuid, uuid, jsonb, text) to authenticated;

create or replace function public.api_set_active(
  p_org uuid, p_kind text, p_entity uuid, p_active boolean, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_table text;
  v_rows int;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;
  v_table := case p_kind
    when 'group' then 'groups'
    when 'branch' then 'branches'
    when 'package' then 'packages'
    else null end;
  if v_table is null then return public.api_error('bad_kind'); end if;
  if p_active is null then return public.api_error('bad_state'); end if;

  v_cached := public.api_lookup(p_org, 'set_active', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  execute format('update public.%I set is_active = $1 where id = $2 and org_id = $3', v_table)
    using p_active, p_entity, p_org;
  -- FOUND is not reliable across a dynamic statement here; count the rows
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return public.api_error('record_not_found'); end if;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(),
          p_kind || case when p_active then '_activated' else '_deactivated' end,
          v_table, p_entity, jsonb_build_object('is_active', p_active));

  v_response := public.api_ok(jsonb_build_object(
    'kind', p_kind, 'entity_id', p_entity, 'is_active', p_active, 'duplicate', false));
  perform public.api_store(p_org, 'set_active', p_key,
    jsonb_build_object('kind', p_kind, 'entity', p_entity), v_response);
  return v_response;
end $$;
revoke all on function public.api_set_active(uuid, text, uuid, boolean, text) from public, anon;
grant execute on function public.api_set_active(uuid, text, uuid, boolean, text) to authenticated;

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
    ('set_active', 'api_set_active')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
