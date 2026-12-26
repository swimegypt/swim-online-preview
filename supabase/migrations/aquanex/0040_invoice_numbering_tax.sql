-- 0040 — the academy numbers its own invoices: a prefix, a starting number, and a tax line.

alter table public.organizations add column if not exists invoice_prefix text not null default 'INV-';
alter table public.organizations add column if not exists invoice_next_no integer not null default 1;
alter table public.organizations add column if not exists tax_rate numeric(5,2) not null default 0;
alter table public.organizations add column if not exists tax_label text;

-- the number is now: <prefix><year>-<counter>, the counter starting where the owner says
create or replace function public.set_invoice_no()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_year text := to_char(coalesce(new.paid_on, current_date), 'YYYY');
  v_prefix text;
  v_start integer;
  v_next integer;
  v_pattern text;
begin
  if new.invoice_no is not null then return new; end if;
  select coalesce(nullif(btrim(o.invoice_prefix), ''), 'INV-'), greatest(coalesce(o.invoice_next_no, 1), 1)
    into v_prefix, v_start
    from public.organizations o where o.id = new.org_id;
  v_prefix := coalesce(v_prefix, 'INV-');
  v_start := greatest(coalesce(v_start, 1), 1);
  v_pattern := '^' || regexp_replace(v_prefix, '([\\.\\+\\*\\?\\[\\]\\(\\)\\{\\}\\^\\$\\|])', '\\\\\1', 'g') || v_year || '-';

  select coalesce(max(nullif(regexp_replace(p.invoice_no, v_pattern, ''), '')::int), v_start - 1) + 1
    into v_next
    from public.payments p
   where p.org_id = new.org_id and p.invoice_no ~ v_pattern;

  new.invoice_no := v_prefix || v_year || '-' || lpad(v_next::text, 4, '0');
  return new;
end $$;

create or replace function public.save_invoice_numbering(p_org uuid, p_prefix text, p_next integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_prefix text := btrim(coalesce(p_prefix, ''));
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then raise exception 'not_allowed'; end if;
  if length(v_prefix) < 1 or length(v_prefix) > 12 then raise exception 'bad_invoice_prefix'; end if;
  if v_prefix ~ '^[0-9]' then raise exception 'bad_invoice_prefix'; end if;
  if coalesce(p_next, 0) < 1 or coalesce(p_next, 0) > 999999 then raise exception 'bad_invoice_next'; end if;
  update public.organizations
     set invoice_prefix = v_prefix, invoice_next_no = p_next
   where id = p_org;
end $$;

revoke all on function public.save_invoice_numbering(uuid, text, integer) from public, anon;
grant execute on function public.save_invoice_numbering(uuid, text, integer) to authenticated;

create or replace function public.save_tax(p_org uuid, p_rate numeric, p_label text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then raise exception 'not_allowed'; end if;
  if coalesce(p_rate, 0) < 0 or coalesce(p_rate, 0) > 50 then raise exception 'bad_tax_rate'; end if;
  update public.organizations
     set tax_rate = coalesce(p_rate, 0),
         tax_label = nullif(btrim(coalesce(p_label, '')), '')
   where id = p_org;
end $$;

revoke all on function public.save_tax(uuid, numeric, text) from public, anon;
grant execute on function public.save_tax(uuid, numeric, text) to authenticated;
