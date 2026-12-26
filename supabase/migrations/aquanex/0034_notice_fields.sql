-- 0034 — a notice the screen can say in the reader's language.
-- The sentence used to be built in Arabic on the server; now the row carries its facts
-- (kind, swimmer, the date that matters) and the screen writes the sentence.

alter table public.subscription_events add column if not exists swimmer_name text;
alter table public.subscription_events add column if not exists ref_date date;

update public.subscription_events e
   set swimmer_name = s.full_name
  from public.swimmers s
 where s.id = e.swimmer_id and e.swimmer_name is null;

create or replace function public.note_subscription_event(
  p_sub uuid, p_kind text, p_text text, p_key text, p_ref date default null
) returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_sw uuid; v_name text;
begin
  select s.org_id, s.swimmer_id, w.full_name into v_org, v_sw, v_name
    from public.subscriptions s join public.swimmers w on w.id = s.swimmer_id
   where s.id = p_sub;
  if v_org is null then return; end if;
  insert into public.subscription_events (org_id, subscription_id, swimmer_id, kind, text, event_key, swimmer_name, ref_date)
  values (v_org, p_sub, v_sw, p_kind, p_text, p_key, v_name, p_ref)
  on conflict (subscription_id, event_key) do nothing;
end $$;

create or replace function public.trg_note_subscription()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_name text; v_until date; v_reason text;
begin
  select full_name into v_name from public.swimmers where id = new.swimmer_id;
  v_name := coalesce(v_name, '');

  if new.status = 'paused' and old.status is distinct from new.status then
    select p.ends_on, p.reason into v_until, v_reason from public.subscription_pauses p
     where p.subscription_id = new.id order by p.starts_on desc limit 1;
    perform public.note_subscription_event(new.id, 'frozen',
      format('تم تجميد اشتراك %s لحد %s — السبب: %s', v_name, to_char(v_until, 'DD/MM/YYYY'), coalesce(v_reason, '—')),
      'frozen:' || coalesce(v_until::text, new.id::text), v_until);
  end if;

  if new.status = 'active' and old.status = 'paused' then
    perform public.note_subscription_event(new.id, 'resumed',
      format('تم استئناف اشتراك %s', v_name), 'resumed:' || current_date::text, current_date);
  end if;

  if new.status = 'cancelled' and old.status is distinct from new.status then
    perform public.note_subscription_event(new.id, 'cancelled',
      format('تم إلغاء اشتراك %s', v_name), 'cancelled:' || current_date::text, current_date);
  end if;

  if new.ends_on is not null and old.ends_on is distinct from new.ends_on and new.ends_on > coalesce(old.ends_on, new.ends_on) then
    perform public.note_subscription_event(new.id, 'extended',
      format('تم تمديد اشتراك %s لحد %s', v_name, to_char(new.ends_on, 'DD/MM/YYYY')),
      'extended:' || new.ends_on::text, new.ends_on);
  end if;

  if new.sessions_total > 0 and new.sessions_used >= new.sessions_total
     and old.sessions_used < old.sessions_total then
    perform public.note_subscription_event(new.id, 'exhausted',
      format('اشتراك %s خلص تمارينه (%s من %s)', v_name, new.sessions_used, new.sessions_total),
      'exhausted:' || new.sessions_total::text, current_date);
  end if;

  return new;
end $$;

create or replace function public.catch_up_subscription_notices(p_org uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer := 0; r record;
begin
  if not public.is_org_member(p_org) then raise exception 'not_allowed'; end if;
  for r in
    select st.subscription_id, coalesce(st.ends_on_effective, st.ends_on) as end_on, sw.full_name
      from public.subscription_states() st
      join public.swimmers sw on sw.id = st.swimmer_id
     where st.status in ('active', 'expired')
       and coalesce(st.ends_on_effective, st.ends_on) is not null
       and coalesce(st.ends_on_effective, st.ends_on) < current_date
       and not st.exhausted
  loop
    perform public.note_subscription_event(r.subscription_id, 'expired',
      format('اشتراك %s انتهى بتاريخ %s', coalesce(r.full_name, ''), to_char(r.end_on, 'DD/MM/YYYY')),
      'expired:' || r.end_on::text, r.end_on);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.catch_up_subscription_notices(uuid) from public, anon;
grant execute on function public.catch_up_subscription_notices(uuid) to authenticated;
