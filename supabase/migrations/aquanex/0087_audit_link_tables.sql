-- 0087 — the two new tables that carry a decision go into the audit log.
--
-- Approving a parent's link is a decision about a child's record, and issuing a
-- link code is the thing that opens the door: both belong in the log with the
-- actor and the before/after, exactly like a payment or a message to a parent.
-- guardian_link_attempts stays out on purpose: it is the record of attempts that
-- were refused before any org-scoped row existed, so it has no org_id for the
-- audit row to hang on, and it is itself the history of the attempt.
create trigger trg_audit_guardian_requests
  after insert or update or delete on public.guardian_requests
  for each row execute function public.write_audit();

create trigger trg_audit_swimmer_link_codes
  after insert or update or delete on public.swimmer_link_codes
  for each row execute function public.write_audit();
