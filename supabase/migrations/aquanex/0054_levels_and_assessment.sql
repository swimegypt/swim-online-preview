-- 0054 — a level is a ladder you can climb, not a word in a text box.
--
-- Until now 'level' was free text on the swimmer: two coaches could type two
-- spellings and the club could not answer "what does it take to move up?".
--
--   org_levels      the club's ladder, in order
--   level_skills    what a level is made of, scored 1-5
--   assessments     one assessment of one swimmer against one level, with who and when
--   assessment_scores  the 1-5 for each skill of that level
--
-- A promotion is one rung at most. A demotion has to say why, in words.

create table if not exists public.org_levels (
  id       uuid primary key default gen_random_uuid(),
  org_id   uuid not null references public.organizations(id) on delete cascade,
  name     text not null check (length(btrim(name)) between 1 and 60),
  sort     integer not null default 0,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);
create index if not exists org_levels_org_idx on public.org_levels (org_id, sort);

create table if not exists public.level_skills (
  id       uuid primary key default gen_random_uuid(),
  org_id   uuid not null references public.organizations(id) on delete cascade,
  level_id uuid not null references public.org_levels(id) on delete cascade,
  name     text not null check (length(btrim(name)) between 1 and 80),
  sort     integer not null default 0,
  unique (level_id, name)
);

create table if not exists public.assessments (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  swimmer_id  uuid not null references public.swimmers(id) on delete cascade,
  level_id    uuid references public.org_levels(id) on delete set null,
  level_name  text not null,                       -- what was assessed against, kept as text
  decision    text not null check (decision in ('stay', 'up', 'down')),
  note        text,
  assessed_by uuid references auth.users(id) on delete set null,
  assessed_at timestamptz not null default now()
);
create index if not exists assessments_swimmer_idx on public.assessments (swimmer_id, assessed_at desc);

create table if not exists public.assessment_scores (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  skill_name    text not null,
  score         smallint not null check (score between 1 and 5)
);

alter table public.org_levels        enable row level security;
alter table public.level_skills      enable row level security;
alter table public.assessments       enable row level security;
alter table public.assessment_scores enable row level security;

drop policy if exists lv_read on public.org_levels;
create policy lv_read on public.org_levels for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists lv_write on public.org_levels;
create policy lv_write on public.org_levels for all to authenticated
  using (public.has_org_role(org_id, array['owner','manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner','manager']::public.org_role[]));

drop policy if exists lsk_read on public.level_skills;
create policy lsk_read on public.level_skills for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists lsk_write on public.level_skills;
create policy lsk_write on public.level_skills for all to authenticated
  using (public.has_org_role(org_id, array['owner','manager']::public.org_role[]))
  with check (public.has_org_role(org_id, array['owner','manager']::public.org_role[]));

-- the swimmer's own family reads their assessments; the staff read the club's
drop policy if exists as_read on public.assessments;
create policy as_read on public.assessments for select to authenticated
  using (public.is_org_staff(org_id)
         or exists (select 1 from public.guardians g
                      join public.org_members m on m.id = g.member_id
                     where g.swimmer_id = assessments.swimmer_id and m.user_id = auth.uid()));

drop policy if exists asc_read on public.assessment_scores;
create policy asc_read on public.assessment_scores for select to authenticated
  using (public.is_org_staff(org_id)
         or exists (select 1 from public.assessments a
                      join public.guardians g on g.swimmer_id = a.swimmer_id
                      join public.org_members m on m.id = g.member_id
                     where a.id = assessment_scores.assessment_id and m.user_id = auth.uid()));

-- the ladder is seeded once per club; an owner can rename it afterwards
create or replace function public.ensure_level_ladder(p_org uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.org_levels where org_id = p_org) then return; end if;
  insert into public.org_levels (org_id, name, sort) values
    (p_org, 'المستوى 1', 1), (p_org, 'المستوى 2', 2), (p_org, 'المستوى 3', 3),
    (p_org, 'المستوى 4', 4), (p_org, 'المستوى 5', 5), (p_org, 'الفريق', 6);
  insert into public.level_skills (org_id, level_id, name, sort)
  select p_org, l.id, s.name, s.sort
    from public.org_levels l
    cross join (values ('التنفس والإيقاع', 1), ('الطفو والاتزان', 2),
                       ('الانزلاق والدفع', 3), ('البدء والدوران', 4)) s(name, sort)
   where l.org_id = p_org;
end $$;

-- an assessment is written once, whole: scores, decision and the level move
create or replace function public.save_assessment(
  p_swimmer uuid, p_scores jsonb, p_decision text, p_note text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_level record;
  v_next record;
  v_target record;
  v_id uuid;
  v_name text;
  v_score jsonb;
  v_cur text;
begin
  select s.org_id, s.level into v_org, v_cur from public.swimmers s where s.id = p_swimmer;
  if v_org is null then raise exception 'swimmer_not_found'; end if;
  if not public.has_org_role(v_org, array['owner','manager']::public.org_role[]) then
    raise exception 'not_allowed_assessment';
  end if;
  if p_decision not in ('stay', 'up', 'down') then raise exception 'decision_invalid'; end if;
  if p_decision = 'down' and length(btrim(coalesce(p_note, ''))) < 5 then
    raise exception 'note_required';
  end if;

  perform public.ensure_level_ladder(v_org);
  select * into v_level from public.org_levels
   where org_id = v_org and (name = v_cur or (v_cur is null and sort = 1))
   order by sort limit 1;
  if v_level.id is null then
    select * into v_level from public.org_levels where org_id = v_org order by sort limit 1;
  end if;

  -- one rung at most, in either direction
  if p_decision = 'up' then
    select * into v_next from public.org_levels
     where org_id = v_org and sort > v_level.sort order by sort limit 1;
  elsif p_decision = 'down' then
    select * into v_next from public.org_levels
     where org_id = v_org and sort < v_level.sort order by sort desc limit 1;
  end if;
  v_target := coalesce(v_next, v_level);

  insert into public.assessments (org_id, swimmer_id, level_id, level_name, decision, note, assessed_by)
  values (v_org, p_swimmer, v_level.id, v_level.name, p_decision,
          nullif(btrim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;

  for v_score in select * from jsonb_array_elements(coalesce(p_scores, '[]'::jsonb)) loop
    v_name := btrim(coalesce(v_score ->> 'skill', ''));
    if v_name = '' then continue; end if;
    if coalesce((v_score ->> 'score')::int, 0) not between 1 and 5 then
      raise exception 'score_out_of_range' using detail = v_name;
    end if;
    insert into public.assessment_scores (org_id, assessment_id, skill_name, score)
    values (v_org, v_id, v_name, (v_score ->> 'score')::int);
  end loop;

  if p_decision <> 'stay' then
    update public.swimmers set level = v_target.name where id = p_swimmer;
  end if;

  insert into public.audit_events (org_id, actor, action, entity, entity_id, detail)
  values (v_org, auth.uid(), 'assessment_saved', 'swimmers', p_swimmer,
          jsonb_build_object('from', v_level.name, 'to', v_target.name, 'decision', p_decision));

  return v_id;
end $$;

revoke all on function public.save_assessment(uuid, jsonb, text, text) from public, anon;
grant execute on function public.save_assessment(uuid, jsonb, text, text) to authenticated;

-- the ladder + what the swimmer scored, for the assessment screen and the family
create or replace function public.assessment_payload(p_swimmer uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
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
end $$;

revoke all on function public.assessment_payload(uuid) from public, anon;
grant execute on function public.assessment_payload(uuid) to authenticated;
