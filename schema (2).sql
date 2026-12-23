-- SWIM EGYPT ONLINE — phase 1 schema (free tier: Supabase Auth + Postgres + Storage)
-- Mirrors the live database (swim-egypt-online). Kept in step with the columns
-- that were added after phase 1: profiles.coach_id, share_achievements, dark_mode.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  plan_slug text not null default 'freestyle-foundation-12w',
  started_on date not null default current_date,
  locale text not null default 'en',
  is_coach boolean not null default false,
  created_at timestamptz not null default now(),
  coach_id uuid references auth.users(id) on delete set null,
  share_achievements boolean not null default false,
  dark_mode boolean not null default false
);

create or replace function public.is_coach(uid uuid) returns boolean
language sql security definer set search_path = public as $$
  select coalesce((select is_coach from public.profiles where id = uid), false);
$$;

create table if not exists public.session_logs (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_slug text not null,
  week_no int not null check (week_no between 1 and 52),
  session_no int not null check (session_no between 1 and 14),
  completed_on date not null default current_date,
  rpe int check (rpe between 1 and 10),
  note text,
  created_at timestamptz not null default now(),
  unique (user_id, plan_slug, week_no, session_no)
);

create table if not exists public.video_requests (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_slug text,
  week_no int,
  session_no int,
  storage_path text not null,
  file_name text,
  file_size bigint,
  note text,
  status text not null default 'submitted' check (status in ('submitted','reviewed','expired')),
  submitted_at timestamptz not null default now(),
  feedback_text text,
  feedback_at timestamptz,
  feedback_by uuid,
  expires_at timestamptz not null default (now() + interval '30 days')
);

create table if not exists public.week_adjustments (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  week_no int not null,
  body text not null,
  created_by uuid,
  created_at timestamptz not null default now()
);

create or replace function public.set_video_expiry() returns trigger language plpgsql as $$
begin
  if new.feedback_at is not null then
    new.expires_at := new.feedback_at + interval '30 days';
  elsif new.expires_at is null then
    new.expires_at := coalesce(new.submitted_at, now()) + interval '30 days';
  end if;
  return new;
end $$;

drop trigger if exists trg_video_expiry on public.video_requests;
create trigger trg_video_expiry before insert or update on public.video_requests
for each row execute function public.set_video_expiry();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name',''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.session_logs enable row level security;
alter table public.video_requests enable row level security;
alter table public.week_adjustments enable row level security;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_coach(auth.uid()));
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists logs_select on public.session_logs;
create policy logs_select on public.session_logs for select to authenticated
  using (user_id = auth.uid() or public.is_coach(auth.uid()));
drop policy if exists logs_insert on public.session_logs;
create policy logs_insert on public.session_logs for insert to authenticated with check (user_id = auth.uid());
drop policy if exists logs_update on public.session_logs;
create policy logs_update on public.session_logs for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists logs_delete on public.session_logs;
create policy logs_delete on public.session_logs for delete to authenticated using (user_id = auth.uid());

drop policy if exists videos_select on public.video_requests;
create policy videos_select on public.video_requests for select to authenticated
  using (user_id = auth.uid() or public.is_coach(auth.uid()));
drop policy if exists videos_insert on public.video_requests;
create policy videos_insert on public.video_requests for insert to authenticated with check (user_id = auth.uid());
drop policy if exists videos_update on public.video_requests;
create policy videos_update on public.video_requests for update to authenticated
  using (user_id = auth.uid() or public.is_coach(auth.uid()))
  with check (user_id = auth.uid() or public.is_coach(auth.uid()));
drop policy if exists videos_delete on public.video_requests;
create policy videos_delete on public.video_requests for delete to authenticated using (user_id = auth.uid());

drop policy if exists adj_select on public.week_adjustments;
create policy adj_select on public.week_adjustments for select to authenticated
  using (user_id = auth.uid() or public.is_coach(auth.uid()));
drop policy if exists adj_insert on public.week_adjustments;
create policy adj_insert on public.week_adjustments for insert to authenticated with check (public.is_coach(auth.uid()));
drop policy if exists adj_delete on public.week_adjustments;
create policy adj_delete on public.week_adjustments for delete to authenticated using (public.is_coach(auth.uid()));

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('swim-videos','swim-videos', false, 52428800, array['video/mp4','video/quicktime','video/webm','video/x-m4v'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists swim_videos_insert on storage.objects;
create policy swim_videos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'swim-videos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists swim_videos_select on storage.objects;
create policy swim_videos_select on storage.objects for select to authenticated
  using (bucket_id = 'swim-videos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_coach(auth.uid())));
drop policy if exists swim_videos_delete on storage.objects;
create policy swim_videos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'swim-videos' and (storage.foldername(name))[1] = auth.uid()::text);

-- server-side access: the edge functions and the owner's scripts run as
-- service_role, which needs its own grants on a fresh project.
grant select, insert, update, delete on
  public.profiles, public.session_logs, public.video_requests, public.week_adjustments
  to service_role;
