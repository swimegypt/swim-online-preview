-- 0082: the family and team records write through the layer
--
-- Four writes on the members and family screens went straight at the tables:
-- a guardian's number on the member row, cancelling an invitation, keeping a
-- member's address, and linking a guardian to a swimmer. None of them left a
-- record of who did it, and a bad number, an address that is not an address or
-- a link to a swimmer from another club were all accepted. Each now has its
-- own operation: validated, audited, idempotent.

create or replace function public.api_update_member_phone(
  p_org uuid, p_member uuid, p_phone text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.org_members;
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;

  select * into v_row from public.org_members where id = p_member and org_id = p_org;
  if not found then return public.api_error('member_not_found'); end if;
  -- the office edits anyone's number; a member edits their own
  if v_row.user_id <> auth.uid()
     and not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'update_member_phone', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if v_phone is not null and (length(v_phone) < 6 or v_phone !~ '^[0-9+() -]+$') then
    return public.api_error('bad_phone');
  end if;

  update public.org_members set phone = v_phone where id = p_member and org_id = p_org;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'member_phone_updated', 'org_members', p_member,
          jsonb_build_object('phone', v_phone));

  v_response := public.api_ok(jsonb_build_object('member_id', p_member, 'phone', v_phone, 'duplicate', false));
  perform public.api_store(p_org, 'update_member_phone', p_key,
    jsonb_build_object('member', p_member), v_response);
  return v_response;
end $$;
revoke all on function public.api_update_member_phone(uuid, uuid, text, text) from public, anon;
grant execute on function public.api_update_member_phone(uuid, uuid, text, text) to authenticated;

create or replace function public.api_delete_invite(
  p_org uuid, p_invite uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_row public.member_invites;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'delete_invite', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.member_invites where id = p_invite and org_id = p_org for update;
  if not found then return public.api_error('invite_not_found'); end if;

  delete from public.member_invites where id = v_row.id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'invite_cancelled', 'member_invites', v_row.id,
          jsonb_build_object('email', v_row.email, 'role', v_row.role));

  v_response := public.api_ok(jsonb_build_object('invite_id', v_row.id, 'email', v_row.email, 'deleted', true, 'duplicate', false));
  perform public.api_store(p_org, 'delete_invite', p_key,
    jsonb_build_object('invite', p_invite), v_response);
  return v_response;
end $$;
revoke all on function public.api_delete_invite(uuid, uuid, text) from public, anon;
grant execute on function public.api_delete_invite(uuid, uuid, text) to authenticated;

create or replace function public.api_save_contact(
  p_org uuid, p_member uuid, p_email text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_email text := btrim(coalesce(p_email, ''));
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'save_contact', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if not exists (select 1 from public.org_members where id = p_member and org_id = p_org) then
    return public.api_error('member_not_found');
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return public.api_error('bad_email');
  end if;

  insert into public.member_contacts (member_id, org_id, email)
  values (p_member, p_org, lower(v_email))
  on conflict (member_id) do update set email = excluded.email;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'member_contact_saved', 'member_contacts', p_member,
          jsonb_build_object('email', lower(v_email)));

  v_response := public.api_ok(jsonb_build_object('member_id', p_member, 'email', lower(v_email), 'duplicate', false));
  perform public.api_store(p_org, 'save_contact', p_key,
    jsonb_build_object('member', p_member, 'email', lower(v_email)), v_response);
  return v_response;
end $$;
revoke all on function public.api_save_contact(uuid, uuid, text, text) from public, anon;
grant execute on function public.api_save_contact(uuid, uuid, text, text) to authenticated;

create or replace function public.api_add_guardian(
  p_org uuid, p_swimmer uuid, p_member uuid, p_relation text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_relation text := nullif(btrim(coalesce(p_relation, '')), '');
  v_row public.guardians;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'add_guardian', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  if not exists (select 1 from public.swimmers where id = p_swimmer and org_id = p_org) then
    return public.api_error('swimmer_not_found');
  end if;
  if not exists (select 1 from public.org_members where id = p_member and org_id = p_org) then
    return public.api_error('member_not_found');
  end if;
  if exists (select 1 from public.guardians where swimmer_id = p_swimmer and member_id = p_member) then
    return public.api_error('guardian_exists');
  end if;

  insert into public.guardians (org_id, swimmer_id, member_id, relation)
  values (p_org, p_swimmer, p_member, coalesce(v_relation, 'guardian'))
  returning * into v_row;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'guardian_added', 'guardians', v_row.id,
          jsonb_build_object('swimmer_id', p_swimmer, 'member_id', p_member, 'relation', v_row.relation));

  v_response := public.api_ok(jsonb_build_object(
    'guardian_id', v_row.id, 'swimmer_id', p_swimmer, 'member_id', p_member,
    'relation', v_row.relation, 'duplicate', false));
  perform public.api_store(p_org, 'add_guardian', p_key,
    jsonb_build_object('swimmer', p_swimmer, 'member', p_member), v_response);
  return v_response;
end $$;
revoke all on function public.api_add_guardian(uuid, uuid, uuid, text, text) from public, anon;
grant execute on function public.api_add_guardian(uuid, uuid, uuid, text, text) to authenticated;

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
    ('add_guardian', 'api_add_guardian')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;

-- 0082 (b): the swimmer edit form sends medical_flag, which the whitelist did not
-- know: every save from the swimmer profile was refused with field_not_allowed,
-- and the guardian's number saved inside the same form landed while the rest of
-- the save was lost. The field is allowed now, with its own values checked.

CREATE OR REPLACE FUNCTION public.api_update_swimmer(p_org uuid, p_swimmer uuid, p_patch jsonb, p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cached jsonb;
  v_row public.swimmers;
  v_name text;
  v_response jsonb;
  v_allowed text[] := array['full_name', 'birth_date', 'gender', 'level', 'medical_notes', 'medical_flag', 'is_active', 'branch_id'];
  v_key text;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');

  v_cached := public.api_lookup(p_org, 'update_swimmer', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_row from public.swimmers where id = p_swimmer and org_id = p_org for update;
  if not found then return public.api_error('swimmer_not_found'); end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then return public.api_error('nothing_to_save'); end if;

  -- one whitelist, checked here: a field outside it is refused, not silently dropped
  for v_key in select jsonb_object_keys(p_patch) loop
    if not (v_key = any (v_allowed)) then
      return public.api_error('field_not_allowed');
    end if;
  end loop;

  if p_patch ? 'full_name' then
    v_name := btrim(coalesce(p_patch ->> 'full_name', ''));
    if length(v_name) < 2 then return public.api_error('name_too_short'); end if;
    if length(v_name) > 120 then return public.api_error('name_too_long'); end if;
  end if;
  if p_patch ? 'gender' and nullif(p_patch ->> 'gender', '') is not null
     and (p_patch ->> 'gender') not in ('male', 'female') then
    return public.api_error('bad_gender');
  end if;
  if p_patch ? 'birth_date' and nullif(p_patch ->> 'birth_date', '') is not null
     and (p_patch ->> 'birth_date')::date <= date '1990-01-01' then
    return public.api_error('bad_birth_date');
  end if;
  if p_patch ? 'medical_flag' and nullif(p_patch ->> 'medical_flag', '') is not null
     and (p_patch ->> 'medical_flag') not in ('injury', 'allergy', 'chronic', 'other') then
    return public.api_error('bad_medical_flag');
  end if;
  if p_patch ? 'branch_id' and p_patch ->> 'branch_id' is not null and not exists (
    select 1 from public.branches where id = (p_patch ->> 'branch_id')::uuid and org_id = p_org
  ) then
    return public.api_error('branch_not_found');
  end if;

  update public.swimmers s set
    full_name = case when p_patch ? 'full_name' then v_name else s.full_name end,
    birth_date = case when p_patch ? 'birth_date' then nullif(p_patch ->> 'birth_date', '')::date else s.birth_date end,
    gender = case when p_patch ? 'gender' then nullif(p_patch ->> 'gender', '') else s.gender end,
    level = case when p_patch ? 'level' then nullif(p_patch ->> 'level', '') else s.level end,
    medical_notes = case when p_patch ? 'medical_notes' then nullif(p_patch ->> 'medical_notes', '') else s.medical_notes end,
    medical_flag = case when p_patch ? 'medical_flag' then nullif(p_patch ->> 'medical_flag', '') else s.medical_flag end,
    is_active = case when p_patch ? 'is_active' then (p_patch ->> 'is_active')::boolean else s.is_active end,
    branch_id = case when p_patch ? 'branch_id' then nullif(p_patch ->> 'branch_id', '')::uuid else s.branch_id end
  where s.id = v_row.id
  returning * into v_row;

  v_response := public.api_ok(jsonb_build_object(
    'swimmer_id', v_row.id, 'full_name', v_row.full_name, 'duplicate', false));
  perform public.api_store(p_org, 'update_swimmer', p_key,
    jsonb_build_object('swimmer', p_swimmer, 'fields', (select jsonb_agg(k) from jsonb_object_keys(p_patch) k)), v_response);
  return v_response;
end $function$;

revoke all on function public.api_update_swimmer(uuid, uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_swimmer(uuid, uuid, jsonb, text) to authenticated;
