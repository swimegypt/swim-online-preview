-- 0024 — a subscription change is money, whichever field moved.
-- 0022 only logged a change of sessions_used; the total, the status and the dates were invisible.

alter table public.subscription_adjustments
  add column if not exists before_total integer,
  add column if not exists after_total integer,
  add column if not exists changes jsonb;

create or replace function public.log_subscription_adjustment()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_changes jsonb := '{}'::jsonb;
begin
  -- the attendance trigger sets this flag: automatic moves are not manual adjustments
  if coalesce(current_setting('aquanex.balance_auto', true), '') = '1' then
    return new;
  end if;

  if new.sessions_used is distinct from old.sessions_used then
    v_changes := v_changes || jsonb_build_object('used', jsonb_build_array(old.sessions_used, new.sessions_used));
  end if;
  if new.sessions_total is distinct from old.sessions_total then
    v_changes := v_changes || jsonb_build_object('total', jsonb_build_array(old.sessions_total, new.sessions_total));
  end if;
  if new.status is distinct from old.status then
    v_changes := v_changes || jsonb_build_object('status', jsonb_build_array(old.status, new.status));
  end if;
  if new.ends_on is distinct from old.ends_on then
    v_changes := v_changes || jsonb_build_object('ends_on', jsonb_build_array(old.ends_on, new.ends_on));
  end if;

  if v_changes = '{}'::jsonb then
    return new;
  end if;

  insert into public.subscription_adjustments
    (org_id, subscription_id, actor, before_used, after_used, before_total, after_total, reason, changes)
  values (new.org_id, new.id, auth.uid(), old.sessions_used, new.sessions_used,
          old.sessions_total, new.sessions_total,
          nullif(current_setting('aquanex.adjust_reason', true), ''), v_changes);
  return new;
end $$;

drop trigger if exists trg_subscription_adjustment on public.subscriptions;
create trigger trg_subscription_adjustment
  after update on public.subscriptions
  for each row execute function public.log_subscription_adjustment();
