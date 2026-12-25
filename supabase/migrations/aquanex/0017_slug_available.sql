-- 0017 — let the settings form tell you, before saving, whether a link is free.
-- security definer so it can look across organizations without widening reads.

create or replace function public.slug_available(p_slug text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_slug ~ '^[a-z0-9][a-z0-9-]{2,40}$'
     and not exists (select 1 from public.organizations o where o.slug = p_slug);
$$;

grant execute on function public.slug_available(text) to authenticated, anon;
