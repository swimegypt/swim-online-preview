// Phase 2 — parent records on the shared contract.
//
// A message a parent sends, the reply the club writes, and the invoice number on
// a payment. Same rules as the money layer: one envelope, one idempotency key,
// a refusal that is a coded error and writes nothing.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-rec-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;
let parentToken;
let parentEmail;
let outsiderToken;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  parentEmail = `${P}-parent@example.com`;
  const parentId = await createUser(parentEmail, PASSWORD);
  await createUser(`${P}-outsider@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Records Club' });
  await addMember(org, coachId, 'coach');
  await addMember(org, parentId, 'parent');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);
  parentToken = await signIn(parentEmail, PASSWORD);
  outsiderToken = await signIn(`${P}-outsider@example.com`, PASSWORD);
});

after(async () => {
  if (!configured) return;
  await cleanup(P);
});

const need = (t) => {
  if (!configured) {
    t.skip('SUPABASE_TEST_PROJECT_REF / keys not set');
    return true;
  }
  return false;
};

const send = (subject, body, extra = {}) => rpc('api_send_message',
  { p_org: org, p_subject: subject, p_body: body, p_kind: 'question', p_swimmer: null, p_key: key(), ...extra },
  parentToken);

test('a parent sends a message, and an empty one is refused without writing', async (t) => {
  if (need(t)) return;
  const ok = await send('Friday session', 'Is the pool open on Friday?');
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));
  assert.ok(ok.data.data.message_id);

  const emptySubject = await send('   ', 'text');
  assert.equal(emptySubject.data.error.code, 'subject_required');
  const emptyBody = await send('subject', '  ');
  assert.equal(emptyBody.data.error.code, 'body_required');

  const rows = await sql(`select count(*)::int as n from public.parent_messages where org_id = '${org}'`);
  assert.equal(rows[0].n, 1, 'the refused messages should not have been written');
});

test('the same key does not send the message twice', async (t) => {
  if (need(t)) return;
  const k = key();
  const first = await send('Invoice question', 'When is the invoice due?', { p_key: k });
  const second = await send('Invoice question', 'When is the invoice due?', { p_key: k });
  assert.equal(second.data.data.message_id, first.data.data.message_id);
  assert.equal(second.data.data.duplicate, true);
  const rows = await sql(`select count(*)::int as n from public.parent_messages
    where org_id = '${org}' and subject = 'Invoice question'`);
  assert.equal(rows[0].n, 1);
});

test('someone outside the club cannot send as a member', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_send_message',
    { p_org: org, p_subject: 'hello', p_body: 'hello', p_kind: 'question', p_swimmer: null, p_key: key() },
    outsiderToken);
  assert.equal(res.data.ok, false);
  assert.equal(res.data.error.code, 'not_allowed');
});

test('the club replies once, and a second reply is refused', async (t) => {
  if (need(t)) return;
  const sent = await send('Absence', 'She will miss Tuesday.');
  const id = sent.data.data.message_id;

  const replied = await rpc('api_reply_message',
    { p_org: org, p_message: id, p_reply: 'Noted, thank you.', p_key: key() }, coachToken);
  assert.equal(replied.data.ok, true, JSON.stringify(replied.data));

  const again = await rpc('api_reply_message',
    { p_org: org, p_message: id, p_reply: 'Second answer', p_key: key() }, coachToken);
  assert.equal(again.data.error.code, 'already_replied');

  const row = await sql(`select status, reply_body from public.parent_messages where id = '${id}'`);
  assert.equal(row[0].status, 'replied');
  assert.equal(row[0].reply_body, 'Noted, thank you.');

  const parentTries = await rpc('api_reply_message',
    { p_org: org, p_message: id, p_reply: 'me too', p_key: key() }, parentToken);
  assert.equal(parentTries.data.error.code, 'not_allowed');
});

test('an invoice number is issued once per payment, and a coach cannot issue it', async (t) => {
  if (need(t)) return;
  const paid = await rpc('api_record_payment',
    { p_org: org, p_amount: 400, p_method: 'cash', p_key: key() }, ownerToken);
  assert.equal(paid.data.ok, true, JSON.stringify(paid.data));
  const paymentId = paid.data.data.payment_id;

  const coachTries = await rpc('api_invoice',
    { p_org: org, p_payment: paymentId, p_invoice_no: null, p_key: key() }, coachToken);
  assert.equal(coachTries.data.error.code, 'not_allowed');

  const issued = await rpc('api_invoice',
    { p_org: org, p_payment: paymentId, p_invoice_no: null, p_key: key() }, ownerToken);
  assert.equal(issued.data.ok, true, JSON.stringify(issued.data));
  assert.match(issued.data.data.invoice_no, /^INV-\d{4}-\d{4}$/);

  // a payment already numbered answers with its own number, never a second one
  const twice = await rpc('api_invoice',
    { p_org: org, p_payment: paymentId, p_invoice_no: 'INV-1999-9999', p_key: key() }, ownerToken);
  assert.equal(twice.data.ok, true, JSON.stringify(twice.data));
  assert.equal(twice.data.data.invoice_no, issued.data.data.invoice_no);

  // and no two payments in the club share a number
  const dupes = await sql(`select count(*)::int as n from (
    select invoice_no from public.payments
     where org_id = '${org}' and invoice_no is not null
     group by invoice_no having count(*) > 1) d`);
  assert.equal(dupes[0].n, 0);

  const stored = await sql(`select invoice_no from public.payments where id = '${paymentId}'`);
  assert.equal(stored[0].invoice_no, issued.data.data.invoice_no);
});

test('the operation list shows the parent records too', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const rows = Array.isArray(res.data) ? res.data : (res.data.data?.operations || res.data.data || []);
  assert.ok(rows.length >= 8, `expected the whole list, got ${JSON.stringify(res.data).slice(0, 200)}`);
  const byName = Object.fromEntries(rows.map((o) => [o.operation, o.implemented]));
  for (const name of ['send_message', 'reply_message', 'issue_invoice']) {
    assert.equal(byName[name], true, `${name} missing from api_operations`);
  }
});
