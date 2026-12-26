-- 0037 — my_subscription_states must not go through subscription_states():
-- that one filters by org membership, and a swimmer is not staff. Computed directly instead.

create or replace function public.my_subscription_states()
returns table (
  subscription_id uuid, swimmer_id uuid, status public.subscription_status,
  sessions_total integer, sessions_used integer, left integer, exhausted boolean,
  starts_on date, ends_on date, ends_on_effective date, frozen_until date, frozen_reason text
) language sql stable security definer set search_path = public as $$
  select s.id, s.swimmer_id, s.status, s.sessions_total, s.sessions_used,
         greatest(s.sessions_total - s.sessions_used, 0),
         s.sessions_used >= s.sessions_total,
         s.starts_on, s.ends_on,
         case when s.ends_on is null then null else s.ends_on + coalesce(pd.total, 0) end,
         case when s.status = 'paused' then pd.until else null end,
         case when s.status = 'paused' then pd.reason else null end
  from public.subscriptions s
  join public.swimmers w on w.id = s.swimmer_id
  left join lateral (
    select coalesce(sum(p.days), 0)::int as total,
           max(p.ends_on) filter (where p.ends_on >= current_date) as until,
           (array_agg(p.reason order by p.starts_on desc))[1] as reason
    from public.subscription_pauses p
    where p.subscription_id = s.id and p.starts_on <= current_date
  ) pd on true
  where w.user_id = auth.uid();
$$;

revoke all on function public.my_subscription_states() from public, anon;
grant execute on function public.my_subscription_states() to authenticated;
