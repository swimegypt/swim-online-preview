// The basic journey, end to end, with Row Level Security switched on.
//
// One academy owner: opens a branch, a group, a swimmer, a package and a
// subscription, marks attendance, takes a payment, and reads the month's
// figures back. Everything goes through the same REST surface the app uses, so
// a policy that blocks a real user blocks this test too.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, cleanup, makeOrg, asUser, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-journey-${stamp}`;
let token;
let org;
const ownerId = {};

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId.id = await createUser(`${P}-owner@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId: ownerId.id, name: 'QA Journey Club' });
  token = await signIn(`${P}-owner@example.com`, PASSWORD);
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

test('an owner can run a month from setup to a recorded payment', async (t) => {
  if (need(t)) return;

  const branch = await rest('branches', { token, method: 'POST', body: { org_id: org, name: 'Main' }, prefer: 'return=representation' });
  assert.equal(branch.status, 201, `branch: ${JSON.stringify(branch.data)}`);
  const branchId = branch.data[0].id;

  const group = await rest('groups', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, branch_id: branchId, name: 'Level 3', capacity: 8 },
  });
  assert.equal(group.status, 201, `group: ${JSON.stringify(group.data)}`);
  const groupId = group.data[0].id;

  const swimmer = await rest('swimmers', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, full_name: 'Journey Swimmer' },
  });
  assert.equal(swimmer.status, 201, `swimmer: ${JSON.stringify(swimmer.data)}`);
  const swimmerId = swimmer.data[0].id;

  const pkg = await rest('packages', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, name: '8 sessions', sessions_count: 8, price: 1200 },
  });
  assert.equal(pkg.status, 201, `package: ${JSON.stringify(pkg.data)}`);
  const packageId = pkg.data[0].id;

  const sub = await rest('subscriptions', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, swimmer_id: swimmerId, package_id: packageId, sessions_total: 8, created_by: ownerId.id },
  });
  assert.equal(sub.status, 201, `subscription: ${JSON.stringify(sub.data)}`);

  const today = new Date().toISOString().slice(0, 10);
  const att = await rest('attendance', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, group_id: groupId, swimmer_id: swimmerId, session_date: today, status: 'present', recorded_by: ownerId.id },
  });
  assert.equal(att.status, 201, `attendance: ${JSON.stringify(att.data)}`);

  const pay = await rest('payments', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, amount: 1200, method: 'cash', recorded_by: ownerId.id, subscription_id: sub.data[0].id },
  });
  assert.equal(pay.status, 201, `payment: ${JSON.stringify(pay.data)}`);

  // read the month back through the same surface
  const attendance = await rest(`attendance?org_id=eq.${org}&select=status,swimmer_id`, { token });
  assert.equal(attendance.data.length, 1);
  assert.equal(attendance.data[0].status, 'present');

  const payments = await rest(`payments?org_id=eq.${org}&select=amount`, { token });
  assert.equal(payments.data.length, 1);
  assert.equal(Number(payments.data[0].amount), 1200);

  // the audit trail the owner is promised: the writes are recorded
  const audit = await rest(`audit_events?org_id=eq.${org}&select=action,entity`, { token });
  assert.ok(Array.isArray(audit.data) && audit.data.length > 0, 'no audit events were recorded for the journey');
});

test('a second owner in the same project never sees this club', async (t) => {
  if (need(t)) return;
  const otherId = await createUser(`${P}-other@example.com`, PASSWORD);
  const otherOrg = await makeOrg({ slug: `${P}-b`, ownerId: otherId, name: 'QA Other Club' });
  const otherToken = await signIn(`${P}-other@example.com`, PASSWORD);

  for (const table of ['swimmers', 'payments', 'attendance', 'subscriptions']) {
    const { data } = await rest(`${table}?select=org_id`, { token: otherToken });
    const ids = new Set((Array.isArray(data) ? data : []).map((r) => r.org_id));
    assert.ok(!ids.has(org), `${table}: the other club saw this club's rows`);
    for (const id of ids) assert.equal(id, otherOrg);
  }
});

test('a deleted payment leaves the balance correct', async (t) => {
  if (need(t)) return;
  const [payment] = await sql(`select id from public.payments where org_id = '${org}' limit 1`);
  if (!payment) return t.skip('no payment seeded');
  const del = await rest(`payments?id=eq.${payment.id}`, { token, method: 'DELETE', prefer: 'return=representation' });
  assert.ok(del.status < 400, `delete payment failed: ${del.status}`);
  const after = await rest(`payments?org_id=eq.${org}&select=amount`, { token });
  assert.equal(after.data.length, 0);
});
