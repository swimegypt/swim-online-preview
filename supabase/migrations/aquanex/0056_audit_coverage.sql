-- 0056 — the audit trail has to cover the decisions, not only the rows.
--
-- 0008/0015 already record before/after for the twelve tables that carry a
-- trigger, and they drop noise (an update that changed nothing logs nothing).
-- Two important things were still invisible:
--
--   * a permission toggle  — role_permissions has no id column, so write_audit
--     could not attach to it, and "who opened the settings switch" had no answer
--   * the club settings    — organizations keys on id, not org_id, so the same
--     problem, and the club name, currency and invoice header changes were lost
--
-- This adds a trigger for each, plus the same trigger on the remaining tables
-- that hold a person's data and were never covered (guardians, contacts, levels,
-- courses, enrolments). Every one of them records who, when, and what changed.

-- ---------- permissions: keyed by role + capability, not by a row id ----------
create or replace function public.write_audit_perm()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_org   uuid;
  v_role  text;
  v_cap   text;
  v_key   uuid;
  v_detail jsonb;
begin
  if tg_op = 'DELETE' then
    v_org := old.org_id; v_role := old.role::text; v_cap := old.capability;
  else
    v_org := new.org_id; v_role := new.role::text; v_cap := new.capability;
  end if;
  if not exists (select 1 from public.organizations o where o.id = v_org) then
    return null;
  end if;

  -- a stable id for the (role, capability) pair, so the screen can group by it
  v_key := md5(v_org::text || ':' || v_role || ':' || v_cap)::uuid;

  if tg_op = 'UPDATE' then
    if old.allowed is not distinct from new.allowed then
      return null;                       -- nothing changed: no noise
    end if;
    v_detail := jsonb_build_object(
      'before', jsonb_build_object('role', v_role, 'capability', v_cap, 'allowed', old.allowed),
      'after',  jsonb_build_object('allowed', new.allowed));
  elsif tg_op = 'INSERT' then
    v_detail := jsonb_build_object(
      'after', jsonb_build_object('role', v_role, 'capability', v_cap, 'allowed', new.allowed));
  else
    v_detail := jsonb_build_object(
      'before', jsonb_build_object('role', v_role, 'capability', v_cap, 'allowed', old.allowed));
  end if;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), lower(tg_op), 'role_permissions', v_key, v_detail);
  return null;
end $$;

drop trigger if exists trg_audit_role_permissions on public.role_permissions;
create trigger trg_audit_role_permissions
  after insert or update or delete on public.role_permissions
  for each row execute function public.write_audit_perm();

-- ---------- the club itself: settings live on organizations ----------
create or replace function public.write_audit_org()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_skip text[] := array['updated_at', 'created_at'];
begin
  if tg_op = 'DELETE' then
    insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
    values (old.id, auth.uid(), 'delete', 'org', old.id,
            jsonb_build_object('before', to_jsonb(old) - v_skip));
    return null;
  end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, v) into v_before
    from jsonb_each(to_jsonb(old)) e(k, v)
    where k <> all(v_skip) and v is distinct from (to_jsonb(new) -> k);
    select jsonb_object_agg(k, v) into v_after
    from jsonb_each(to_jsonb(new)) e(k, v)
    where k <> all(v_skip) and v is distinct from (to_jsonb(old) -> k);
    if v_after is null then return null; end if;
    insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
    values (new.id, auth.uid(), 'update', 'org', new.id,
            jsonb_build_object('before', coalesce(v_before, '{}'::jsonb), 'after', v_after));
    return null;
  end if;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (new.id, auth.uid(), 'insert', 'org', new.id,
          jsonb_build_object('after', to_jsonb(new) - v_skip));
  return null;
end $$;

drop trigger if exists trg_audit_organizations on public.organizations;
create trigger trg_audit_organizations
  after insert or update or delete on public.organizations
  for each row execute function public.write_audit_org();

-- ---------- the rest: any table with org_id + id that was never covered ----------
do $$
declare
  t text;
  tables text[] := array['guardians', 'member_contacts', 'org_levels', 'courses',
                         'enrollments', 'course_levels', 'subscription_adjustments',
                         'week_adjustments', 'session_results', 'measurements',
                         'member_invites', 'lesson_progress'];
begin
  foreach t in array tables loop
    continue when not exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = t and column_name = 'org_id');
    continue when not exists (
      select 1 from information_schema.columns
       where table_schema = 'public' and table_name = t and column_name = 'id');
    execute format('drop trigger if exists %I on public.%I', 'trg_audit_' || t, t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.write_audit()',
                   'trg_audit_' || t, t);
  end loop;
end $$;
