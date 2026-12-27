-- 0079: an expense deleted, on the shared contract
--
-- Recording an expense already went through api_record_expense, but the
-- expenses screen added and deleted rows straight at the table, so a deletion
-- left no record of who removed what. Adding now goes through the operation
-- that already existed; deleting gets its own.

create or replace function public.api_delete_expense(
  p_org uuid, p_expense uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.expenses;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'delete_expense', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.expenses where id = p_expense and org_id = p_org for update;
  if not found then return public.api_error('expense_not_found'); end if;

  delete from public.expenses where id = v_row.id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'expense_deleted', 'expenses', v_row.id,
          jsonb_build_object('amount', v_row.amount, 'category', v_row.category, 'spent_on', v_row.spent_on));

  v_response := public.api_ok(jsonb_build_object(
    'expense_id', v_row.id, 'amount', v_row.amount, 'deleted', true, 'duplicate', false));
  perform public.api_store(p_org, 'delete_expense', p_key,
    jsonb_build_object('expense', p_expense), v_response);
  return v_response;
end $$;
revoke all on function public.api_delete_expense(uuid, uuid, text) from public, anon;
grant execute on function public.api_delete_expense(uuid, uuid, text) to authenticated;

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
    ('delete_expense', 'api_delete_expense')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
