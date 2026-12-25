-- 0016 — a package is more than a price: it needs a short description, a list of
-- what it includes, and one package can be marked as the featured offer.

alter table public.packages
  add column if not exists description text,
  add column if not exists features text[] not null default '{}'::text[],
  add column if not exists is_featured boolean not null default false;

-- at most one featured package per club
create unique index if not exists packages_one_featured_idx
  on public.packages (org_id) where is_featured;
