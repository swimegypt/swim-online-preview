-- SWIM EGYPT ONLINE — watch sync (phase 2)
-- Adds: OAuth state rows, cached client registrations, per-user watch connections,
--       and the activities pulled from the watch. Tokens are never readable by clients.

create table if not exists public.watch_oauth_clients (
  region     text primary key,
  client_id  text not null,
  created_at timestamptz not null default now()
);
alter table public.watch_oauth_clients enable row level security;

create table if not exists public.watch_oauth_states (
  state         text primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  provider      text not null,
  region        text not null,
  client_id     text not null,
  code_verifier text not null,
  redirect_uri  text not null,
  created_at    timestamptz not null default now(),
  used_at       timestamptz
);
alter table public.watch_oauth_states enable row level security;

create table if not exists public.watch_connections (
  id               bigserial primary key,
  user_id          uuid not null references auth.users(id) on delete cascade,
  provider         text not null check (provider in ('coros','whoop','polar','file')),
  region           text,
  client_id        text,
  provider_user_id text,
  access_token     text not null,
  refresh_token    text,
  token_expires_at timestamptz,
  scope            text,
  status           text not null default 'connected' check (status in ('connected','error','revoked')),
  last_sync_at     timestamptz,
  last_error       text,
  created_at       timestamptz not null default now(),
  unique (user_id, provider)
);
alter table public.watch_connections enable row level security;

drop policy if exists watch_conn_read_own on public.watch_connections;
create policy watch_conn_read_own on public.watch_connections
  for select to authenticated using (user_id = auth.uid());

-- Column-level grant: the app may read the connection, never the tokens.
revoke all on public.watch_connections from anon, authenticated;
grant select (id, user_id, provider, region, status, last_sync_at, last_error, created_at)
  on public.watch_connections to authenticated;

create table if not exists public.watch_activities (
  id                   bigserial primary key,
  user_id              uuid not null references auth.users(id) on delete cascade,
  provider             text not null,
  provider_activity_id text not null,
  sport_code           int,
  sport_label          text,
  started_on           date not null,
  distance_m           int,
  duration_s           int,
  avg_hr               int,
  week_no              int check (week_no between 1 and 52),
  raw                  text,
  created_at           timestamptz not null default now(),
  unique (user_id, provider, provider_activity_id)
);
create index if not exists watch_activities_user_idx on public.watch_activities (user_id, started_on desc);
alter table public.watch_activities enable row level security;

drop policy if exists watch_act_read_own on public.watch_activities;
create policy watch_act_read_own on public.watch_activities
  for select to authenticated using (user_id = auth.uid());

-- A swimmer may add rows that came from a file they imported themselves.
-- Watch providers stay service-role only.
drop policy if exists watch_act_insert_file on public.watch_activities;
create policy watch_act_insert_file on public.watch_activities
  for insert to authenticated
  with check (user_id = auth.uid() and provider = 'file');

revoke all on public.watch_activities from anon, authenticated;
grant select (id, user_id, provider, provider_activity_id, sport_code, sport_label, started_on,
              distance_m, duration_s, avg_hr, week_no, created_at)
  on public.watch_activities to authenticated;

-- Keep the state table tidy: anything older than a day can go.
create or replace function public.watch_states_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.watch_oauth_states where created_at < now() - interval '1 day';
$$;
