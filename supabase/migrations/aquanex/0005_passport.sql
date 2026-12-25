-- 0005 — swimmer passport: real marks and real skill ratings.
-- Everything the passport shows is read from these two tables. Nothing is invented:
-- a swimmer with no rows sees an empty state, not a placeholder number.

create table if not exists public.swim_marks (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  swimmer_id   uuid not null references public.swimmers(id) on delete cascade,
  stroke       text not null check (stroke in ('free', 'back', 'breast', 'fly')),
  distance_m   integer not null check (distance_m in (25, 50, 100, 200, 400, 800, 1500)),
  seconds      numeric(7, 2) not null check (seconds > 0),
  recorded_on  date not null,
  kind         text not null default 'trial' check (kind in ('trial', 'competition')),
  meet_name    text,
  note         text,
  recorded_by  uuid references auth.users(id),
  created_at   timestamptz not null default now()
);

create index if not exists swim_marks_swimmer_idx on public.swim_marks (swimmer_id, recorded_on desc);
create index if not exists swim_marks_org_idx on public.swim_marks (org_id, recorded_on desc);

create table if not exists public.skill_ratings (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  swimmer_id   uuid not null references public.swimmers(id) on delete cascade,
  skill        text not null check (skill in ('free', 'back', 'breast', 'fly')),
  stars        smallint not null check (stars between 1 and 5),
  assessed_on  date not null,
  note         text,
  assessed_by  uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  unique (swimmer_id, skill, assessed_on)
);

create index if not exists skill_ratings_swimmer_idx on public.skill_ratings (swimmer_id, assessed_on desc);

alter table public.swim_marks    enable row level security;
alter table public.skill_ratings enable row level security;

-- read: staff of the org, the swimmer's own login, their guardians
drop policy if exists sm_select on public.swim_marks;
create policy sm_select on public.swim_marks
  for select to authenticated
  using (public.is_org_staff(org_id)
         or exists (select 1 from public.swimmers s where s.id = swimmer_id and s.user_id = auth.uid())
         or public.is_guardian_of(swimmer_id));

drop policy if exists sr_select on public.skill_ratings;
create policy sr_select on public.skill_ratings
  for select to authenticated
  using (public.is_org_staff(org_id)
         or exists (select 1 from public.swimmers s where s.id = swimmer_id and s.user_id = auth.uid())
         or public.is_guardian_of(swimmer_id));

-- write: staff only (owner, manager, coach) — a parent or swimmer never records a mark
drop policy if exists sm_write on public.swim_marks;
create policy sm_write on public.swim_marks
  for all to authenticated
  using (public.is_org_staff(org_id))
  with check (public.is_org_staff(org_id));

drop policy if exists sr_write on public.skill_ratings;
create policy sr_write on public.skill_ratings
  for all to authenticated
  using (public.is_org_staff(org_id))
  with check (public.is_org_staff(org_id));

-- server-side stamps: never trust a client-supplied recorder
create or replace function public.stamp_passport() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'swim_marks' then
    new.recorded_by := auth.uid();
  else
    new.assessed_by := auth.uid();
  end if;
  return new;
end $$;

drop trigger if exists trg_swim_marks_stamp on public.swim_marks;
create trigger trg_swim_marks_stamp before insert or update on public.swim_marks
  for each row execute function public.stamp_passport();

drop trigger if exists trg_skill_ratings_stamp on public.skill_ratings;
create trigger trg_skill_ratings_stamp before insert or update on public.skill_ratings
  for each row execute function public.stamp_passport();

-- the passport payload for one swimmer, readable by that swimmer's own login
create or replace function public.my_passport()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  sw public.swimmers;
begin
  select * into sw from public.swimmers where user_id = auth.uid() limit 1;
  if sw.id is null then return null; end if;
  return jsonb_build_object(
    'swimmer', jsonb_build_object(
      'id', sw.id, 'full_name', sw.full_name, 'birth_date', sw.birth_date,
      'level', sw.level, 'joined_on', sw.created_at),
    'marks', coalesce((select jsonb_agg(jsonb_build_object(
        'stroke', m.stroke, 'distance_m', m.distance_m, 'seconds', m.seconds,
        'recorded_on', m.recorded_on, 'kind', m.kind, 'meet_name', m.meet_name)
        order by m.recorded_on desc) from public.swim_marks m where m.swimmer_id = sw.id), '[]'::jsonb),
    'skills', coalesce((select jsonb_agg(jsonb_build_object(
        'skill', r.skill, 'stars', r.stars, 'assessed_on', r.assessed_on)
        order by r.assessed_on desc) from public.skill_ratings r where r.swimmer_id = sw.id), '[]'::jsonb)
  );
end $$;

revoke all on function public.my_passport() from public, anon;
grant execute on function public.my_passport() to authenticated;

-- table privileges (RLS above still decides which rows)
grant select, insert, update, delete on public.swim_marks    to authenticated;
grant select, insert, update, delete on public.skill_ratings to authenticated;
