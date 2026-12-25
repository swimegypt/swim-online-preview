-- 0015 — a delete has to say what was deleted.
-- Before this, tg_op = 'DELETE' left detail null and the trail read "no details recorded".
-- Now the row's own snapshot is kept as {"before": {...}} so the UI can print the name,
-- the amount and the reference of whatever was removed.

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
  elsif tg_op = 'DELETE' then
    -- keep the snapshot: this is the only record left once the row is gone
    v_detail := jsonb_build_object('before', to_jsonb(old) - v_skip);
  end if;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, v_detail);
  return null;
end $$;

-- Old delete rows written before this migration carry no snapshot and cannot be
-- rebuilt; the UI labels them as "recorded before delete details were added"
-- instead of showing a blank line.
