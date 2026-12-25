-- 0010 — a coach sees the swimmers they actually coach, not the whole club roster.
-- Owners and managers keep the full roster; guardians and swimmers keep their own rows.
drop policy if exists sw_select on public.swimmers;
create policy sw_select on public.swimmers
  for select to authenticated
  using (
    public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
    or (public.is_org_staff(org_id) and exists (
          select 1
          from public.group_members gm
          join public.groups g on g.id = gm.group_id
          join public.org_members om on om.id = g.coach_member_id
          where gm.swimmer_id = swimmers.id
            and gm.left_on is null
            and om.user_id = auth.uid()))
    or user_id = auth.uid()
    or public.is_guardian_of(id)
  );
