-- 0059 — pin the search_path on the two functions that never had one.
--
-- Neither is SECURITY DEFINER, so the exposure is small, but a function that
-- resolves names through whatever search_path the caller has is the kind of
-- thing that behaves differently under a migration tool or a future definer
-- switch. ALTER FUNCTION pins it without restating the body, so nothing about
-- behaviour changes.

alter function public.stamp_attendance() set search_path = public;
alter function public.normalise_phone(text) set search_path = public;
