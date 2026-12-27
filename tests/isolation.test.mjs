// Isolation and permission tests.
//
// The rule this file enforces is the one in the plan's acceptance criteria:
// for every table that carries an org_id, a user of another organisation must
// see nothing — and for every role, the operations the role is not given must
// fail on the server, not merely be hidden on screen.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, orgScopedTables,
  cleanup, makeOrg, addMember, asUser, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-iso-${stamp}`;
const users = {};
const orgs = {};
let tables = [];

before(async () => {
  if (!configured) return;
  await cleanup(P);

  for (const who of ['a-owner', 'a-coach', 'a-parent', 'b-owner', 'outsider']) {
    users[who] = await createUser(`${P}-${who}@example.com`, PASSWORD);
  }

  orgs.a = await makeOrg({ slug: `${P}-a`, ownerId: users['a-owner'], name: 'QA Org A' });
  orgs.b = await makeOrg({ slug: `${P}-b`, ownerId: users['b-owner'], name: 'QA Org B' });

  const coachMemberA = await addMember(orgs.a, users['a-coach'], 'coach');
  await addMember(orgs.a, users['a-parent'], 'parent');

  // One row of the things a club is made of, in each org.
  for (const [key, org] of Object.entries(orgs)) {
    const owner = users[`${key}-owner`];
    const [branch] = await sql(`insert into public.branches (org_id, name) values ('${org}', 'Branch ${key}') returning id`);
    // A coach only records attendance for the group they actually coach, so
    // org A's group is assigned to org A's coach.
    const coachId = key === 'a' ? `'${coachMemberA}'` : 'null';
    const [group] = await sql(`insert into public.groups (org_id, branch_id, name, capacity, coach_member_id)
      values ('${org}', '${branch.id}', 'Group ${key}', 10, ${coachId}) returning id`);
    const [swimmer] = await sql(`insert into public.swimmers (org_id, full_name) values ('${org}', 'Swimmer ${key}') returning id`);
    await asUser(owner, `insert into public.attendance (org_id, group_id, swimmer_id, session_date, status, recorded_by)
      values ('${org}', '${group.id}', '${swimmer.id}', current_date, 'present', '${owner}')`);
    await asUser(owner, `insert into public.payments (org_id, amount, method, recorded_by)
      values ('${org}', 100, 'cash', '${owner}')`);
  }

  tables = await orgScopedTables();
  assert.ok(tables.length >= 30, `expected the org-scoped table list, got ${tables.length}`);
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

test('anonymous visitors see no org data', async (t) => {
  if (need(t)) return;
  for (const table of tables) {
    const { status, data } = await rest(`${table}?select=org_id&limit=5`);
    const rows = Array.isArray(data) ? data : [];
    assert.ok(rows.length === 0, `anon read ${table} returned ${rows.length} rows (status ${status})`);
  }
});

test('a signed-in user with no organisation sees nothing', async (t) => {
  if (need(t)) return;
  const token = await signIn(`${P}-outsider@example.com`, PASSWORD);
  for (const table of tables) {
    const { data } = await rest(`${table}?select=org_id&limit=5`, { token });
    const rows = Array.isArray(data) ? data : [];
    assert.ok(rows.length === 0, `outsider read ${table} returned ${rows.length} rows`);
  }
});

test('an owner sees their own organisation and no other', async (t) => {
  if (need(t)) return;
  for (const [key, orgId] of Object.entries(orgs)) {
    const token = await signIn(`${P}-${key}-owner@example.com`, PASSWORD);
    for (const table of tables) {
      const { data } = await rest(`${table}?select=org_id`, { token });
      const seen = new Set((Array.isArray(data) ? data : []).map((r) => r.org_id));
      assert.ok(!seen.has(orgs[key === 'a' ? 'b' : 'a']), `${table}: owner ${key} saw the other organisation`);
      for (const id of seen) assert.equal(id, orgId, `${table}: owner ${key} saw org ${id}`);
    }
  }
});

test('the seeded rows are visible to their own organisation', async (t) => {
  if (need(t)) return;
  const token = await signIn(`${P}-a-owner@example.com`, PASSWORD);
  const swimmers = await rest('swimmers?select=id,full_name', { token });
  assert.equal(swimmers.data.length, 1);
  assert.equal(swimmers.data[0].full_name, 'Swimmer a');
  const payments = await rest('payments?select=amount', { token });
  assert.equal(payments.data.length, 1);
});

test('writing into another organisation is refused', async (t) => {
  if (need(t)) return;
  const tokenA = await signIn(`${P}-a-owner@example.com`, PASSWORD);

  // update someone else's swimmer
  const bSwimmer = await sql(`select id from public.swimmers where org_id = '${orgs.b}' limit 1`);
  const upd = await rest(`swimmers?id=eq.${bSwimmer[0].id}`, {
    token: tokenA, method: 'PATCH', body: { full_name: 'hijacked' }, prefer: 'return=representation',
  });
  assert.ok((upd.data ?? []).length === 0, 'owner A updated org B swimmer');

  // insert a row claiming to belong to another org
  const ins = await rest('swimmers', {
    token: tokenA, method: 'POST', body: { org_id: orgs.b, full_name: 'intruder' }, prefer: 'return=representation',
  });
  assert.ok(ins.status >= 400 || (ins.data ?? []).length === 0, `owner A inserted into org B (status ${ins.status})`);

  // delete someone else's payment
  const bPay = await sql(`select id from public.payments where org_id = '${orgs.b}' limit 1`);
  const del = await rest(`payments?id=eq.${bPay[0].id}`, { token: tokenA, method: 'DELETE', prefer: 'return=representation' });
  assert.ok((del.data ?? []).length === 0, 'owner A deleted an org B payment');
});

test('a coach cannot add swimmers', async (t) => {
  if (need(t)) return;
  const token = await signIn(`${P}-a-coach@example.com`, PASSWORD);
  const res = await rest('swimmers', {
    token, method: 'POST', body: { org_id: orgs.a, full_name: 'coach added' }, prefer: 'return=representation',
  });
  assert.ok(res.status >= 400 || (res.data ?? []).length === 0, `coach inserted a swimmer (status ${res.status})`);
});

test('a coach can record attendance', async (t) => {
  if (need(t)) return;
  const token = await signIn(`${P}-a-coach@example.com`, PASSWORD);
  const [group] = await sql(`select id from public.groups where org_id = '${orgs.a}' limit 1`);
  const [swimmer] = await sql(`select id from public.swimmers where org_id = '${orgs.a}' limit 1`);
  const res = await rest('attendance', {
    token, method: 'POST',
    body: { org_id: orgs.a, group_id: group.id, swimmer_id: swimmer.id, session_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10), status: 'absent', recorded_by: users['a-coach'] },
    prefer: 'return=representation',
  });
  assert.ok(res.status < 400 && (res.data ?? []).length === 1, `coach could not record attendance (status ${res.status})`);
});

test('a parent cannot read the club roster or payments', async (t) => {
  if (need(t)) return;
  const token = await signIn(`${P}-a-parent@example.com`, PASSWORD);
  for (const table of ['payments', 'subscriptions', 'audit_events', 'member_invites']) {
    const { data } = await rest(`${table}?select=*&limit=5`, { token });
    assert.ok((Array.isArray(data) ? data : []).length === 0, `parent read ${table}`);
  }
});

test('capability checks answer on the server', async (t) => {
  if (need(t)) return;
  const owner = await signIn(`${P}-a-owner@example.com`, PASSWORD);
  const coach = await signIn(`${P}-a-coach@example.com`, PASSWORD);
  const ownerCan = await rpc('can', { p_org: orgs.a, p_capability: 'settings' }, owner);
  const coachCan = await rpc('can', { p_org: orgs.a, p_capability: 'settings' }, coach);
  assert.equal(ownerCan.data, true, 'owner should hold settings');
  assert.equal(coachCan.data, false, 'coach should not hold settings');
});

test('no table with an org_id is left out of the isolation sweep', async (t) => {
  if (need(t)) return;
  const expected = await sql(`select table_name from information_schema.columns
    where table_schema = 'public' and column_name = 'org_id' group by 1`);
  assert.equal(tables.length, expected.length);
});
