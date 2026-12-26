-- 0036 — the swimmer sees the same subscription state the office sees.
-- subscription_states() needs org membership; a swimmer is not staff, so this door is for them.

create or replace function public.my_subscription_states()
returns table (
  subscription_id uuid, swimmer_id uuid, status public.subscription_status,
  sessions_total integer, sessions_used integer, left integer, exhausted boolean,
  starts_on date, ends_on date, ends_on_effective date, frozen_until date, frozen_reason text
) language sql stable security definer set search_path = public as $$
  select st.subscription_id, st.swimmer_id, st.status, st.sessions_total, st.sessions_used,
         st.left, st.exhausted, st.starts_on, st.ends_on, st.ends_on_effective,
         st.frozen_until, st.frozen_reason
  from public.subscription_states() st
  join public.swimmers s on s.id = st.swimmer_id
  where s.user_id = auth.uid()
$$;

revoke all on function public.my_subscription_states() from public, anon;
grant execute on function public.my_subscription_states() to authenticated;
