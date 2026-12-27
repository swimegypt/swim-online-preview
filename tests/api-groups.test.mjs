// The groups screen on the shared contract.
//
// Editing a group and adding its weekly times used to write straight at the
// tables. Now each is a call: validated, audited, and refused as a coded error
// instead of a database message the screen cannot read.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-grp-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;
let coachMemberId;
let branchId;
let groupId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Groups Club' });
  coachMemberId = await addMember(org, coachId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);

  const br = await rest('branches', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, name: 'Main' },
  });
  branchId = br.data[0].id;
  const grp = await rest('groups', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, branch_id: branchId, name: 'Dolphins', capacity: 10 },
  });
  groupId = grp.data[0].id;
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

test('a group edit goes through the layer and leaves an audit row', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_update_group', {
    p_org: org, p_group: groupId,
    p_patch: { name: 'Dolphins A', capacity: 14, level: 'Level 2', coach_member_id: coachMemberId },
    p_key: key(),
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.capacity, 14);

  const rows = await sql(`select name, capacity, level, coach_member_id from public.groups where id = '${groupId}'`);
  assert.equal(rows[0].name, 'Dolphins A');
  assert.equal(rows[0].capacity, 14);
  assert.equal(rows[0].level, 'Level 2');
  assert.equal(rows[0].coach_member_id, coachMemberId);

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'group_updated' and entity_id = '${groupId}'`);
  assert.equal(audit[0].n, 1);
});

test('a group edit is refused when it would break the group', async (t) => {
  if (need(t)) return;
  const badCapacity = await rpc('api_update_group', {
    p_org: org, p_group: groupId, p_patch: { capacity: 0 }, p_key: key(),
  }, ownerToken);
  assert.equal(badCapacity.data.error.code, 'bad_capacity');

  const badBranch = await rpc('api_update_group', {
    p_org: org, p_group: groupId, p_patch: { branch_id: '00000000-0000-0000-0000-000000000000' }, p_key: key(),
  }, ownerToken);
  assert.equal(badBranch.data.error.code, 'branch_not_found');

  const missing = await rpc('api_update_group', {
    p_org: org, p_group: '00000000-0000-0000-0000-000000000000', p_patch: { capacity: 5 }, p_key: key(),
  }, ownerToken);
  assert.equal(missing.data.error.code, 'group_not_found');

  const coach = await rpc('api_update_group', {
    p_org: org, p_group: groupId, p_patch: { capacity: 3 }, p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not edit the group');

  const still = await sql(`select capacity from public.groups where id = '${groupId}'`);
  assert.equal(still[0].capacity, 14);
});

test('a week of times is added in one call and audited once', async (t) => {
  if (need(t)) return;
  const k = key();
  const res = await rpc('api_add_slots', {
    p_org: org, p_group: groupId,
    p_slots: [
      { day_of_week: 1, starts_at: '16:00', ends_at: '17:00' },
      { day_of_week: 3, starts_at: '16:00', ends_at: '17:00' },
    ],
    p_key: k,
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.count, 2);

  const rows = await sql(`select day_of_week, starts_at::text s, ends_at::text e from public.group_sessions
                           where group_id = '${groupId}' order by day_of_week`);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].day_of_week, 1);
  assert.equal(rows[0].s, '16:00:00');

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'slots_added' and entity_id = '${groupId}'`);
  assert.equal(audit[0].n, 1);

  const again = await rpc('api_add_slots', {
    p_org: org, p_group: groupId,
    p_slots: [{ day_of_week: 1, starts_at: '16:00', ends_at: '17:00' }],
    p_key: k,
  }, ownerToken);
  assert.equal(again.data.data.duplicate, true);
  const still = await sql(`select count(*)::int n from public.group_sessions where group_id = '${groupId}'`);
  assert.equal(still[0].n, 2);
});

test('a time that ends before it starts is refused, and nothing lands', async (t) => {
  if (need(t)) return;
  const bad = await rpc('api_add_slots', {
    p_org: org, p_group: groupId,
    p_slots: [{ day_of_week: 2, starts_at: '18:00', ends_at: '17:00' }],
    p_key: key(),
  }, ownerToken);
  assert.equal(bad.data.error.code, 'bad_time');

  const badDay = await rpc('api_add_slots', {
    p_org: org, p_group: groupId,
    p_slots: [{ day_of_week: 9, starts_at: '16:00', ends_at: '17:00' }],
    p_key: key(),
  }, ownerToken);
  assert.equal(badDay.data.error.code, 'bad_day');

  const coach = await rpc('api_add_slots', {
    p_org: org, p_group: groupId,
    p_slots: [{ day_of_week: 2, starts_at: '16:00', ends_at: '17:00' }],
    p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not rewrite the week');

  const rows = await sql(`select count(*)::int n from public.group_sessions where group_id = '${groupId}'`);
  assert.equal(rows[0].n, 2);
});

test('the operation list shows the group operations', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const names = res.data.map((r) => r.operation);
  for (const op of ['add_group', 'update_group', 'add_slots', 'edit_slot', 'delete_slot']) {
    assert.ok(names.includes(op), `missing operation ${op}`);
    assert.ok(res.data.find((r) => r.operation === op).implemented, `${op} is not implemented`);
  }
});
