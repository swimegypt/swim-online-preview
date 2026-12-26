-- AQUANEX — migration 007: a message can be a question, a complaint or a suggestion.
-- Idempotent: safe to run twice.

alter table public.parent_messages add column if not exists kind text not null default 'question';

alter table public.parent_messages drop constraint if exists parent_messages_kind_check;
alter table public.parent_messages add constraint parent_messages_kind_check
  check (kind in ('question', 'complaint', 'suggestion'));
