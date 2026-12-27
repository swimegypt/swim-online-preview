-- 0061 — the audit log covers every place money or a child's record changes.
--
-- The plan's phase 1 criterion is that every sensitive operation lands in one
-- audit log. Nineteen tables that carry an org_id had no audit trigger; the
-- ones attached here are the sensitive half: money out, money back, payroll,
-- month close, messages to parents, subscription pauses, coach rates and
-- hours, assessments. The rest (join tables, per-skill scores, contact lists,
-- the audit table itself) are deliberately left out — logging them would bury
-- the signal without adding a single fact about who changed what.

do $$
declare t text;
begin
  foreach t in array array[
    'expenses', 'payment_refunds', 'payroll_adjustments', 'period_closures',
    'period_close_log', 'parent_messages', 'subscription_pauses',
    'coach_rates', 'coach_hours', 'branch_hours', 'coach_absences', 'assessments'
  ]
  loop
    if not exists (
      select 1 from pg_trigger tg
      join pg_class c on c.oid = tg.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = t and not tg.tgisinternal
        and tg.tgname = 'trg_audit_' || t
    ) then
      execute format(
        'create trigger %I after insert or update or delete on public.%I
           for each row execute function public.write_audit()',
        'trg_audit_' || t, t);
    end if;
  end loop;
end $$;

-- the platform suspension is written by its own function, so the generic
-- organizations trigger would log the same change twice; keep the specific one
-- (it carries the reason) and let the generic row stand as the raw change.
create or replace function public.audit_coverage()
returns table (table_name text, audited boolean)
language sql stable security definer set search_path = public as $$
  select c.relname::text,
         exists (select 1 from pg_trigger t where t.tgrelid = c.oid
                 and not t.tgisinternal and t.tgname like 'trg_audit_%')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
    and exists (select 1 from information_schema.columns col
                where col.table_schema = 'public' and col.table_name = c.relname
                  and col.column_name = 'org_id')
  order by 1;
$$;
revoke all on function public.audit_coverage() from public, anon;
grant execute on function public.audit_coverage() to authenticated;

-- The audit log has an owner/manager SELECT policy but the table privilege was
-- never granted to `authenticated`, so the policy could never fire: the screen
-- reads through a SECURITY DEFINER function instead. Granting SELECT makes the
-- policy real — RLS still limits it to the club's owner and manager.
grant select on public.audit_events to authenticated;
