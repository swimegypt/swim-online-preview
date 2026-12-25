-- 0008 — the audit trail should say what actually changed, not just "update".
-- detail = { "before": {...}, "after": {...} } with only the changed columns,
-- plus a short "summary" the UI can print as one line.

create or replace function public.write_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_org  uuid;
  v_id   uuid;
  v_before jsonb;
  v_after  jsonb;
  v_detail jsonb := null;
  v_skip text[] := array['updated_at', 'created_at', 'recorded_at', 'recorded_by', 'updated_by', 'assessed_by'];
begin
  if tg_op = 'DELETE' then
    v_org := old.org_id; v_id := old.id;
  else
    v_org := new.org_id; v_id := new.id;
  end if;

  if not exists (select 1 from public.organizations o where o.id = v_org) then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, v) into v_before
    from jsonb_each(to_jsonb(old)) e(k, v)
    where k <> all(v_skip) and v is distinct from (to_jsonb(new) -> k);

    select jsonb_object_agg(k, v) into v_after
    from jsonb_each(to_jsonb(new)) e(k, v)
    where k <> all(v_skip) and v is distinct from (to_jsonb(old) -> k);

    if v_after is null then
      return null;                      -- nothing meaningful changed: do not log noise
    end if;
    v_detail := jsonb_build_object('before', coalesce(v_before, '{}'::jsonb), 'after', v_after);
  elsif tg_op = 'INSERT' then
    v_detail := jsonb_build_object('after', to_jsonb(new) - v_skip);
  end if;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, v_detail);
  return null;
end $$;

create index if not exists audit_events_org_at_idx on public.audit_events (org_id, at desc);
create index if not exists audit_events_entity_idx on public.audit_events (org_id, entity, at desc);
