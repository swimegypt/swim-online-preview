-- 0088 — a link request always carries the parent's phone, or it does not enter the queue.
--
-- The phone is the parent's identifier and the number the admin calls. The request
-- took it from the signup metadata only, so an account created any other way (an
-- admin-created account, an older account, a sign-in by email) reached the queue
-- with a dash where the number should be. Three sources, in order: the metadata
-- the signup wrote, the phone the auth provider stored, and the address itself —
-- a phone-created account lives at p<digits>@parents.aquanex.app, so the number is
-- recoverable from it. If none of them yields a number, the request is refused
-- instead of being queued without the one thing the admin needs.
create or replace function public.request_guardian_link(p_code text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_code text; v_row swimmer_link_codes; v_attempts int; v_req guardian_requests;
  v_name text; v_phone text; v_email text; v_meta_phone text; v_auth_phone text;
begin
  if v_uid is null then raise exception 'auth required'; end if;
  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if length(v_code) <> 8 then raise exception 'invalid_code'; end if;
  v_code := substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4);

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
    return json_build_object('status', v_req.status, 'code', v_code, 'created_at', v_req.created_at);
  end if;

  -- the queue shows a name and a phone, and the parent has no org row yet:
  -- take them from the signup itself, here, so the admin never reads auth directly
  select coalesce(nullif(raw_user_meta_data->>'full_name',''), split_part(email,'@',1)),
         nullif(raw_user_meta_data->>'phone',''),
         nullif(raw_user_meta_data->>'phone_number',''),
         nullif(phone,''),
         email
    into v_name, v_meta_phone, v_phone, v_auth_phone, v_email
    from auth.users where id = v_uid;

  v_phone := coalesce(v_meta_phone, v_auth_phone);
  if v_phone is null and v_email ~* '^p[0-9]{8,15}@parents\.aquanex\.app$' then
    v_phone := '+' || substring(v_email from 2 for position('@' in v_email) - 2);
  end if;
  if v_phone is null or length(regexp_replace(v_phone, '\D', '', 'g')) < 8 then
    raise exception 'phone_required';
  end if;

  insert into guardian_requests(org_id, user_id, swimmer_id, code_id, status, full_name, phone)
  values (v_row.org_id, v_uid, v_row.swimmer_id, v_row.id, 'pending', v_name, v_phone)
  returning * into v_req;

  insert into audit_events(org_id, actor, action, entity, entity_id, detail)
  values (v_row.org_id, v_uid, 'guardian_link.requested', 'guardian_request', v_req.id,
          jsonb_build_object('code', v_code));
  return json_build_object('status', 'pending', 'code', v_code, 'created_at', v_req.created_at);
end $function$;
