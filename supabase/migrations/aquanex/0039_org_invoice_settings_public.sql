-- 0039 — the invoice settings reach the family too, not only the office.

create or replace function public.org_invoice_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  with mine as (
    select m.org_id from public.org_members m
     where m.user_id = auth.uid() and m.is_active
    union
    select w.org_id from public.swimmers w where w.user_id = auth.uid()
  )
  select jsonb_build_object(
    'name', o.name,
    'logo_url', o.logo_url,
    'invoice_note', o.invoice_note,
    'invoice_show_logo', o.invoice_show_logo,
    'invoice_fields', o.invoice_fields
  )
  from public.organizations o
  where o.id = (select org_id from mine limit 1);
$$;

revoke all on function public.org_invoice_settings() from public, anon;
grant execute on function public.org_invoice_settings() to authenticated;
