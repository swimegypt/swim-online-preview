-- 0073: packages a new club adds in the wizard, on the shared contract
--
-- Step 2 wrote packages straight into the table. Same shape as 0072: a key so a
-- double tap cannot create two packages, owner/manager only, and coded refusals
-- a screen can turn into a sentence.

create or replace function public.api_add_package(
  p_org uuid, p_name text, p_sessions integer, p_price numeric,
  p_validity_days integer, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_name text := btrim(coalesce(p_name, ''));
  v_pkg public.packages;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'add_package', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
  if p_sessions is null or p_sessions <= 0 then return public.api_error('bad_sessions'); end if;
  if p_price is null or p_price < 0 then return public.api_error('bad_price'); end if;
  if p_validity_days is not null and p_validity_days <= 0 then return public.api_error('bad_validity'); end if;
  if exists (select 1 from public.packages where org_id = p_org and lower(name) = lower(v_name)) then
    return public.api_error('package_exists');
  end if;

  insert into public.packages (org_id, name, sessions_count, price, validity_days, is_active)
  values (p_org, v_name, p_sessions, p_price, p_validity_days, true)
  returning * into v_pkg;

  v_response := public.api_ok(jsonb_build_object(
    'package_id', v_pkg.id, 'name', v_pkg.name, 'sessions_count', v_pkg.sessions_count,
    'price', v_pkg.price, 'duplicate', false));
  perform public.api_store(p_org, 'add_package', p_key,
    jsonb_build_object('name', v_name, 'sessions', p_sessions), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_package(uuid, text, integer, numeric, integer, text) from public, anon;
grant execute on function public.api_add_package(uuid, text, integer, numeric, integer, text) to authenticated;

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
    ('add_package', 'api_add_package')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
