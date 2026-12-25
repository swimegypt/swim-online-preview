-- 0012 — each role sees only the groups that are its business.
-- The check runs in a SECURITY DEFINER helper: a policy that queried
-- group_members/swimmers directly recursed (those tables' policies look back at groups).

create or replace function public.can_see_group(p_group uuid)
returns boolean
language sql security definer stable set search_path = public as $$
  select exists (
    select 1
    from public.groups g
    where g.id = p_group
      and (
        public.has_org_role(g.org_id, array['owner', 'manager']::public.org_role[])
        or exists (select 1 from public.org_members m
                   where m.id = g.coach_member_id and m.user_id = auth.uid())
        or exists (select 1
                   from public.group_members gm
                   join public.swimmers s on s.id = gm.swimmer_id
                   where gm.group_id = g.id and gm.left_on is null
                     and (s.user_id = auth.uid() or public.is_guardian_of(s.id)))
      )
  );
$$;

revoke all on function public.can_see_group(uuid) from public, anon;
grant execute on function public.can_see_group(uuid) to authenticated;

drop policy if exists gr_select on public.groups;
create policy gr_select on public.groups
  for select to authenticated
  using (public.can_see_group(id));
