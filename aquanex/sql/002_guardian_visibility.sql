-- AQUANEX — 002: a coach has to see who a swimmer's guardian is.
--
-- The swimmers list asks for guardians(... org_members(full_name)). om_select let only the owner
-- and the manager read another member's row, so for a coach the name came back null and the list
-- said «no guardian linked», while the passport (passport_payload, security definer) showed the
-- guardian. Staff now read their own club's member rows; nobody outside the club does.
-- Idempotent: safe to run twice.

drop policy if exists om_select on public.org_members;
create policy om_select on public.org_members
  for select to authenticated
  using (user_id = auth.uid()
         or public.is_org_staff(org_id)
         or public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));
