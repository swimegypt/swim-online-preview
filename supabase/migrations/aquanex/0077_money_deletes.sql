-- 0077: deleting money, on the shared contract
--
-- The payments screen deleted a payment or a refund straight from the table: no
-- capability check beyond the row policy, no key, and nothing in the audit log.
-- Both now go through the layer, and a deletion leaves a record of who did it.

create or replace function public.api_delete_payment(
  p_org uuid, p_payment uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.payments;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'payments_delete', 'not_allowed_payments_delete');

  v_cached := public.api_lookup(p_org, 'delete_payment', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.payments where id = p_payment and org_id = p_org for update;
  if not found then return public.api_error('payment_not_found'); end if;

  delete from public.payments where id = v_row.id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'payment_deleted', 'payments', v_row.id,
          jsonb_build_object('amount', v_row.amount, 'method', v_row.method,
                             'swimmer_id', v_row.swimmer_id, 'paid_on', v_row.paid_on));

  v_response := public.api_ok(jsonb_build_object(
    'payment_id', v_row.id, 'amount', v_row.amount, 'deleted', true, 'duplicate', false));
  perform public.api_store(p_org, 'delete_payment', p_key,
    jsonb_build_object('payment', p_payment), v_response);
  return v_response;
end $$;
revoke all on function public.api_delete_payment(uuid, uuid, text) from public, anon;
grant execute on function public.api_delete_payment(uuid, uuid, text) to authenticated;

create or replace function public.api_delete_refund(
  p_org uuid, p_refund uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.payment_refunds;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'payments_delete', 'not_allowed_payments_delete');

  v_cached := public.api_lookup(p_org, 'delete_refund', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.payment_refunds where id = p_refund and org_id = p_org for update;
  if not found then return public.api_error('refund_not_found'); end if;

  delete from public.payment_refunds where id = v_row.id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'refund_deleted', 'payment_refunds', v_row.id,
          jsonb_build_object('amount', v_row.amount, 'payment_id', v_row.payment_id));

  v_response := public.api_ok(jsonb_build_object(
    'refund_id', v_row.id, 'amount', v_row.amount, 'deleted', true, 'duplicate', false));
  perform public.api_store(p_org, 'delete_refund', p_key,
    jsonb_build_object('refund', p_refund), v_response);
  return v_response;
end $$;
revoke all on function public.api_delete_refund(uuid, uuid, text) from public, anon;
grant execute on function public.api_delete_refund(uuid, uuid, text) to authenticated;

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
    ('delete_refund', 'api_delete_refund')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
