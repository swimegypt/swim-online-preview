-- 0086_parent_card — my_swimmer_card() answers a parent too.
--
-- Until now it only answered a swimmer's own login (swimmers.user_id). A parent is
-- linked through guardians → org_members, which is how the academy actually records
-- a family, so a parent who has just been approved still saw «مفيش سبّاح مربوط».
-- A swimmer's own login wins when an account is both.
create or replace function my_swimmer_card()
returns jsonb language sql stable security definer set search_path = public as $function$
  select jsonb_build_object(
    'swimmer', jsonb_build_object(
      'id', s.id,
      'org_id', s.org_id,
      'full_name', s.full_name,
      'birth_date', s.birth_date,
      'gender', s.gender,
      'level', s.level
    ),
    'org_name', (select o.name from organizations o where o.id = s.org_id),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'name', g.name,
        'coach', (select m.full_name from org_members m where m.id = g.coach_member_id),
        'branch', (select b.name from branches b where b.id = g.branch_id),
        'slots', coalesce((
          select jsonb_agg(jsonb_build_object('day_of_week', gs.day_of_week,
                                              'starts_at', gs.starts_at,
                                              'ends_at', gs.ends_at)
                            order by gs.day_of_week, gs.starts_at)
          from group_sessions gs where gs.group_id = g.id
        ), '[]'::jsonb)
      ) order by g.name)
      from group_members gm
      join groups g on g.id = gm.group_id
      where gm.swimmer_id = s.id and gm.left_on is null
    ), '[]'::jsonb),
    'subscription', (
      select jsonb_build_object('sessions_total', x.sessions_total, 'sessions_used', x.sessions_used,
                                'status', x.status, 'starts_on', x.starts_on, 'ends_on', x.ends_on,
                                'package', p.name, 'package_en', p.name_en)
      from subscriptions x left join packages p on p.id = x.package_id
      where x.swimmer_id = s.id and x.status = 'active'
      order by x.starts_on desc limit 1
    ),
    'subscriptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', x.id,
        'sessions_total', x.sessions_total,
        'sessions_used', x.sessions_used,
        'starts_on', x.starts_on,
        'ends_on', x.ends_on,
        'status', x.status,
        'package', p.name,
        'package_en', p.name_en
      ) order by x.starts_on desc)
      from subscriptions x left join packages p on p.id = x.package_id
      where x.swimmer_id = s.id and x.status = 'active'
    ), '[]'::jsonb),
    'attendance', coalesce((
      select jsonb_agg(jsonb_build_object('session_date', a.session_date, 'status', a.status)
                       order by a.session_date desc)
      from attendance a where a.swimmer_id = s.id
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'paid_on', p.paid_on,
        'amount', p.amount,
        'method', p.method,
        'invoice_no', p.invoice_no,
        'subscription', case when x.id is null then null else jsonb_build_object(
          'starts_on', x.starts_on, 'sessions_total', x.sessions_total,
          'package', pk.name, 'package_en', pk.name_en) end
      ) order by p.paid_on desc, p.created_at desc)
      from payments p
      left join subscriptions x on x.id = p.subscription_id
      left join packages pk on pk.id = x.package_id
      where p.swimmer_id = s.id
    ), '[]'::jsonb)
  )
  from swimmers s
  where s.user_id = auth.uid()
     or exists (
       select 1
       from guardians gd
       join org_members m on m.id = gd.member_id
       where gd.swimmer_id = s.id and m.user_id = auth.uid() and m.is_active
     )
  order by (s.user_id = auth.uid()) desc, s.created_at
  limit 1;
$function$;
