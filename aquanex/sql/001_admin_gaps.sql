-- AQUANEX — migration 001: month close, alerts, skill evidence, branch compare,
-- coach absences, audit who-did-what.  Idempotent: safe to run twice.

-- ---------------------------------------------------------------- 1) month close
create table if not exists public.period_closures (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  period date not null,
  closed_by uuid,
  closed_at timestamptz default now(),
  reopened_by uuid,
  reopened_at timestamptz,
  reopen_reason text,
  unique (org_id, period)
);

create table if not exists public.period_close_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  period date not null,
  action text not null check (action in ('close', 'reopen')),
  actor uuid,
  reason text,
  at timestamptz not null default now()
);

alter table public.period_closures enable row level security;
alter table public.period_close_log enable row level security;

drop policy if exists pc_select on public.period_closures;
create policy pc_select on public.period_closures
  for select using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists pcl_select on public.period_close_log;
create policy pcl_select on public.period_close_log
  for select using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

grant select on public.period_closures to authenticated;
grant select on public.period_close_log to authenticated;

create or replace function public.period_closed(p_org uuid, p_month date)
returns boolean
language sql stable security definer set search_path to 'public'
as $function$
  select exists (
    select 1 from public.period_closures c
     where c.org_id = p_org
       and c.period = date_trunc('month', p_month)::date
       and c.reopened_at is null
  );
$function$;

-- one guard, three tables: nothing dated inside a closed month may change
create or replace function public.guard_closed_period()
returns trigger
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_org uuid;
  v_month date;
  v_old_month date;
begin
  if coalesce(current_setting('aquanex.period_override', true), '') = '1' then
    return coalesce(new, old);
  end if;

  if tg_table_name = 'coach_hours' then
    if tg_op <> 'DELETE' then v_org := new.org_id; v_month := date_trunc('month', new.work_date)::date; end if;
    if tg_op <> 'INSERT' then v_org := coalesce(v_org, old.org_id); v_old_month := date_trunc('month', old.work_date)::date; end if;
  elsif tg_table_name = 'payroll_adjustments' then
    if tg_op <> 'DELETE' then v_org := new.org_id; v_month := date_trunc('month', new.period)::date; end if;
    if tg_op <> 'INSERT' then v_org := coalesce(v_org, old.org_id); v_old_month := date_trunc('month', old.period)::date; end if;
  elsif tg_table_name = 'payments' then
    if tg_op <> 'DELETE' then v_org := new.org_id; v_month := date_trunc('month', new.paid_on)::date; end if;
    if tg_op <> 'INSERT' then v_org := coalesce(v_org, old.org_id); v_old_month := date_trunc('month', old.paid_on)::date; end if;
  else
    return coalesce(new, old);
  end if;

  if v_month is not null and public.period_closed(v_org, v_month) then
    raise exception 'period_closed:%', to_char(v_month, 'YYYY-MM');
  end if;
  if v_old_month is not null and v_old_month is distinct from v_month and public.period_closed(v_org, v_old_month) then
    raise exception 'period_closed:%', to_char(v_old_month, 'YYYY-MM');
  end if;
  return coalesce(new, old);
end $function$;

drop trigger if exists trg_guard_period_coach_hours on public.coach_hours;
create trigger trg_guard_period_coach_hours before insert or update or delete on public.coach_hours
  for each row execute function public.guard_closed_period();

drop trigger if exists trg_guard_period_payroll_adj on public.payroll_adjustments;
create trigger trg_guard_period_payroll_adj before insert or update or delete on public.payroll_adjustments
  for each row execute function public.guard_closed_period();

drop trigger if exists trg_guard_period_payments on public.payments;
create trigger trg_guard_period_payments before insert or update or delete on public.payments
  for each row execute function public.guard_closed_period();

create or replace function public.close_period(p_org uuid, p_period date)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_month date := date_trunc('month', coalesce(p_period, current_date))::date;
  v_pending int;
  v_row public.period_closures;
begin
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if public.period_closed(p_org, v_month) then
    raise exception 'period_already_closed';
  end if;

  select count(*) into v_pending from public.coach_hours
   where org_id = p_org and work_date >= v_month and work_date < (v_month + interval '1 month')::date
     and status = 'pending';
  if v_pending > 0 then
    raise exception 'pending_hours:%', v_pending;
  end if;

  insert into public.period_closures (org_id, period, closed_by, closed_at, reopened_by, reopened_at, reopen_reason)
  values (p_org, v_month, auth.uid(), now(), null, null, null)
  on conflict (org_id, period) do update
    set closed_by = auth.uid(), closed_at = now(), reopened_by = null, reopened_at = null, reopen_reason = null
  returning * into v_row;

  insert into public.period_close_log (org_id, period, action, actor) values (p_org, v_month, 'close', auth.uid());
  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'period_closed', 'period_closures', v_row.id, jsonb_build_object('period', v_month));

  return jsonb_build_object('period', v_month, 'closed_at', v_row.closed_at);
end $function$;

create or replace function public.reopen_period(p_org uuid, p_period date, p_reason text)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_month date := date_trunc('month', coalesce(p_period, current_date))::date;
  v_row public.period_closures;
begin
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required';
  end if;
  if not public.period_closed(p_org, v_month) then
    raise exception 'period_not_closed';
  end if;

  update public.period_closures
     set reopened_by = auth.uid(), reopened_at = now(), reopen_reason = btrim(p_reason)
   where org_id = p_org and period = v_month and reopened_at is null
  returning * into v_row;

  insert into public.period_close_log (org_id, period, action, actor, reason)
  values (p_org, v_month, 'reopen', auth.uid(), btrim(p_reason));
  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'period_reopened', 'period_closures', v_row.id,
          jsonb_build_object('period', v_month, 'reason', btrim(p_reason)));

  return jsonb_build_object('period', v_month, 'reopened_at', v_row.reopened_at);
end $function$;

create or replace function public.period_summary(p_org uuid, p_period date)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_month date := date_trunc('month', coalesce(p_period, current_date))::date;
  v_end date := (date_trunc('month', coalesce(p_period, current_date)) + interval '1 month')::date;
  v_closure public.period_closures;
  v_payroll jsonb;
  v_pending int;
  v_payments numeric;
  v_payment_count int;
  v_log jsonb;
begin
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;

  select * into v_closure from public.period_closures
   where org_id = p_org and period = v_month order by closed_at desc limit 1;

  select count(*) into v_pending from public.coach_hours
   where org_id = p_org and work_date >= v_month and work_date < v_end and status = 'pending';

  select coalesce(sum(amount), 0), count(*) into v_payments, v_payment_count
    from public.payments where org_id = p_org and paid_on >= v_month and paid_on < v_end;

  v_payroll := public.payroll_report(p_org, v_month);

  select coalesce(jsonb_agg(jsonb_build_object(
           'action', l.action, 'at', l.at, 'reason', l.reason,
           'by', coalesce(m.full_name, '—')) order by l.at desc), '[]'::jsonb)
    into v_log
    from public.period_close_log l
    left join public.org_members m on m.user_id = l.actor and m.org_id = l.org_id
   where l.org_id = p_org and l.period = v_month;

  return jsonb_build_object(
    'period', v_month,
    'closed', (v_closure.id is not null and v_closure.reopened_at is null),
    'closed_at', v_closure.closed_at,
    'reopened_at', v_closure.reopened_at,
    'reopen_reason', v_closure.reopen_reason,
    'closed_by', (select coalesce(m.full_name, '—') from public.org_members m
                   where m.user_id = v_closure.closed_by and m.org_id = p_org limit 1),
    'pending_hours', v_pending,
    'payroll_total', coalesce((v_payroll -> 'grand_total')::numeric, 0),
    'coaches', coalesce(v_payroll -> 'coaches', '[]'::jsonb),
    'payments_total', v_payments,
    'payments_count', v_payment_count,
    'log', v_log
  );
end $function$;

-- ---------------------------------------------------------------- 2) alerts
create or replace function public.org_alerts(p_org uuid)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  v_expiring jsonb;
  v_unpaid jsonb;
begin
  if not public.is_org_staff(p_org) then raise exception 'not_allowed'; end if;

  select coalesce(jsonb_agg(x order by x -> 'days_left'), '[]'::jsonb) into v_expiring from (
    select jsonb_build_object(
             'subscription_id', s.id,
             'swimmer_id', w.id,
             'swimmer', w.full_name,
             'group_name', coalesce((select string_agg(distinct g.name, ' · ')
                                       from public.group_members gm join public.groups g on g.id = gm.group_id
                                      where gm.swimmer_id = w.id and gm.left_on is null), '—'),
             'ends_on', s.ends_on,
             'sessions_left', greatest(s.sessions_total - s.sessions_used, 0),
             'days_left', (s.ends_on - current_date)
           ) as x
      from public.subscriptions s join public.swimmers w on w.id = s.swimmer_id
     where s.org_id = p_org and s.status = 'active' and w.is_active
       and (s.sessions_total - s.sessions_used) <= 2
        or (s.org_id = p_org and s.status = 'active' and w.is_active
            and s.ends_on is not null and s.ends_on <= current_date + 14)
  ) t;

  select coalesce(jsonb_agg(x order by x -> 'sessions'), '[]'::jsonb) into v_unpaid from (
    select jsonb_build_object(
             'swimmer_id', w.id,
             'swimmer', w.full_name,
             'group_name', coalesce((select string_agg(distinct g.name, ' · ')
                                       from public.group_members gm join public.groups g on g.id = gm.group_id
                                      where gm.swimmer_id = w.id and gm.left_on is null), '—'),
             'sessions', (select count(*) from public.attendance a
                           where a.swimmer_id = w.id and a.status = 'present'),
             'paid', (select coalesce(sum(p.amount), 0) from public.payments p where p.swimmer_id = w.id),
             'last_session', (select max(a.session_date) from public.attendance a
                               where a.swimmer_id = w.id and a.status = 'present')
           ) as x
      from public.swimmers w
     where w.org_id = p_org and w.is_active
       and (select count(*) from public.attendance a where a.swimmer_id = w.id and a.status = 'present') > 0
       and (select coalesce(sum(p.amount), 0) from public.payments p where p.swimmer_id = w.id) = 0
  ) t;

  return jsonb_build_object(
    'expiring', v_expiring,
    'unpaid', v_unpaid,
    'expiring_count', jsonb_array_length(v_expiring),
    'unpaid_count', jsonb_array_length(v_unpaid),
    'generated_at', now()
  );
end $function$;

-- ---------------------------------------------------------------- 3) skill evidence
create or replace function public.coach_skill_evidence(p_swimmer uuid, p_days int default 120)
returns jsonb
language sql stable security definer set search_path to 'public'
as $function$
  with mine as (
    select r.skill, r.stars, r.assessed_on
      from public.skill_ratings r
     where r.swimmer_id = p_swimmer
       and r.assessed_on >= current_date - coalesce(p_days, 120)
  ),
  agg as (
    select skill,
           round(avg(stars), 2) as avg_stars,
           count(*) as n,
           max(assessed_on) as last_on,
           (array_agg(stars order by assessed_on desc, stars))[1]
             - (array_agg(stars order by assessed_on asc, stars))[1] as trend
      from mine group by skill
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'skill', skill, 'avg', avg_stars, 'count', n, 'last_on', last_on,
           'trend', coalesce(trend, 0)) order by avg_stars desc, skill), '[]'::jsonb)
    from agg;
$function$;

create or replace function public.assessment_payload(p_swimmer uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_org uuid; v_cur text; v_out jsonb;
begin
  select org_id, level into v_org, v_cur from public.swimmers where id = p_swimmer;
  if v_org is null then raise exception 'swimmer_not_found'; end if;
  perform public.ensure_level_ladder(v_org);
  select jsonb_build_object(
    'current', v_cur,
    'levels', (select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'sort', l.sort,
                'skills', (select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name) order by k.sort)
                             from public.level_skills k where k.level_id = l.id)) order by l.sort)
                 from public.org_levels l where l.org_id = v_org),
    'skill_evidence', public.coach_skill_evidence(p_swimmer, 120),
    'history', (select jsonb_agg(jsonb_build_object(
                  'id', a.id, 'level', a.level_name, 'decision', a.decision, 'note', a.note,
                  'at', a.assessed_at, 'by', coalesce(m.full_name, '—'),
                  'scores', (select jsonb_agg(jsonb_build_object('skill', s.skill_name, 'score', s.score))
                               from public.assessment_scores s where s.assessment_id = a.id)) order by a.assessed_at desc)
                 from public.assessments a
                 left join public.org_members m on m.user_id = a.assessed_by and m.org_id = a.org_id
                where a.swimmer_id = p_swimmer)
  ) into v_out;
  return v_out;
end $function$;

-- ---------------------------------------------------------------- 4) branch compare
create or replace function public.branch_compare(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_out jsonb;
begin
  if not public.can(p_org, 'reports') then raise exception 'not_allowed_reports'; end if;

  select coalesce(jsonb_agg(row_json order by (row_json ->> 'revenue')::numeric desc), '[]'::jsonb)
    into v_out
    from (
      select jsonb_build_object(
        'branch_id', b.id,
        'branch', b.name,
        'swimmers', (select count(*) from public.swimmers s where s.branch_id = b.id and s.is_active),
        'subscriptions', (select count(*) from public.subscriptions s
                            join public.swimmers w on w.id = s.swimmer_id
                           where w.branch_id = b.id and s.status = 'active'),
        'attendance_total', coalesce((select count(*) from public.attendance a
                                       join public.swimmers w on w.id = a.swimmer_id
                                      where w.branch_id = b.id and a.session_date between p_from and p_to), 0),
        'attendance_present', coalesce((select count(*) from public.attendance a
                                         join public.swimmers w on w.id = a.swimmer_id
                                        where w.branch_id = b.id and a.status = 'present'
                                          and a.session_date between p_from and p_to), 0),
        'revenue', coalesce((select sum(p.amount) from public.payments p
                               join public.swimmers w on w.id = p.swimmer_id
                              where w.branch_id = b.id and p.paid_on between p_from and p_to), 0),
        'groups', (select count(*) from public.groups g where g.branch_id = b.id and g.is_active)
      ) as row_json
        from public.branches b
       where b.org_id = p_org
    ) t;

  return jsonb_build_object('from', p_from, 'to', p_to, 'branches', v_out);
end $function$;

-- ---------------------------------------------------------------- 5) coach absences
create table if not exists public.coach_absences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  group_id uuid references public.groups(id) on delete cascade,
  session_date date not null,
  absent_coach uuid,
  substitute_coach uuid,
  hours numeric not null default 1,
  reason text,
  created_by uuid,
  created_at timestamptz not null default now()
);

alter table public.coach_absences enable row level security;
drop policy if exists ca_select on public.coach_absences;
create policy ca_select on public.coach_absences
  for select using (public.is_org_staff(org_id));
grant select on public.coach_absences to authenticated;

create or replace function public.log_coach_absence(
  p_org uuid, p_group uuid, p_date date, p_absent uuid, p_sub uuid, p_hours numeric, p_reason text)
returns uuid
language plpgsql security definer set search_path to 'public'
as $function$
declare v_id uuid;
begin
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_absent is null then raise exception 'coach_required'; end if;
  if p_sub is not null and p_sub = p_absent then raise exception 'same_coach'; end if;
  if coalesce(p_hours, 0) <= 0 or p_hours > 12 then raise exception 'hours_invalid'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;

  insert into public.coach_absences (org_id, group_id, session_date, absent_coach, substitute_coach, hours, reason, created_by)
  values (p_org, p_group, p_date, p_absent, p_sub, p_hours, btrim(p_reason), auth.uid())
  returning id into v_id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'coach_absence_logged', 'coach_absences', v_id,
          jsonb_build_object('group_id', p_group, 'date', p_date, 'absent', p_absent,
                             'substitute', p_sub, 'hours', p_hours, 'reason', btrim(p_reason)));
  return v_id;
end $function$;

create or replace function public.delete_coach_absence(p_id uuid)
returns void
language plpgsql security definer set search_path to 'public'
as $function$
declare v_org uuid;
begin
  select org_id into v_org from public.coach_absences where id = p_id;
  if v_org is null then raise exception 'absence_not_found'; end if;
  if not public.has_org_role(v_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  delete from public.coach_absences where id = p_id;
  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), 'coach_absence_deleted', 'coach_absences', p_id, '{}'::jsonb);
end $function$;

create or replace function public.coach_absences(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_out jsonb;
begin
  if not public.is_org_staff(p_org) then raise exception 'not_allowed'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'session_date', a.session_date, 'hours', a.hours, 'reason', a.reason,
           'group_id', a.group_id, 'group_name', coalesce(g.name, '—'),
           'absent_coach', a.absent_coach, 'absent_name', coalesce(ma.full_name, '—'),
           'substitute_coach', a.substitute_coach, 'substitute_name', coalesce(ms.full_name, '—'),
           'created_at', a.created_at) order by a.session_date desc, a.created_at desc), '[]'::jsonb)
    into v_out
    from public.coach_absences a
    left join public.groups g on g.id = a.group_id
    left join public.org_members ma on ma.user_id = a.absent_coach and ma.org_id = a.org_id
    left join public.org_members ms on ms.user_id = a.substitute_coach and ms.org_id = a.org_id
   where a.org_id = p_org
     and a.session_date >= coalesce(p_from, date_trunc('month', current_date)::date)
     and a.session_date < coalesce(p_to, (date_trunc('month', current_date) + interval '1 month')::date);
  return v_out;
end $function$;

-- payroll now carries the absence effect as its own lines
create or replace function public.payroll_report(p_org uuid, p_period date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_from date := date_trunc('month', coalesce(p_period, current_date))::date;
  v_to   date := (date_trunc('month', coalesce(p_period, current_date)) + interval '1 month')::date;
  v_out  jsonb;
begin
  if not public.is_org_staff(p_org) then raise exception 'not_allowed'; end if;

  with days as (
    select coach_id,
           count(*) filter (where status = 'approved')            as days_approved,
           coalesce(sum(hours) filter (where status = 'approved'), 0) as hours_approved,
           coalesce(sum(hours) filter (where status = 'pending'), 0)  as hours_pending,
           count(*) filter (where status = 'pending')             as days_pending
      from public.coach_hours
     where org_id = p_org and work_date >= v_from and work_date < v_to
     group by coach_id
  ),
  rate as (
    select distinct on (coach_id) coach_id, hourly_rate
      from public.coach_rates
     where org_id = p_org and effective_from < v_to
     order by coach_id, effective_from desc
  ),
  adj as (
    select coach_id,
           coalesce(sum(amount) filter (where kind = 'bonus'), 0)     as bonus,
           coalesce(sum(amount) filter (where kind = 'deduction'), 0) as deduction
      from public.payroll_adjustments
     where org_id = p_org and period = v_from
     group by coach_id
  ),
  absences as (
    select absent_coach as coach_id,
           coalesce(sum(hours), 0) as absent_hours,
           0::numeric as covered_hours
      from public.coach_absences
     where org_id = p_org and session_date >= v_from and session_date < v_to and absent_coach is not null
     group by absent_coach
    union all
    select substitute_coach as coach_id, 0::numeric as absent_hours, coalesce(sum(hours), 0) as covered_hours
      from public.coach_absences
     where org_id = p_org and session_date >= v_from and session_date < v_to and substitute_coach is not null
     group by substitute_coach
  ),
  absum as (
    select coach_id, sum(absent_hours) as absent_hours, sum(covered_hours) as covered_hours
      from absences group by coach_id
  ),
  people as (
    select user_id as coach_id,
           coalesce(nullif(btrim(full_name), ''), 'كوتش') as name
      from public.org_members
     where org_id = p_org and is_active
       and role = any(array['owner','manager','coach']::public.org_role[])
  )
  select jsonb_build_object(
    'period', v_from,
    'coaches', coalesce(jsonb_agg(jsonb_build_object(
        'coach_id', p.coach_id,
        'name', p.name,
        'rate', coalesce(r.hourly_rate, 0),
        'days', coalesce(d.days_approved, 0),
        'hours', coalesce(d.hours_approved, 0),
        'pending_hours', coalesce(d.hours_pending, 0),
        'pending_days', coalesce(d.days_pending, 0),
        'base', round(coalesce(d.hours_approved, 0) * coalesce(r.hourly_rate, 0), 2),
        'bonus', coalesce(a.bonus, 0),
        'deduction', coalesce(a.deduction, 0),
        'absent_hours', coalesce(ab.absent_hours, 0),
        'covered_hours', coalesce(ab.covered_hours, 0),
        'absence_deduction', round(coalesce(ab.absent_hours, 0) * coalesce(r.hourly_rate, 0), 2),
        'cover_credit', round(coalesce(ab.covered_hours, 0) * coalesce(r.hourly_rate, 0), 2),
        'total', round(coalesce(d.hours_approved, 0) * coalesce(r.hourly_rate, 0)
                       + coalesce(a.bonus, 0) - coalesce(a.deduction, 0)
                       - coalesce(ab.absent_hours, 0) * coalesce(r.hourly_rate, 0)
                       + coalesce(ab.covered_hours, 0) * coalesce(r.hourly_rate, 0), 2)
      ) order by p.name), '[]'::jsonb),
    'grand_total', coalesce((
      select sum(round(coalesce(d2.hours_approved, 0) * coalesce(r2.hourly_rate, 0)
                       + coalesce(a2.bonus, 0) - coalesce(a2.deduction, 0)
                       - coalesce(ab2.absent_hours, 0) * coalesce(r2.hourly_rate, 0)
                       + coalesce(ab2.covered_hours, 0) * coalesce(r2.hourly_rate, 0), 2))
        from days d2
        left join rate r2 on r2.coach_id = d2.coach_id
        left join adj a2 on a2.coach_id = d2.coach_id
        left join absum ab2 on ab2.coach_id = d2.coach_id
    ), 0)
  ) into v_out
  from people p
  left join days d on d.coach_id = p.coach_id
  left join rate r on r.coach_id = p.coach_id
  left join adj  a on a.coach_id = p.coach_id
  left join absum ab on ab.coach_id = p.coach_id;

  return v_out;
end $function$;

-- ---------------------------------------------------------------- 6) audit: who did what
create or replace function public.audit_actor_summary(p_org uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $function$
declare v_out jsonb;
begin
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  select coalesce(jsonb_agg(row_json order by (row_json ->> 'total')::int desc), '[]'::jsonb) into v_out from (
    select jsonb_build_object(
      'actor', a.actor,
      'name', coalesce(m.full_name, '—'),
      'role', m.role,
      'total', count(*),
      'last_at', max(a.at),
      'top', (select jsonb_object_agg(t.action, t.c) from (
                select e.action, count(*) as c
                  from public.audit_events e
                 where e.org_id = p_org and e.actor is not distinct from a.actor
                   and e.at >= p_from and e.at < p_to
                 group by e.action order by count(*) desc limit 5) t)
    ) as row_json
      from public.audit_events a
      left join public.org_members m on m.user_id = a.actor and m.org_id = a.org_id
     where a.org_id = p_org and a.at >= p_from and a.at < p_to
     group by a.actor, m.full_name, m.role
     order by count(*) desc
     limit 40
  ) s;
  return coalesce(v_out, '[]'::jsonb);
end $function$;
