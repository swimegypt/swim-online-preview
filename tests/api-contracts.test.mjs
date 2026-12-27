// Phase 2, first slice — one envelope, one idempotency key, one operation.
//
// The acceptance criteria being proven here:
//   * every write has a contract (a named operation with typed inputs and a
//     documented answer)
//   * every write has an idempotency key, and a retry does not write twice
//   * every answer has the same shape, and every error has a code
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-api-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'API Club' });
  await addMember(org, coachId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);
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

const recordPayment = (token, args) =>
  rpc('api_record_payment', { p_org: org, p_amount: 100, p_method: 'cash', p_key: key(), ...args }, token);

test('a write returns the standard envelope', async (t) => {
  if (need(t)) return;
  const res = await recordPayment(ownerToken, { p_amount: 420 });
  assert.equal(res.status, 200, `call failed: ${res.status} ${JSON.stringify(res.data)}`);
  const body = res.data;
  assert.deepEqual(Object.keys(body).sort(), ['data', 'error', 'ok']);
  assert.equal(body.ok, true);
  assert.equal(body.error, null);
  assert.ok(body.data.payment_id, 'the answer should carry the new id');
  assert.equal(body.data.duplicate, false);
});

test('the same idempotency key writes once and answers the same', async (t) => {
  if (need(t)) return;
  const k = key();
  const first = await recordPayment(ownerToken, { p_amount: 500, p_key: k });
  const second = await recordPayment(ownerToken, { p_amount: 500, p_key: k });
  assert.equal(first.data.ok, true);
  assert.equal(second.data.ok, true);
  assert.equal(second.data.data.payment_id, first.data.data.payment_id, 'the retry created a different payment');
  assert.equal(second.data.data.duplicate, true, 'the retry should be marked as a duplicate');

  const rows = await sql(`select count(*)::int as n from public.payments where org_id = '${org}' and amount = 500`);
  assert.equal(rows[0].n, 1, 'the retry wrote a second payment');
});

test('a different key writes a second payment', async (t) => {
  if (need(t)) return;
  const a = await recordPayment(ownerToken, { p_amount: 700 });
  const b = await recordPayment(ownerToken, { p_amount: 700 });
  assert.notEqual(a.data.data.payment_id, b.data.data.payment_id);
  const rows = await sql(`select count(*)::int as n from public.payments where org_id = '${org}' and amount = 700`);
  assert.equal(rows[0].n, 2);
});

test('every refusal is an error with a code, not an exception', async (t) => {
  if (need(t)) return;

  const noRole = await recordPayment(coachToken, { p_amount: 100 });
  assert.equal(noRole.data.ok, false);
  assert.equal(noRole.data.error.code, 'not_allowed');

  const shortKey = await recordPayment(ownerToken, { p_key: 'short' });
  assert.equal(shortKey.data.error.code, 'idempotency_key_required');

  const badAmount = await recordPayment(ownerToken, { p_amount: 0 });
  assert.equal(badAmount.data.error.code, 'invalid_amount');

  const badMethod = await recordPayment(ownerToken, { p_method: 'cheque' });
  assert.equal(badMethod.data.error.code, 'invalid_method');
});

test('a refused call writes nothing', async (t) => {
  if (need(t)) return;
  const before = await sql(`select count(*)::int as n from public.payments where org_id = '${org}'`);
  await recordPayment(coachToken, { p_amount: 999 });
  const after = await sql(`select count(*)::int as n from public.payments where org_id = '${org}'`);
  assert.equal(after[0].n, before[0].n, 'a refused call wrote a payment');
});

test('the operation list is measurable', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  assert.equal(res.status, 200);
  const record = res.data.find((r) => r.operation === 'record_payment');
  assert.ok(record && record.implemented, 'record_payment should be listed as implemented');
});
