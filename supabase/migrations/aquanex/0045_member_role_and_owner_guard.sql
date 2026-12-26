-- 0045 - a role is a change, not a delete-and-recreate, and an academy always keeps an owner.
--   * set_member_role: owner or manager with the 'team' capability can change a role
--   * the last active owner can never be demoted or switched off
--   * removing a member is refused for the last active owner too
create or replace function public.active_owner_count(p_org uuid)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.org_members m
   where m.org_id = p_org and m.role = 'owner' and m.is_active;
$$;

create or replace function public.set_member_role(p_member uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare v_org uuid; v_old text; v_active boolean;
begin
  if p_role not in ('owner', 'manager', 'coach', 'parent') then raise exception 'role_invalid'; end if;
  select m.org_id, m.role, m.is_active into v_org, v_old, v_active
    from public.org_members m where m.id = p_member;
  if v_org is null then raise exception 'member_not_found'; end if;
  perform public.guard_capability(v_org, 'team', 'not_allowed_team');
  -- handing out ownership is the owner's call alone: 'team' lets a manager run the staff,
  -- not crown themselves
  if p_role = 'owner' and not public.has_org_role(v_org, array['owner']::public.org_role[]) then
    raise exception 'owner_only';
  end if;
  if v_old = p_role then return; end if;
  if v_old = 'owner' and v_active and p_role <> 'owner'
     and public.active_owner_count(v_org) <= 1 then
    raise exception 'last_owner';
  end if;
  update public.org_members set role = p_role::public.org_role where id = p_member;
end $$;
revoke all on function public.set_member_role(uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, text) to authenticated;

create or replace function public.trg_guard_last_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- a deactivated or demoted owner must leave another active owner behind
  if tg_op = 'DELETE' then
    if old.role = 'owner' and old.is_active
       and public.active_owner_count(old.org_id) <= 1
       and auth.uid() is not null
       and current_setting('aquanex.org_purge', true) is distinct from 'on' then
      raise exception 'last_owner';
    end if;
    return old;
  end if;
  if old.role = 'owner' and old.is_active and (new.role <> 'owner' or not new.is_active)
     and public.active_owner_count(new.org_id) <= 1 then
    raise exception 'last_owner';
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_last_owner on public.org_members;
create trigger trg_guard_last_owner
  before update or delete on public.org_members
  for each row execute function public.trg_guard_last_owner();
