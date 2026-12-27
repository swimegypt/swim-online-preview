// Phase 1 — the nine roles, the platform administrator, and suspension.
//
// The four acceptance criteria from the plan:
//   1. all nine roles exist and are exercised
//   2. one user can belong to two organisations and switch between them
//   3. a platform admin can stop an organisation, and the stop is real
//   4. the sensitive operation is written to the audit log
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, asUser, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-p1-${stamp}`;
const u = {};
const orgs = {};

before(async () => {
  if (!configured) return;
  await cleanup(P);
  for (const who of ['owner', 'owner2', 'admin', 'indep', 'facility', 'organiser', 'nobody']) {
    u[who] = await createUser(`${P}-${who}@example.com`, PASSWORD);
  }
  orgs.a = await makeOrg({ slug: `${P}-a`, ownerId: u.owner, name: 'Phase1 A' });
  orgs.b = await makeOrg({ slug: `${P}-b`, ownerId: u.owner2, name: 'Phase1 B' });

  // the three roles that did not exist before this phase
  await addMember(orgs.a, u.indep, 'independent_coach');
  await addMember(orgs.a, u.facility, 'facility_manager');
  await addMember(orgs.a, u.organiser, 'competition_organizer');

  // the same person in both clubs
  await addMember(orgs.b, u.owner, 'manager');

  // a platform administrator, above every club
  await sql(`insert into public.platform_admins (user_id, note)
    values ('${u.admin}', 'qa phase 1') on conflict do nothing`);

  for (const [key, org] of Object.entries(orgs)) {
    const owner = key === 'a' ? u.owner : u.owner2;
    await asUser(owner, `insert into public.swimmers (org_id, full_name) values ('${org}', 'Swimmer ${key}')`);
    await asUser(owner, `insert into public.payments (org_id, amount, method, recorded_by)
      values ('${org}', 250, 'cash', '${owner}')`);
  }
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

test('the nine roles exist', async (t) => {
  if (need(t)) return;
  const orgRoles = await sql(`select e.enumlabel as r from pg_enum e join pg_type ty on ty.oid = e.enumtypid
    where ty.typname = 'org_role' order by e.enumsortorder`);
  const names = orgRoles.map((r) => r.r);
  for (const role of ['owner', 'manager', 'coach', 'parent', 'swimmer',
    'independent_coach', 'facility_manager', 'competition_organizer']) {
    assert.ok(names.includes(role), `missing org role ${role}`);
  }
  const platform = await sql(`select count(*)::int as n from information_schema.tables
    where table_schema = 'public' and table_name = 'platform_admins'`);
  assert.equal(platform[0].n, 1, 'platform_admins table missing');
});

test('one user belongs to two clubs and switches between them', async (t) => {
  if (need(t)) return;
  const token = await signIn(`${P}-owner@example.com`, PASSWORD);

  const orgsSeen = await rest('org_members?select=org_id&user_id=eq.' + u.owner, { token });
  const ids = new Set(orgsSeen.data.map((r) => r.org_id));
  assert.ok(ids.has(orgs.a) && ids.has(orgs.b), 'the user should see both memberships');

  // scoping to one club returns only that club
  const onlyA = await rest(`swimmers?select=full_name&org_id=eq.${orgs.a}`, { token });
  assert.deepEqual(onlyA.data.map((r) => r.full_name), ['Swimmer a']);
  const onlyB = await rest(`swimmers?select=full_name&org_id=eq.${orgs.b}`, { token });
  assert.deepEqual(onlyB.data.map((r) => r.full_name), ['Swimmer b']);

  // and the unscoped list is exactly the two clubs' rows, nothing else
  const all = await rest('swimmers?select=org_id', { token });
  for (const row of all.data) assert.ok([orgs.a, orgs.b].includes(row.org_id));
});

test('the three new roles never see the other club', async (t) => {
  if (need(t)) return;
  for (const who of ['indep', 'facility', 'organiser']) {
    const token = await signIn(`${P}-${who}@example.com`, PASSWORD);
    for (const table of ['swimmers', 'payments', 'attendance', 'subscriptions']) {
      const { data } = await rest(`${table}?select=org_id`, { token });
      const seen = new Set((Array.isArray(data) ? data : []).map((r) => r.org_id));
      assert.ok(!seen.has(orgs.b), `${who} saw club B in ${table}`);
      for (const id of seen) assert.equal(id, orgs.a, `${who} saw an unexpected org in ${table}`);
    }
  }
});

test('a facility manager cannot touch money', async (t) => {
  if (need(t)) return;
  const facility = await signIn(`${P}-facility@example.com`, PASSWORD);
  const pay = await rest('payments', {
    token: facility, method: 'POST', prefer: 'return=representation',
    body: { org_id: orgs.a, amount: 100, method: 'cash', recorded_by: u.facility },
  });
  assert.ok(pay.status >= 400 || (pay.data ?? []).length === 0, 'a facility manager recorded a payment');
});

test('an independent coach holds the roster capability and a facility manager does not', async (t) => {
  if (need(t)) return;
  // The capability is the server's rule, so it is checked as a capability: the
  // independent coach may add swimmers, the facility manager may not. The full
  // roster screen for that role arrives with the API layer in phase 2.
  const indep = await signIn(`${P}-indep@example.com`, PASSWORD);
  const facility = await signIn(`${P}-facility@example.com`, PASSWORD);
  const indepCan = await rpc('can', { p_org: orgs.a, p_capability: 'swimmers' }, indep);
  const facilityCan = await rpc('can', { p_org: orgs.a, p_capability: 'swimmers' }, facility);
  const facilityMoney = await rpc('can', { p_org: orgs.a, p_capability: 'subscriptions' }, facility);
  assert.equal(indepCan.data, true, 'the independent coach should hold swimmers');
  assert.equal(facilityCan.data, false, 'the facility manager should not hold swimmers');
  assert.equal(facilityMoney.data, false, 'the facility manager should not hold subscriptions');
});

test('only a platform admin can suspend a club', async (t) => {
  if (need(t)) return;
  const owner = await signIn(`${P}-owner@example.com`, PASSWORD);
  const outsider = await signIn(`${P}-nobody@example.com`, PASSWORD);

  for (const token of [owner, outsider]) {
    const res = await rpc('platform_set_org_suspended', { p_org: orgs.a, p_suspended: true, p_reason: 'qa' }, token);
    assert.ok(res.status >= 400, `a non-admin suspended a club (status ${res.status})`);
  }
  const still = await sql(`select suspended_at from public.organizations where id = '${orgs.a}'`);
  assert.equal(still[0].suspended_at, null);
});

test('suspension stops the club, is audited, and can be undone', async (t) => {
  if (need(t)) return;
  const admin = await signIn(`${P}-admin@example.com`, PASSWORD);
  const owner = await signIn(`${P}-owner@example.com`, PASSWORD);

  const before = await rest(`swimmers?select=id&org_id=eq.${orgs.a}`, { token: owner });
  assert.ok(before.data.length > 0, 'the club should be readable before suspension');

  const suspend = await rpc('platform_set_org_suspended',
    { p_org: orgs.a, p_suspended: true, p_reason: 'qa suspension' }, admin);
  assert.ok(suspend.status < 400, `suspend failed: ${suspend.status} ${JSON.stringify(suspend.data)}`);

  // the club is stopped for its own members, on reads and writes
  const afterRead = await rest(`swimmers?select=id&org_id=eq.${orgs.a}`, { token: owner });
  assert.equal(afterRead.data.length, 0, 'a suspended club still reads');
  const afterWrite = await rest('swimmers', {
    token: owner, method: 'POST', prefer: 'return=representation',
    body: { org_id: orgs.a, full_name: 'while suspended' },
  });
  assert.ok(afterWrite.status >= 400 || (afterWrite.data ?? []).length === 0, 'a suspended club still writes');

  // the other club is untouched
  const other = await signIn(`${P}-owner2@example.com`, PASSWORD);
  const otherRead = await rest(`swimmers?select=id&org_id=eq.${orgs.b}`, { token: other });
  assert.ok(otherRead.data.length > 0, 'suspension leaked to another club');

  // the action is in the audit log, with the reason
  const audit = await sql(`select action, detail from public.audit_events
    where org_id = '${orgs.a}' and action = 'platform.suspend' order by at desc limit 1`);
  assert.equal(audit.length, 1, 'no audit row for the suspension');
  assert.equal(audit[0].detail.reason, 'qa suspension');

  // and it can be undone
  const restore = await rpc('platform_set_org_suspended', { p_org: orgs.a, p_suspended: false }, admin);
  assert.ok(restore.status < 400, `restore failed: ${restore.status}`);
  const backRead = await rest(`swimmers?select=id&org_id=eq.${orgs.a}`, { token: owner });
  assert.ok(backRead.data.length > 0, 'the club did not come back');
});

test('a suspended club cannot be walked back in by the platform admin role alone', async (t) => {
  if (need(t)) return;
  const admin = await signIn(`${P}-admin@example.com`, PASSWORD);
  // the platform admin is not a member of any club, so club data stays closed to it
  const res = await rest(`swimmers?select=id&org_id=eq.${orgs.a}`, { token: admin });
  assert.equal(res.data.length, 0, 'the platform admin should not read club data through RLS');
});
