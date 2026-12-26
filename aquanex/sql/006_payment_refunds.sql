-- AQUANEX — migration 004: refunds.
-- A payment row can never be negative (payments.amount > 0), so a refund is its own
-- row pointing at the payment it gives back. Idempotent: safe to run twice.

create table if not exists public.payment_refunds (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  reason text not null,
  refunded_on date not null default current_date,
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists payment_refunds_payment_idx on public.payment_refunds (payment_id);
create index if not exists payment_refunds_org_day_idx on public.payment_refunds (org_id, refunded_on desc);

alter table public.payment_refunds enable row level security;

drop policy if exists refunds_select on public.payment_refunds;
create policy refunds_select on public.payment_refunds
  for select using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists refunds_insert on public.payment_refunds;
create policy refunds_insert on public.payment_refunds
  for insert with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists refunds_delete on public.payment_refunds;
create policy refunds_delete on public.payment_refunds
  for delete using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

grant select, insert, delete on public.payment_refunds to authenticated;

-- one guard, three rules: the refund belongs to the same club and the same payment,
-- it never adds up past what was paid, and a closed month stays closed
create or replace function public.guard_refund()
returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_pay public.payments;
  v_already numeric;
begin
  select * into v_pay from public.payments where id = new.payment_id;
  if v_pay.id is null then
    raise exception 'payment_not_found';
  end if;
  if v_pay.org_id <> new.org_id then
    raise exception 'refund_org_mismatch';
  end if;
  if new.reason is null or length(btrim(new.reason)) < 3 then
    raise exception 'refund_reason_required';
  end if;
  if public.period_closed(new.org_id, new.refunded_on) then
    raise exception 'period_closed';
  end if;
  select coalesce(sum(amount), 0) into v_already
    from public.payment_refunds where payment_id = new.payment_id;
  if v_already + new.amount > v_pay.amount then
    raise exception 'refund_exceeds_payment';
  end if;
  return new;
end;
$function$;

drop trigger if exists payment_refunds_guard on public.payment_refunds;
create trigger payment_refunds_guard
  before insert on public.payment_refunds
  for each row execute function public.guard_refund();
