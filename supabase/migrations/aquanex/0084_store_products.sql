-- 0084: the store's products write through the layer
--
-- Adding a product, editing it and archiving it wrote straight at the table from
-- the store screen: no record of who did it, and a negative price or a negative
-- stock was accepted. Each now has its own operation. The on/off switch is the
-- same api_set_active the other record kinds already use, taught one more kind.

-- every argument after the name has a default, so a caller may leave out what
-- it does not set: the same shape the other add operations use
create or replace function public.api_add_product(
  p_org uuid, p_name text,
  p_name_en text default null, p_image_url text default null,
  p_price numeric default null, p_stock int default 0,
  p_low_stock_at int default 3, p_key text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_name text := btrim(coalesce(p_name, ''));
  v_row public.products;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'add_product', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
  if p_price is null or p_price < 0 then return public.api_error('bad_price'); end if;
  if p_stock is not null and p_stock < 0 then return public.api_error('bad_stock'); end if;
  if p_low_stock_at is not null and p_low_stock_at < 0 then return public.api_error('bad_stock'); end if;
  if exists (select 1 from public.products where org_id = p_org and lower(name) = lower(v_name)) then
    return public.api_error('product_exists');
  end if;

  insert into public.products (org_id, name, name_en, image_url, price, stock, low_stock_at, created_by)
  values (p_org, v_name, nullif(btrim(coalesce(p_name_en, '')), ''),
          nullif(btrim(coalesce(p_image_url, '')), ''), p_price,
          coalesce(p_stock, 0), coalesce(p_low_stock_at, 3), auth.uid())
  returning * into v_row;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'product_added', 'products', v_row.id,
          jsonb_build_object('name', v_row.name, 'price', v_row.price, 'stock', v_row.stock));

  v_response := public.api_ok(jsonb_build_object(
    'product_id', v_row.id, 'name', v_row.name, 'price', v_row.price,
    'stock', v_row.stock, 'duplicate', false));
  perform public.api_store(p_org, 'add_product', p_key,
    jsonb_build_object('name', v_name, 'price', p_price), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_product(uuid, text, text, text, numeric, int, int, text) from public, anon;
grant execute on function public.api_add_product(uuid, text, text, text, numeric, int, int, text) to authenticated;

create or replace function public.api_update_product(
  p_org uuid, p_product uuid, p_patch jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.products;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_key text;
  v_name text;
  v_before jsonb;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'update_product', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.products where id = p_product and org_id = p_org for update;
  if not found then return public.api_error('product_not_found'); end if;
  v_before := to_jsonb(v_row);

  for v_key in select jsonb_object_keys(v_patch) loop
    if v_key not in ('name', 'name_en', 'image_url', 'price', 'stock', 'low_stock_at') then
      return public.api_error('field_not_allowed');
    end if;
  end loop;

  if v_patch ? 'name' then
    v_name := btrim(coalesce(v_patch->>'name', ''));
    if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
    if exists (select 1 from public.products
                where org_id = p_org and id <> p_product and lower(name) = lower(v_name)) then
      return public.api_error('product_exists');
    end if;
  end if;
  if v_patch ? 'price' and coalesce((v_patch->>'price')::numeric, -1) < 0 then
    return public.api_error('bad_price');
  end if;
  if v_patch ? 'stock' and coalesce((v_patch->>'stock')::int, -1) < 0 then
    return public.api_error('bad_stock');
  end if;
  if v_patch ? 'low_stock_at' and coalesce((v_patch->>'low_stock_at')::int, -1) < 0 then
    return public.api_error('bad_stock');
  end if;

  update public.products p set
    name = case when v_patch ? 'name' then v_name else p.name end,
    name_en = case when v_patch ? 'name_en' then nullif(btrim(v_patch->>'name_en'), '') else p.name_en end,
    image_url = case when v_patch ? 'image_url' then nullif(btrim(v_patch->>'image_url'), '') else p.image_url end,
    price = case when v_patch ? 'price' then (v_patch->>'price')::numeric else p.price end,
    stock = case when v_patch ? 'stock' then (v_patch->>'stock')::int else p.stock end,
    low_stock_at = case when v_patch ? 'low_stock_at' then (v_patch->>'low_stock_at')::int else p.low_stock_at end,
    updated_at = now()
  where p.id = p_product and p.org_id = p_org
  returning * into v_row;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'product_updated', 'products', v_row.id,
          jsonb_build_object(
            'changed', (select coalesce(jsonb_agg(k), '[]'::jsonb) from jsonb_object_keys(v_patch) k),
            'before', v_before, 'after', to_jsonb(v_row)));

  v_response := public.api_ok(jsonb_build_object(
    'product_id', v_row.id, 'name', v_row.name, 'price', v_row.price,
    'stock', v_row.stock, 'is_active', v_row.is_active, 'duplicate', false));
  perform public.api_store(p_org, 'update_product', p_key,
    jsonb_build_object('product', p_product), v_response);
  return v_response;
end $$;
revoke all on function public.api_update_product(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_product(uuid, uuid, jsonb, text) to authenticated;

-- the same switch the packages, groups and branches use, with one more kind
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
    when 'product' then 'products'
    else null end;
  if v_table is null then return public.api_error('bad_kind'); end if;
  if p_active is null then return public.api_error('bad_state'); end if;

  v_cached := public.api_lookup(p_org, 'set_active', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if p_kind = 'product' then
    execute 'update public.products set is_active = $1, archived_at = case when $1 then null else now() end, updated_at = now()
              where id = $2 and org_id = $3'
      using p_active, p_entity, p_org;
  else
    execute format('update public.%I set is_active = $1 where id = $2 and org_id = $3', v_table)
      using p_active, p_entity, p_org;
  end if;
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
    ('set_active', 'api_set_active'),
    ('update_group', 'api_update_group'),
    ('add_slots', 'api_add_slots'),
    ('update_member_phone', 'api_update_member_phone'),
    ('delete_invite', 'api_delete_invite'),
    ('save_contact', 'api_save_contact'),
    ('add_guardian', 'api_add_guardian'),
    ('add_mark', 'api_add_mark'),
    ('add_skill_rating', 'api_add_skill_rating'),
    ('add_product', 'api_add_product'),
    ('update_product', 'api_update_product')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
