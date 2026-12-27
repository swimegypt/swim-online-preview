-- 0060a — the three missing club roles.
--
-- Postgres will not let a new enum value be used in the same transaction that
-- creates it, so the values land here and everything that uses them lands in
-- 0060b.
--
-- The plan counts nine users: platform admin, academy owner, academy manager,
-- coach, swimmer, parent, independent coach, facility manager, competition
-- organiser. Five existed. This adds the three missing club roles and puts the
-- platform admin in its own table, because a platform admin is not a member of
-- any club and must never be granted one by accident.

-- ---------- the three missing club roles ----------
alter type public.org_role add value if not exists 'independent_coach';
alter type public.org_role add value if not exists 'facility_manager';
alter type public.org_role add value if not exists 'competition_organizer';
