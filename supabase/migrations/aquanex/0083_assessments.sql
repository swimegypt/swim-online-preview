-- 0083: the passport's assessments write through the layer
--
-- A time and a skill rating were inserted straight at the tables from the
-- swimmer's passport, so a mark could carry a stroke nobody swims, a distance of
-- zero, a negative time or a date in the future, and nothing recorded who
-- entered it. Each now has its own operation: validated, stamped with the coach
-- who entered it, and audited.

create or replace function public.api_add_mark(
  p_org uuid, p_swimmer uuid, p_stroke text, p_distance_m int, p_seconds numeric,
  p_recorded_on date, p_kind text, p_meet_name text, p_note text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_stroke text := lower(btrim(coalesce(p_stroke, '')));
  v_kind text := lower(btrim(coalesce(p_kind, 'trial')));
  v_row public.swim_marks;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');

  v_cached := public.api_lookup(p_org, 'add_mark', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if not exists (select 1 from public.swimmers where id = p_swimmer and org_id = p_org) then
    return public.api_error('swimmer_not_found');
  end if;
  if v_stroke not in ('free', 'back', 'breast', 'fly', 'im') then
    return public.api_error('bad_stroke');
  end if;
  if p_distance_m is null or p_distance_m <= 0 or p_distance_m > 10000 then
    return public.api_error('bad_distance');
  end if;
  if p_seconds is null or p_seconds <= 0 or p_seconds > 36000 then
    return public.api_error('bad_time');
  end if;
  if p_recorded_on is null then return public.api_error('bad_date'); end if;
  if p_recorded_on > current_date then return public.api_error('bad_date'); end if;
  if v_kind not in ('trial', 'competition') then return public.api_error('bad_kind'); end if;

  insert into public.swim_marks (org_id, swimmer_id, stroke, distance_m, seconds, recorded_on,
                                 kind, meet_name, note, recorded_by)
  values (p_org, p_swimmer, v_stroke, p_distance_m, p_seconds, p_recorded_on,
          v_kind, nullif(btrim(coalesce(p_meet_name, '')), ''),
          nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning * into v_row;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'mark_added', 'swim_marks', v_row.id,
          jsonb_build_object('swimmer_id', p_swimmer, 'stroke', v_row.stroke,
                             'distance_m', v_row.distance_m, 'seconds', v_row.seconds,
                             'recorded_on', v_row.recorded_on, 'kind', v_row.kind));

  v_response := public.api_ok(jsonb_build_object(
    'mark_id', v_row.id, 'swimmer_id', p_swimmer, 'stroke', v_row.stroke,
    'distance_m', v_row.distance_m, 'seconds', v_row.seconds, 'duplicate', false));
  perform public.api_store(p_org, 'add_mark', p_key,
    jsonb_build_object('swimmer', p_swimmer, 'stroke', v_stroke, 'distance_m', p_distance_m,
                       'seconds', p_seconds, 'recorded_on', p_recorded_on), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_mark(uuid, uuid, text, int, numeric, date, text, text, text, text) from public, anon;
grant execute on function public.api_add_mark(uuid, uuid, text, int, numeric, date, text, text, text, text) to authenticated;

create or replace function public.api_add_skill_rating(
  p_org uuid, p_swimmer uuid, p_skill text, p_stars int, p_assessed_on date, p_note text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_skill text := lower(btrim(coalesce(p_skill, '')));
  v_row public.skill_ratings;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');

  v_cached := public.api_lookup(p_org, 'add_skill_rating', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if not exists (select 1 from public.swimmers where id = p_swimmer and org_id = p_org) then
    return public.api_error('swimmer_not_found');
  end if;
  if v_skill not in ('free', 'back', 'breast', 'fly') then
    return public.api_error('bad_skill');
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then return public.api_error('bad_stars'); end if;
  if p_assessed_on is null then return public.api_error('bad_date'); end if;
  if p_assessed_on > current_date then return public.api_error('bad_date'); end if;

  insert into public.skill_ratings (org_id, swimmer_id, skill, stars, assessed_on, note, assessed_by)
  values (p_org, p_swimmer, v_skill, p_stars, p_assessed_on,
          nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning * into v_row;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'skill_rated', 'skill_ratings', v_row.id,
          jsonb_build_object('swimmer_id', p_swimmer, 'skill', v_row.skill,
                             'stars', v_row.stars, 'assessed_on', v_row.assessed_on));

  v_response := public.api_ok(jsonb_build_object(
    'rating_id', v_row.id, 'swimmer_id', p_swimmer, 'skill', v_row.skill,
    'stars', v_row.stars, 'duplicate', false));
  perform public.api_store(p_org, 'add_skill_rating', p_key,
    jsonb_build_object('swimmer', p_swimmer, 'skill', v_skill, 'assessed_on', p_assessed_on), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_skill_rating(uuid, uuid, text, int, date, text, text) from public, anon;
grant execute on function public.api_add_skill_rating(uuid, uuid, text, int, date, text, text) to authenticated;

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
    ('add_skill_rating', 'api_add_skill_rating')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
