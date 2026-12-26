-- 0044 - a full group is full on the server, not only in the screen.
--   * joining a group past its capacity is refused with 'group_full'
--   * lowering a group's capacity under the number already in it is refused
--   * moving a group to another branch is an ordinary update (the column is writable)
create or replace function public.trg_guard_group_capacity()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cap int; v_name text; v_enrolled int;
begin
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' and old.group_id = new.group_id and old.left_on is not distinct from new.left_on then
    return new;
  end if;
  -- only a member who is actually in the water counts against the seats
  if new.left_on is not null then return new; end if;
  select g.capacity, g.name into v_cap, v_name from public.groups g where g.id = new.group_id;
  if v_cap is null then return new; end if;
  select count(*) into v_enrolled from public.group_members m
   where m.group_id = new.group_id and m.left_on is null
     and (tg_op = 'INSERT' or m.id <> new.id);
  if v_enrolled >= v_cap then
    raise exception 'group_full' using detail = v_name;
  end if;
  return new;
end $$;

-- the insert path is already covered by trg_group_capacity/enforce_group_capacity; this one
-- adds the moves an insert trigger never sees: an update that puts a member into a full group
drop trigger if exists trg_guard_group_capacity on public.group_members;
create trigger trg_guard_group_capacity
  before update on public.group_members
  for each row execute function public.trg_guard_group_capacity();

create or replace function public.trg_guard_group_capacity_down()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_enrolled int;
begin
  if new.capacity is null or new.capacity >= coalesce(old.capacity, 0) then return new; end if;
  select count(*) into v_enrolled from public.group_members m
   where m.group_id = new.id and m.left_on is null;
  if new.capacity < v_enrolled then
    raise exception 'capacity_below_enrolled' using detail = v_enrolled::text;
  end if;
  return new;
end $$;

drop trigger if exists trg_guard_group_capacity_down on public.groups;
create trigger trg_guard_group_capacity_down
  before update of capacity on public.groups
  for each row execute function public.trg_guard_group_capacity_down();
