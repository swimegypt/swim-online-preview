-- 0065 — one named lock per database, so two automated jobs never share it.
--
-- Why: CI's database suite and a backup restore both write to the staging
-- project. When they overlapped, the restore landed on top of rows a test was
-- creating and left a child row whose parent no longer existed — and two suites
-- that both toggle table triggers deadlocked each other. The lock is a row, not
-- a Postgres advisory lock, because every call arrives through the Management
-- API in its own session, so a session lock would not survive between calls.

-- The lock lives in its own schema, not in public: a restore starts by dropping
-- and recreating public, and a lock that disappears with the reset would protect
-- nothing at the one moment it matters.
create schema if not exists ops;

create table if not exists ops.locks (
  name text primary key,
  holder text not null,
  taken_at timestamptz not null default now(),
  expires_at timestamptz not null
);

alter table ops.locks enable row level security;
revoke all on ops.locks from public, anon, authenticated;

-- Returns true when the caller now holds the lock. A lock whose holder stopped
-- reporting expires on its own, so a crashed job cannot block the database for
-- good.
create or replace function ops.lock_acquire(p_name text, p_holder text, p_ttl_minutes int default 45)
returns boolean language plpgsql security definer set search_path = ops, public as $$
declare
  v_now timestamptz := now();
begin
  if coalesce(btrim(p_name), '') = '' or coalesce(btrim(p_holder), '') = '' then
    return false;
  end if;

  insert into ops.locks (name, holder, taken_at, expires_at)
  values (p_name, p_holder, v_now, v_now + make_interval(mins => greatest(p_ttl_minutes, 1)))
  on conflict (name) do update
    set holder = excluded.holder, taken_at = excluded.taken_at, expires_at = excluded.expires_at
    where ops.locks.expires_at < v_now
       or ops.locks.holder = excluded.holder;

  return exists (select 1 from ops.locks
                  where name = p_name and holder = p_holder and expires_at >= v_now);
end $$;

create or replace function ops.lock_release(p_name text, p_holder text)
returns boolean language plpgsql security definer set search_path = ops, public as $$
declare
  v_rows int;
begin
  delete from ops.locks where name = p_name and holder = p_holder;
  get diagnostics v_rows = row_count;
  return v_rows > 0;
end $$;

create or replace function ops.lock_status(p_name text)
returns table (holder text, taken_at timestamptz, expires_at timestamptz, active boolean)
language sql stable security definer set search_path = ops, public as $$
  select l.holder, l.taken_at, l.expires_at, l.expires_at >= now()
    from ops.locks l where l.name = p_name;
$$;

revoke all on function ops.lock_acquire(text, text, int) from public, anon, authenticated;
revoke all on function ops.lock_release(text, text) from public, anon, authenticated;
revoke all on function ops.lock_status(text) from public, anon, authenticated;

-- the first draft of this file put the lock in public; a restore would have
-- dropped it, so the objects move to ops and the public ones go away
drop function if exists public.ops_lock_acquire(text, text, int);
drop function if exists public.ops_lock_release(text, text);
drop function if exists public.ops_lock_status(text);
drop table if exists public.ops_locks;
