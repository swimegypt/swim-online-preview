-- 0009 — the audit trail covered only org_members, payments and subscriptions.
-- Attach the same trigger to every table where a person changes something that matters.
do $$
declare
  t text;
  tables text[] := array['swimmers', 'groups', 'group_sessions', 'group_members', 'branches',
                         'packages', 'attendance', 'skill_ratings', 'swim_marks'];
begin
  foreach t in array tables loop
    execute format('drop trigger if exists %I on public.%I', 'trg_audit_' || t, t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.write_audit()',
                   'trg_audit_' || t, t);
  end loop;
end $$;
