-- 0030 — the balance report shows every package with its life state, not only the active ones.
-- Frozen, finished and expired packages were invisible on the reports screen, so the office
-- could not tell "0 left because it finished" from "0 left because it expired".

create or replace function public.subscription_balance_report()
returns table (
  swimmer_name text, swimmer_id uuid, subscription_id uuid, status public.subscription_status,
  starts_on date, ends_on date, ends_on_effective date, frozen_until date, frozen_reason text,
  sessions_total integer, sessions_used integer, remaining integer,
  present_in_window integer, difference integer, exhausted boolean
) language sql stable security definer set search_path = public as $$
  select s.full_name, s.id, st.subscription_id, st.status, st.starts_on, st.ends_on,
         st.ends_on_effective, st.frozen_until, st.frozen_reason,
         st.sessions_total, st.sessions_used, st.left,
         (select count(*)::int from attendance a
           where a.swimmer_id = s.id and a.status = 'present'
             and a.session_date >= st.starts_on
             and (st.ends_on is null or a.session_date <= st.ends_on)),
         st.sessions_used - (select count(*)::int from attendance a
           where a.swimmer_id = s.id and a.status = 'present'
             and a.session_date >= st.starts_on
             and (st.ends_on is null or a.session_date <= st.ends_on)),
         st.exhausted
  from public.subscription_states() st
  join public.swimmers s on s.id = st.swimmer_id
  where public.has_org_role(s.org_id, array['owner', 'manager']::public.org_role[])
  order by s.full_name, st.starts_on desc;
$$;

revoke all on function public.subscription_balance_report() from public, anon;
grant execute on function public.subscription_balance_report() to authenticated;
