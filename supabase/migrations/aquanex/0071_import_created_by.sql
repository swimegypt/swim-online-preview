-- 0071: the family import never wrote a subscription
--
-- import_families inserted into subscriptions without created_by, which is
-- NOT NULL with no default, so any file with a package column failed on the
-- first row (found by the browser proof on staging: "null value in column
-- created_by of relation subscriptions"). The API layer already reserves the
-- idempotency key before the work and rolls the key back on failure, so the
-- refusal was clean; the insert itself was simply incomplete.

CREATE OR REPLACE FUNCTION public.import_families(p_org uuid, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r jsonb;
  v_swimmer uuid;
  v_group uuid;
  v_package record;
  v_member uuid;
  v_count_sw int := 0;
  v_count_link int := 0;
  v_count_sub int := 0;
  v_count_contact int := 0;
  v_count_skip int := 0;
  v_name text;
  v_guardian text;
  v_phone text;
  v_email text;
  v_i int := 0;
  v_check jsonb;
  v_seen jsonb := '{}'::jsonb;
begin
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'import_empty';
  end if;

  -- check the whole file first: one bad row refuses everything, and says which row
  for r in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_check := public.import_check_row(p_org, r, v_seen);
    if v_check ->> 'status' = 'error' then
      raise exception 'import_row_invalid' using detail = v_i::text || ':' || (v_check ->> 'reason');
    end if;
    if (v_check ? 'key') and v_check ->> 'key' is not null then
      v_seen := v_seen || jsonb_build_object(v_check ->> 'key', true);
    end if;
  end loop;

  v_i := 0;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_name := btrim(coalesce(r ->> 'child', ''));
    v_guardian := btrim(coalesce(r ->> 'guardian', ''));
    v_phone := public.normalise_phone(r ->> 'phone');
    v_email := nullif(lower(btrim(coalesce(r ->> 'email', ''))), '');

    -- already here: count it as skipped, do not create a second child
    if v_phone is not null and exists (
      select 1 from public.swimmers s
        join public.family_contacts f on f.swimmer_id = s.id
       where s.org_id = p_org and lower(s.full_name) = lower(v_name) and f.phone = v_phone
    ) then
      v_count_skip := v_count_skip + 1;
      continue;
    end if;

    insert into public.swimmers (org_id, branch_id, full_name, birth_date, gender, level)
    values (
      p_org,
      (select b.id from public.branches b where b.org_id = p_org and b.is_active order by b.created_at limit 1),
      v_name,
      nullif(btrim(coalesce(r ->> 'birth_date', '')), '')::date,
      nullif(btrim(coalesce(r ->> 'gender', '')), ''),
      nullif(btrim(coalesce(r ->> 'level', '')), '')
    ) returning id into v_swimmer;
    v_count_sw := v_count_sw + 1;

    insert into public.family_contacts (org_id, swimmer_id, full_name, phone, email)
    values (p_org, v_swimmer, v_guardian, v_phone, v_email);
    v_count_contact := v_count_contact + 1;

    if nullif(btrim(coalesce(r ->> 'group', '')), '') is not null then
      select g.id into v_group from public.groups g
       where g.org_id = p_org and g.is_active and lower(g.name) = lower(btrim(r ->> 'group')) limit 1;
      insert into public.group_members (org_id, group_id, swimmer_id)
      values (p_org, v_group, v_swimmer)
      on conflict (group_id, swimmer_id) do nothing;
      v_count_link := v_count_link + 1;
    end if;

    if nullif(btrim(coalesce(r ->> 'package', '')), '') is not null then
      select * into v_package from public.packages p
       where p.org_id = p_org and lower(p.name) = lower(btrim(r ->> 'package')) limit 1;
      insert into public.subscriptions (org_id, swimmer_id, package_id, sessions_total, sessions_used, status, starts_on, created_by)
      values (p_org, v_swimmer, v_package.id, v_package.sessions_count, 0, 'active', current_date, auth.uid());
      v_count_sub := v_count_sub + 1;
    end if;

    if v_email is not null then
      select m.id into v_member
        from public.org_members m
        join public.member_contacts c on c.member_id = m.id
       where m.org_id = p_org and m.is_active and lower(c.email) = v_email limit 1;
      if v_member is not null then
        insert into public.guardians (org_id, swimmer_id, member_id, relation, is_primary)
        values (p_org, v_swimmer, v_member, 'guardian', true)
        on conflict (swimmer_id, member_id) do nothing;
      end if;
    end if;
  end loop;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'families_imported', 'swimmers', null,
          jsonb_build_object('rows', v_i, 'swimmers', v_count_sw, 'groups', v_count_link,
                             'subscriptions', v_count_sub, 'contacts', v_count_contact,
                             'skipped', v_count_skip));

  return jsonb_build_object('rows', v_i, 'swimmers', v_count_sw, 'groups', v_count_link,
                            'subscriptions', v_count_sub, 'contacts', v_count_contact,
                            'skipped', v_count_skip);
end $function$
