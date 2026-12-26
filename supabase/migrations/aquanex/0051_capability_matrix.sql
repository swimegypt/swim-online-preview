-- 0051 — the permission matrix is the server's rule, not only the screen's claim.
--
-- Until now three capabilities were checked on the server (team, reports,
-- payments_delete) and the rest were hardcoded role lists. The settings screen
-- says a toggle "is saved on the server and blocks the operation itself", so the
-- remaining five have to ask the same question the screen asks: public.can().
--
--   * swimmers add/edit  -> 'swimmers'      (was: any staff member, so a coach could POST)
--   * attendance         -> 'attendance'    (was: staff + own group)
--   * subscriptions      -> 'subscriptions' (was: owner/manager)
--   * message reply/delete -> 'messages'    (was: owner/manager)
--   * club settings      -> 'settings'      (was: owner only)
--
-- Defaults move with the decision that a coach records attendance and runs their
-- groups, and does not add or edit swimmers; club settings (currency, invoices)
-- stay with the owner unless the owner opens them for a manager.

create or replace function public.seed_role_permissions(p_org uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.role_permissions (org_id, role, capability, allowed)
  select p_org, r.role, c.capability, c.default_allowed
  from (values ('owner'::public.org_role), ('manager'::public.org_role), ('coach'::public.org_role)) r(role)
  cross join (values
    ('attendance', true),
    ('swimmers', true),
    ('subscriptions', true),
    ('payments_delete', true),
    ('reports', true),
    ('team', true),
    ('settings', true),
    ('messages', true)
  ) as c(capability, default_allowed)
  where r.role = 'owner'
  on conflict (org_id, role, capability) do nothing;

  insert into public.role_permissions (org_id, role, capability, allowed)
  select p_org, r.role, c.capability,
         case
           when r.role = 'manager' then c.capability <> 'settings'
           when r.role = 'coach' then c.capability in ('attendance', 'messages')
           else false
         end
  from (values ('manager'::public.org_role), ('coach'::public.org_role)) r(role)
  cross join (values ('attendance'), ('swimmers'), ('subscriptions'), ('payments_delete'),
                     ('reports'), ('team'), ('settings'), ('messages')) as c(capability)
  on conflict (org_id, role, capability) do nothing;
$$;

-- existing clubs carry the old defaults: a coach who could add swimmers and a
-- manager who could change the club settings. Both were the seeded default, not
-- a decision, so they move with the new one. An owner can turn either back on.
update public.role_permissions
   set allowed = false, updated_at = now()
 where role = 'coach' and capability = 'swimmers' and allowed = true;

update public.role_permissions
   set allowed = false, updated_at = now()
 where role = 'manager' and capability = 'settings' and allowed = true;

-- ---------- swimmers: adding and editing is the capability, not "any staff" ----------
drop policy if exists sw_insert on public.swimmers;
create policy sw_insert on public.swimmers
  for insert to authenticated
  with check (public.can(org_id, 'swimmers'));

drop policy if exists sw_update on public.swimmers;
create policy sw_update on public.swimmers
  for update to authenticated
  using (public.can(org_id, 'swimmers'))
  with check (public.can(org_id, 'swimmers'));

-- ---------- attendance: the capability, then the coach's own group ----------
drop policy if exists at_insert on public.attendance;
create policy at_insert on public.attendance
  for insert to authenticated
  with check (
    public.can(org_id, 'attendance')
    and (
      public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
      or (public.is_org_staff(org_id) and public.can_see_group(group_id))
    )
  );

drop policy if exists at_update on public.attendance;
create policy at_update on public.attendance
  for update to authenticated
  using (
    public.can(org_id, 'attendance')
    and (
      public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
      or (public.is_org_staff(org_id) and public.can_see_group(group_id))
    )
  )
  with check (
    public.can(org_id, 'attendance')
    and (
      public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
      or (public.is_org_staff(org_id) and public.can_see_group(group_id))
    )
  );

-- ---------- subscriptions: the capability, not the role ----------
drop policy if exists su_insert on public.subscriptions;
create policy su_insert on public.subscriptions
  for insert to authenticated
  with check (public.can(org_id, 'subscriptions'));

drop policy if exists su_update on public.subscriptions;
create policy su_update on public.subscriptions
  for update to authenticated
  using (public.can(org_id, 'subscriptions'))
  with check (public.can(org_id, 'subscriptions'));

-- ---------- messages: answering a family is 'messages' ----------
drop policy if exists pm_update_staff on public.parent_messages;
create policy pm_update_staff on public.parent_messages
  for update to authenticated
  using (public.can(org_id, 'messages'))
  with check (public.can(org_id, 'messages'));

drop policy if exists pm_delete_staff on public.parent_messages;
create policy pm_delete_staff on public.parent_messages
  for delete to authenticated
  using (public.can(org_id, 'messages'));

-- ---------- club settings: the capability, default owner-only ----------
drop policy if exists org_update on public.organizations;
create policy org_update on public.organizations
  for update to authenticated
  using (public.can(id, 'settings'))
  with check (public.can(id, 'settings'));
