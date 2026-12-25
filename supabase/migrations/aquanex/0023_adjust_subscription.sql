-- 0023 — editing a subscription goes through one function so the counter change carries a reason.
-- The trigger in 0022 records who/when/what; this is where «ليه» comes from.

create or replace function public.adjust_subscription(
  p_id uuid, p_total integer, p_used integer, p_status text, p_ends_on date, p_reason text
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select org_id into v_org from public.subscriptions where id = p_id;
  if v_org is null then raise exception 'subscription_not_found'; end if;
  if not public.has_org_role(v_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  perform set_config('aquanex.adjust_reason', coalesce(nullif(btrim(p_reason), ''), 'تعديل يدوي'), true);
  update public.subscriptions
     set sessions_total = greatest(p_total, 0),
         sessions_used  = least(greatest(p_used, 0), greatest(p_total, 0)),
         status         = p_status::public.subscription_status,
         ends_on        = p_ends_on
   where id = p_id;
end $$;

revoke all on function public.adjust_subscription(uuid, integer, integer, text, date, text) from public, anon;
grant execute on function public.adjust_subscription(uuid, integer, integer, text, date, text) to authenticated;
