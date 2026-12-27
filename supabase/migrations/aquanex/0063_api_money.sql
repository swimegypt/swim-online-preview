-- 0063 — the rest of the money operations, on the same contract as the first.
--
-- Every one of them: same envelope, same idempotency key, capability checked on
-- the server, and a refusal that is a coded error rather than an exception the
-- screen has to read. The two helpers below keep that from being copy-paste.

-- ---------- shared idempotency helpers ----------
create or replace function public.api_lookup(p_org uuid, p_operation text, p_key text)
returns jsonb language sql stable security definer set search_path = public as $$
  select response from public.api_requests
   where org_id = p_org and operation = p_operation and key = p_key;
$$;

create or replace function public.api_store(
  p_org uuid, p_operation text, p_key text, p_payload jsonb, p_response jsonb
) returns void language sql security definer set search_path = public as $$
  insert into public.api_requests (org_id, operation, key, actor, payload, response)
  values (p_org, p_operation, p_key, auth.uid(), p_payload, p_response)
  on conflict (org_id, operation, key) do nothing;
$$;
revoke all on function public.api_lookup(uuid, text, text) from public, anon;
revoke all on function public.api_store(uuid, text, text, jsonb, jsonb) from public, anon;

-- ---------- refund ----------
create or replace function public.api_refund_payment(
  p_org uuid, p_payment uuid, p_amount numeric, p_reason text, p_key text,
  p_refunded_on date default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_payment public.payments;
  v_refunded numeric;
  v_refund public.payment_refunds;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'refund_payment', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_payment from public.payments where id = p_payment and org_id = p_org;
  if not found then return public.api_error('payment_not_found'); end if;
  if p_amount is null or p_amount <= 0 then return public.api_error('invalid_amount'); end if;
  if btrim(coalesce(p_reason, '')) = '' then return public.api_error('reason_required'); end if;

  select coalesce(sum(amount), 0) into v_refunded
    from public.payment_refunds where payment_id = p_payment and org_id = p_org;
  if v_refunded + p_amount > v_payment.amount then
    return public.api_error('refund_exceeds_payment',
      null, jsonb_build_object('paid', v_payment.amount, 'already_refunded', v_refunded));
  end if;

  insert into public.payment_refunds (org_id, payment_id, amount, reason, refunded_on, created_by)
  values (p_org, p_payment, p_amount, btrim(p_reason), coalesce(p_refunded_on, current_date), auth.uid())
  returning * into v_refund;

  v_response := public.api_ok(jsonb_build_object(
    'refund_id', v_refund.id, 'amount', v_refund.amount, 'duplicate', false));
  perform public.api_store(p_org, 'refund_payment', p_key,
    jsonb_build_object('payment', p_payment, 'amount', p_amount), v_response);
  return v_response;
end $$;
revoke all on function public.api_refund_payment(uuid, uuid, numeric, text, text, date) from public, anon;
grant execute on function public.api_refund_payment(uuid, uuid, numeric, text, text, date) to authenticated;

-- ---------- expense ----------
create or replace function public.api_record_expense(
  p_org uuid, p_amount numeric, p_category text, p_key text,
  p_spent_on date default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb; v_expense public.expenses; v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'record_expense', p_key);
  if v_cached is not null then return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb); end if;

  if p_amount is null or p_amount <= 0 then return public.api_error('invalid_amount'); end if;
  if btrim(coalesce(p_category, '')) = '' then return public.api_error('category_required'); end if;

  insert into public.expenses (org_id, spent_on, category, amount, note, created_by)
  values (p_org, coalesce(p_spent_on, current_date), btrim(p_category), p_amount, p_note, auth.uid())
  returning * into v_expense;

  v_response := public.api_ok(jsonb_build_object('expense_id', v_expense.id, 'amount', v_expense.amount, 'duplicate', false));
  perform public.api_store(p_org, 'record_expense', p_key,
    jsonb_build_object('amount', p_amount, 'category', p_category), v_response);
  return v_response;
end $$;
revoke all on function public.api_record_expense(uuid, numeric, text, text, date, text) from public, anon;
grant execute on function public.api_record_expense(uuid, numeric, text, text, date, text) to authenticated;

-- ---------- discount ----------
create or replace function public.api_apply_discount(
  p_org uuid, p_subscription uuid, p_amount numeric, p_reason text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb; v_sub public.subscriptions; v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'apply_discount', p_key);
  if v_cached is not null then return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb); end if;

  select * into v_sub from public.subscriptions where id = p_subscription and org_id = p_org;
  if not found then return public.api_error('subscription_not_found'); end if;
  if p_amount is null or p_amount < 0 then return public.api_error('invalid_amount'); end if;
  if btrim(coalesce(p_reason, '')) = '' then return public.api_error('reason_required'); end if;

  update public.subscriptions
     set discount_amount = p_amount, discount_reason = btrim(p_reason)
   where id = p_subscription and org_id = p_org;

  v_response := public.api_ok(jsonb_build_object(
    'subscription_id', p_subscription, 'discount', p_amount, 'duplicate', false));
  perform public.api_store(p_org, 'apply_discount', p_key,
    jsonb_build_object('subscription', p_subscription, 'amount', p_amount), v_response);
  return v_response;
end $$;
revoke all on function public.api_apply_discount(uuid, uuid, numeric, text, text) from public, anon;
grant execute on function public.api_apply_discount(uuid, uuid, numeric, text, text) to authenticated;

-- ---------- renewal ----------
create or replace function public.api_renew_subscription(
  p_org uuid, p_subscription uuid, p_package uuid, p_key text, p_starts_on date default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb; v_old public.subscriptions; v_pkg public.packages; v_new public.subscriptions; v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'renew_subscription', p_key);
  if v_cached is not null then return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb); end if;

  select * into v_old from public.subscriptions where id = p_subscription and org_id = p_org;
  if not found then return public.api_error('subscription_not_found'); end if;
  select * into v_pkg from public.packages where id = p_package and org_id = p_org;
  if not found then return public.api_error('package_not_found'); end if;

  insert into public.subscriptions (org_id, swimmer_id, package_id, sessions_total, sessions_used, starts_on, status, created_by)
  values (p_org, v_old.swimmer_id, p_package, v_pkg.sessions_count, 0,
          coalesce(p_starts_on, current_date), 'active', auth.uid())
  returning * into v_new;

  v_response := public.api_ok(jsonb_build_object(
    'subscription_id', v_new.id, 'sessions_total', v_new.sessions_total, 'duplicate', false));
  perform public.api_store(p_org, 'renew_subscription', p_key,
    jsonb_build_object('subscription', p_subscription, 'package', p_package), v_response);
  return v_response;
end $$;
revoke all on function public.api_renew_subscription(uuid, uuid, uuid, text, date) from public, anon;
grant execute on function public.api_renew_subscription(uuid, uuid, uuid, text, date) to authenticated;

-- ---------- the operation list now covers the money layer ----------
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
    ('renew_subscription', 'api_renew_subscription')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
