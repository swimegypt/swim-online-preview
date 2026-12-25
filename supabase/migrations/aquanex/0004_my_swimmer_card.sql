-- 0004: the swimmer's own card, as one security-definer function.
-- Swimmers are not org_members, so they cannot read groups / group_members / subscriptions
-- through RLS. This function returns exactly one swimmer's own data to the signed-in user.

create or replace function public.my_swimmer_card()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'swimmer', to_jsonb(s) - 'medical_notes',
    'org_name', (select o.name from organizations o where o.id = s.org_id),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'slots', coalesce((
          select jsonb_agg(jsonb_build_object('day_of_week', gs.day_of_week, 'starts_at', gs.starts_at, 'ends_at', gs.ends_at)
                            order by gs.day_of_week, gs.starts_at)
          from group_sessions gs where gs.group_id = g.id
        ), '[]'::jsonb)
      ))
      from group_members gm
      join groups g on g.id = gm.group_id
      where gm.swimmer_id = s.id and gm.left_on is null
    ), '[]'::jsonb),
    'subscription', (
      select jsonb_build_object('sessions_total', x.sessions_total, 'sessions_used', x.sessions_used,
                                'status', x.status, 'starts_on', x.starts_on, 'package', p.name)
      from subscriptions x left join packages p on p.id = x.package_id
      where x.swimmer_id = s.id and x.status = 'active'
      order by x.starts_on desc limit 1
    ),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object('session_date', a.session_date, 'status', a.status) order by a.session_date desc)
      from (select session_date, status from attendance where swimmer_id = s.id order by session_date desc limit 20) a
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('paid_on', a.paid_on, 'amount', a.amount, 'method', a.method) order by a.paid_on desc)
      from (select paid_on, amount, method from payments where swimmer_id = s.id order by paid_on desc limit 20) a
    ), '[]'::jsonb)
  )
  from swimmers s
  where s.user_id = auth.uid()
  limit 1;
$$;

revoke all on function public.my_swimmer_card() from public, anon;
grant execute on function public.my_swimmer_card() to authenticated;
