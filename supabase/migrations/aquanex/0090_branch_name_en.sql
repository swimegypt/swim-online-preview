-- 0090 — a branch has an English name, and the parent's card carries both.
--
-- The branch name is club data and stays as the club writes it, in Arabic. The app
-- shows the English name when the reader is in English, so a line that reads
-- «Ali · Dolphins · Elrehab GEMS» never mixes scripts. Where no English name is set,
-- the card falls back to the club's own name rather than inventing a translation.
alter table public.branches add column if not exists name_en text;

update public.branches set name_en = 'Elrehab GEMS' where name = 'الرحاب GEMS' and name_en is null;
update public.branches set name_en = 'Demo branch' where name = 'فرع تجريبي' and name_en is null;

CREATE OR REPLACE FUNCTION public.my_swimmer_card()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        'branch_en', (select coalesce(b.name_en, b.name) from branches b where b.id = g.branch_id),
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
$function$
