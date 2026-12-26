-- 0035 — the academy's own settings: how the invoice looks, the default session length,
-- and a branch that can be removed only when nothing depends on it.

alter table public.organizations add column if not exists invoice_note text;
alter table public.organizations add column if not exists invoice_show_logo boolean not null default true;

create or replace function public.save_org_settings(
  p_org uuid, p_session_minutes integer default null, p_logo_url text default null,
  p_invoice_note text default null, p_invoice_show_logo boolean default null
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_session_minutes is not null and (p_session_minutes < 15 or p_session_minutes > 180) then
    raise exception 'bad_session_minutes';
  end if;
  update public.organizations set
    session_minutes = coalesce(p_session_minutes, session_minutes),
    logo_url = case when p_logo_url is null then logo_url else nullif(btrim(p_logo_url), '') end,
    invoice_note = case when p_invoice_note is null then invoice_note else nullif(btrim(p_invoice_note), '') end,
    invoice_show_logo = coalesce(p_invoice_show_logo, invoice_show_logo)
  where id = p_org;
end $$;

revoke all on function public.save_org_settings(uuid, integer, text, text, boolean) from public, anon;
grant execute on function public.save_org_settings(uuid, integer, text, text, boolean) to authenticated;

create or replace function public.delete_branch(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_groups int; v_swimmers int;
begin
  select org_id into v_org from public.branches where id = p_id;
  if v_org is null then raise exception 'branch_not_found'; end if;
  if not public.has_org_role(v_org, array['owner']::public.org_role[]) then raise exception 'not_allowed'; end if;
  select count(*) into v_groups from public.groups where branch_id = p_id;
  select count(*) into v_swimmers from public.swimmers where branch_id = p_id;
  if v_groups > 0 or v_swimmers > 0 then raise exception 'branch_in_use'; end if;
  delete from public.branch_hours where branch_id = p_id;
  delete from public.branches where id = p_id;
end $$;

revoke all on function public.delete_branch(uuid) from public, anon;
grant execute on function public.delete_branch(uuid) to authenticated;
