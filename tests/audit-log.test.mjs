// Phase 1 — one audit log, and it actually records.
//
// The criterion is that every sensitive operation is written to the audit log.
// Two things are checked: coverage (which org-scoped tables carry an audit
// trigger) and the writes themselves, performed as a real signed-in user so the
// trigger runs in the same conditions a club would hit.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-audit-${stamp}`;
let ownerId;
let org;
let token;

// The tables the plan means by "sensitive": money in and out, payroll, month
// close, messages to parents, subscription pauses, coach rates and hours, and
// assessments. Everything else is a join table or a list.
const SENSITIVE = [
  'payments', 'payment_refunds', 'expenses', 'subscriptions', 'subscription_pauses',
  'payroll_adjustments', 'period_closures', 'coach_rates', 'coach_hours',
  'branch_hours', 'assessments', 'parent_messages', 'org_members', 'role_permissions',
];

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Audit Club' });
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

test('every sensitive table is covered by an audit trigger', async (t) => {
  if (need(t)) return;
  const rows = await rpc('audit_coverage', {}, token);
  assert.equal(rows.status, 200, `audit_coverage failed: ${rows.status}`);
  const audited = new Set(rows.data.filter((r) => r.audited).map((r) => r.table_name));
  const missing = SENSITIVE.filter((table) => !audited.has(table));
  assert.deepEqual(missing, [], `sensitive tables without an audit trigger: ${missing.join(', ')}`);
});

test('the tables left out on purpose are the harmless ones', async (t) => {
  if (need(t)) return;
  const rows = await rpc('audit_coverage', {}, token);
  const notAudited = new Set(rows.data.filter((r) => !r.audited).map((r) => r.table_name));
  const allowed = new Set([
    'audit_events', 'assessment_scores', 'level_skills', 'family_contacts',
    'member_contacts', 'renewal_items', 'subscription_events',
    // the idempotency store: it records the operation it guards, and the
    // operation itself is already in the audit log — auditing both would
    // write the same payment twice
    'api_requests',
    // the record of refused link attempts: it is written before any org-scoped row
    // exists, so there is no org_id for an audit row to hang on, and the attempt
    // table is itself the history. Approvals and codes are audited (0087).
    'guardian_link_attempts',
    // a notification is the delivery record of an event that is audited at its
    // source (a payment, a session marked, a message), so auditing the row as well
    // would write the same fact twice. The academy's policy per kind IS audited (0091).
    'notifications',
    // the parent's own switches, one row per person and no org_id to hang an audit on
    'notification_prefs',
    // a device address: the endpoint, its keys, and the language that phone reads
    'push_subscriptions',
  ]);
  for (const table of notAudited) {
    assert.ok(allowed.has(table), `${table} is neither audited nor on the deliberate exception list`);
  }
});

test('a real write is recorded with the actor and the before/after', async (t) => {
  if (need(t)) return;
  const expense = await rest('expenses', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, amount: 75, note: 'audit probe' },
  });
  assert.ok(expense.status < 400, `expense insert failed: ${expense.status} ${JSON.stringify(expense.data)}`);

  const rows = await sql(`select action, entity, actor, detail from public.audit_events
    where org_id = '${org}' and entity = 'expenses' order by at desc limit 1`);
  assert.equal(rows.length, 1, 'no audit row for the expense');
  assert.equal(rows[0].action, 'insert');
  assert.equal(rows[0].actor, ownerId, 'the actor should be the signed-in owner');
  assert.ok(rows[0].detail && rows[0].detail.after, 'the audit row should carry the new values');
});

test('a delete is recorded too, and a payment delete is recorded', async (t) => {
  if (need(t)) return;
  const pay = await rest('payments', {
    token, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, amount: 300, method: 'cash', recorded_by: ownerId },
  });
  assert.ok(pay.status < 400, `payment insert failed: ${pay.status}`);
  const id = pay.data[0].id;

  const del = await rest(`payments?id=eq.${id}`, { token, method: 'DELETE', prefer: 'return=representation' });
  assert.ok(del.status < 400, `payment delete failed: ${del.status}`);

  const rows = await sql(`select action, detail from public.audit_events
    where org_id = '${org}' and entity = 'payments' and action = 'delete' order by at desc limit 1`);
  assert.equal(rows.length, 1, 'the payment delete was not audited');
  assert.ok(rows[0].detail.before, 'the delete row should keep what was deleted');
});

test('the audit log is readable by the owner and closed to an outsider', async (t) => {
  if (need(t)) return;
  const mine = await rest(`audit_events?org_id=eq.${org}&select=action&limit=5`, { token });
  assert.ok((mine.data ?? []).length > 0, 'the owner cannot read the audit log');

  const otherId = await createUser(`${P}-other@example.com`, PASSWORD);
  const otherToken = await signIn(`${P}-other@example.com`, PASSWORD);
  const theirs = await rest(`audit_events?org_id=eq.${org}&select=action`, { token: otherToken });
  assert.equal((theirs.data ?? []).length, 0, 'an outsider read the audit log');
});
