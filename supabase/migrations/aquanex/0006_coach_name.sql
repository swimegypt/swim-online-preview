-- 0006 — a guardian may see the name of their child's coach (and nothing else about the staff).
create or replace function public.coach_name_of_swimmer(p_swimmer uuid)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_name text;
begin
  select org_id into v_org from public.swimmers where id = p_swimmer;
  if v_org is null then return null; end if;
  if not (public.is_org_staff(v_org)
          or public.is_guardian_of(p_swimmer)
          or exists (select 1 from public.swimmers s where s.id = p_swimmer and s.user_id = auth.uid())) then
    return null;
  end if;
  select m.full_name into v_name
  from public.group_members gm
  join public.groups g on g.id = gm.group_id
  join public.org_members m on m.id = g.coach_member_id
  where gm.swimmer_id = p_swimmer and gm.left_on is null
  order by gm.joined_on desc
  limit 1;
  return v_name;
end $$;

revoke all on function public.coach_name_of_swimmer(uuid) from public, anon;
grant execute on function public.coach_name_of_swimmer(uuid) to authenticated;
