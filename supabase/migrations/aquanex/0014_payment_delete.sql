-- 0014 — an owner or manager can remove a payment recorded by mistake.
-- The delete is still audited by trg_audit_payments, so the record of it survives.
drop policy if exists pa_delete on public.payments;
create policy pa_delete on public.payments
  for delete to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));
