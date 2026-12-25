-- 0019 — the parent portal gets receipts, absence notices and a message box.
-- 1) every payment carries a clear invoice number (INV-YYYY-NNNN), never an internal id
-- 2) parent_messages: a parent writes to the academy, staff read and answer once

-- ---------- invoices ----------
alter table public.payments add column if not exists invoice_no text;

create or replace function public.set_invoice_no()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_year text := to_char(coalesce(new.paid_on, current_date), 'YYYY');
  v_next int;
begin
  if new.invoice_no is not null then return new; end if;
  select coalesce(max(nullif(regexp_replace(p.invoice_no, '^INV-\d{4}-', ''), '')::int), 0) + 1
    into v_next
    from public.payments p
   where p.org_id = new.org_id and p.invoice_no like 'INV-' || v_year || '-%';
  new.invoice_no := 'INV-' || v_year || '-' || lpad(v_next::text, 4, '0');
  return new;
end $$;

drop trigger if exists trg_invoice_no on public.payments;
create trigger trg_invoice_no before insert on public.payments
  for each row execute function public.set_invoice_no();

-- backfill the rows that already exist, oldest first, so the numbering reads chronologically
with numbered as (
  select id, org_id, to_char(paid_on, 'YYYY') as yr,
         row_number() over (partition by org_id, to_char(paid_on, 'YYYY') order by paid_on, created_at, id) as n
    from public.payments
   where invoice_no is null
)
update public.payments p
   set invoice_no = 'INV-' || n.yr || '-' || lpad(n.n::text, 4, '0')
  from numbered n
 where p.id = n.id;

create unique index if not exists payments_invoice_no_uidx on public.payments (org_id, invoice_no);

-- ---------- messages from a parent to the academy ----------
create table if not exists public.parent_messages (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  member_id  uuid not null references public.org_members(id) on delete cascade,
  swimmer_id uuid references public.swimmers(id) on delete set null,
  subject    text not null check (length(btrim(subject)) between 1 and 160),
  body       text not null check (length(btrim(body)) between 1 and 4000),
  status     text not null default 'open' check (status in ('open', 'replied', 'closed')),
  reply_body text,
  replied_by uuid references auth.users(id),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists parent_messages_org_idx on public.parent_messages (org_id, created_at desc);
create index if not exists parent_messages_member_idx on public.parent_messages (member_id, created_at desc);

alter table public.parent_messages enable row level security;

-- the parent sees and writes only their own rows
drop policy if exists pm_select_own on public.parent_messages;
create policy pm_select_own on public.parent_messages
  for select to authenticated
  using (exists (select 1 from public.org_members m
                  where m.id = member_id and m.user_id = auth.uid() and m.is_active));

drop policy if exists pm_insert_own on public.parent_messages;
create policy pm_insert_own on public.parent_messages
  for insert to authenticated
  with check (exists (select 1 from public.org_members m
                       where m.id = member_id and m.user_id = auth.uid() and m.is_active)
              and status = 'open' and reply_body is null);

-- staff of the org read the whole box and answer
drop policy if exists pm_select_staff on public.parent_messages;
create policy pm_select_staff on public.parent_messages
  for select to authenticated
  using (public.is_org_staff(org_id));

drop policy if exists pm_update_staff on public.parent_messages;
create policy pm_update_staff on public.parent_messages
  for update to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

grant select, insert on public.parent_messages to authenticated;

-- staff answer in place: the reply is an update on the row
grant update on public.parent_messages to authenticated;
