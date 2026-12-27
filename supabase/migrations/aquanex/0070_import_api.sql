-- 0070 — the family import on the same contract as everything else.
--
-- The checks and the all-or-nothing write already exist in import_preview and
-- import_families. What was missing is what every other write has: one envelope,
-- one idempotency key, and a refusal that is a coded error. A retried import
-- would otherwise create the same families twice — the second pass would not be
-- "skipped" because the first pass wrote them under different names.

create or replace function public.api_import_preview(
  p_org uuid, p_rows jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_result jsonb;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;

  v_cached := public.api_lookup(p_org, 'import_preview', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  begin
    v_result := public.import_preview(p_org, p_rows);
  exception when others then
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'preview_failed'));
  end;

  v_response := public.api_ok(coalesce(v_result, '{}'::jsonb) || jsonb_build_object('duplicate', false));
  perform public.api_store(p_org, 'import_preview', p_key,
    jsonb_build_object('rows', jsonb_array_length(coalesce(p_rows, '[]'::jsonb))), v_response);
  return v_response;
end $$;
revoke all on function public.api_import_preview(uuid, jsonb, text) from public, anon;
grant execute on function public.api_import_preview(uuid, jsonb, text) to authenticated;

create or replace function public.api_import_families(
  p_org uuid, p_rows jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_held boolean := false;
  v_result jsonb;
  v_response jsonb;
  v_preview jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;

  v_cached := public.api_lookup(p_org, 'import_families', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  -- the file must be clean before any of it is written
  begin
    v_preview := public.import_preview(p_org, p_rows);
  exception when others then
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'preview_failed'));
  end;
  if not coalesce((v_preview ->> 'ok')::boolean, false) then
    return public.api_error('import_has_errors', null, v_preview);
  end if;

  -- reserve the key before the work, so a second call cannot import the same file
  insert into public.api_requests (org_id, operation, key, actor, payload, response)
  values (p_org, 'import_families', p_key, auth.uid(),
          jsonb_build_object('rows', jsonb_array_length(coalesce(p_rows, '[]'::jsonb))), null)
  on conflict (org_id, operation, key) do nothing;
  v_held := found;
  if not v_held then
    v_cached := public.api_lookup(p_org, 'import_families', p_key);
    if v_cached is null then return public.api_error('in_progress'); end if;
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  begin
    v_result := public.import_families(p_org, p_rows);
  exception when others then
    delete from public.api_requests where org_id = p_org and operation = 'import_families' and key = p_key;
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'import_failed'));
  end;

  v_response := public.api_ok(coalesce(v_result, '{}'::jsonb) || jsonb_build_object('duplicate', false));
  update public.api_requests set response = v_response
   where org_id = p_org and operation = 'import_families' and key = p_key;
  return v_response;
end $$;
revoke all on function public.api_import_families(uuid, jsonb, text) from public, anon;
grant execute on function public.api_import_families(uuid, jsonb, text) to authenticated;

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
    ('import_families', 'api_import_families')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
