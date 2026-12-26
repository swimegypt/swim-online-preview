-- 0027 — one list of subscription states for the whole screen, so the portal, the swimmer
-- profile and the list never disagree about whether a package is frozen, finished or expired.

create or replace function public.subscription_states()
returns table (
  subscription_id uuid,
  swimmer_id uuid,
  status public.subscription_status,
  sessions_total integer,
  sessions_used integer,
  left integer,
  exhausted boolean,
  starts_on date,
  ends_on date,
  ends_on_effective date,
  frozen_until date,
  paused_days integer
) language sql stable security definer set search_path = public as $$
  select s.id, s.swimmer_id, s.status, s.sessions_total, s.sessions_used,
         greatest(s.sessions_total - s.sessions_used, 0),
         s.sessions_used >= s.sessions_total,
         s.starts_on, s.ends_on,
         case when s.ends_on is null then null
              else s.ends_on + coalesce(pd.total, 0) end,
         case when s.status = 'paused' then pd.until else null end,
         coalesce(pd.total, 0)
  from public.subscriptions s
  left join lateral (
    select coalesce(sum(p.days), 0)::int as total,
           max(p.ends_on) filter (where p.ends_on >= current_date) as until
    from public.subscription_pauses p
    where p.subscription_id = s.id and p.starts_on <= current_date
  ) pd on true
  where public.is_org_member(s.org_id);
$$;

revoke all on function public.subscription_states() from public, anon;
grant execute on function public.subscription_states() to authenticated;
