-- 0089 — the queue row carries the parent's name and number, as a migration.
--
-- request_guardian_link has always written full_name and phone onto the request, and
-- the admin queue reads them: the phone is the parent's identifier and the number the
-- admin calls back on. The two columns were added to the table by hand while the
-- feature was being built, so a database restored from a backup, or a database that
-- only ever ran the migration files, had the function without the columns and every
-- request failed with 42703. This puts them where they belong: in the migration.
alter table public.guardian_requests add column if not exists full_name text;
alter table public.guardian_requests add column if not exists phone text;
