-- AQUANEX — migration 005: a discount on a subscription.
-- The owner or a manager can take something off a package, with a written reason.
-- The price itself never changes; the discount is a separate, visible number.
-- Idempotent: safe to run twice.

alter table public.subscriptions add column if not exists discount_amount numeric(12,2) not null default 0;
alter table public.subscriptions add column if not exists discount_reason text;

create or replace function public.guard_subscription_discount()
returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_price numeric;
begin
  if new.discount_amount is null then new.discount_amount := 0; end if;
  if new.discount_amount < 0 then
    raise exception 'discount_negative';
  end if;
  if new.discount_amount > 0 then
    if new.discount_reason is null or length(btrim(new.discount_reason)) < 3 then
      raise exception 'discount_reason_required';
    end if;
    select price into v_price from public.packages where id = new.package_id;
    if v_price is not null and new.discount_amount > v_price then
      raise exception 'discount_exceeds_price';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists subscriptions_discount_guard on public.subscriptions;
create trigger subscriptions_discount_guard
  before insert or update of discount_amount, discount_reason, package_id on public.subscriptions
  for each row execute function public.guard_subscription_discount();
