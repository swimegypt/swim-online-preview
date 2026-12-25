-- 0013 — a coach records and reads attendance for the groups they coach only.
-- (payments are already owner/manager/guardian/swimmer; nothing to change there)

drop policy if exists at_select on public.attendance;
create policy at_select on public.attendance
  for select to authenticated
  using (
    public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
    or public.is_guardian_of(swimmer_id)
    or public.is_swimmer_user(swimmer_id)
    or public.can_see_group(group_id)
  );

drop policy if exists at_insert on public.attendance;
create policy at_insert on public.attendance
  for insert to authenticated
  with check (
    public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
    or (public.is_org_staff(org_id) and public.can_see_group(group_id))
  );

drop policy if exists at_update on public.attendance;
create policy at_update on public.attendance
  for update to authenticated
  using (
    public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
    or (public.is_org_staff(org_id) and public.can_see_group(group_id))
  )
  with check (
    public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
    or (public.is_org_staff(org_id) and public.can_see_group(group_id))
  );
