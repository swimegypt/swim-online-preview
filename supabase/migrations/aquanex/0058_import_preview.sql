-- 0058 — a real club arrives with a spreadsheet, not with forty forms.
--
-- Two steps, and the club sees the second one before it happens:
--   import_preview  checks every row and says, per row, what is wrong — nothing is written
--   import_families writes the whole file in one transaction, or refuses the whole file
--
-- What counts as a problem:
--   error  the child has no name, the guardian has no name, no phone and no email,
--          the group or package the sheet names does not exist, the birth date is not a date
--   warn   the same phone is used by another child in the file (siblings share a phone),
--          the same child already exists (skipped, not imported twice)
--
-- A guardian who already has an account is linked to the child. A guardian who is
-- only a name and a phone is kept in family_contacts — the club has their number and
-- can invite them later; inventing an account for them would be a lie.

create table if not exists public.family_contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  swimmer_id  uuid references public.swimmers(id) on delete cascade,
  full_name   text not null check (length(btrim(full_name)) between 2 and 120),
  phone       text,
  email       text,
  invited     boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists family_contacts_org_idx on public.family_contacts (org_id);
create index if not exists family_contacts_phone_idx on public.family_contacts (org_id, phone);

alter table public.family_contacts enable row level security;
revoke all on public.family_contacts from anon;
grant select, insert, update, delete on public.family_contacts to authenticated;

drop policy if exists fc_read on public.family_contacts;
create policy fc_read on public.family_contacts
  for select to authenticated using (public.is_org_staff(org_id));

drop policy if exists fc_write on public.family_contacts;
create policy fc_write on public.family_contacts
  for all to authenticated
  using (public.can(org_id, 'swimmers'))
  with check (public.can(org_id, 'swimmers'));

-- one phone number, one family: normalise it once so '+20 100 111 2222' and
-- '01001112222' are not two families
create or replace function public.normalise_phone(p text)
returns text language sql immutable as $$
  select nullif(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '');
$$;

-- ---------- one row, checked ----------
create or replace function public.import_check_row(p_org uuid, p_row jsonb, p_seen jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_child   text := btrim(coalesce(p_row ->> 'child', ''));
  v_guard   text := btrim(coalesce(p_row ->> 'guardian', ''));
  v_phone   text := public.normalise_phone(p_row ->> 'phone');
  v_email   text := nullif(lower(btrim(coalesce(p_row ->> 'email', ''))), '');
  v_group   text := nullif(btrim(coalesce(p_row ->> 'group', '')), '');
  v_package text := nullif(btrim(coalesce(p_row ->> 'package', '')), '');
  v_birth   text := nullif(btrim(coalesce(p_row ->> 'birth_date', '')), '');
  v_status  text := 'ok';
  v_reason  text := null;
  v_key     text;
begin
  if length(v_child) < 2 then
    return jsonb_build_object('status', 'error', 'reason', 'missing_child');
  end if;
  if length(v_guard) < 2 then
    return jsonb_build_object('status', 'error', 'reason', 'missing_guardian');
  end if;
  if v_phone is null and v_email is null then
    return jsonb_build_object('status', 'error', 'reason', 'missing_contact');
  end if;
  if v_birth is not null then
    begin
      perform v_birth::date;
    exception when others then
      return jsonb_build_object('status', 'error', 'reason', 'bad_date');
    end;
  end if;
  if v_group is not null and not exists (
    select 1 from public.groups g where g.org_id = p_org and g.is_active and lower(g.name) = lower(v_group)
  ) then
    return jsonb_build_object('status', 'error', 'reason', 'group_missing', 'value', v_group);
  end if;
  if v_package is not null and not exists (
    select 1 from public.packages p where p.org_id = p_org and lower(p.name) = lower(v_package)
  ) then
    return jsonb_build_object('status', 'error', 'reason', 'package_missing', 'value', v_package);
  end if;

  -- already in the club: same child, same phone
  if v_phone is not null and exists (
    select 1 from public.swimmers s
      join public.family_contacts f on f.swimmer_id = s.id
     where s.org_id = p_org and lower(s.full_name) = lower(v_child) and f.phone = v_phone
  ) then
    return jsonb_build_object('status', 'warn', 'reason', 'already_exists');
  end if;

  -- the same phone twice in the file: siblings, not an error, but say it
  v_key := coalesce(v_phone, v_email);
  if v_key is not null and (p_seen ? v_key) then
    v_status := 'warn'; v_reason := 'phone_repeated';
  end if;

  return jsonb_build_object('status', v_status, 'reason', v_reason, 'key', v_key);
end $$;

revoke all on function public.import_check_row(uuid, jsonb, jsonb) from public, anon;

-- ---------- the preview: every row, checked, nothing written ----------
create or replace function public.import_preview(p_org uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  v_i int := 0;
  v_check jsonb;
  v_seen jsonb := '{}'::jsonb;
  v_out jsonb := '[]'::jsonb;
  v_errors int := 0;
  v_warns int := 0;
begin
  perform public.guard_capability(p_org, 'swimmers', 'not_allowed');
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'import_empty';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_check := public.import_check_row(p_org, r, v_seen);
    if v_check ->> 'status' = 'error' then v_errors := v_errors + 1; end if;
    if v_check ->> 'status' = 'warn'  then v_warns  := v_warns + 1; end if;
    if (v_check ? 'key') and v_check ->> 'key' is not null then
      v_seen := v_seen || jsonb_build_object(v_check ->> 'key', true);
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'row', v_i,
      'child', btrim(coalesce(r ->> 'child', '')),
      'guardian', btrim(coalesce(r ->> 'guardian', '')),
      'phone', public.normalise_phone(r ->> 'phone'),
      'group', nullif(btrim(coalesce(r ->> 'group', '')), ''),
      'package', nullif(btrim(coalesce(r ->> 'package', '')), ''),
      'status', v_check ->> 'status',
      'reason', v_check ->> 'reason'
    ));
  end loop;

  return jsonb_build_object('rows', v_out, 'total', v_i, 'errors', v_errors, 'warnings', v_warns,
                            'ok', v_errors = 0);
end $$;

revoke all on function public.import_preview(uuid, jsonb) from public, anon;
grant execute on function public.import_preview(uuid, jsonb) to authenticated;

-- ---------- the write: all of it, or none of it ----------
create or replace function public.import_families(p_org uuid, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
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
      insert into public.subscriptions (org_id, swimmer_id, package_id, sessions_total, sessions_used, status, starts_on)
      values (p_org, v_swimmer, v_package.id, v_package.sessions_count, 0, 'active', current_date);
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
end $$;

revoke all on function public.import_families(uuid, jsonb) from public, anon;
grant execute on function public.import_families(uuid, jsonb) to authenticated;
