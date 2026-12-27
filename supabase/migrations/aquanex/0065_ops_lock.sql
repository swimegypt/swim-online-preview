-- 0065 — one named lock per database, so two automated jobs never share it.
--
-- Why: CI's database suite and a backup restore both write to the staging
-- project. When they overlapped, the restore landed on top of rows a test was
-- creating and left a child row whose parent no longer existed — and two suites
-- that both toggle table triggers deadlocked each other. The lock is a row, not
-- a Postgres advisory lock, because every call arrives through the Management
-- API in its own session, so a session lock would not survive between calls.

create table if not exists public.ops_locks (
  name text primary key,
  holder text not null,
  taken_at timestamptz not null default now(),
  expires_at timestamptz not null
);

alter table public.ops_locks enable row level security;
revoke all on public.ops_locks from public, anon, authenticated;

-- Returns true when the caller now holds the lock. A lock whose holder stopped
-- reporting expires on its own, so a crashed job cannot block the database for
-- good.
create or replace function public.ops_lock_acquire(p_name text, p_holder text, p_ttl_minutes int default 45)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_now timestamptz := now();
begin
  if coalesce(btrim(p_name), '') = '' or coalesce(btrim(p_holder), '') = '' then
    return false;
  end if;

  insert into public.ops_locks (name, holder, taken_at, expires_at)
  values (p_name, p_holder, v_now, v_now + make_interval(mins => greatest(p_ttl_minutes, 1)))
  on conflict (name) do update
    set holder = excluded.holder, taken_at = excluded.taken_at, expires_at = excluded.expires_at
    where public.ops_locks.expires_at < v_now
       or public.ops_locks.holder = excluded.holder;

  return exists (select 1 from public.ops_locks
                  where name = p_name and holder = p_holder and expires_at >= v_now);
end $$;

create or replace function public.ops_lock_release(p_name text, p_holder text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_rows int;
begin
  delete from public.ops_locks where name = p_name and holder = p_holder;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end $$;

create or replace function public.ops_lock_status(p_name text)
returns table (holder text, taken_at timestamptz, expires_at timestamptz, active boolean)
language sql stable security definer set search_path = public as $$
  select l.holder, l.taken_at, l.expires_at, l.expires_at >= now()
    from public.ops_locks l where l.name = p_name;
$$;

revoke all on function public.ops_lock_acquire(text, text, int) from public, anon, authenticated;
revoke all on function public.ops_lock_release(text, text) from public, anon, authenticated;
revoke all on function public.ops_lock_status(text) from public, anon, authenticated;
