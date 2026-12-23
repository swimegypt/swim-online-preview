-- Enrolment requests: a learner can ask for a level, the owner approves it.
-- Nothing here lets a browser grant access: the only client-side write creates a
-- row in status 'pending', and only the coach path can move it to 'active'.

-- 1. the status a request lives in -------------------------------------------
alter table public.enrollments drop constraint if exists enrollments_status_check;
alter table public.enrollments add constraint enrollments_status_check
  check (status in ('pending', 'active', 'revoked'));

-- a request is its own source, next to the manual grant and the future payment
alter table public.enrollments drop constraint if exists enrollments_source_check;
alter table public.enrollments add constraint enrollments_source_check
  check (source in ('manual', 'paymob', 'request'));

alter table public.enrollments add column if not exists requested_at timestamptz;
alter table public.enrollments add column if not exists decided_by uuid references auth.users(id) on delete set null;
alter table public.enrollments add column if not exists decided_at timestamptz;

-- 2. the coach sees every request; a learner still sees only their own --------
drop policy if exists enroll_read_coach on public.enrollments;
create policy enroll_read_coach on public.enrollments for select to authenticated
  using (public.is_coach(auth.uid()));

-- 3. the learner's one write: ask for a level, for themselves only ------------
create or replace function public.request_enrolment(p_course text, p_level integer)
returns public.enrollments
language plpgsql security definer set search_path to 'public' as $fn$
declare row public.enrollments; me uuid := auth.uid();
begin
  if me is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not exists (select 1 from public.course_levels cl
                 where cl.course_id = p_course and cl.level_no = p_level and cl.active) then
    raise exception 'no such level' using errcode = '22023';
  end if;

  insert into public.enrollments (user_id, course_id, level_no, status, source, requested_at)
  values (me, p_course, p_level, 'pending', 'request', now())
  on conflict (user_id, course_id, level_no) do update
    set status = 'pending', requested_at = now(), decided_at = null, decided_by = null
    where public.enrollments.status = 'revoked'
  returning * into row;

  -- one open request per level: a second ask returns the row that already exists
  if row is null then
    select * into row from public.enrollments
    where user_id = me and course_id = p_course and level_no = p_level;
  end if;
  return row;
end $fn$;

revoke all on function public.request_enrolment(text, integer) from public, anon;
grant execute on function public.request_enrolment(text, integer) to authenticated;

-- 4. the decision. One body, two doors: the service key (owner's server side)
--    and a coach signed in from the page.
create or replace function public.decide_enrolment(p_id bigint, p_approve boolean, p_by uuid)
returns public.enrollments
language plpgsql security definer set search_path to 'public' as $fn$
declare row public.enrollments;
begin
  update public.enrollments
     set status     = case when p_approve then 'active' else 'revoked' end,
         granted_at = case when p_approve then now() else granted_at end,
         revoked_at = case when p_approve then null else now() end,
         decided_by = p_by,
         decided_at = now()
   where id = p_id and status = 'pending'
  returning * into row;
  return row;
end $fn$;

revoke all on function public.decide_enrolment(bigint, boolean, uuid) from public, anon, authenticated;
grant execute on function public.decide_enrolment(bigint, boolean, uuid) to service_role;

create or replace function public.decide_enrolment_coach(p_id bigint, p_approve boolean)
returns public.enrollments
language plpgsql security definer set search_path to 'public' as $fn$
begin
  if auth.uid() is null or not public.is_coach(auth.uid()) then
    raise exception 'coach only' using errcode = '42501';
  end if;
  return public.decide_enrolment(p_id, p_approve, auth.uid());
end $fn$;

revoke all on function public.decide_enrolment_coach(bigint, boolean) from public, anon;
grant execute on function public.decide_enrolment_coach(bigint, boolean) to authenticated;
