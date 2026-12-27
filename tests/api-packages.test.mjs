// The packages screen on the shared contract.
//
// Editing a package, choosing the featured one, and switching a record off all
// used to write straight at the tables. Now each one is a call: same envelope,
// same idempotency key, refusals as coded errors, an audit row when it lands,
// and never two featured packages.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-pkg-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;
let packageId;
let secondId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Package Club' });
  await addMember(org, coachId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);

  const first = await rest('packages', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, name: '8 sessions', sessions_count: 8, price: 1200 },
  });
  packageId = first.data[0].id;
  const second = await rest('packages', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, name: '12 sessions', sessions_count: 12, price: 1800 },
  });
  secondId = second.data[0].id;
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

test('a package edit goes through the layer and leaves an audit row', async (t) => {
  if (need(t)) return;
  const k = key();
  const res = await rpc('api_update_package', {
    p_org: org, p_package: packageId,
    p_patch: { name: '10 sessions', sessions_count: 10, price: 1400, features: ['towel', 'locker'] },
    p_key: k,
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.sessions_count, 10);
  assert.equal(res.data.data.name, '10 sessions');

  const rows = await sql(`select name, sessions_count, price::text p, features from public.packages where id = '${packageId}'`);
  assert.equal(rows[0].name, '10 sessions');
  assert.equal(rows[0].sessions_count, 10);
  assert.equal(rows[0].p, '1400.00');
  assert.deepEqual(rows[0].features, ['towel', 'locker']);

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'package_updated' and entity_id = '${packageId}'`);
  assert.equal(audit[0].n, 1);

  const again = await rpc('api_update_package', {
    p_org: org, p_package: packageId, p_patch: { sessions_count: 10 }, p_key: k,
  }, ownerToken);
  assert.equal(again.data.data.duplicate, true);
});

test('a package edit is refused when it would break the catalogue', async (t) => {
  if (need(t)) return;
  const badPrice = await rpc('api_update_package', {
    p_org: org, p_package: packageId, p_patch: { price: -5 }, p_key: key(),
  }, ownerToken);
  assert.equal(badPrice.data.error.code, 'bad_price');

  const badSessions = await rpc('api_update_package', {
    p_org: org, p_package: packageId, p_patch: { sessions_count: 0 }, p_key: key(),
  }, ownerToken);
  assert.equal(badSessions.data.error.code, 'bad_sessions');

  const clash = await rpc('api_update_package', {
    p_org: org, p_package: packageId, p_patch: { name: '12 sessions' }, p_key: key(),
  }, ownerToken);
  assert.equal(clash.data.error.code, 'package_exists');

  const missing = await rpc('api_update_package', {
    p_org: org, p_package: '00000000-0000-0000-0000-000000000000', p_patch: { price: 10 }, p_key: key(),
  }, ownerToken);
  assert.equal(missing.data.error.code, 'package_not_found');

  const coach = await rpc('api_update_package', {
    p_org: org, p_package: packageId, p_patch: { price: 1 }, p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not edit the catalogue');

  const still = await sql(`select price::text p from public.packages where id = '${packageId}'`);
  assert.equal(still[0].p, '1400.00');
});

test('only one package is featured, whichever order the edits arrive in', async (t) => {
  if (need(t)) return;
  const first = await rpc('api_update_package', {
    p_org: org, p_package: packageId, p_patch: { is_featured: true }, p_key: key(),
  }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  assert.equal(first.data.data.is_featured, true);

  const second = await rpc('api_update_package', {
    p_org: org, p_package: secondId, p_patch: { is_featured: true }, p_key: key(),
  }, ownerToken);
  assert.equal(second.data.ok, true, JSON.stringify(second.data));

  const featured = await sql(`select id from public.packages where org_id = '${org}' and is_featured`);
  assert.equal(featured.length, 1);
  assert.equal(featured[0].id, secondId);
});

test('a record is switched on and off through the layer', async (t) => {
  if (need(t)) return;
  const off = await rpc('api_set_active', {
    p_org: org, p_kind: 'package', p_entity: packageId, p_active: false, p_key: key(),
  }, ownerToken);
  assert.equal(off.data.ok, true, JSON.stringify(off.data));
  assert.equal(off.data.data.is_active, false);

  const row = await sql(`select is_active from public.packages where id = '${packageId}'`);
  assert.equal(row[0].is_active, false);
  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'package_deactivated' and entity_id = '${packageId}'`);
  assert.equal(audit[0].n, 1);

  const on = await rpc('api_set_active', {
    p_org: org, p_kind: 'package', p_entity: packageId, p_active: true, p_key: key(),
  }, ownerToken);
  assert.equal(on.data.data.is_active, true);

  const badKind = await rpc('api_set_active', {
    p_org: org, p_kind: 'swimmer', p_entity: packageId, p_active: false, p_key: key(),
  }, ownerToken);
  assert.equal(badKind.data.error.code, 'bad_kind');

  const missing = await rpc('api_set_active', {
    p_org: org, p_kind: 'package', p_entity: '00000000-0000-0000-0000-000000000000', p_active: false, p_key: key(),
  }, ownerToken);
  assert.equal(missing.data.error.code, 'record_not_found');

  const coach = await rpc('api_set_active', {
    p_org: org, p_kind: 'package', p_entity: packageId, p_active: false, p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not switch the catalogue');
});

test('the operation list shows the catalogue operations', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const names = res.data.map((r) => r.operation);
  for (const op of ['add_package', 'update_package', 'set_active']) {
    assert.ok(names.includes(op), `missing operation ${op}`);
    assert.ok(res.data.find((r) => r.operation === op).implemented, `${op} is not implemented`);
  }
});

// (staging carries 0079 and 0080 together; the gate replay rewinds it)
