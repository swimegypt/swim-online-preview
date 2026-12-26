-- 0041 - invoice numbering without regex escaping games.
create or replace function public.set_invoice_no()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_year text := to_char(coalesce(new.paid_on, current_date), 'YYYY');
  v_prefix text; v_start integer; v_next integer; v_head text;
begin
  if new.invoice_no is not null then return new; end if;
  select coalesce(nullif(btrim(o.invoice_prefix), ''), 'INV-'), greatest(coalesce(o.invoice_next_no, 1), 1)
    into v_prefix, v_start from public.organizations o where o.id = new.org_id;
  v_prefix := coalesce(v_prefix, 'INV-');
  v_start := greatest(coalesce(v_start, 1), 1);
  v_head := case when v_prefix ~ '[0-9]{4}' then v_prefix else v_prefix || v_year || '-' end;
  select coalesce(max((regexp_match(p.invoice_no, '([0-9]+)$'))[1]::int), v_start - 1) + 1
    into v_next from public.payments p
   where p.org_id = new.org_id and p.invoice_no like v_head || '%';
  new.invoice_no := v_head || lpad(v_next::text, 4, '0');
  return new;
end $$;

create or replace function public.save_invoice_numbering(p_org uuid, p_prefix text, p_next integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_prefix text := btrim(coalesce(p_prefix, ''));
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then raise exception 'not_allowed'; end if;
  if length(v_prefix) < 1 or length(v_prefix) > 14 then raise exception 'bad_invoice_prefix'; end if;
  if v_prefix !~ '^[A-Za-z0-9][A-Za-z0-9./-]*$' then raise exception 'bad_invoice_prefix'; end if;
  if coalesce(p_next, 0) < 1 or coalesce(p_next, 0) > 999999 then raise exception 'bad_invoice_next'; end if;
  update public.organizations set invoice_prefix = v_prefix, invoice_next_no = p_next where id = p_org;
end $$;

revoke all on function public.save_invoice_numbering(uuid, text, integer) from public, anon;
grant execute on function public.save_invoice_numbering(uuid, text, integer) to authenticated;
