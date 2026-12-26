-- AQUANEX — 004: renewing a batch of subscriptions.
--
-- The office renews at the start of a month, twenty families at a time. Doing it
-- one screen at a time is how a subscription gets renewed twice or not at all.
--
-- One call carries the whole batch, and each subscription is its own subtransaction:
-- one bad row (a package deleted, an amount that is not a number) fails alone and
-- says why, and the other nineteen still go through. Every attempt is written to
-- renewal_items, so "what happened to Mona's renewal" has an answer after the fact.
--
-- A renewal is a new period, not a rewrite: the old subscription is kept, and it is
-- closed as expired only when it has nothing left (no sessions and a past end date).
--
-- Idempotent: safe to run twice.

create table if not exists public.renewal_runs (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  started_by uuid,
  started_at timestamptz not null default now(),
  renewed    integer not null default 0,
  failed     integer not null default 0,
  total      numeric(12,2) not null default 0
);
create index if not exists renewal_runs_org_idx on public.renewal_runs (org_id, started_at desc);

create table if not exists public.renewal_items (
  id                  uuid primary key default gen_random_uuid(),
  run_id              uuid not null references public.renewal_runs(id) on delete cascade,
  org_id              uuid not null references public.organizations(id) on delete cascade,
  subscription_id     uuid,
  swimmer_id          uuid,
  package_id          uuid,
  status              text not null check (status in ('renewed', 'failed')),
  reason              text,
  amount              numeric(10,2),
  new_subscription_id uuid,
  payment_id          uuid,
  at                  timestamptz not null default now()
);
create index if not exists renewal_items_run_idx on public.renewal_items (run_id, at);
create index if not exists renewal_items_sub_idx on public.renewal_items (org_id, subscription_id, at desc);

create or replace function public.renew_subscriptions(p_org uuid, p_items jsonb)
returns jsonb
language plpgsql security definer set search_path = public as $function$
declare
  v_run    uuid;
  v_item   jsonb;
  v_sub    public.subscriptions;
  v_pkg    public.packages;
  v_amount numeric(10,2);
  v_starts date;
  v_ends   date;
  v_new    uuid;
  v_pay    uuid;
  v_note   text;
  v_err    text;
  v_ok     integer := 0;
  v_fail   integer := 0;
  v_total  numeric(12,2) := 0;
  v_out    jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    raise exception 'not_allowed';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'renew_nothing_selected';
  end if;
  if jsonb_array_length(p_items) > 300 then
    raise exception 'renew_too_many';
  end if;

  insert into public.renewal_runs (org_id, started_by) values (p_org, auth.uid())
  returning id into v_run;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_new := null; v_pay := null; v_err := null;
    begin
      select * into v_sub from public.subscriptions
       where id = (v_item ->> 'subscription_id')::uuid and org_id = p_org
       for update;
      if not found then raise exception 'renew_subscription_missing'; end if;

      select * into v_pkg from public.packages where id = v_sub.package_id and org_id = p_org;
      if not found then raise exception 'renew_package_missing'; end if;

      -- the amount is the package price unless the office typed another one for this row
      v_amount := coalesce(nullif(btrim(coalesce(v_item ->> 'amount', '')), '')::numeric, v_pkg.price);
      if v_amount is null or v_amount < 0 then raise exception 'renew_bad_amount'; end if;

      v_starts := coalesce(nullif(btrim(coalesce(v_item ->> 'starts_on', '')), '')::date, current_date);
      v_ends := case when v_pkg.validity_days is null then null
                     else v_starts + v_pkg.validity_days end;
      v_note := nullif(btrim(coalesce(v_item ->> 'note', '')), '');

      insert into public.subscriptions
        (org_id, swimmer_id, package_id, sessions_total, sessions_used, starts_on, ends_on, status, created_by)
      values
        (p_org, v_sub.swimmer_id, v_pkg.id, v_pkg.sessions_count, 0, v_starts, v_ends, 'active', auth.uid())
      returning id into v_new;

      if v_amount > 0 then
        insert into public.payments
          (org_id, swimmer_id, subscription_id, amount, method, paid_on, reference, note, recorded_by)
        values
          (p_org, v_sub.swimmer_id, v_new, v_amount,
           coalesce((v_item ->> 'method')::public.payment_method, 'cash'),
           v_starts, 'RENEW', coalesce(v_note, 'تجديد · ' || v_pkg.name), auth.uid())
        returning id into v_pay;
      end if;

      -- the old period keeps its history; it is closed only when it has nothing left
      if v_sub.status = 'active'
         and (v_sub.sessions_used >= v_sub.sessions_total
              or (v_sub.ends_on is not null and v_sub.ends_on < v_starts)) then
        update public.subscriptions set status = 'expired' where id = v_sub.id;
      end if;

      insert into public.renewal_items
        (run_id, org_id, subscription_id, swimmer_id, package_id, status, amount, new_subscription_id, payment_id)
      values
        (v_run, p_org, v_sub.id, v_sub.swimmer_id, v_pkg.id, 'renewed', v_amount, v_new, v_pay);

      v_ok := v_ok + 1;
      v_total := v_total + coalesce(v_amount, 0);
      v_out := v_out || jsonb_build_object('subscription_id', v_sub.id, 'swimmer_id', v_sub.swimmer_id,
                                           'status', 'renewed', 'amount', v_amount,
                                           'new_subscription_id', v_new);
    exception when others then
      v_err := sqlerrm;
      insert into public.renewal_items (run_id, org_id, subscription_id, status, reason)
      values (v_run, p_org, nullif(btrim(coalesce(v_item ->> 'subscription_id', '')), '')::uuid, 'failed', v_err);
      v_fail := v_fail + 1;
      v_out := v_out || jsonb_build_object('subscription_id', v_item ->> 'subscription_id',
                                           'status', 'failed', 'reason', v_err);
    end;
  end loop;

  update public.renewal_runs set renewed = v_ok, failed = v_fail, total = v_total where id = v_run;

  return jsonb_build_object('run_id', v_run, 'renewed', v_ok, 'failed', v_fail,
                            'total', v_total, 'items', v_out);
end $function$;

revoke all on function public.renew_subscriptions(uuid, jsonb) from public, anon;
grant execute on function public.renew_subscriptions(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- who reads the log
alter table public.renewal_runs  enable row level security;
alter table public.renewal_items enable row level security;

drop policy if exists rr_select on public.renewal_runs;
create policy rr_select on public.renewal_runs
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

drop policy if exists ri_select on public.renewal_items;
create policy ri_select on public.renewal_items
  for select to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager']::public.org_role[]));

grant select on public.renewal_runs to authenticated;
grant select on public.renewal_items to authenticated;

drop trigger if exists trg_audit_renewal_runs on public.renewal_runs;
create trigger trg_audit_renewal_runs
  after insert or update or delete on public.renewal_runs
  for each row execute function public.write_audit();
