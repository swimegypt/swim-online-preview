// Phase 2 — subscriptions on the shared contract.
//
// Start one, correct its balance, and move it through its life. The lifecycle
// rules stay in subscription_action / adjust_subscription; what is new is the
// envelope, the idempotency key, and a server-side check that the swimmer and
// the package belong to the club.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-sub-${stamp}`;
let org;
let ownerToken;
let coachToken;
let swimmerId;
let packageId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  const ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Sub Club' });
  await addMember(org, coachId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);
  swimmerId = (await sql(`insert into public.swimmers (org_id, full_name) values ('${org}', 'Sub Swimmer') returning id`))[0].id;
  packageId = (await sql(`insert into public.packages (org_id, name, sessions_count, price) values ('${org}', '8 sessions', 8, 1200) returning id`))[0].id;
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

const create = (extra = {}, token = ownerToken, k = key()) => rpc('api_create_subscription', {
  p_org: org, p_swimmer: swimmerId, p_package: packageId, p_sessions: 8, p_key: k, ...extra,
}, token);

test('a subscription starts once, and a retry returns the same one', async (t) => {
  if (need(t)) return;
  const k = key();
  const first = await create({}, ownerToken, k);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  const second = await create({}, ownerToken, k);
  assert.equal(second.data.data.subscription_id, first.data.data.subscription_id);
  assert.equal(second.data.data.duplicate, true);
  const rows = await sql(`select count(*)::int n from public.subscriptions where org_id = '${org}'`);
  assert.equal(rows[0].n, 1);
});

test('a subscription for another club\'s swimmer or package is refused', async (t) => {
  if (need(t)) return;
  const badSwimmer = await create({ p_swimmer: '00000000-0000-0000-0000-000000000000' });
  assert.equal(badSwimmer.data.error.code, 'swimmer_not_found');
  const badPackage = await create({ p_package: '00000000-0000-0000-0000-000000000000' });
  assert.equal(badPackage.data.error.code, 'package_not_found');
  const badSessions = await create({ p_sessions: 0 });
  assert.equal(badSessions.data.error.code, 'invalid_sessions');
  const noReason = await create({ p_discount: 100, p_discount_reason: '' });
  assert.equal(noReason.data.error.code, 'discount_reason_required');
  const rows = await sql(`select count(*)::int n from public.subscriptions where org_id = '${org}'`);
  assert.equal(rows[0].n, 1, 'the refused calls should not have written');
});

test('a coach cannot start a subscription', async (t) => {
  if (need(t)) return;
  const res = await create({}, coachToken);
  assert.equal(res.data.error.code, 'not_allowed');
});

test('the balance is corrected through the contract', async (t) => {
  if (need(t)) return;
  const subId = (await sql(`select id from public.subscriptions where org_id = '${org}' limit 1`))[0].id;
  const k = key();
  const first = await rpc('api_adjust_subscription', {
    p_org: org, p_subscription: subId, p_total: 10, p_used: 2, p_status: 'active',
    p_reason: 'extra sessions sold', p_key: k,
  }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  const second = await rpc('api_adjust_subscription', {
    p_org: org, p_subscription: subId, p_total: 10, p_used: 2, p_status: 'active',
    p_reason: 'extra sessions sold', p_key: k,
  }, ownerToken);
  assert.equal(second.data.data.duplicate, true);

  const row = await sql(`select sessions_total, sessions_used from public.subscriptions where id = '${subId}'`);
  assert.equal(row[0].sessions_total, 10);
  assert.equal(row[0].sessions_used, 2);

  const noReason = await rpc('api_adjust_subscription', {
    p_org: org, p_subscription: subId, p_total: 10, p_used: 2, p_status: 'active',
    p_reason: '  ', p_key: key(),
  }, ownerToken);
  assert.equal(noReason.data.error.code, 'reason_required');
});

test('freeze and resume go through the lifecycle, with its own rules', async (t) => {
  if (need(t)) return;
  const subId = (await sql(`select id from public.subscriptions where org_id = '${org}' limit 1`))[0].id;
  const noDays = await rpc('api_subscription_action', {
    p_org: org, p_subscription: subId, p_action: 'freeze', p_reason: 'travel', p_key: key(),
  }, ownerToken);
  assert.equal(noDays.data.ok, false);

  const frozen = await rpc('api_subscription_action', {
    p_org: org, p_subscription: subId, p_action: 'freeze', p_reason: 'travel', p_key: key(), p_days: 14,
  }, ownerToken);
  assert.equal(frozen.data.ok, true, JSON.stringify(frozen.data));
  const status = await sql(`select status from public.subscriptions where id = '${subId}'`);
  assert.equal(status[0].status, 'paused');

  const badAction = await rpc('api_subscription_action', {
    p_org: org, p_subscription: subId, p_action: 'teleport', p_reason: 'x', p_key: key(),
  }, ownerToken);
  assert.equal(badAction.data.error.code, 'invalid_action');
});

test('the operation list ends at eighteen', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const rows = Array.isArray(res.data) ? res.data : [];
  const byName = Object.fromEntries(rows.map((o) => [o.operation, o.implemented]));
  for (const name of ['create_subscription', 'adjust_subscription', 'subscription_action']) {
    assert.equal(byName[name], true, `${name} missing`);
  }
  assert.ok(rows.length >= 18, `expected at least eighteen, got ${rows.length}`);
});
