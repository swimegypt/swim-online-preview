-- 0049 — an invoice speaks one language.
--
-- The printed sheet follows the interface language, but the note at its foot was a single
-- column: an Arabic sentence kept appearing on English invoices. A note is the club's own
-- words, so it needs a column per language; when the sheet's language has no note, the sheet
-- simply has no note. Showing the other language's sentence is worse than showing none.

alter table public.organizations add column if not exists invoice_note_en text;

-- the old five-argument function is replaced by one that carries both notes
drop function if exists public.save_org_settings(uuid, integer, text, text, boolean);

create or replace function public.save_org_settings(
  p_org uuid,
  p_session_minutes integer default null,
  p_logo_url text default null,
  p_invoice_note text default null,
  p_invoice_show_logo boolean default null,
  p_invoice_note_en text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_session_minutes is not null and (p_session_minutes < 15 or p_session_minutes > 180) then
    raise exception 'bad_session_minutes';
  end if;
  update public.organizations set
    session_minutes = coalesce(p_session_minutes, session_minutes),
    logo_url = case when p_logo_url is null then logo_url else nullif(btrim(p_logo_url), '') end,
    invoice_note = case when p_invoice_note is null then invoice_note else nullif(btrim(p_invoice_note), '') end,
    invoice_note_en = case when p_invoice_note_en is null then invoice_note_en else nullif(btrim(p_invoice_note_en), '') end,
    invoice_show_logo = coalesce(p_invoice_show_logo, invoice_show_logo)
  where id = p_org;
end $$;

revoke all on function public.save_org_settings(uuid, integer, text, text, boolean, text) from public, anon;
grant execute on function public.save_org_settings(uuid, integer, text, text, boolean, text) to authenticated;
