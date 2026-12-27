-- 0062 — the first slice of the API layer: one envelope, one idempotency key,
-- one operation written the way every operation will be written.
--
-- The plan's phase 2 rule is that no new screen talks to a table directly: it
-- calls an operation with a contract. This migration puts the three pieces in
-- place and proves them on a payment, which is the operation where a retry
-- costs real money.

-- ---------- one envelope for every answer ----------
create or replace function public.api_ok(p_data jsonb)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object('ok', true, 'data', coalesce(p_data, 'null'::jsonb), 'error', null);
$$;

create or replace function public.api_error(p_code text, p_message text default null, p_detail jsonb default null)
returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'ok', false,
    'data', null,
    'error', jsonb_build_object('code', p_code, 'message', coalesce(p_message, p_code), 'detail', p_detail));
$$;

-- ---------- idempotency ----------
create table if not exists public.api_requests (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  operation   text not null,
  key         text not null,
  actor       uuid,
  payload     jsonb,
  response    jsonb,
  created_at  timestamptz not null default now(),
  unique (org_id, operation, key)
);
create index if not exists api_requests_org_idx on public.api_requests (org_id, created_at desc);

alter table public.api_requests enable row level security;
revoke all on public.api_requests from anon, authenticated;  -- server-side only

-- ---------- the first operation ----------
-- api_record_payment: the contract is
--   in : org, amount, method, paid_on, subscription, swimmer, reference, note, idempotency key
--   out: {ok, data: {payment_id, duplicate: bool}, error}
-- A repeated key returns the first answer and does not write a second payment.
create or replace function public.api_record_payment(
  p_org uuid,
  p_amount numeric,
  p_method text,
  p_key text,
  p_paid_on date default null,
  p_subscription uuid default null,
  p_swimmer uuid default null,
  p_reference text default null,
  p_note text default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_existing public.api_requests;
  v_payment public.payments;
  v_method public.payment_method;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;
  if p_amount is null or p_amount <= 0 then return public.api_error('invalid_amount'); end if;

  begin
    v_method := p_method::public.payment_method;
  exception when others then
    return public.api_error('invalid_method', p_method);
  end;

  select * into v_existing from public.api_requests
   where org_id = p_org and operation = 'record_payment' and key = p_key;

  if found then
    return jsonb_set(v_existing.response, '{data,duplicate}', 'true'::jsonb);
  end if;

  insert into public.payments (org_id, amount, method, paid_on, subscription_id, swimmer_id, reference, note, recorded_by)
  values (p_org, p_amount, v_method, coalesce(p_paid_on, current_date), p_subscription, p_swimmer, p_reference, p_note, auth.uid())
  returning * into v_payment;

  declare
    v_response jsonb := public.api_ok(jsonb_build_object(
      'payment_id', v_payment.id, 'amount', v_payment.amount, 'duplicate', false));
  begin
    insert into public.api_requests (org_id, operation, key, actor, payload, response)
    values (p_org, 'record_payment', p_key, auth.uid(),
            jsonb_build_object('amount', p_amount, 'method', p_method), v_response);
    return v_response;
  end;
exception
  when unique_violation then
    -- two callers raced on the same key: the first one wins, this one reports it
    select * into v_existing from public.api_requests
     where org_id = p_org and operation = 'record_payment' and key = p_key;
    return jsonb_set(v_existing.response, '{data,duplicate}', 'true'::jsonb);
end $$;

revoke all on function public.api_record_payment(uuid, numeric, text, text, date, uuid, uuid, text, text) from public, anon;
grant execute on function public.api_record_payment(uuid, numeric, text, text, date, uuid, uuid, text, text) to authenticated;

-- ---------- the contract list, so coverage is measurable ----------
create or replace function public.api_operations()
returns table (operation text, implemented boolean)
language sql stable security definer set search_path = public as $$
  select 'record_payment'::text, exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'api_record_payment');
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
