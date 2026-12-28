-- 0097 — the family hears about the session itself, not only about a good one.
--
-- Until now only a present mark told a guardian anything, in one flat sentence. A parent
-- needs the other three too, because they are not the same news: an absence costs the
-- child a session, an excuse and sickness do not. The line also carries what is left on
-- the subscription, so the parent does not have to open the app to find out.
--
-- A mark corrected in the same minute updates the same notification instead of adding a
-- second one: the dedupe key is per child per day, and the merge replaces the words.
--
-- A guardian who turned attendance off hears nothing: queue_notification already refuses
-- to write the row, so nothing is sent.

create or replace function public.notify_attendance()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_name text;
  v_left int;
  v_total int;
  v_day text;
  v_title text;
  v_body text;
  v_title_en text;
  v_body_en text;
  v_left_en text;
begin
  -- a plain edit (a note, a correction that changes nothing else) is not news
  if tg_op = 'UPDATE' and old.status = new.status and old.owed is not distinct from new.owed then
    return new;
  end if;

  select full_name into v_name from public.swimmers where id = new.swimmer_id;
  v_day := to_char(new.session_date, 'DD/MM/YYYY');

  if new.subscription_id is not null then
    select greatest(0, s.sessions_total - s.sessions_used), s.sessions_total
      into v_left, v_total
      from public.subscriptions s where s.id = new.subscription_id;
  end if;

  v_left_en := case when v_left is null then null
                    else format('%s of %s left', v_left, v_total) end;

  if new.status = 'present' then
    v_title := 'حضر النهاردة';
    v_title_en := 'Present today';
    if new.subscription_id is not null then
      v_body := format('%s حضر تمرين %s — باقي %s من %s', v_name, v_day, v_left, v_total);
      v_body_en := format('%s attended the session on %s — %s left of %s', v_name, v_day, v_left, v_total);
    else
      v_body := format('%s حضر تمرين %s — مفيش رصيد، والحصة اتسجلت مستحق', v_name, v_day);
      v_body_en := format('%s attended the session on %s — no balance left, the session stands as owed', v_name, v_day);
    end if;

  elsif new.status = 'absent' then
    v_title := 'غياب النهاردة';
    v_title_en := 'Absent today';
    if new.subscription_id is not null then
      v_body := format('%s غاب عن تمرين %s — الحصة اتحسبت، باقي %s من %s', v_name, v_day, v_left, v_total);
      v_body_en := format('%s missed the session on %s — the session was counted, %s left of %s', v_name, v_day, v_left, v_total);
    else
      v_body := format('%s غاب عن تمرين %s — مفيش رصيد، والحصة اتسجلت مستحق', v_name, v_day);
      v_body_en := format('%s missed the session on %s — no balance left, the session stands as owed', v_name, v_day);
    end if;

  elsif new.status = 'excused' then
    v_title := 'غياب بإذن';
    v_title_en := 'Excused absence';
    v_body := format('%s النهاردة بإذن في تمرين %s — مفيش خصم، وحصته زي ما هي', v_name, v_day);
    v_body_en := format('%s was excused from the session on %s — nothing was deducted', v_name, v_day);

  else
    v_title := 'غياب مرضي';
    v_title_en := 'Sick day';
    v_body := format('%s النهاردة غياب مرضي في تمرين %s — مفيش خصم، وحصته زي ما هي', v_name, v_day);
    v_body_en := format('%s was out sick for the session on %s — nothing was deducted', v_name, v_day);
  end if;

  for r in select user_id, org_id from public.parents_of_swimmer(new.swimmer_id) loop
    perform public.queue_notification(
      r.org_id, r.user_id, 'attendance',
      v_title, v_body, '#/children',
      jsonb_build_object('swimmer', new.swimmer_id, 'date', new.session_date,
                         'status', new.status, 'owed', new.owed, 'left', v_left),
      'attendance:' || new.swimmer_id::text || ':' || new.session_date::text,
      v_title, v_title_en, v_body_en, v_title_en);
  end loop;

  return new;
end $$;
