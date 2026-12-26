-- 0033 — the reports screen reads through one door.
-- The payload carries the same row shapes the screen already used, so the switch is a
-- swap of the data source, not a rewrite of the report.

create or replace function public.report_payload(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid;
begin
  select m.org_id into v_org from public.org_members m
   where m.user_id = auth.uid() and m.is_active
   order by (m.role = 'owner') desc, m.created_at limit 1;
  if v_org is null then raise exception 'not_allowed_reports'; end if;
  if not public.can(v_org, 'reports') then raise exception 'not_allowed_reports'; end if;

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'org_id', v_org,
    'attendance', coalesce((select jsonb_agg(to_jsonb(a)) from public.attendance a
       where a.org_id = v_org and a.session_date between p_from and p_to), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('swimmers', jsonb_build_object('full_name', s.full_name)))
       from public.payments p left join public.swimmers s on s.id = p.swimmer_id
       where p.org_id = v_org and p.paid_on between p_from and p_to), '[]'::jsonb),
    'balance', coalesce((select jsonb_agg(to_jsonb(b)) from public.subscription_balance_report() b), '[]'::jsonb),
    'states', coalesce((select jsonb_agg(to_jsonb(st)) from public.subscription_states() st), '[]'::jsonb)
  );
end $$;

revoke all on function public.report_payload(date, date) from public, anon;
grant execute on function public.report_payload(date, date) to authenticated;
