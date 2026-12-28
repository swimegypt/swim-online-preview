-- 0097 — the family hears about the session itself, in the words the club already uses.
--
-- The wording is the live system's own (attendance.mark in the academy's server), the one
-- Bilal has seen arrive on parents' phones: a title that names the child and the fact, and
-- a body that says whether the session came off the subscription and what is left.
--
-- Attendance is a transaction, not an announcement: one row per child per day, a correction
-- updates that row instead of adding a second, and it does not count against the daily
-- ceiling that protects families from noise. A guardian who switched attendance off is not
-- written to at all; a make-up session is not covered by that switch, the same split the
-- live system makes.

create or replace function public.notify_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_name text;
  v_session text;
  v_left int;
  v_total int;
  v_day text;
  v_title text;
  v_body text;
  v_title_en text;
  v_body_en text;
  v_kind text;
begin
  -- a plain edit (a note, a correction that changes nothing else) is not news
  if tg_op = 'UPDATE' and old.status = new.status and old.owed is not distinct from new.owed then
    return new;
  end if;

  select full_name into v_name from public.swimmers where id = new.swimmer_id;
  select name into v_session from public.groups where id = new.group_id;
  v_session := coalesce(v_session, 'التمرين');
  v_day := to_char(new.session_date, 'DD/MM/YYYY');

  if new.subscription_id is not null then
    select greatest(0, s.sessions_total - s.sessions_used), s.sessions_total
      into v_left, v_total
      from public.subscriptions s where s.id = new.subscription_id;
  end if;

  -- a substitute's session is a make-up: the guardian's ordinary attendance switch
  -- does not silence it, because it is about a session that was arranged separately
  v_kind := case when new.makeup_for is not null then 'attendance_makeup' else 'attendance' end;

  if new.status = 'present' then
    v_title := format('سُجل حضور %s', v_name);
    v_title_en := format('Present: %s', v_name);
    if new.subscription_id is not null then
      v_body := format('%s — %s — يُحتسب التمرين من الاشتراك، باقي %s من %s', v_session, v_day, v_left, v_total);
      v_body_en := format('%s — %s — session counted, %s of %s left', v_session, v_day, v_left, v_total);
    else
      v_body := format('%s — %s — يُحتسب التمرين من الاشتراك، مفيش رصيد والحصة اتسجلت مستحق', v_session, v_day);
      v_body_en := format('%s — %s — session counted, no balance left, the session stands as owed', v_session, v_day);
    end if;

  elsif new.status = 'absent' then
    v_title := format('سُجل غياب %s', v_name);
    v_title_en := format('Absent: %s', v_name);
    if new.subscription_id is not null then
      v_body := format('%s — %s — يُحتسب التمرين من الاشتراك، باقي %s من %s', v_session, v_day, v_left, v_total);
      v_body_en := format('%s — %s — session counted, %s of %s left', v_session, v_day, v_left, v_total);
    else
      v_body := format('%s — %s — يُحتسب التمرين من الاشتراك، مفيش رصيد والحصة اتسجلت مستحق', v_session, v_day);
      v_body_en := format('%s — %s — session counted, no balance left, the session stands as owed', v_session, v_day);
    end if;

  elsif new.status = 'excused' then
    v_title := format('سُجل غياب بإذن %s', v_name);
    v_title_en := format('Excused absence: %s', v_name);
    v_body := format('%s — %s — لا يُحتسب من الاشتراك، حصته زي ما هي', v_session, v_day);
    v_body_en := format('%s — %s — not counted, their session is unchanged', v_session, v_day);

  else
    v_title := format('سُجل غياب مرضي %s', v_name);
    v_title_en := format('Sick absence: %s', v_name);
    v_body := format('%s — %s — لا يُحتسب من الاشتراك، حصته زي ما هي', v_session, v_day);
    v_body_en := format('%s — %s — not counted, their session is unchanged', v_session, v_day);
  end if;

  for r in select user_id, org_id from public.parents_of_swimmer(new.swimmer_id) loop
    perform public.queue_notification(
      r.org_id, r.user_id, v_kind,
      v_title, v_body, '#/children',
      jsonb_build_object('swimmer', new.swimmer_id, 'date', new.session_date,
                         'status', new.status, 'owed', new.owed, 'left', v_left),
      'attendance:' || new.swimmer_id::text || ':' || new.session_date::text,
      v_title, v_title_en, v_body_en, v_title_en);
  end loop;

  return new;
end $$;

-- attendance no longer counts against the daily ceiling: a family with four children has to
-- hear about four children. Repeating the same row is what the dedupe key prevents.
create or replace function public.queue_notification(
  p_org uuid, p_user uuid, p_kind text, p_title text, p_body text default null,
  p_route text default null, p_payload jsonb default '{}'::jsonb, p_dedupe text default null,
  p_merge_title text default null, p_title_en text default null, p_body_en text default null,
  p_merge_title_en text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_prefs jsonb; v_policy boolean; v_hour int; v_deliver timestamptz;
  v_today int; v_existing notifications; v_id uuid;
begin
  if p_org is null or p_user is null then return null; end if;

  select coalesce((select enabled from org_notification_policy where org_id = p_org and kind = p_kind), true) into v_policy;
  if not v_policy then return null; end if;

  select kinds into v_prefs from notification_prefs where user_id = p_user;
  if v_prefs is not null and (v_prefs -> p_kind) is not null and (v_prefs ->> p_kind)::boolean is false then
    return null;
  end if;

  v_hour := extract(hour from (now() at time zone 'Africa/Cairo'))::int;
  v_deliver := now();
  if p_kind <> 'message' and (v_hour >= 21 or v_hour < 8) then
    v_deliver := date_trunc('day', now() at time zone 'Africa/Cairo');
    if v_hour >= 21 then v_deliver := v_deliver + interval '1 day'; end if;
    v_deliver := (v_deliver + interval '8 hours') at time zone 'Africa/Cairo';
  end if;

  if p_dedupe is not null then
    select * into v_existing from notifications where user_id = p_user and dedupe_key = p_dedupe limit 1;
    if v_existing.id is not null then
      update notifications
         set payload = coalesce(payload, '{}'::jsonb) || coalesce(p_payload, '{}'::jsonb),
             title = coalesce(p_merge_title, title),
             body = coalesce(p_body, body),
             title_en = coalesce(p_merge_title_en, title_en),
             body_en = coalesce(p_body_en, body_en),
             read_at = null
       where id = v_existing.id;
      return v_existing.id;
    end if;
  end if;

  if p_kind not in ('message', 'link', 'attendance', 'attendance_makeup') then
    select count(*) into v_today from notifications
     where user_id = p_user
       and kind not in ('message', 'link', 'attendance', 'attendance_makeup')
       and (created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date;
    if v_today >= 3 then return null; end if;
  end if;

  insert into notifications(org_id, user_id, kind, title, body, title_en, body_en, route, payload, deliver_at, dedupe_key)
  values (p_org, p_user, p_kind, p_title, p_body, p_title_en, p_body_en, p_route,
          coalesce(p_payload, '{}'::jsonb), v_deliver, p_dedupe)
  returning id into v_id;
  return v_id;
end $$;

-- the phone shows the club's name above the line, not the child's: the child is in the text
create or replace function public.notification_outbox(p_limit integer default 50)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select n.id, n.user_id, n.kind, n.title, n.body, n.title_en, n.body_en, n.route, n.created_at,
           (select o.name from public.organizations o where o.id = n.org_id) as org_name,
           coalesce((select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh,
                                                         'auth', s.auth, 'locale', s.locale))
                     from push_subscriptions s where s.user_id = n.user_id), '[]'::jsonb) as subs
      from notifications n
     where n.sent_at is null and n.deliver_at <= now()
       and coalesce((select push_enabled from notification_prefs p where p.user_id = n.user_id), true)
     order by n.created_at
     limit greatest(1, least(coalesce(p_limit, 50), 200))
  ) x;
$$;
