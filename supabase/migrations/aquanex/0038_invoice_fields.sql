-- 0038 — the invoice is the academy's document: which lines it prints, and in what order.

alter table public.organizations add column if not exists invoice_fields jsonb
  not null default '["no","date","swimmer","period","method","amount"]'::jsonb;

create or replace function public.save_invoice_fields(p_org uuid, p_fields jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_ok text[] := array['no','date','swimmer','period','method','amount','reference','note'];
        v_clean jsonb;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'array' or jsonb_array_length(p_fields) = 0 then
    raise exception 'bad_invoice_fields';
  end if;
  select jsonb_agg(x) into v_clean from (
    select value as x from jsonb_array_elements_text(p_fields)
     where value = any(v_ok)
  ) t;
  if v_clean is null then raise exception 'bad_invoice_fields'; end if;
  update public.organizations set invoice_fields = v_clean where id = p_org;
end $$;

revoke all on function public.save_invoice_fields(uuid, jsonb) from public, anon;
grant execute on function public.save_invoice_fields(uuid, jsonb) to authenticated;
