// Phase 2 — the money operations on the shared contract.
//
// Refund, expense, discount and renewal each get the same treatment as the
// first payment operation: one envelope, one idempotency key, refusals as
// coded errors, and nothing written when the call is refused.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-money-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;
let packageId;
let swimmerId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Money Club' });
  await addMember(org, coachId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);

  const pkg = await rest('packages', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, name: '8 sessions', sessions_count: 8, price: 1200 },
  });
  packageId = pkg.data[0].id;
  const swimmer = await rest('swimmers', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, full_name: 'Money Swimmer' },
  });
  swimmerId = swimmer.data[0].id;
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

const pay = async (amount) => {
  const res = await rpc('api_record_payment', { p_org: org, p_amount: amount, p_method: 'cash', p_key: key() }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  return res.data.data.payment_id;
};

test('a refund is recorded and cannot exceed what was paid', async (t) => {
  if (need(t)) return;
  const paymentId = await pay(500);

  const partial = await rpc('api_refund_payment',
    { p_org: org, p_payment: paymentId, p_amount: 200, p_reason: 'overpaid', p_key: key() }, ownerToken);
  assert.equal(partial.data.ok, true, JSON.stringify(partial.data));
  assert.ok(partial.data.data.refund_id);

  const tooMuch = await rpc('api_refund_payment',
    { p_org: org, p_payment: paymentId, p_amount: 400, p_reason: 'again', p_key: key() }, ownerToken);
  assert.equal(tooMuch.data.ok, false);
  assert.equal(tooMuch.data.error.code, 'refund_exceeds_payment');

  const rows = await sql(`select coalesce(sum(amount),0)::int as s from public.payment_refunds
    where org_id = '${org}' and payment_id = '${paymentId}'`);
  assert.equal(rows[0].s, 200, 'the refused refund should not have been written');
});

test('a refund with the same key is not applied twice', async (t) => {
  if (need(t)) return;
  const paymentId = await pay(300);
  const k = key();
  const first = await rpc('api_refund_payment', { p_org: org, p_payment: paymentId, p_amount: 100, p_reason: 'customer request', p_key: k }, ownerToken);
  const second = await rpc('api_refund_payment', { p_org: org, p_payment: paymentId, p_amount: 100, p_reason: 'customer request', p_key: k }, ownerToken);
  assert.equal(second.data.data.refund_id, first.data.data.refund_id);
  assert.equal(second.data.data.duplicate, true);
  const rows = await sql(`select count(*)::int as n from public.payment_refunds where payment_id = '${paymentId}'`);
  assert.equal(rows[0].n, 1);
});

test('an expense is recorded, and a refused one writes nothing', async (t) => {
  if (need(t)) return;
  const ok = await rpc('api_record_expense',
    { p_org: org, p_amount: 90, p_category: 'pool rent', p_key: key() }, ownerToken);
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));

  const noCategory = await rpc('api_record_expense',
    { p_org: org, p_amount: 90, p_category: '  ', p_key: key() }, ownerToken);
  assert.equal(noCategory.data.error.code, 'category_required');

  const badAmount = await rpc('api_record_expense',
    { p_org: org, p_amount: -5, p_category: 'x', p_key: key() }, ownerToken);
  assert.equal(badAmount.data.error.code, 'invalid_amount');

  const rows = await sql(`select count(*)::int as n from public.expenses where org_id = '${org}'`);
  assert.equal(rows[0].n, 1);
});

test('a discount lands on the subscription, and a coach cannot set one', async (t) => {
  if (need(t)) return;
  const sub = await rest('subscriptions', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, swimmer_id: swimmerId, package_id: packageId, sessions_total: 8, created_by: ownerId },
  });
  const subId = sub.data[0].id;

  const applied = await rpc('api_apply_discount',
    { p_org: org, p_subscription: subId, p_amount: 150, p_reason: 'sibling', p_key: key() }, ownerToken);
  assert.equal(applied.data.ok, true, JSON.stringify(applied.data));

  const row = await sql(`select discount_amount, discount_reason from public.subscriptions where id = '${subId}'`);
  assert.equal(Number(row[0].discount_amount), 150);
  assert.equal(row[0].discount_reason, 'sibling');

  const coach = await rpc('api_apply_discount',
    { p_org: org, p_subscription: subId, p_amount: 300, p_reason: 'nope', p_key: key() }, coachToken);
  assert.equal(coach.data.ok, false);
  assert.equal(coach.data.error.code, 'not_allowed');
});

test('a renewal creates one new subscription, once', async (t) => {
  if (need(t)) return;
  const sub = await rest('subscriptions', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, swimmer_id: swimmerId, package_id: packageId, sessions_total: 8, created_by: ownerId },
  });
  const oldId = sub.data[0].id;
  const k = key();

  const first = await rpc('api_renew_subscription',
    { p_org: org, p_subscription: oldId, p_package: packageId, p_key: k }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));

  const second = await rpc('api_renew_subscription',
    { p_org: org, p_subscription: oldId, p_package: packageId, p_key: k }, ownerToken);
  assert.equal(second.data.data.subscription_id, first.data.data.subscription_id);
  assert.equal(second.data.data.duplicate, true);

  const rows = await sql(`select count(*)::int as n from public.subscriptions
    where org_id = '${org}' and swimmer_id = '${swimmerId}'`);
  assert.equal(rows[0].n, 3, 'two originals plus exactly one renewal');

  const missing = await rpc('api_renew_subscription',
    { p_org: org, p_subscription: oldId, p_package: '00000000-0000-0000-0000-000000000000', p_key: key() }, ownerToken);
  assert.equal(missing.data.error.code, 'package_not_found');
});

test('deleting a payment and a refund goes through the layer and leaves an audit row', async (t) => {
  if (need(t)) return;
  const paymentId = await pay(750);

  const k = key();
  const removed = await rpc('api_delete_payment', { p_org: org, p_payment: paymentId, p_key: k }, ownerToken);
  assert.equal(removed.data.ok, true, JSON.stringify(removed.data));
  assert.equal(removed.data.data.amount, 750);

  const left = await sql(`select count(*)::int n from public.payments where id = '${paymentId}'`);
  assert.equal(left[0].n, 0);

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'payment_deleted' and entity_id = '${paymentId}'`);
  assert.equal(audit[0].n, 1, 'a deleted payment must leave a record');

  const again = await rpc('api_delete_payment', { p_org: org, p_payment: paymentId, p_key: k }, ownerToken);
  assert.equal(again.data.data.duplicate, true);

  const gone = await rpc('api_delete_payment', { p_org: org, p_payment: paymentId, p_key: key() }, ownerToken);
  assert.equal(gone.data.error.code, 'payment_not_found');

  // a refund, then its deletion
  const pay2 = await pay(400);
  const refund = await rpc('api_refund_payment',
    { p_org: org, p_payment: pay2, p_amount: 100, p_reason: 'partial', p_key: key() }, ownerToken);
  const refundId = refund.data.data.refund_id;
  const refundGone = await rpc('api_delete_refund', { p_org: org, p_refund: refundId, p_key: key() }, ownerToken);
  assert.equal(refundGone.data.ok, true, JSON.stringify(refundGone.data));
  const refundLeft = await sql(`select count(*)::int n from public.payment_refunds where id = '${refundId}'`);
  assert.equal(refundLeft[0].n, 0);
  const refundAudit = await sql(`select count(*)::int n from public.audit_events
                                  where org_id = '${org}' and action = 'refund_deleted' and entity_id = '${refundId}'`);
  assert.equal(refundAudit[0].n, 1);

  const coach = await rpc('api_delete_payment',
    { p_org: org, p_payment: pay2, p_key: key() }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not delete money');
});

test('an expense is deleted through the layer and leaves an audit row', async (t) => {
  if (need(t)) return;
  const created = await rpc('api_record_expense',
    { p_org: org, p_amount: 140, p_category: 'equipment', p_key: key() }, ownerToken);
  assert.equal(created.data.ok, true, JSON.stringify(created.data));
  const expenseId = created.data.data.expense_id;

  const k = key();
  const removed = await rpc('api_delete_expense', { p_org: org, p_expense: expenseId, p_key: k }, ownerToken);
  assert.equal(removed.data.ok, true, JSON.stringify(removed.data));
  assert.equal(removed.data.data.amount, 140);

  const left = await sql(`select count(*)::int n from public.expenses where id = '${expenseId}'`);
  assert.equal(left[0].n, 0);
  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'expense_deleted' and entity_id = '${expenseId}'`);
  assert.equal(audit[0].n, 1);

  const again = await rpc('api_delete_expense', { p_org: org, p_expense: expenseId, p_key: k }, ownerToken);
  assert.equal(again.data.data.duplicate, true);
  const gone = await rpc('api_delete_expense', { p_org: org, p_expense: expenseId, p_key: key() }, ownerToken);
  assert.equal(gone.data.error.code, 'expense_not_found');

  const coach = await rpc('api_delete_expense', { p_org: org, p_expense: expenseId, p_key: key() }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true);
});

test('the operation list shows the whole money layer', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const names = res.data.map((r) => r.operation);
  for (const op of ['record_payment', 'refund_payment', 'record_expense', 'apply_discount', 'renew_subscription', 'delete_payment', 'delete_refund', 'delete_expense']) {
    assert.ok(names.includes(op), `missing operation ${op}`);
    assert.ok(res.data.find((r) => r.operation === op).implemented, `${op} is not implemented`);
  }
});
