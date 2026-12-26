-- AQUANEX — 003: the store.
--
-- A product is a name, a price and a count. A sale writes three rows, never one:
--   store_sales  what was sold, to whom, at what price (the price is copied, so a
--                later price change does not rewrite an old sale)
--   payments     the money, in the ledger the club already reads money from
--   stock_moves  the count going down, with the reason, so the number on the shelf
--                can always be explained
--
-- Nothing is deleted. A product that is no longer sold is archived (is_active =
-- false); stock moves and sales are append-only; both are audited by the same
-- trigger every other table uses.
--
-- A sale does not have to belong to a swimmer: the club sells goggles to a visitor.
-- payments.swimmer_id therefore becomes nullable. Everything that reads payments
-- already left-joins swimmers, so a store row shows no name and still counts.
--
-- Idempotent: safe to run twice.

-- ---------------------------------------------------------------- products
create table if not exists public.products (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  name          text not null,
  name_en       text,
  image_url     text,
  price         numeric(10,2) not null default 0 check (price >= 0),
  stock         integer not null default 0 check (stock >= 0),
  low_stock_at  integer not null default 3 check (low_stock_at >= 0),
  is_active     boolean not null default true,
  archived_at   timestamptz,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists products_org_idx on public.products (org_id, is_active, name);

-- ---------------------------------------------------------------- sales
create table if not exists public.store_sales (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  product_id   uuid references public.products(id) on delete set null,
  product_name text not null,                       -- the name at the moment of the sale
  qty          integer not null check (qty > 0),
  unit_price   numeric(10,2) not null check (unit_price >= 0),
  total        numeric(10,2) not null check (total >= 0),
  method       public.payment_method not null,
  sold_on      date not null default current_date,
  swimmer_id   uuid references public.swimmers(id) on delete set null,
  member_id    uuid references public.org_members(id) on delete set null,
  payment_id   uuid references public.payments(id) on delete set null,
  note         text,
  sold_by      uuid,
  created_at   timestamptz not null default now()
);
create index if not exists store_sales_org_idx on public.store_sales (org_id, sold_on desc);
create index if not exists store_sales_product_idx on public.store_sales (product_id, sold_on desc);

-- ---------------------------------------------------------------- stock moves
create table if not exists public.stock_moves (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete restrict,
  kind        text not null check (kind in ('in', 'out', 'adjust')),
  qty         integer not null check (qty <> 0),     -- signed: + in, - out
  unit_price  numeric(10,2),
  stock_after integer not null check (stock_after >= 0),
  sale_id     uuid references public.store_sales(id) on delete set null,
  note        text,
  actor       uuid,
  at          timestamptz not null default now()
);
create index if not exists stock_moves_org_idx on public.stock_moves (org_id, at desc);
create index if not exists stock_moves_product_idx on public.stock_moves (product_id, at desc);

-- ---------------------------------------------------------------- a sale that is also a payment
alter table public.payments alter column swimmer_id drop not null;

create or replace function public.store_sell(
  p_org uuid,
  p_product uuid,
  p_qty integer,
  p_method public.payment_method,
  p_sold_on date default null,
  p_swimmer uuid default null,
  p_member uuid default null,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $function$
declare
  v_prod   public.products;
  v_total  numeric(10,2);
  v_sale   uuid;
  v_pay    uuid;
  v_stock  integer;
  v_member uuid := p_member;
  v_locale text;
  v_note   text;
  v_paynote text;
  v_on     date := coalesce(p_sold_on, current_date);
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  -- money in is the office's job, the same rule the payments policy already sets
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_qty is null or p_qty < 1 then raise exception 'store_bad_qty'; end if;

  select * into v_prod from public.products
   where id = p_product and org_id = p_org
   for update;                                   -- two tills, one last pair of goggles
  if not found then raise exception 'store_product_missing'; end if;
  if not v_prod.is_active then raise exception 'store_product_archived'; end if;
  if v_prod.stock < p_qty then raise exception 'store_no_stock'; end if;

  v_total := round(v_prod.price * p_qty, 2);
  if v_total <= 0 then raise exception 'store_bad_price'; end if;

  -- a swimmer names the family too: the guardian row already knows it
  if v_member is null and p_swimmer is not null then
    select g.member_id into v_member from public.guardians g
     where g.swimmer_id = p_swimmer limit 1;
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  select o.locale into v_locale from public.organizations o where o.id = p_org;
  v_paynote := (case when v_locale = 'en' then 'Store · ' else 'المتجر · ' end)
               || v_prod.name || ' ×' || p_qty;

  insert into public.store_sales (org_id, product_id, product_name, qty, unit_price, total,
                                  method, sold_on, swimmer_id, member_id, note, sold_by)
  values (p_org, v_prod.id, v_prod.name, p_qty, v_prod.price, v_total,
          p_method, v_on, p_swimmer, v_member, v_note, auth.uid())
  returning id into v_sale;

  insert into public.payments (org_id, swimmer_id, subscription_id, amount, method, paid_on,
                               reference, note, recorded_by)
  values (p_org, p_swimmer, null, v_total, p_method, v_on, 'STORE', v_paynote, auth.uid())
  returning id into v_pay;

  update public.store_sales set payment_id = v_pay where id = v_sale;

  v_stock := v_prod.stock - p_qty;
  update public.products set stock = v_stock, updated_at = now() where id = v_prod.id;

  insert into public.stock_moves (org_id, product_id, kind, qty, unit_price, stock_after,
                                  sale_id, note, actor)
  values (p_org, v_prod.id, 'out', -p_qty, v_prod.price, v_stock, v_sale, v_note, auth.uid());

  return jsonb_build_object(
    'sale_id', v_sale, 'payment_id', v_pay, 'total', v_total, 'product', v_prod.name,
    'qty', p_qty, 'stock_after', v_stock,
    'low', v_stock <= v_prod.low_stock_at, 'out', v_stock = 0);
end $function$;

-- ---------------------------------------------------------------- restock and correction
create or replace function public.store_stock_move(
  p_org uuid,
  p_product uuid,
  p_qty integer,
  p_kind text,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $function$
declare
  v_prod  public.products;
  v_stock integer;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_kind not in ('in', 'adjust') then raise exception 'store_bad_kind'; end if;
  if p_qty is null or p_qty = 0 then raise exception 'store_bad_qty'; end if;
  if p_kind = 'in' and p_qty < 0 then raise exception 'store_bad_qty'; end if;

  select * into v_prod from public.products
   where id = p_product and org_id = p_org for update;
  if not found then raise exception 'store_product_missing'; end if;

  v_stock := v_prod.stock + p_qty;
  if v_stock < 0 then raise exception 'store_no_stock'; end if;

  update public.products set stock = v_stock, updated_at = now() where id = v_prod.id;

  insert into public.stock_moves (org_id, product_id, kind, qty, unit_price, stock_after, note, actor)
  values (p_org, v_prod.id, p_kind, p_qty, v_prod.price, v_stock, v_note, auth.uid());

  return jsonb_build_object('stock_after', v_stock, 'product', v_prod.name);
end $function$;

revoke all on function public.store_sell(uuid, uuid, integer, public.payment_method, date, uuid, uuid, text) from public, anon;
revoke all on function public.store_stock_move(uuid, uuid, integer, text, text) from public, anon;
grant execute on function public.store_sell(uuid, uuid, integer, public.payment_method, date, uuid, uuid, text) to authenticated;
grant execute on function public.store_stock_move(uuid, uuid, integer, text, text) to authenticated;

-- ---------------------------------------------------------------- who sees what
alter table public.products    enable row level security;
alter table public.store_sales enable row level security;
alter table public.stock_moves enable row level security;

-- the office runs the shelf; a family sees what is on sale and what it costs
drop policy if exists pr_select on public.products;
create policy pr_select on public.products
  for select to authenticated
  using (public.is_org_staff(org_id) or (is_active and public.is_org_member(org_id)));

drop policy if exists pr_insert on public.products;
create policy pr_insert on public.products
  for insert to authenticated
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists pr_update on public.products;
create policy pr_update on public.products
  for update to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- the money and the count are the office's; a coach and a family read nothing here
drop policy if exists ss_select on public.store_sales;
create policy ss_select on public.store_sales
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists sm_select on public.stock_moves;
create policy sm_select on public.stock_moves
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

grant select, insert, update on public.products to authenticated;
grant select on public.store_sales to authenticated;
grant select on public.stock_moves to authenticated;

-- ---------------------------------------------------------------- every row answers "who did that"
drop trigger if exists trg_audit_products on public.products;
create trigger trg_audit_products
  after insert or update or delete on public.products
  for each row execute function public.write_audit();

drop trigger if exists trg_audit_store_sales on public.store_sales;
create trigger trg_audit_store_sales
  after insert or update or delete on public.store_sales
  for each row execute function public.write_audit();

drop trigger if exists trg_audit_stock_moves on public.stock_moves;
create trigger trg_audit_stock_moves
  after insert or update or delete on public.stock_moves
  for each row execute function public.write_audit();
