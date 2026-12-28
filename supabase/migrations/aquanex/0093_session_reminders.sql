-- 0093 — the reminder: twelve hours before a session, the family hears about it.
--
-- The other five kinds fire from an event (a message arrives, a session is marked,
-- a payment is recorded). A reminder has no event: it is the clock. This runs once
-- an hour and looks for a session that begins in the next eleven to thirteen hours,
-- so each session is caught exactly once, and the dedupe key makes a second pass in
-- the same window harmless.
--
-- Quiet hours still apply, and they still postpone rather than drop: a 9 PM run that
-- finds a 9 AM session leaves the reminder for 8 AM the next morning, which is
-- exactly when a parent should read it.

create or replace function public.queue_session_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  r record; p record; n int := 0;
  v_local timestamp;
  v_when timestamp;
begin
  v_local := now() at time zone 'Africa/Cairo';
  for r in
    select gs.group_id, g.org_id, gs.day_of_week, gs.starts_at
      from group_sessions gs
      join groups g on g.id = gs.group_id
     where g.is_active
  loop
    -- the next time this weekly slot happens
    select min(d) into v_when
      from (select (v_local::date + i) + r.starts_at as d
              from generate_series(0, 7) i
             where extract(dow from (v_local::date + i))::int = r.day_of_week) x
     where d > v_local;
    continue when v_when is null;
    continue when v_when - v_local < interval '11 hours' or v_when - v_local >= interval '13 hours';

    for p in
      select distinct m.user_id
        from group_members gm
        join guardians gu on gu.swimmer_id = gm.swimmer_id
        join org_members m on m.id = gu.member_id
       where gm.group_id = r.group_id and gm.left_on is null
         and m.is_active and m.user_id is not null
    loop
      perform public.queue_notification(
        r.org_id, p.user_id, 'reminder',
        'تمرين بكرة', 'جهّز شنطة السباحة من بالليل',
        '#/children',
        jsonb_build_object('group', r.group_id, 'at', v_when),
        'rem:' || r.group_id::text || ':' || to_char(v_when, 'YYYY-MM-DD-HH24MI'),
        null, 'Practice tomorrow', 'Pack the swim bag tonight');
      n := n + 1;
    end loop;
  end loop;
  return n;
end $$;

revoke all on function public.queue_session_reminders() from public, anon, authenticated;

select cron.unschedule('aquanex-reminders') where exists (select 1 from cron.job where jobname = 'aquanex-reminders');
select cron.schedule('aquanex-reminders', '5 * * * *', $job$select public.queue_session_reminders();$job$);
