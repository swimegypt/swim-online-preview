-- 0032 — a capability that is off is off on the server, not just hidden in the screen.
--   * deleting a payment needs 'payments_delete'
--   * changing the team (members and invites) needs 'team'
--   * the reports payload has one door that checks 'reports'
-- A null auth.uid() is the service/maintenance context (migrations, exports): it is not a
-- person using the app, so it is not stopped here.

create or replace function public.guard_capability(p_org uuid, p_cap text, p_code text)
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;          -- service/maintenance context
  if not public.can(p_org, p_cap) then raise exception '%', p_code; end if;
end $$;

-- ---------- payments: delete ----------
create or replace function public.trg_guard_payment_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.guard_capability(old.org_id, 'payments_delete', 'not_allowed_payments_delete');
  return old;
end $$;

drop trigger if exists trg_guard_payment_delete on public.payments;
create trigger trg_guard_payment_delete
  before delete on public.payments
  for each row execute function public.trg_guard_payment_delete();

-- ---------- team: members ----------
create or replace function public.trg_guard_team()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_org uuid := coalesce(new.org_id, old.org_id);
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  -- the person creating an academy becomes its owner: that first membership is not "team management"
  if tg_op = 'INSERT' and new.role = 'owner' and new.user_id = auth.uid()
     and not exists (select 1 from public.org_members m where m.org_id = new.org_id and m.id <> new.id) then
    return new;
  end if;
  perform public.guard_capability(v_org, 'team', 'not_allowed_team');
  return coalesce(new, old);
end $$;

drop trigger if exists trg_guard_team_members on public.org_members;
create trigger trg_guard_team_members
  before insert or update or delete on public.org_members
  for each row execute function public.trg_guard_team();

-- ---------- team: invites ----------
create or replace function public.trg_guard_team_invites()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.guard_capability(coalesce(new.org_id, old.org_id), 'team', 'not_allowed_team');
  return coalesce(new, old);
end $$;

drop trigger if exists trg_guard_team_invites on public.member_invites;
create trigger trg_guard_team_invites
  before insert or update or delete on public.member_invites
  for each row execute function public.trg_guard_team_invites();

-- ---------- reports: one door that checks the capability ----------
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
    'from', p_from, 'to', p_to,
    'attendance', coalesce((select jsonb_agg(jsonb_build_object(
        'status', a.status, 'session_date', a.session_date, 'group_id', a.group_id)) from public.attendance a
       where a.org_id = v_org and a.session_date between p_from and p_to), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'amount', p.amount, 'method', p.method, 'paid_on', p.paid_on)) from public.payments p
       where p.org_id = v_org and p.paid_on between p_from and p_to), '[]'::jsonb),
    'balance', coalesce((select jsonb_agg(to_jsonb(b)) from public.subscription_balance_report() b), '[]'::jsonb)
  );
end $$;

revoke all on function public.report_payload(date, date) from public, anon;
grant execute on function public.report_payload(date, date) to authenticated;
