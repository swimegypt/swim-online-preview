-- 0011 — starting a subscription must replace the previous one, not sit next to it.
-- Every insert closes the swimmer's other active subscriptions, so the UI's
-- "current subscription" is unambiguous and the balance counters move at once.

create or replace function public.close_previous_subscriptions() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.subscriptions
     set status = 'expired',
         ends_on = coalesce(ends_on, new.starts_on, current_date)
   where swimmer_id = new.swimmer_id
     and id <> new.id
     and status = 'active';
  return new;
end $$;

drop trigger if exists trg_close_prev_subs on public.subscriptions;
create trigger trg_close_prev_subs
  before insert on public.subscriptions
  for each row execute function public.close_previous_subscriptions();

-- one-time cleanup: any swimmer still carrying more than one active subscription
-- keeps only the newest one.
with ranked as (
  select id, row_number() over (partition by swimmer_id order by starts_on desc nulls last, created_at desc) rn
  from public.subscriptions where status = 'active'
)
update public.subscriptions s
   set status = 'expired'
  from ranked r
 where s.id = r.id and r.rn > 1;
