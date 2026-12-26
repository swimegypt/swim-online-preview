-- 0047 - the passport asks once.
-- Six round trips (swimmer, attendance, groups, marks, skills, coach) took ~700ms on a
-- phone; one call that answers all of them takes about one round trip. The access rule is
-- the same one the tables already enforce: staff of the org, a guardian of this swimmer,
-- or the swimmer themselves.
create or replace function public.passport_payload(p_swimmer uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_org uuid; v_self uuid; v_allowed boolean;
begin
  select s.org_id, s.user_id into v_org, v_self from public.swimmers s where s.id = p_swimmer;
  if v_org is null then raise exception 'swimmer_not_found'; end if;
  v_allowed := public.is_org_staff(v_org)
            or v_self = auth.uid()
            or exists (select 1 from public.guardians g join public.org_members m on m.id = g.member_id
                        where g.swimmer_id = p_swimmer and m.user_id = auth.uid() and m.is_active);
  if not v_allowed then raise exception 'not_allowed'; end if;

  return jsonb_build_object(
    'swimmer', (
      select to_jsonb(s) || jsonb_build_object(
        'groups', coalesce((select jsonb_agg(jsonb_build_object('id', gr.id, 'name', gr.name, 'coach_member_id', gr.coach_member_id,
            'slots', coalesce((select jsonb_agg(jsonb_build_object('day_of_week', gs.day_of_week, 'starts_at', gs.starts_at, 'ends_at', gs.ends_at))
                                 from public.group_sessions gs where gs.group_id = gr.id), '[]'::jsonb)))
          from public.group_members gm join public.groups gr on gr.id = gm.group_id
         where gm.swimmer_id = s.id and gm.left_on is null), '[]'::jsonb),
        'guardians', coalesce((select jsonb_agg(jsonb_build_object('full_name', m.full_name, 'id', m.id, 'user_id', m.user_id, 'relation', gd.relation))
          from public.guardians gd join public.org_members m on m.id = gd.member_id where gd.swimmer_id = s.id), '[]'::jsonb),
        'subscriptions', coalesce((select jsonb_agg(to_jsonb(sub) || jsonb_build_object('packages', jsonb_build_object('name', p.name)))
          from public.subscriptions sub left join public.packages p on p.id = sub.package_id where sub.swimmer_id = s.id), '[]'::jsonb)
      ) from public.swimmers s where s.id = p_swimmer
    ),
    'attendance', coalesce((select jsonb_agg(to_jsonb(a)) from public.attendance a where a.swimmer_id = p_swimmer), '[]'::jsonb),
    'marks', coalesce((select jsonb_agg(to_jsonb(m)) from public.swim_marks m where m.swimmer_id = p_swimmer), '[]'::jsonb),
    'skills', coalesce((select jsonb_agg(to_jsonb(k)) from public.skill_ratings k where k.swimmer_id = p_swimmer), '[]'::jsonb),
    'coach', (
      select m.full_name from public.group_members gm
        join public.groups gr on gr.id = gm.group_id
        join public.org_members m on m.id = gr.coach_member_id
       where gm.swimmer_id = p_swimmer and gm.left_on is null
       order by gr.created_at limit 1
    )
  );
end $$;
revoke all on function public.passport_payload(uuid) from public, anon;
grant execute on function public.passport_payload(uuid) to authenticated;
