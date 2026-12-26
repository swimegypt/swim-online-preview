-- 0031 — catch-up covers a package whose status already says expired, not only a date that passed.
-- The demo edge case ("expired") is a status, so the office saw no notice for it.

create or replace function public.catch_up_subscription_notices(p_org uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer := 0; r record;
begin
  if not public.is_org_member(p_org) then raise exception 'not_allowed'; end if;
  for r in
    select st.subscription_id, st.ends_on_effective, st.ends_on, sw.full_name
      from public.subscription_states() st
      join public.swimmers sw on sw.id = st.swimmer_id
     where st.status in ('active', 'expired')
       and coalesce(st.ends_on_effective, st.ends_on) is not null
       and coalesce(st.ends_on_effective, st.ends_on) < current_date
       and not st.exhausted
  loop
    perform public.note_subscription_event(r.subscription_id, 'expired',
      format('اشتراك %s انتهى بتاريخ %s', coalesce(r.full_name, ''), to_char(coalesce(r.ends_on_effective, r.ends_on), 'DD/MM/YYYY')),
      'expired:' || coalesce(r.ends_on_effective, r.ends_on)::text);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.catch_up_subscription_notices(uuid) from public, anon;
grant execute on function public.catch_up_subscription_notices(uuid) to authenticated;
