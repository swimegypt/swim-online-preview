-- AQUANEX — migration 003: expenses.
-- The reports could only ever show what came in. This adds what went out, so the
-- month can show a net figure. Idempotent: safe to run twice.

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  spent_on date not null default current_date,
  category text not null default 'other',
  amount numeric(12,2) not null check (amount > 0),
  note text,
  created_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists expenses_org_day_idx on public.expenses (org_id, spent_on desc);

alter table public.expenses enable row level security;

drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses
  for select using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses
  for insert with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses
  for update using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses
  for delete using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

grant select, insert, update, delete on public.expenses to authenticated;
