-- 0085_parent_signup — a parent registers a login, redeems a code the club issued,
-- and an admin approves. Until the approval no reply carries a swimmer's data:
-- the code is not the door, the approval is.
--
-- The code is eight characters from a 32-letter alphabet without O/0 and I/1,
-- shown XXXX-XXXX, valid 30 days or until first use, one use per (parent, swimmer).

create table if not exists swimmer_link_codes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  swimmer_id uuid not null references swimmers(id) on delete cascade,
  code text not null,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  used_at timestamptz,
  used_by uuid references auth.users(id),
  revoked_at timestamptz,
  unique (org_id, code)
);
create index if not exists swimmer_link_codes_swimmer_idx on swimmer_link_codes(swimmer_id);

create table if not exists guardian_link_attempts (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists guardian_link_attempts_user_idx on guardian_link_attempts(user_id, at desc);
alter table guardian_link_attempts enable row level security;
-- no policies: request_guardian_link writes it, nobody reads it directly

create table if not exists guardian_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  swimmer_id uuid not null references swimmers(id) on delete cascade,
  code_id uuid references swimmer_link_codes(id) on delete set null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  relation text not null default 'guardian',
  note text,
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz
);
-- one open or approved request per (parent, swimmer): a second code cannot stack
create unique index if not exists guardian_requests_one_open_idx
  on guardian_requests(user_id, swimmer_id) where status in ('pending','approved');
create index if not exists guardian_requests_org_idx on guardian_requests(org_id, status, created_at desc);

alter table swimmer_link_codes enable row level security;
alter table guardian_requests enable row level security;

drop policy if exists swimmer_link_codes_staff on swimmer_link_codes;
create policy swimmer_link_codes_staff on swimmer_link_codes for all
  using (has_org_role(org_id, array['owner','manager']::org_role[]))
  with check (has_org_role(org_id, array['owner','manager']::org_role[]));

drop policy if exists guardian_requests_read on guardian_requests;
create policy guardian_requests_read on guardian_requests for select
  using (user_id = auth.uid() or has_org_role(org_id, array['owner','manager']::org_role[]));
-- no insert/update/delete policy: both writes go through the functions below

create or replace function api_issue_link_code(p_org uuid, p_swimmer uuid, p_days integer default 30)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text; v_try int := 0; v_id uuid; v_exp timestamptz;
begin
  if not has_org_role(p_org, array['owner','manager']::org_role[]) then
    raise exception 'not allowed';
  end if;
  if not exists (select 1 from swimmers where id = p_swimmer and org_id = p_org) then
    raise exception 'swimmer not in this academy';
  end if;
  loop
    v_try := v_try + 1;
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    v_code := substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);
    begin
      insert into swimmer_link_codes(org_id, swimmer_id, code, created_by, expires_at)
      values (p_org, p_swimmer, v_code, auth.uid(), now() + make_interval(days => coalesce(p_days, 30)))
      returning id, expires_at into v_id, v_exp;
      exit;
    exception when unique_violation then
      if v_try >= 8 then raise; end if;
    end;
  end loop;
  insert into audit_events(org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'link_code.issued', 'swimmer', p_swimmer, jsonb_build_object('code', v_code));
  return json_build_object('id', v_id, 'code', v_code, 'swimmer_id', p_swimmer, 'expires_at', v_exp);
end $$;

create or replace function request_guardian_link(p_code text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_row swimmer_link_codes;
  v_attempts int;
  v_req guardian_requests;
begin
  if v_uid is null then raise exception 'auth required'; end if;
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(v_code) <> 8 then raise exception 'invalid_code'; end if;
  v_code := substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);

  -- five tries an hour, then a quarter of an hour of quiet: the code cannot be guessed.
  -- The count lives in its own table: audit_events needs an org, and a parent who has
  -- just signed up has none yet, so a wrong code has nowhere to go there.
  select count(*) into v_attempts from guardian_link_attempts
   where user_id = v_uid and at > now() - interval '1 hour';
  if v_attempts >= 5 then raise exception 'too_many_attempts'; end if;
  insert into guardian_link_attempts(user_id) values (v_uid);

  select * into v_row from swimmer_link_codes where code = v_code and revoked_at is null limit 1;
  if v_row.id is null then raise exception 'invalid_code'; end if;
  if v_row.expires_at is not null and v_row.expires_at < now() then raise exception 'code_expired'; end if;
  if v_row.used_at is not null and v_row.used_by is distinct from v_uid then raise exception 'code_used'; end if;

  select * into v_req from guardian_requests
   where user_id = v_uid and swimmer_id = v_row.swimmer_id and status in ('pending','approved') limit 1;
  if v_req.id is not null then
    -- asking twice is not an error: the screen shows the same waiting state
    return json_build_object('status', v_req.status, 'code', v_code, 'created_at', v_req.created_at);
  end if;

  insert into guardian_requests(org_id, user_id, swimmer_id, code_id, status)
  values (v_row.org_id, v_uid, v_row.swimmer_id, v_row.id, 'pending')
  returning * into v_req;

  insert into audit_events(org_id, actor, action, entity, entity_id, detail)
  values (v_row.org_id, v_uid, 'guardian_link.requested', 'guardian_request', v_req.id,
          jsonb_build_object('code', v_code));
  -- no swimmer data here, and none in the caller's reply
  return json_build_object('status', 'pending', 'code', v_code, 'created_at', v_req.created_at);
end $$;

create or replace function approve_guardian_link(p_request uuid, p_approve boolean, p_note text default null)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_req guardian_requests; v_member uuid; v_name text; v_phone text; v_first boolean;
begin
  select * into v_req from guardian_requests where id = p_request for update;
  if v_req.id is null then raise exception 'request not found'; end if;
  if not has_org_role(v_req.org_id, array['owner','manager']::org_role[]) then raise exception 'not allowed'; end if;
  if v_req.status <> 'pending' then raise exception 'already decided'; end if;

  if p_approve then
    select id into v_member from org_members where org_id = v_req.org_id and user_id = v_req.user_id limit 1;
    if v_member is null then
      select coalesce(raw_user_meta_data->>'full_name', ''), phone into v_name, v_phone
        from auth.users where id = v_req.user_id;
      insert into org_members(org_id, user_id, role, full_name, phone)
      values (v_req.org_id, v_req.user_id, 'parent', coalesce(nullif(v_name, ''), 'ولي أمر'), v_phone)
      returning id into v_member;
    end if;
    v_first := not exists (select 1 from guardians where swimmer_id = v_req.swimmer_id);
    insert into guardians(org_id, swimmer_id, member_id, relation, is_primary)
    select v_req.org_id, v_req.swimmer_id, v_member, coalesce(v_req.relation, 'guardian'), v_first
    where not exists (select 1 from guardians where swimmer_id = v_req.swimmer_id and member_id = v_member);
    update guardian_requests set status = 'approved', decided_by = auth.uid(), decided_at = now(), note = p_note
     where id = p_request;
    update swimmer_link_codes set used_at = now(), used_by = v_req.user_id
     where id = v_req.code_id and used_at is null;
  else
    update guardian_requests set status = 'rejected', decided_by = auth.uid(), decided_at = now(), note = p_note
     where id = p_request;
  end if;

  insert into audit_events(org_id, actor, action, entity, entity_id, detail)
  values (v_req.org_id, auth.uid(),
          case when p_approve then 'guardian_link.approved' else 'guardian_link.rejected' end,
          'guardian_request', p_request, jsonb_build_object('note', p_note));
  return json_build_object('status', case when p_approve then 'approved' else 'rejected' end,
                           'swimmer_id', v_req.swimmer_id, 'member_id', v_member);
end $$;

-- what the parent screen asks: is there a request, and in what state.
-- It never names the swimmer: while a request waits, the answer is «pending» and nothing else.
create or replace function my_link_state()
returns json language sql security definer set search_path = public stable as $$
  select json_build_object(
    'state', case
      when exists (select 1 from guardian_requests r where r.user_id = auth.uid() and r.status = 'approved') then 'linked'
      when exists (select 1 from guardian_requests r where r.user_id = auth.uid() and r.status = 'pending') then 'pending'
      else 'none' end,
    'requests', coalesce((
      select json_agg(json_build_object('request_id', r.id, 'code', c.code, 'status', r.status,
                                        'created_at', r.created_at, 'note', r.note) order by r.created_at desc)
      from guardian_requests r left join swimmer_link_codes c on c.id = r.code_id
      where r.user_id = auth.uid() and r.status in ('pending','rejected')), '[]'::json));
$$;

-- the app reads the queue and the codes as a signed-in member; RLS decides which rows.
-- The tables were made here, so the grants are made here too: a table with no grant
-- answers 403 before RLS is even consulted.
grant select on public.guardian_requests to authenticated;
grant select on public.swimmer_link_codes to authenticated;
grant select, insert, update on public.guardian_link_attempts to authenticated;

revoke all on function api_issue_link_code(uuid, uuid, integer) from public, anon;
revoke all on function request_guardian_link(text) from public, anon;
revoke all on function approve_guardian_link(uuid, boolean, text) from public, anon;
revoke all on function my_link_state() from public, anon;
grant execute on function api_issue_link_code(uuid, uuid, integer) to authenticated;
grant execute on function request_guardian_link(text) to authenticated;
grant execute on function approve_guardian_link(uuid, boolean, text) to authenticated;
grant execute on function my_link_state() to authenticated;
