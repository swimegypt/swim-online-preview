-- 0052 — settings refuse with a reason, not with a silence.
--
-- A manager could open the settings screen and press «حفظ», and the screen answered
-- «مفيش بيانات كفاية للعرض»: the update matched no row (RLS filtered it), PostgREST
-- turned that into 204/406, and nothing said the person is not allowed. Nobody can
-- tell "you may not" from "the app is broken" in that sentence.
--
-- Two halves, one rule — the 'settings' capability:
--   * the policy lets a member's UPDATE reach the row, and a trigger answers
--     'not_allowed_settings' when the capability is off for their role;
--   * the four settings functions raise the same code instead of a bare 'not_allowed',
--     so the screen can print one sentence with the next step.

-- ---------- the row reaches the trigger, the capability decides ----------
drop policy if exists org_update on public.organizations;
create policy org_update on public.organizations
  for update to authenticated
  using (public.is_org_member(id))
  with check (public.is_org_member(id));

create or replace function public.trg_guard_org_settings()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;                        -- service / maintenance
  if current_setting('aquanex.org_purge', true) = 'on' then return new; end if;
  perform public.guard_capability(new.id, 'settings', 'not_allowed_settings');
  return new;
end $$;

drop trigger if exists trg_guard_org_settings on public.organizations;
create trigger trg_guard_org_settings
  before update on public.organizations
  for each row execute function public.trg_guard_org_settings();

-- ---------- the settings functions say the same thing ----------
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
  perform public.guard_capability(p_org, 'settings', 'not_allowed_settings');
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

create or replace function public.save_invoice_fields(p_org uuid, p_fields jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_ok text[] := array['no','date','swimmer','period','method','amount','reference','note'];
        v_clean jsonb;
begin
  perform public.guard_capability(p_org, 'settings', 'not_allowed_settings');
  if p_fields is null or jsonb_typeof(p_fields) <> 'array' or jsonb_array_length(p_fields) = 0 then
    raise exception 'bad_invoice_fields';
  end if;
  select jsonb_agg(x) into v_clean from (
    select value as x from jsonb_array_elements_text(p_fields)
     where value = any(v_ok)
  ) t;
  if v_clean is null then raise exception 'bad_invoice_fields'; end if;
  update public.organizations set invoice_fields = v_clean where id = p_org;
end $$;

revoke all on function public.save_invoice_fields(uuid, jsonb) from public, anon;
grant execute on function public.save_invoice_fields(uuid, jsonb) to authenticated;

create or replace function public.save_invoice_numbering(p_org uuid, p_prefix text, p_next integer)
returns void language plpgsql security definer set search_path = public as $$
declare v_prefix text := btrim(coalesce(p_prefix, ''));
begin
  perform public.guard_capability(p_org, 'settings', 'not_allowed_settings');
  if length(v_prefix) < 1 or length(v_prefix) > 14 then raise exception 'bad_invoice_prefix'; end if;
  if v_prefix !~ '^[A-Za-z0-9][A-Za-z0-9./-]*$' then raise exception 'bad_invoice_prefix'; end if;
  if coalesce(p_next, 0) < 1 or coalesce(p_next, 0) > 999999 then raise exception 'bad_invoice_next'; end if;
  update public.organizations set invoice_prefix = v_prefix, invoice_next_no = p_next where id = p_org;
end $$;

revoke all on function public.save_invoice_numbering(uuid, text, integer) from public, anon;
grant execute on function public.save_invoice_numbering(uuid, text, integer) to authenticated;

create or replace function public.save_tax(p_org uuid, p_rate numeric, p_label text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.guard_capability(p_org, 'settings', 'not_allowed_settings');
  if coalesce(p_rate, 0) < 0 or coalesce(p_rate, 0) > 50 then raise exception 'bad_tax_rate'; end if;
  update public.organizations
     set tax_rate = coalesce(p_rate, 0),
         tax_label = nullif(btrim(coalesce(p_label, '')), '')
   where id = p_org;
end $$;

revoke all on function public.save_tax(uuid, numeric, text) from public, anon;
grant execute on function public.save_tax(uuid, numeric, text) to authenticated;
