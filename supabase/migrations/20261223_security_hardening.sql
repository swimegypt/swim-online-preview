-- Security hardening: stop self-promotion to coach, stop forged video reviews,
-- and keep session dates inside a sane window.
--
-- Pre-check (run first, must return only the real coaches):
--   select id, full_name, email from public.profiles where is_coach;
--
-- Notes on the caller test: these guards fire for every row write, and they use
-- auth.uid() rather than current_user. current_user is 'authenticated' for a
-- direct PostgREST write but becomes the function owner inside any SECURITY
-- DEFINER function, so testing current_user would leave a hole the moment a
-- definer function is added. auth.uid() stays the end user's id either way, and
-- is null only for the service role, the SQL console and migrations, which are
-- trusted and are left alone.

-- 1. profiles: a swimmer cannot promote themselves, and cannot hand their data
--    to a third party by editing coach_id.
create or replace function public.guard_profile_flags()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  -- service role / SQL console / migrations: auth.uid() is null
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.is_coach := false;          -- signup can never create a coach
    new.coach_id := null;           -- a coach claims an athlete, not the reverse
    return new;
  end if;

  if new.is_coach is distinct from old.is_coach then
    raise exception 'is_coach can only be changed by an administrator'
      using errcode = '42501';
  end if;

  -- coach_id may be set to yourself (a coach claiming this swimmer) or cleared,
  -- never to an arbitrary third account.
  if new.coach_id is distinct from old.coach_id
     and new.coach_id is not null
     and new.coach_id <> auth.uid() then
    raise exception 'coach_id can only be set to the coach claiming you'
      using errcode = '42501';
  end if;

  return new;
end $fn$;

drop trigger if exists guard_profile_flags on public.profiles;
create trigger guard_profile_flags
  before insert or update on public.profiles
  for each row execute function public.guard_profile_flags();

-- 2. video_requests: the review fields belong to the coach, the file belongs to
--    the swimmer. Nobody moves a video to another account or another path.
create or replace function public.guard_video_review()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  v_review_fields text[] := array['status','feedback_text','feedback_at','feedback_by','expires_at'];
begin
  if auth.uid() is null then
    return new;                      -- service role / SQL console
  end if;

  if tg_op = 'INSERT' then
    new.status := 'submitted';
    new.feedback_text := null;
    new.feedback_at := null;
    new.feedback_by := null;
    if new.storage_path is null or new.storage_path not like auth.uid()::text || '/%' then
      raise exception 'a video must be uploaded into your own folder'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE: the owner and the file path are frozen for everyone
  if new.user_id is distinct from old.user_id then
    raise exception 'a video cannot be moved to another account' using errcode = '42501';
  end if;
  if new.storage_path is distinct from old.storage_path then
    raise exception 'a video path cannot be changed' using errcode = '42501';
  end if;

  if old.user_id <> auth.uid() then
    -- someone else's video: only a coach may touch it, and only the review
    if not public.is_my_athlete(old.user_id) then
      raise exception 'not your athlete' using errcode = '42501';
    end if;
    if (to_jsonb(new) - v_review_fields) is distinct from (to_jsonb(old) - v_review_fields) then
      raise exception 'a coach may only write the review fields' using errcode = '42501';
    end if;
    if new.feedback_by is distinct from auth.uid() then
      raise exception 'feedback_by must be your own account' using errcode = '42501';
    end if;
    return new;
  end if;

  -- the swimmer's own video: the review fields are read-only for them
  if new.status is distinct from old.status
     or new.feedback_text is distinct from old.feedback_text
     or new.feedback_at is distinct from old.feedback_at
     or new.feedback_by is distinct from old.feedback_by then
    raise exception 'a swimmer cannot write the review' using errcode = '42501';
  end if;
  return new;
end $fn$;

drop trigger if exists guard_video_review on public.video_requests;
create trigger guard_video_review
  before insert or update on public.video_requests
  for each row execute function public.guard_video_review();

-- 3. session_logs: a logged session has to sit in a believable window, because
--    completed_on feeds the coach's compliance numbers.
create or replace function public.guard_session_log_date()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
begin
  if auth.uid() is null then
    return new;                      -- service role / SQL console
  end if;
  if new.completed_on is null then
    new.completed_on := current_date;
  end if;
  if new.completed_on > current_date + 1 or new.completed_on < current_date - 30 then
    raise exception 'completed_on must be within the last 30 days' using errcode = '22007';
  end if;
  return new;
end $fn$;

drop trigger if exists guard_session_log_date on public.session_logs;
create trigger guard_session_log_date
  before insert or update on public.session_logs
  for each row execute function public.guard_session_log_date();
