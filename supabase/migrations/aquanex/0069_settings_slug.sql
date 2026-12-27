-- 0069 — the club's slug joins the settings whitelist.
--
-- The settings screen still wrote the name, locale, timezone and slug through a
-- direct update on organizations. They move to api_update_settings, which means
-- the slug needs the same treatment as the rest: a shape rule, a uniqueness
-- check across the platform, and the owner as the only role that may change it.

create or replace function public.api_update_settings(
  p_org uuid, p_patch jsonb, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_allowed text[] := array[
    'name', 'locale', 'timezone', 'logo_url', 'session_minutes',
    'invoice_note', 'invoice_note_en', 'invoice_show_logo', 'invoice_fields',
    'invoice_prefix', 'invoice_next_no', 'tax_rate', 'tax_label', 'slug'
  ];
  v_bad text;
  v_sql text;
  v_org public.organizations;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    return public.api_error('no_fields');
  end if;

  v_cached := public.api_lookup(p_org, 'update_settings', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select k into v_bad from jsonb_object_keys(p_patch) k where not (k = any (v_allowed)) limit 1;
  if v_bad is not null then
    return public.api_error('invalid_field', null, jsonb_build_object('field', v_bad));
  end if;

  -- the club's address on the platform: english lowercase, digits and hyphens,
  -- and the owner's decision alone
  if p_patch ? 'slug' then
    if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
      return public.api_error('owner_only');
    end if;
    if coalesce(p_patch ->> 'slug', '') !~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$' then
      return public.api_error('org_slug_invalid');
    end if;
    if exists (select 1 from public.organizations o
                where o.slug = p_patch ->> 'slug' and o.id <> p_org) then
      return public.api_error('org_slug_taken');
    end if;
  end if;

  if p_patch ? 'name' and (btrim(coalesce(p_patch ->> 'name', '')) = '' or length(p_patch ->> 'name') > 120) then
    return public.api_error('invalid_name');
  end if;
  if p_patch ? 'locale' and coalesce(p_patch ->> 'locale', '') not in ('ar', 'en') then
    return public.api_error('invalid_locale');
  end if;
  if p_patch ? 'timezone' and btrim(coalesce(p_patch ->> 'timezone', '')) = '' then
    return public.api_error('invalid_timezone');
  end if;
  if p_patch ? 'session_minutes' and ((p_patch ->> 'session_minutes')::int not between 5 and 240) then
    return public.api_error('invalid_session_minutes');
  end if;
  if p_patch ? 'tax_rate' and ((p_patch ->> 'tax_rate')::numeric not between 0 and 100) then
    return public.api_error('invalid_tax_rate');
  end if;
  if p_patch ? 'invoice_prefix' and length(coalesce(p_patch ->> 'invoice_prefix', '')) > 10 then
    return public.api_error('invalid_invoice_prefix');
  end if;
  if p_patch ? 'invoice_next_no' and ((p_patch ->> 'invoice_next_no')::int < 1) then
    return public.api_error('invalid_invoice_next_no');
  end if;
  if p_patch ? 'invoice_fields' then
    if jsonb_typeof(p_patch -> 'invoice_fields') <> 'array' then
      return public.api_error('invalid_invoice_fields');
    end if;
    if exists (
      select 1 from jsonb_array_elements_text(p_patch -> 'invoice_fields') f
       where f not in ('no', 'date', 'swimmer', 'period', 'method', 'amount', 'note', 'tax')
    ) then
      return public.api_error('invalid_invoice_fields');
    end if;
  end if;

  select string_agg(format('%I = %L', key, value #>> '{}'), ', ')
    into v_sql
    from jsonb_each(p_patch);
  execute 'update public.organizations set ' || v_sql || ' where id = $1' using p_org;

  select * into v_org from public.organizations where id = p_org;
  v_response := public.api_ok(jsonb_build_object(
    'changed', (select jsonb_agg(key) from jsonb_object_keys(p_patch) key),
    'org', jsonb_build_object(
      'name', v_org.name, 'locale', v_org.locale, 'timezone', v_org.timezone,
      'session_minutes', v_org.session_minutes, 'tax_rate', v_org.tax_rate,
      'invoice_prefix', v_org.invoice_prefix, 'invoice_next_no', v_org.invoice_next_no),
    'duplicate', false));
  perform public.api_store(p_org, 'update_settings', p_key, p_patch, v_response);
  return v_response;
end $$;
revoke all on function public.api_update_settings(uuid, jsonb, text) from public, anon;
grant execute on function public.api_update_settings(uuid, jsonb, text) to authenticated;
