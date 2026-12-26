-- 0055 — coach hours and the month's money, in one place.
--
-- Until now the club paid coaches from a notebook: who worked which day, how
-- many hours, who agreed to it, and what was added or taken off. Nothing on the
-- platform could answer "what do we owe this coach this month, and on whose
-- word?".
--
--   coach_rates         what an hour of this coach's time is worth, from a date
--   coach_hours         one row per coach per day, with who logged it and who approved it
--   payroll_adjustments bonus or deduction on a month, with a written reason
--
-- Rules that live on the server:
--   * a coach logs their own hours; the owner and manager can log for anyone
--   * only the owner approves or rejects, and only an approved day counts
--   * changing a day after it was approved needs a written reason and sends it
--     back to "waiting for approval" — silence never rewrites money
--   * a bonus or deduction without a reason is refused

create table if not exists public.coach_rates (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  coach_id       uuid not null references auth.users(id) on delete cascade,
  hourly_rate    numeric(10,2) not null check (hourly_rate >= 0),
  effective_from date not null default current_date,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  unique (org_id, coach_id, effective_from)
);

create table if not exists public.coach_hours (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  coach_id     uuid not null references auth.users(id) on delete cascade,
  work_date    date not null,
  hours        numeric(5,2) not null check (hours > 0 and hours <= 24),
  note         text,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  logged_by    uuid not null default auth.uid(),
  approved_by  uuid,
  approved_at  timestamptz,
  edit_reason  text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (org_id, coach_id, work_date)
);
create index if not exists coach_hours_month_idx on public.coach_hours (org_id, work_date);

create table if not exists public.payroll_adjustments (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  coach_id   uuid not null references auth.users(id) on delete cascade,
  period     date not null,
  kind       text not null check (kind in ('bonus', 'deduction')),
  amount     numeric(10,2) not null check (amount > 0),
  reason     text not null,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists payroll_adj_month_idx on public.payroll_adjustments (org_id, period);

alter table public.coach_rates enable row level security;
alter table public.coach_hours enable row level security;
alter table public.payroll_adjustments enable row level security;

grant select, insert, update on public.coach_rates to authenticated;
grant select, insert, update on public.coach_hours to authenticated;
grant select, insert on public.payroll_adjustments to authenticated;

-- a coach reads their own rows; the office reads all of them
drop policy if exists coach_rates_select on public.coach_rates;
create policy coach_rates_select on public.coach_rates for select to authenticated
  using (public.is_org_staff(org_id) or coach_id = auth.uid());

drop policy if exists coach_hours_select on public.coach_hours;
create policy coach_hours_select on public.coach_hours for select to authenticated
  using (public.is_org_staff(org_id) or coach_id = auth.uid());

drop policy if exists payroll_adj_select on public.payroll_adjustments;
create policy payroll_adj_select on public.payroll_adjustments for select to authenticated
  using (public.has_org_role(org_id, array['owner','manager']::public.org_role[]) or coach_id = auth.uid());

-- writes go through the functions below, never straight at the table
drop policy if exists coach_rates_write on public.coach_rates;
drop policy if exists coach_hours_write on public.coach_hours;
drop policy if exists payroll_adj_write on public.payroll_adjustments;

-- ---------- log a day ----------
create or replace function public.save_coach_hours(
  p_org uuid, p_coach uuid, p_date date, p_hours numeric,
  p_note text default null, p_reason text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_status text;
  v_who uuid := coalesce(p_coach, auth.uid());
begin
  if not public.is_org_staff(p_org) then raise exception 'not_allowed'; end if;
  if v_who <> auth.uid()
     and not public.has_org_role(p_org, array['owner','manager']::public.org_role[]) then
    raise exception 'not_allowed_other_coach';
  end if;
  if p_date is null then raise exception 'date_required'; end if;
  if p_date > current_date then raise exception 'date_in_future'; end if;
  if coalesce(p_hours, 0) <= 0 or p_hours > 24 then raise exception 'hours_out_of_range'; end if;

  select id, status into v_id, v_status
    from public.coach_hours
   where org_id = p_org and coach_id = v_who and work_date = p_date;

  if v_id is null then
    insert into public.coach_hours (org_id, coach_id, work_date, hours, note, status, logged_by)
    values (p_org, v_who, p_date, p_hours, nullif(btrim(coalesce(p_note, '')), ''), 'pending', auth.uid())
    returning id into v_id;

    insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
    values (p_org, auth.uid(), 'coach_hours_logged', 'coach_hours', v_id,
            jsonb_build_object('coach', v_who, 'date', p_date, 'hours', p_hours));
    return v_id;
  end if;

  if v_status = 'approved' and length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required_for_approved_edit';
  end if;

  update public.coach_hours
     set hours = p_hours,
         note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), note),
         status = case when v_status = 'approved' then 'pending' else v_status end,
         edit_reason = case when v_status = 'approved' then btrim(p_reason) else edit_reason end,
         updated_at = now()
   where id = v_id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'coach_hours_edited', 'coach_hours', v_id,
          jsonb_build_object('coach', v_who, 'date', p_date, 'hours', p_hours,
                             'was', v_status, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
  return v_id;
end $$;

revoke all on function public.save_coach_hours(uuid, uuid, date, numeric, text, text) from public, anon;
grant execute on function public.save_coach_hours(uuid, uuid, date, numeric, text, text) to authenticated;

-- ---------- approve a day (owner only) ----------
create or replace function public.approve_coach_hours(
  p_id uuid, p_approve boolean, p_reason text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_coach uuid;
  v_date date;
begin
  select org_id, coach_id, work_date into v_org, v_coach, v_date
    from public.coach_hours where id = p_id;
  if v_org is null then raise exception 'hours_not_found'; end if;
  if not public.has_org_role(v_org, array['owner']::public.org_role[]) then
    raise exception 'only_owner_approves';
  end if;
  if not p_approve and length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'reason_required_for_rejection';
  end if;

  update public.coach_hours
     set status = case when p_approve then 'approved' else 'rejected' end,
         approved_by = auth.uid(),
         approved_at = now(),
         edit_reason = case when p_approve then edit_reason else btrim(p_reason) end,
         updated_at = now()
   where id = p_id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), case when p_approve then 'coach_hours_approved' else 'coach_hours_rejected' end,
          'coach_hours', p_id,
          jsonb_build_object('coach', v_coach, 'date', v_date, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
end $$;

revoke all on function public.approve_coach_hours(uuid, boolean, text) from public, anon;
grant execute on function public.approve_coach_hours(uuid, boolean, text) to authenticated;

-- ---------- what an hour is worth ----------
create or replace function public.set_coach_rate(
  p_org uuid, p_coach uuid, p_rate numeric, p_from date default current_date
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_org_role(p_org, array['owner','manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if coalesce(p_rate, -1) < 0 then raise exception 'rate_invalid'; end if;

  insert into public.coach_rates (org_id, coach_id, hourly_rate, effective_from, created_by)
  values (p_org, p_coach, p_rate, coalesce(p_from, current_date), auth.uid())
  on conflict (org_id, coach_id, effective_from)
  do update set hourly_rate = excluded.hourly_rate;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'coach_rate_set', 'coach_rates', p_coach,
          jsonb_build_object('rate', p_rate, 'from', coalesce(p_from, current_date)));
end $$;

revoke all on function public.set_coach_rate(uuid, uuid, numeric, date) from public, anon;
grant execute on function public.set_coach_rate(uuid, uuid, numeric, date) to authenticated;

-- ---------- bonus or deduction ----------
create or replace function public.add_payroll_adjustment(
  p_org uuid, p_coach uuid, p_period date, p_kind text, p_amount numeric, p_reason text
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.has_org_role(p_org, array['owner','manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_kind not in ('bonus', 'deduction') then raise exception 'kind_invalid'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'amount_invalid'; end if;
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;

  insert into public.payroll_adjustments (org_id, coach_id, period, kind, amount, reason, created_by)
  values (p_org, p_coach, date_trunc('month', p_period)::date, p_kind, p_amount, btrim(p_reason), auth.uid())
  returning id into v_id;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (p_org, auth.uid(), 'payroll_adjustment_added', 'payroll_adjustments', v_id,
          jsonb_build_object('coach', p_coach, 'period', date_trunc('month', p_period)::date,
                             'kind', p_kind, 'amount', p_amount, 'reason', btrim(p_reason)));
  return v_id;
end $$;

revoke all on function public.add_payroll_adjustment(uuid, uuid, date, text, numeric, text) from public, anon;
grant execute on function public.add_payroll_adjustment(uuid, uuid, date, text, numeric, text) to authenticated;

-- ---------- the month, per coach ----------
create or replace function public.payroll_report(p_org uuid, p_period date)
returns jsonb language plpgsql security definer set search_path = public as $$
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
        'total', round(coalesce(d.hours_approved, 0) * coalesce(r.hourly_rate, 0)
                       + coalesce(a.bonus, 0) - coalesce(a.deduction, 0), 2)
      ) order by p.name), '[]'::jsonb),
    'grand_total', coalesce((
      select sum(round(coalesce(d2.hours_approved, 0) * coalesce(r2.hourly_rate, 0)
                       + coalesce(a2.bonus, 0) - coalesce(a2.deduction, 0), 2))
        from days d2
        left join rate r2 on r2.coach_id = d2.coach_id
        left join adj a2 on a2.coach_id = d2.coach_id
    ), 0)
  ) into v_out
  from people p
  left join days d on d.coach_id = p.coach_id
  left join rate r on r.coach_id = p.coach_id
  left join adj  a on a.coach_id = p.coach_id;

  return v_out;
end $$;

revoke all on function public.payroll_report(uuid, date) from public, anon;
grant execute on function public.payroll_report(uuid, date) to authenticated;
