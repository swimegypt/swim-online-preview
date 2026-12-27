-- 0074: groups with their weekly time, on the shared contract
--
-- Step 3 wrote a group and then its slot as two separate table writes: a
-- failure between them left a group with no time, and nothing stopped a double
-- tap from making two groups. One call now creates the group and its first slot
-- together, with a key.

create or replace function public.api_add_group(
  p_org uuid, p_name text, p_branch uuid, p_capacity integer,
  p_day integer, p_start time, p_end time, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_name text := btrim(coalesce(p_name, ''));
  v_group public.groups;
  v_slot public.group_sessions;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'add_group', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
  if p_branch is null or not exists (
    select 1 from public.branches where id = p_branch and org_id = p_org
  ) then
    return public.api_error('branch_not_found');
  end if;
  if p_capacity is not null and p_capacity <= 0 then return public.api_error('bad_capacity'); end if;
  if p_day is null or p_day < 0 or p_day > 6 then return public.api_error('bad_day'); end if;
  if p_start is null or p_end is null or p_end <= p_start then return public.api_error('bad_time'); end if;
  if exists (select 1 from public.groups where org_id = p_org and lower(name) = lower(v_name)) then
    return public.api_error('group_exists');
  end if;

  insert into public.groups (org_id, branch_id, name, capacity, is_active)
  values (p_org, p_branch, v_name, coalesce(p_capacity, 20), true)
  returning * into v_group;

  insert into public.group_sessions (org_id, group_id, day_of_week, starts_at, ends_at)
  values (p_org, v_group.id, p_day, p_start, p_end)
  returning * into v_slot;

  v_response := public.api_ok(jsonb_build_object(
    'group_id', v_group.id, 'name', v_group.name, 'branch_id', v_group.branch_id,
    'capacity', v_group.capacity, 'slot_id', v_slot.id, 'duplicate', false));
  perform public.api_store(p_org, 'add_group', p_key,
    jsonb_build_object('name', v_name, 'branch', p_branch, 'day', p_day), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_group(uuid, text, uuid, integer, integer, time, time, text) from public, anon;
grant execute on function public.api_add_group(uuid, text, uuid, integer, integer, time, time, text) to authenticated;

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
    ('add_group', 'api_add_group')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
