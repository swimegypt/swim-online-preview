-- AQUANEX — phase 1, part 2: inviting people into an organization.
-- A member is added by email. If that email already has an account it becomes a
-- membership immediately; otherwise it waits in member_invites and is claimed on
-- the invitee's next sign-in. Nothing here can cross an organization boundary.

begin;

create table if not exists public.member_invites (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  email       text not null check (position('@' in email) > 1),
  role        public.org_role not null,
  invited_by  uuid not null references auth.users(id),
  created_at  timestamptz not null default now(),
  unique (org_id, email, role)
);

alter table public.member_invites enable row level security;
revoke all on public.member_invites from anon;
grant select, insert, delete on public.member_invites to authenticated;

drop policy if exists mi_select on public.member_invites;
create policy mi_select on public.member_invites
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[])
         or lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists mi_delete on public.member_invites;
create policy mi_delete on public.member_invites
  for delete to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

-- add or invite, in one call
create or replace function public.invite_member(p_org uuid, p_email text, p_role public.org_role)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_email text := lower(btrim(p_email));
  v_user  uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_email is null or position('@' in v_email) < 2 then
    raise exception 'email_invalid' using errcode = '22023';
  end if;
  if p_role = 'owner' and not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  select u.id into v_user from auth.users u where lower(u.email) = v_email limit 1;

  if v_user is not null then
    insert into public.org_members (org_id, user_id, role)
    values (p_org, v_user, p_role)
    on conflict (org_id, user_id, role) do nothing;
    return 'added';
  end if;

  insert into public.member_invites (org_id, email, role, invited_by)
  values (p_org, v_email, p_role, v_uid)
  on conflict (org_id, email, role) do nothing;
  return 'invited';
end $$;

-- called by the app after sign-in: turns any pending invitation into a membership
create or replace function public.claim_invitations()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_count  integer := 0;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if v_email = '' then
    return 0;
  end if;

  insert into public.org_members (org_id, user_id, role)
  select i.org_id, v_uid, i.role
    from public.member_invites i
   where lower(i.email) = v_email
  on conflict (org_id, user_id, role) do nothing;

  get diagnostics v_count = row_count;

  delete from public.member_invites i where lower(i.email) = v_email;

  return v_count;
end $$;

grant execute on function public.invite_member(uuid, text, public.org_role) to authenticated;
grant execute on function public.claim_invitations() to authenticated;

commit;
