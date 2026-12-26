-- 0043 - closing an academy removes its rows, so the capability triggers must not fight the
-- cascade: once the owner has passed the check in delete_organization, the purge itself runs
-- with the guards standing down for that transaction only.
create or replace function public.guard_capability(p_org uuid, p_cap text, p_code text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;          -- service/maintenance context
  if current_setting('aquanex.org_purge', true) = 'on' then return; end if;
  if not public.can(p_org, p_cap) then raise exception '%', p_code; end if;
end $$;

create or replace function public.delete_organization(p_org uuid, p_confirm text)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then raise exception 'not_allowed'; end if;
  select name into v_name from public.organizations where id = p_org;
  if v_name is null then raise exception 'org_not_found'; end if;
  if btrim(coalesce(p_confirm, '')) <> v_name then raise exception 'confirm_mismatch'; end if;
  perform set_config('aquanex.org_purge', 'on', true);
  delete from public.organizations where id = p_org;
end $$;
revoke all on function public.delete_organization(uuid, text) from public, anon;
grant execute on function public.delete_organization(uuid, text) to authenticated;
