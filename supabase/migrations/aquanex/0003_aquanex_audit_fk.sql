-- Deleting an organization cascades to its rows, and the audit trigger fires on the
-- way down. The audit row must not resurrect a reference to the organization that is
-- being removed, so the trigger writes only while the organization still exists.
-- Also: an organization is owned by the user who created it, so removing that user
-- removes the organization instead of blocking on a foreign key.

begin;

create or replace function public.write_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_id  uuid;
begin
  if tg_op = 'DELETE' then
    v_org := old.org_id; v_id := old.id;
  else
    v_org := new.org_id; v_id := new.id;
  end if;

  if not exists (select 1 from public.organizations o where o.id = v_org) then
    return null;
  end if;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, null);
  return null;
end $$;

alter table public.organizations drop constraint if exists organizations_created_by_fkey;
alter table public.organizations
  add constraint organizations_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete cascade;

commit;
