-- 0046 - a member's email lives beside the member, never on the roster row.
--   * owner and manager can read it (they run the team), nobody else can
--   * it is not part of the organization export
--   * the app uses it for one thing: sending a password reset
create table if not exists public.member_contacts (
  member_id uuid primary key references public.org_members(id) on delete cascade,
  org_id    uuid not null references public.organizations(id) on delete cascade,
  email     text not null,
  created_at timestamptz not null default now()
);

alter table public.member_contacts enable row level security;

drop policy if exists member_contacts_read on public.member_contacts;
create policy member_contacts_read on public.member_contacts
  for select to authenticated
  using (public.has_org_role(org_id, array['owner','manager']::public.org_role[]));

drop policy if exists member_contacts_write on public.member_contacts;
create policy member_contacts_write on public.member_contacts
  for all to authenticated
  using (public.has_org_role(org_id, array['owner','manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner','manager']::public.org_role[]));

grant select, insert, update, delete on public.member_contacts to authenticated;

-- fill what we already know: the auth address of every member

insert into public.member_contacts (member_id, org_id, email)
select m.id, m.org_id, u.email
  from public.org_members m
  join auth.users u on u.id = m.user_id
 where u.email is not null
on conflict (member_id) do nothing;
