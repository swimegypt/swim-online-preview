-- 0020 — the academy can remove a message from its own inbox.
-- Owners and managers delete rows of their org; parents still cannot delete (they can only read their own).

drop policy if exists pm_delete_staff on public.parent_messages;
create policy pm_delete_staff on public.parent_messages
  for delete to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

grant delete on public.parent_messages to authenticated;
