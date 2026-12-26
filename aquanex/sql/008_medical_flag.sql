-- AQUANEX — migration 006: a medical flag next to the free-text note.
-- The note already existed; the flag is what a coach can see at a glance.
-- Idempotent: safe to run twice.

alter table public.swimmers add column if not exists medical_flag text;

alter table public.swimmers drop constraint if exists swimmers_medical_flag_check;
alter table public.swimmers add constraint swimmers_medical_flag_check
  check (medical_flag is null or medical_flag in ('injury', 'allergy', 'chronic', 'other'));
