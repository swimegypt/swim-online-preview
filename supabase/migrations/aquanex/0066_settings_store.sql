-- 0066 — settings and the store, on the same contract.
--
-- Settings: one whitelist of fields a club may change, checked on the server,
-- with the platform-admin columns (suspension) out of reach by construction.
-- Store: the existing store_sell already writes the sale, the payment and the
-- stock move in one transaction; this puts the envelope and the idempotency key
-- around it, and reserves the key before the work so a retry that arrives while
-- the first call is still running cannot sell twice.

-- ---------- settings ----------
create or replace function public.api_update_settings(
  p_org uuid, p_patch jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_allowed text[] := array[
    'name', 'locale', 'timezone', 'logo_url', 'session_minutes',
    'invoice_note', 'invoice_note_en', 'invoice_show_logo', 'invoice_fields',
    'invoice_prefix', 'invoice_next_no', 'tax_rate', 'tax_label'
  ];
  v_bad text;
  v_sql text;
  v_org public.organizations;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    return public.api_error('no_fields');
  end if;

  v_cached := public.api_lookup(p_org, 'update_settings', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select k into v_bad from jsonb_object_keys(p_patch) k where not (k = any (v_allowed)) limit 1;
  if v_bad is not null then
    return public.api_error('invalid_field', null, jsonb_build_object('field', v_bad));
  end if;

  if p_patch ? 'name' and (btrim(coalesce(p_patch ->> 'name', '')) = '' or length(p_patch ->> 'name') > 120) then
    return public.api_error('invalid_name');
  end if;
  if p_patch ? 'locale' and coalesce(p_patch ->> 'locale', '') not in ('ar', 'en') then
    return public.api_error('invalid_locale');
  end if;
  if p_patch ? 'timezone' and btrim(coalesce(p_patch ->> 'timezone', '')) = '' then
    return public.api_error('invalid_timezone');
  end if;
  if p_patch ? 'session_minutes' and ((p_patch ->> 'session_minutes')::int not between 5 and 240) then
    return public.api_error('invalid_session_minutes');
  end if;
  if p_patch ? 'tax_rate' and ((p_patch ->> 'tax_rate')::numeric not between 0 and 100) then
    return public.api_error('invalid_tax_rate');
  end if;
  if p_patch ? 'invoice_prefix' and length(coalesce(p_patch ->> 'invoice_prefix', '')) > 10 then
    return public.api_error('invalid_invoice_prefix');
  end if;
  if p_patch ? 'invoice_next_no' and ((p_patch ->> 'invoice_next_no')::int < 1) then
    return public.api_error('invalid_invoice_next_no');
  end if;
  if p_patch ? 'invoice_fields' then
    if jsonb_typeof(p_patch -> 'invoice_fields') <> 'array' then
      return public.api_error('invalid_invoice_fields');
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(p_patch -> 'invoice_fields') f
       where f not in ('no', 'date', 'swimmer', 'period', 'method', 'amount', 'note', 'tax')
    ) then
      return public.api_error('invalid_invoice_fields');
    end if;
  end if;

  select string_agg(format('%I = %L', key, value #>> '{}'), ', ')
    into v_sql
    from jsonb_each(p_patch);
  execute 'update public.organizations set ' || v_sql || ' where id = $1' using p_org;

  select * into v_org from public.organizations where id = p_org;
  v_response := public.api_ok(jsonb_build_object(
    'changed', (select jsonb_agg(key) from jsonb_object_keys(p_patch) key),
    'org', jsonb_build_object(
      'name', v_org.name, 'locale', v_org.locale, 'timezone', v_org.timezone,
      'session_minutes', v_org.session_minutes, 'tax_rate', v_org.tax_rate,
      'invoice_prefix', v_org.invoice_prefix, 'invoice_next_no', v_org.invoice_next_no),
    'duplicate', false));
  perform public.api_store(p_org, 'update_settings', p_key, p_patch, v_response);
  return v_response;
end $$;
revoke all on function public.api_update_settings(uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_settings(uuid, jsonb, text) to authenticated;

-- ---------- a store sale ----------
create or replace function public.api_record_sale(
  p_org uuid, p_product uuid, p_qty integer, p_method public.payment_method, p_key text,
  p_sold_on date default null, p_swimmer uuid default null, p_member uuid default null,
  p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_held boolean := false;
  v_result jsonb;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;

  v_cached := public.api_lookup(p_org, 'record_sale', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  -- reserve the key before the work: a second call with the same key either
  -- finds the finished answer or finds the reservation and is told to wait
  insert into public.api_requests (org_id, operation, key, actor, payload, response)
  values (p_org, 'record_sale', p_key, auth.uid(),
          jsonb_build_object('product', p_product, 'qty', p_qty), null)
  on conflict (org_id, operation, key) do nothing;
  v_held := found;

  if not v_held then
    v_cached := public.api_lookup(p_org, 'record_sale', p_key);
    if v_cached is null then return public.api_error('in_progress'); end if;
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  begin
    v_result := public.store_sell(p_org, p_product, p_qty, p_method, p_sold_on, p_swimmer, p_member, p_note);
  exception when others then
    -- the store's own refusal, kept as its code; nothing was written
    delete from public.api_requests where org_id = p_org and operation = 'record_sale' and key = p_key;
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'store_failed'));
  end;

  v_response := public.api_ok(coalesce(v_result, '{}'::jsonb) || jsonb_build_object('duplicate', false));
  update public.api_requests set response = v_response
   where org_id = p_org and operation = 'record_sale' and key = p_key;
  return v_response;
end $$;
revoke all on function public.api_record_sale(uuid, uuid, integer, public.payment_method, text, date, uuid, uuid, text) from public, anon;
grant execute on function public.api_record_sale(uuid, uuid, integer, public.payment_method, text, date, uuid, uuid, text) to authenticated;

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
    ('record_sale', 'api_record_sale')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
