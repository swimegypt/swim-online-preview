-- 0048 — a wrong sheet needs a way back: clear one group's day, and only that day.
--
-- attendance has no DELETE policy on purpose (a table-wide delete is never a correction),
-- so the office gets one named door instead: the group and the day are the arguments, the
-- role check happens inside the function, and the number of rows that went comes back so the
-- screen can say it out loud. Owner and manager only; a coach records attendance, they do not
-- erase a day of it.
--
-- sessions_used is deliberately untouched: trg_attendance_balance owns the subscription
-- balance and recomputes it from the rows themselves, so the delete and the counter stay in
-- one place. Touching it here would double-count.

create or replace function public.attendance_clear_day(p_group_id uuid, p_date date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_org uuid; v_rows int;
begin
  select g.org_id into v_org from public.groups g where g.id = p_group_id;
  if v_org is null then raise exception 'group_not_found'; end if;
  if not public.has_org_role(v_org, array['owner','manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  delete from public.attendance a where a.group_id = p_group_id and a.session_date = p_date;
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

revoke all on function public.attendance_clear_day(uuid, date) from public, anon;
grant execute on function public.attendance_clear_day(uuid, date) to authenticated;
