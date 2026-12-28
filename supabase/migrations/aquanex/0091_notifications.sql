-- 0091 — parent notifications: the table, the rules, and the trigger that fills it.
--
-- The design's six kinds, the quiet hours (9 PM to 8 AM, Cairo), the daily ceiling
-- (three a day, academy messages exempt because they come from a person), and the
-- one-a-day merge for attendance. Everything a parent can switch off lives in
-- notification_prefs; what the academy switches off for everyone lives in
-- org_notification_policy. A notification the parent never sees is not written at all,
-- so the list in the app and the push that leaves the server are the same rows.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('message', 'subscription', 'attendance', 'payment', 'reminder', 'link', 'news')),
  title text not null,
  body text,
  -- the English side of the same words: a parent reading the app in English gets
  -- an English row and an English push. A real message keeps the club's own words.
  title_en text,
  body_en text,
  route text,
  payload jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  -- quiet hours postpone a notification instead of dropping it: deliver_at is when it
  -- becomes visible and sendable
  deliver_at timestamptz not null default now(),
  sent_at timestamptz,
  dedupe_key text
);
-- staging carried the first cut of this table; keep the file re-runnable
alter table public.notifications add column if not exists title_en text;
alter table public.notifications add column if not exists body_en text;

create index if not exists notifications_user_idx on public.notifications(user_id, created_at desc);
create unique index if not exists notifications_dedupe_idx on public.notifications(user_id, dedupe_key)
  where dedupe_key is not null;

create table if not exists public.notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  push_enabled boolean not null default true,
  kinds jsonb not null default '{"message":true,"subscription":true,"attendance":true,"payment":true,"reminder":true,"link":true,"news":true}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.org_notification_policy (
  org_id uuid not null references public.organizations(id) on delete cascade,
  kind text not null,
  enabled boolean not null default true,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key (org_id, kind)
);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  locale text not null default 'ar',
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  last_error text
);
alter table public.push_subscriptions add column if not exists locale text not null default 'ar';

create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);

alter table public.notifications enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.org_notification_policy enable row level security;
alter table public.push_subscriptions enable row level security;

-- the row rules above are RLS; these are the table grants RLS filters. Without them
-- a signed-in parent and the sender both get "permission denied for table".
grant select, insert, update, delete on public.notifications to authenticated;
grant select, insert, update, delete on public.notifications to service_role;
grant select, insert, update, delete on public.notification_prefs to authenticated;
grant select, insert, update, delete on public.notification_prefs to service_role;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;
grant select on public.org_notification_policy to authenticated;
grant select, insert, update, delete on public.org_notification_policy to service_role;

drop policy if exists notifications_own_read on public.notifications;
create policy notifications_own_read on public.notifications
  for select to authenticated using (user_id = auth.uid());

drop policy if exists notification_prefs_own on public.notification_prefs;
create policy notification_prefs_own on public.notification_prefs
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists push_subs_own on public.push_subscriptions;
create policy push_subs_own on public.push_subscriptions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists org_policy_read on public.org_notification_policy;
create policy org_policy_read on public.org_notification_policy
  for select to authenticated using (
    exists (select 1 from public.org_members m where m.org_id = org_notification_policy.org_id
            and m.user_id = auth.uid() and m.is_active)
  );

grant select, update on public.notifications to authenticated;
grant select, insert, update on public.notification_prefs to authenticated;
grant select, insert, delete on public.push_subscriptions to authenticated;
grant select on public.org_notification_policy to authenticated;

-- the parent's own preferences, created on first use
-- an owner switching a kind off for the whole academy is a decision about what the
-- club tells its families: it goes in the audit log with the actor, like a payment.
-- The other three tables stay out on purpose: notifications is the delivery record of
-- events already audited at their source (a payment, a session marked), prefs is the
-- parent's own switch and carries no org_id, and push_subscriptions is a device address.
drop trigger if exists trg_audit_org_notification_policy on public.org_notification_policy;
create trigger trg_audit_org_notification_policy
  after insert or update or delete on public.org_notification_policy
  for each row execute function public.write_audit();

create or replace function public.my_notification_prefs()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'auth required'; end if;
  insert into notification_prefs(user_id) values (v_uid) on conflict (user_id) do nothing;
  select jsonb_build_object('push_enabled', p.push_enabled, 'kinds', p.kinds, 'quiet_from', 21, 'quiet_to', 8)
    into v from notification_prefs p where p.user_id = v_uid;
  return v;
end $$;

create or replace function public.save_notification_prefs(p_push boolean default null, p_kinds jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'auth required'; end if;
  insert into notification_prefs(user_id) values (v_uid) on conflict (user_id) do nothing;
  update notification_prefs set
    push_enabled = coalesce(p_push, push_enabled),
    kinds = coalesce(kinds || p_kinds, kinds),
    updated_at = now()
   where user_id = v_uid;
  return my_notification_prefs();
end $$;

-- the academy's switch for a whole kind: owner or manager only
create or replace function public.set_notification_policy(p_kind text, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_org uuid;
begin
  if v_uid is null then raise exception 'auth required'; end if;
  select m.org_id into v_org from org_members m
   where m.user_id = v_uid and m.is_active and m.role in ('owner','manager') limit 1;
  if v_org is null then raise exception 'not allowed'; end if;
  insert into org_notification_policy(org_id, kind, enabled, updated_by)
  values (v_org, p_kind, coalesce(p_enabled, true), v_uid)
  on conflict (org_id, kind) do update set enabled = excluded.enabled, updated_by = v_uid, updated_at = now();
  return jsonb_build_object('kind', p_kind, 'enabled', coalesce(p_enabled, true));
end $$;

-- the six kinds' names in the parent's language live in the app; the server stores a
-- kind and a route, and the row keeps whatever words it was created with
-- the English fields widened the signature, so the old one has to go
drop function if exists public.queue_notification(uuid, uuid, text, text, text, text, jsonb, text, text);

create or replace function public.queue_notification(
  p_org uuid, p_user uuid, p_kind text, p_title text, p_body text default null,
  p_route text default null, p_payload jsonb default '{}'::jsonb, p_dedupe text default null,
  p_merge_title text default null, p_title_en text default null, p_body_en text default null,
  p_merge_title_en text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_prefs jsonb; v_enabled boolean; v_policy boolean; v_hour int; v_deliver timestamptz;
  v_today int; v_existing notifications; v_id uuid;
begin
  if p_org is null or p_user is null then return null; end if;

  -- the academy's policy for this kind
  select coalesce((select enabled from org_notification_policy where org_id = p_org and kind = p_kind), true) into v_policy;
  if not v_policy then return null; end if;

  -- the parent's own switch, absent means on (the club's old rule: everything on)
  select kinds into v_prefs from notification_prefs where user_id = p_user;
  if v_prefs is not null and (v_prefs -> p_kind) is not null and (v_prefs ->> p_kind)::boolean is false then
    return null;
  end if;

  -- quiet hours, Cairo: 21:00 to 08:00. An academy message is a person writing, so it
  -- is delivered when it is written; everything else waits for 08:00
  v_hour := extract(hour from (now() at time zone 'Africa/Cairo'))::int;
  v_deliver := now();
  if p_kind <> 'message' and (v_hour >= 21 or v_hour < 8) then
    v_deliver := date_trunc('day', now() at time zone 'Africa/Cairo');
    if v_hour >= 21 then v_deliver := v_deliver + interval '1 day'; end if;
    v_deliver := (v_deliver + interval '8 hours') at time zone 'Africa/Cairo';
  end if;

  -- one a day for attendance: a second session on the same day updates the first row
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

  -- the ceiling: three a day, and an academy message or a link confirmation is not counted
  if p_kind not in ('message', 'link') then
    select count(*) into v_today from notifications
     where user_id = p_user
       and kind not in ('message', 'link')
       and (created_at at time zone 'Africa/Cairo')::date = (now() at time zone 'Africa/Cairo')::date;
    if v_today >= 3 then return null; end if;
  end if;

  insert into notifications(org_id, user_id, kind, title, body, title_en, body_en, route, payload, deliver_at, dedupe_key)
  values (p_org, p_user, p_kind, p_title, p_body, p_title_en, p_body_en, p_route,
          coalesce(p_payload, '{}'::jsonb), v_deliver, p_dedupe)
  returning id into v_id;
  return v_id;
end $$;

-- the parents of a swimmer, as user ids
create or replace function public.parents_of_swimmer(p_swimmer uuid)
returns table (user_id uuid, org_id uuid) language sql security definer set search_path = public stable as $$
  select m.user_id, g.org_id
    from guardians g join org_members m on m.id = g.member_id
   where g.swimmer_id = p_swimmer and m.is_active and m.user_id is not null;
$$;

-- 3 · attendance: one notification a day however many sessions were marked
create or replace function public.notify_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_day text; v_count int; v_name text;
begin
  if new.status <> 'present' then return new; end if;
  select full_name into v_name from swimmers where id = new.swimmer_id;
  v_day := to_char(new.session_date, 'YYYY-MM-DD');
  for r in select user_id, org_id from parents_of_swimmer(new.swimmer_id) loop
    select count(*) into v_count from attendance
     where swimmer_id = new.swimmer_id and session_date = new.session_date and status = 'present';
    perform queue_notification(
      r.org_id, r.user_id, 'attendance',
      'تم تسجيل حضور ابنك', 'الكابتن سجّل حضوره في التمرين',
      '#/children', jsonb_build_object('swimmer', new.swimmer_id, 'date', v_day),
      'attendance:' || v_day,
      case when v_count > 1 then format('%s تمارين اتسجل حضورها', v_count) else null end,
      'Attendance recorded', 'The coach marked your child present',
      case when v_count > 1 then format('%s sessions recorded', v_count) else null end);
  end loop;
  return new;
end $$;

drop trigger if exists trg_notify_attendance on public.attendance;
create trigger trg_notify_attendance after insert or update of status on public.attendance
  for each row execute function public.notify_attendance();

-- 1 · a message from the academy, delivered as it is written
create or replace function public.notify_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  select user_id into v_user from org_members where id = new.member_id;
  if v_user is null then return new; end if;
  perform queue_notification(new.org_id, v_user, 'message',
    coalesce(new.subject, 'رسالة من الأكاديمية'), left(coalesce(new.body, ''), 120),
    '#/notif', jsonb_build_object('message', new.id), null, null,
    coalesce(new.subject, 'Message from the academy'), left(coalesce(new.body, ''), 120));
  return new;
end $$;

drop trigger if exists trg_notify_message on public.parent_messages;
create trigger trg_notify_message after insert on public.parent_messages
  for each row execute function public.notify_message();

-- 4 · a payment or a renewal was recorded
create or replace function public.notify_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select user_id, org_id from parents_of_swimmer(new.swimmer_id) loop
    perform queue_notification(r.org_id, r.user_id, 'payment',
      'دفعة/تجديد اتسجل', 'افتح الإيصال من شاشة الأداء',
      '#/perf', jsonb_build_object('payment', new.id, 'swimmer', new.swimmer_id), null, null,
      'Payment recorded', 'Open the receipt from the performance screen');
  end loop;
  return new;
end $$;

drop trigger if exists trg_notify_payment on public.payments;
create trigger trg_notify_payment after insert on public.payments
  for each row execute function public.notify_payment();

-- 6 · the account was linked
create or replace function public.notify_link()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  select user_id into v_user from org_members where id = new.member_id;
  if v_user is null then return new; end if;
  perform queue_notification(new.org_id, v_user, 'link',
    'تم ربط حسابك', 'من هنا تشوف الحضور والرصيد والأزمنة',
    '#/children', jsonb_build_object('swimmer', new.swimmer_id), 'link:' || new.swimmer_id,
    null, 'Account linked', 'Here you can see attendance, balance and times');
  return new;
end $$;

drop trigger if exists trg_notify_link on public.guardians;
create trigger trg_notify_link after insert on public.guardians
  for each row execute function public.notify_link();

-- 2 · the package is nearly finished (three left) or finished
create or replace function public.notify_subscription()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_left int;
begin
  v_left := coalesce(new.sessions_total, 0) - coalesce(new.sessions_used, 0);
  if v_left > 3 then return new; end if;
  if v_left = 3 then
    for r in select user_id, org_id from parents_of_swimmer(new.swimmer_id) loop
      perform queue_notification(r.org_id, r.user_id, 'subscription',
        'اشتراك ابنك قرب يخلص', 'جدّده علشان التمرين ما يقفش',
        '#/perf', jsonb_build_object('subscription', new.id, 'left', v_left),
        'sub3:' || new.id::text, null,
        'Subscription ending soon', 'Renew so training doesn''t stop');
    end loop;
  elsif v_left <= 0 then
    for r in select user_id, org_id from parents_of_swimmer(new.swimmer_id) loop
      perform queue_notification(r.org_id, r.user_id, 'subscription',
        'اشتراك ابنك خلص', 'جدّده علشان التمرين ما يقفش',
        '#/perf', jsonb_build_object('subscription', new.id, 'left', v_left),
        'sub0:' || new.id::text, null,
        'Subscription finished', 'Renew so training doesn''t stop');
    end loop;
  end if;
  return new;
end $$;

drop trigger if exists trg_notify_subscription on public.subscriptions;
create trigger trg_notify_subscription after insert or update of sessions_used on public.subscriptions
  for each row execute function public.notify_subscription();

-- the parent's list: only what has arrived
create or replace function public.my_notifications(p_unread_only boolean default false)
returns jsonb language sql security definer set search_path = public stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body,
    'title_en', n.title_en, 'body_en', n.body_en, 'route', n.route,
    'payload', n.payload, 'read_at', n.read_at, 'created_at', n.created_at) order by n.created_at desc), '[]'::jsonb)
  from (
    select * from notifications
     where user_id = auth.uid() and deliver_at <= now()
       and (not coalesce(p_unread_only, false) or read_at is null)
     order by created_at desc limit 60
  ) n;
$$;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if auth.uid() is null then raise exception 'auth required'; end if;
  update notifications set read_at = now()
   where user_id = auth.uid() and read_at is null
     and (p_ids is null or id = any(p_ids));
  get diagnostics v = row_count;
  return v;
end $$;

drop function if exists public.register_push_subscription(text, text, text, text);

create or replace function public.register_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null, p_locale text default 'ar')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'auth required'; end if;
  insert into push_subscriptions(user_id, endpoint, p256dh, auth, user_agent, locale)
  values (v_uid, p_endpoint, p_p256dh, p_auth, p_user_agent, case when p_locale = 'en' then 'en' else 'ar' end)
  on conflict (endpoint) do update set user_id = v_uid, p256dh = excluded.p256dh,
    auth = excluded.auth, user_agent = excluded.user_agent, locale = excluded.locale
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
  return true;
end $$;

-- what the sender reads: arrived, not yet sent, with the parent's devices
create or replace function public.notification_outbox(p_limit int default 50)
returns jsonb language sql security definer set search_path = public stable as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select n.id, n.user_id, n.kind, n.title, n.body, n.title_en, n.body_en, n.route, n.created_at,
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

create or replace function public.mark_notification_sent(p_id uuid, p_ok boolean default true)
returns void language sql security definer set search_path = public as $$
  update notifications set sent_at = now() where id = p_id;
$$;

revoke all on function public.notification_outbox(int) from public, anon, authenticated;
revoke all on function public.mark_notification_sent(uuid, boolean) from public, anon, authenticated;
revoke all on function public.queue_notification(uuid, uuid, text, text, text, text, jsonb, text, text, text, text, text) from public, anon, authenticated;
-- the sender is the only caller of the outbox, and it calls as service_role
grant execute on function public.notification_outbox(int) to service_role;
grant execute on function public.mark_notification_sent(uuid, boolean) to service_role;
