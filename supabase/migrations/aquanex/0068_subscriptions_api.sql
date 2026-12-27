-- 0068 — subscriptions on the same contract: start one, adjust one, move one
-- through its life (freeze, resume, cancel).
--
-- The lifecycle rules already live in subscription_action and adjust_subscription;
-- this puts the envelope and the idempotency key around them instead of
-- re-implementing them, and gives "start a subscription" a server-side guard so
-- the swimmer and the package have to belong to the club.

create or replace function public.api_create_subscription(
  p_org uuid, p_swimmer uuid, p_package uuid, p_sessions integer, p_key text,
  p_discount numeric default 0, p_discount_reason text default null,
  p_starts_on date default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_sub public.subscriptions;
  v_response jsonb;
  v_discount numeric := coalesce(p_discount, 0);
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'create_subscription', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if p_sessions is null or p_sessions < 1 or p_sessions > 500 then
    return public.api_error('invalid_sessions');
  end if;
  if v_discount < 0 then return public.api_error('invalid_discount'); end if;
  if v_discount > 0 and length(btrim(coalesce(p_discount_reason, ''))) < 3 then
    return public.api_error('discount_reason_required');
  end if;
  if not exists (select 1 from public.swimmers s where s.id = p_swimmer and s.org_id = p_org) then
    return public.api_error('swimmer_not_found');
  end if;
  if not exists (select 1 from public.packages pk where pk.id = p_package and pk.org_id = p_org) then
    return public.api_error('package_not_found');
  end if;

  insert into public.subscriptions (org_id, swimmer_id, package_id, sessions_total,
                                    created_by, discount_amount, discount_reason, starts_on)
  values (p_org, p_swimmer, p_package, p_sessions, auth.uid(), v_discount,
          case when v_discount > 0 then btrim(p_discount_reason) else null end,
          coalesce(p_starts_on, current_date))
  returning * into v_sub;

  v_response := public.api_ok(jsonb_build_object(
    'subscription_id', v_sub.id, 'sessions_total', v_sub.sessions_total,
    'starts_on', v_sub.starts_on, 'duplicate', false));
  perform public.api_store(p_org, 'create_subscription', p_key,
    jsonb_build_object('swimmer', p_swimmer, 'package', p_package, 'sessions', p_sessions), v_response);
  return v_response;
end $$;
revoke all on function public.api_create_subscription(uuid, uuid, uuid, integer, text, numeric, text, date) from public, anon;
grant execute on function public.api_create_subscription(uuid, uuid, uuid, integer, text, numeric, text, date) to authenticated;

-- ---------- correcting a balance ----------
create or replace function public.api_adjust_subscription(
  p_org uuid, p_subscription uuid, p_total integer, p_used integer, p_status text,
  p_reason text, p_key text, p_ends_on date default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_response jsonb;
  v_before public.subscriptions;
  v_after public.subscriptions;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'adjust_subscription', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_before from public.subscriptions where id = p_subscription and org_id = p_org;
  if not found then return public.api_error('subscription_not_found'); end if;
  if btrim(coalesce(p_reason, '')) = '' then return public.api_error('reason_required'); end if;

  begin
    perform public.adjust_subscription(p_subscription, p_total, p_used, p_status, p_ends_on, p_reason);
  exception when others then
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'adjust_failed'));
  end;

  select * into v_after from public.subscriptions where id = p_subscription;
  v_response := public.api_ok(jsonb_build_object(
    'subscription_id', v_after.id,
    'sessions_total', v_after.sessions_total, 'sessions_used', v_after.sessions_used,
    'status', v_after.status, 'duplicate', false));
  perform public.api_store(p_org, 'adjust_subscription', p_key,
    jsonb_build_object('subscription', p_subscription, 'total', p_total, 'used', p_used), v_response);
  return v_response;
end $$;
revoke all on function public.api_adjust_subscription(uuid, uuid, integer, integer, text, text, text, date) from public, anon;
grant execute on function public.api_adjust_subscription(uuid, uuid, integer, integer, text, text, text, date) to authenticated;

-- ---------- freeze, resume, cancel ----------
create or replace function public.api_subscription_action(
  p_org uuid, p_subscription uuid, p_action text, p_reason text, p_key text,
  p_days integer default null, p_ends_on date default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_response jsonb;
  v_result jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'subscription_action', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if coalesce(p_action, '') not in ('freeze', 'resume', 'cancel', 'extend', 'exhaust') then
    return public.api_error('invalid_action');
  end if;
  if not exists (select 1 from public.subscriptions s where s.id = p_subscription and s.org_id = p_org) then
    return public.api_error('subscription_not_found');
  end if;

  begin
    v_result := public.subscription_action(p_subscription, p_action, p_days, p_ends_on, p_reason);
  exception when others then
    return public.api_error(coalesce(nullif(sqlerrm, ''), 'action_failed'));
  end;

  v_response := public.api_ok(coalesce(v_result, '{}'::jsonb) || jsonb_build_object('duplicate', false));
  perform public.api_store(p_org, 'subscription_action', p_key,
    jsonb_build_object('subscription', p_subscription, 'action', p_action), v_response);
  return v_response;
end $$;
revoke all on function public.api_subscription_action(uuid, uuid, text, text, text, integer, date) from public, anon;
grant execute on function public.api_subscription_action(uuid, uuid, text, text, text, integer, date) to authenticated;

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
    ('subscription_action', 'api_subscription_action')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
