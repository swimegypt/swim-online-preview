-- 0064 — parent records: the message a parent sends, the reply the club writes,
-- and the invoice number on a payment. Same contract as the money layer:
-- one envelope, one idempotency key, capability checked on the server, refusals
-- that are coded errors.
--
-- These sit beside the current parent-portal screens. The screens keep their
-- table paths until their own move is done; nothing here changes them.

-- ---------- a parent sends a message ----------
create or replace function public.api_send_message(
  p_org uuid, p_subject text, p_body text, p_kind text, p_swimmer uuid, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_member public.org_members;
  v_message public.parent_messages;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;

  v_cached := public.api_lookup(p_org, 'send_message', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  -- the sender is the caller's own membership in this club, never one passed in
  select * into v_member from public.org_members
   where org_id = p_org and user_id = auth.uid() and is_active;
  if not found then return public.api_error('not_allowed'); end if;

  if btrim(coalesce(p_subject, '')) = '' then return public.api_error('subject_required'); end if;
  if length(btrim(p_subject)) > 160 then return public.api_error('subject_too_long'); end if;
  if btrim(coalesce(p_body, '')) = '' then return public.api_error('body_required'); end if;
  if length(btrim(p_body)) > 4000 then return public.api_error('body_too_long'); end if;
  if coalesce(p_kind, 'question') not in ('question', 'complaint', 'suggestion') then
    return public.api_error('invalid_kind');
  end if;
  if p_swimmer is not null and not exists (
    select 1 from public.swimmers s where s.id = p_swimmer and s.org_id = p_org
  ) then
    return public.api_error('swimmer_not_found');
  end if;

  insert into public.parent_messages (org_id, member_id, swimmer_id, subject, body, kind)
  values (p_org, v_member.id, p_swimmer, btrim(p_subject), btrim(p_body), coalesce(p_kind, 'question'))
  returning * into v_message;

  v_response := public.api_ok(jsonb_build_object(
    'message_id', v_message.id, 'status', v_message.status, 'duplicate', false));
  perform public.api_store(p_org, 'send_message', p_key,
    jsonb_build_object('subject', v_message.subject, 'kind', v_message.kind), v_response);
  return v_response;
end $$;
revoke all on function public.api_send_message(uuid, text, text, text, uuid, text) from public, anon;
grant execute on function public.api_send_message(uuid, text, text, text, uuid, text) to authenticated;

-- ---------- the club replies ----------
create or replace function public.api_reply_message(
  p_org uuid, p_message uuid, p_reply text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_message public.parent_messages;
  v_response jsonb;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.is_org_staff(p_org) then return public.api_error('not_allowed'); end if;

  v_cached := public.api_lookup(p_org, 'reply_message', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_message from public.parent_messages
   where id = p_message and org_id = p_org for update;
  if not found then return public.api_error('message_not_found'); end if;
  if v_message.status = 'replied' then return public.api_error('already_replied'); end if;
  if btrim(coalesce(p_reply, '')) = '' then return public.api_error('reply_required'); end if;
  if length(btrim(p_reply)) > 4000 then return public.api_error('reply_too_long'); end if;

  update public.parent_messages
     set reply_body = btrim(p_reply), status = 'replied',
         replied_by = auth.uid(), replied_at = now()
   where id = v_message.id;

  v_response := public.api_ok(jsonb_build_object(
    'message_id', v_message.id, 'status', 'replied', 'duplicate', false));
  perform public.api_store(p_org, 'reply_message', p_key,
    jsonb_build_object('reply_length', length(btrim(p_reply))), v_response);
  return v_response;
end $$;
revoke all on function public.api_reply_message(uuid, uuid, text, text) from public, anon;
grant execute on function public.api_reply_message(uuid, uuid, text, text) to authenticated;

-- ---------- an invoice number on a payment ----------
create or replace function public.api_invoice(
  p_org uuid, p_payment uuid, p_invoice_no text, p_key text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_cached jsonb;
  v_payment public.payments;
  v_response jsonb;
  v_no text;
begin
  if auth.uid() is null then return public.api_error('unauthenticated'); end if;
  if p_key is null or length(btrim(p_key)) < 8 then return public.api_error('idempotency_key_required'); end if;
  if not public.has_org_role(p_org, array['owner', 'manager']::public.org_role[]) then
    return public.api_error('not_allowed');
  end if;

  v_cached := public.api_lookup(p_org, 'issue_invoice', p_key);
  if v_cached is not null then
    return jsonb_set(v_cached, '{data,duplicate}', 'true'::jsonb);
  end if;

  select * into v_payment from public.payments where id = p_payment and org_id = p_org for update;
  if not found then return public.api_error('payment_not_found'); end if;
  -- the payment layer already numbers a payment when it is recorded, so a
  -- payment that has a number answers with that number instead of a second one
  if v_payment.invoice_no is not null then
    v_response := public.api_ok(jsonb_build_object(
      'payment_id', v_payment.id, 'invoice_no', v_payment.invoice_no,
      'existing', true, 'duplicate', false));
    perform public.api_store(p_org, 'issue_invoice', p_key,
      jsonb_build_object('payment_id', p_payment), v_response);
    return v_response;
  end if;

  v_no := btrim(coalesce(p_invoice_no, ''));
  if v_no = '' then
    -- no number given: continue the club's own series for the payment's year
    select coalesce(max(nullif(regexp_replace(invoice_no, '\D', '', 'g'), '')::bigint), 0) + 1
      into v_no
      from public.payments
     where org_id = p_org and invoice_no ~ '^INV-[0-9]{4}-[0-9]+$'
       and invoice_no like 'INV-' || to_char(v_payment.paid_on, 'YYYY') || '-%';
    v_no := 'INV-' || to_char(v_payment.paid_on, 'YYYY') || '-' || lpad(v_no::text, 4, '0');
  elsif length(v_no) > 40 then
    return public.api_error('invalid_invoice_no');
  end if;

  if exists (select 1 from public.payments where org_id = p_org and invoice_no = v_no and id <> p_payment) then
    return public.api_error('invoice_no_taken', null, jsonb_build_object('invoice_no', v_no));
  end if;

  update public.payments set invoice_no = v_no where id = p_payment;

  v_response := public.api_ok(jsonb_build_object(
    'payment_id', v_payment.id, 'invoice_no', v_no, 'existing', false, 'duplicate', false));
  perform public.api_store(p_org, 'issue_invoice', p_key,
    jsonb_build_object('payment_id', p_payment), v_response);
  return v_response;
end $$;
revoke all on function public.api_invoice(uuid, uuid, text, text) from public, anon;
grant execute on function public.api_invoice(uuid, uuid, text, text) to authenticated;

-- ---------- the operation list grows ----------
create or replace function public.api_operations()
returns table (operation text, implemented boolean)
language sql stable security definer set search_path = public as $$
  select op.name,
         exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = op.fn)
  from (values
    ('record_payment', 'api_record_payment'),
    ('refund_payment', 'api_refund_payment'),
    ('record_expense', 'api_record_expense'),
    ('apply_discount', 'api_apply_discount'),
    ('renew_subscription', 'api_renew_subscription'),
    ('send_message', 'api_send_message'),
    ('reply_message', 'api_reply_message'),
    ('issue_invoice', 'api_invoice')
  ) as op(name, fn);
$$;
revoke all on function public.api_operations() from public, anon;
grant execute on function public.api_operations() to authenticated;
