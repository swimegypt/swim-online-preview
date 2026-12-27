// The family and team records on the shared contract.
//
// A guardian's number, a cancelled invitation, a member's address and a
// guardian link all used to be written straight at the tables. Each is now a
// call: validated, audited, and idempotent on its key.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-fam-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;
let memberId;
let coachUserId;
let swimmerId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  coachUserId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Family Club' });
  memberId = await addMember(org, coachUserId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);
  const sw = await rest('swimmers', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, full_name: 'Family Swimmer' },
  });
  swimmerId = sw.data[0].id;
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

test("a guardian's number is set through the layer", async (t) => {
  if (need(t)) return;
  const res = await rpc('api_update_member_phone', {
    p_org: org, p_member: memberId, p_phone: '0100 123 4567', p_key: key(),
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.phone, '0100 123 4567');

  const rows = await sql(`select phone from public.org_members where id = '${memberId}'`);
  assert.equal(rows[0].phone, '0100 123 4567');
  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'member_phone_updated' and entity_id = '${memberId}'`);
  assert.equal(audit[0].n, 1);

  const bad = await rpc('api_update_member_phone', {
    p_org: org, p_member: memberId, p_phone: 'abc', p_key: key(),
  }, ownerToken);
  assert.equal(bad.data.error.code, 'bad_phone');

  // the team capability guards this row: a coach without it cannot change a number,
  // not even their own, and the trigger says so
  const coach = await rpc('api_update_member_phone', {
    p_org: org, p_member: memberId, p_phone: '0111 222 3333', p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach without the team capability must not change a number');

  const missing = await rpc('api_update_member_phone', {
    p_org: org, p_member: '00000000-0000-0000-0000-000000000000', p_phone: '0111 222 3333', p_key: key(),
  }, ownerToken);
  assert.equal(missing.data.error.code, 'member_not_found');
});

test('an invitation is cancelled through the layer and leaves a record', async (t) => {
  if (need(t)) return;
  const inv = await sql(`insert into public.member_invites (org_id, email, role, invited_by)
                         values ('${org}', '${P}-invitee@example.com', 'coach', '${ownerId}') returning id`);
  const inviteId = inv[0].id;

  const res = await rpc('api_delete_invite', { p_org: org, p_invite: inviteId, p_key: key() }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.email, `${P}-invitee@example.com`);

  const left = await sql(`select count(*)::int n from public.member_invites where id = '${inviteId}'`);
  assert.equal(left[0].n, 0);
  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'invite_cancelled' and entity_id = '${inviteId}'`);
  assert.equal(audit[0].n, 1);

  const gone = await rpc('api_delete_invite', { p_org: org, p_invite: inviteId, p_key: key() }, ownerToken);
  assert.equal(gone.data.error.code, 'invite_not_found');
});

test("a member's address is kept through the layer", async (t) => {
  if (need(t)) return;
  const res = await rpc('api_save_contact', {
    p_org: org, p_member: memberId, p_email: 'Guardian@Example.com', p_key: key(),
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.email, 'guardian@example.com');

  const rows = await sql(`select email from public.member_contacts where member_id = '${memberId}'`);
  assert.equal(rows[0].email, 'guardian@example.com');

  const again = await rpc('api_save_contact', {
    p_org: org, p_member: memberId, p_email: 'second@example.com', p_key: key(),
  }, ownerToken);
  assert.equal(again.data.ok, true, JSON.stringify(again.data));
  const kept = await sql(`select count(*)::int n, min(email) e from public.member_contacts where member_id = '${memberId}'`);
  assert.equal(kept[0].n, 1);
  assert.equal(kept[0].e, 'second@example.com');

  const bad = await rpc('api_save_contact', {
    p_org: org, p_member: memberId, p_email: 'not-an-address', p_key: key(),
  }, ownerToken);
  assert.equal(bad.data.error.code, 'bad_email');
});

test('a guardian link goes through the layer and is not made twice', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_add_guardian', {
    p_org: org, p_swimmer: swimmerId, p_member: memberId, p_relation: 'mother', p_key: key(),
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.relation, 'mother');

  const rows = await sql(`select relation from public.guardians where swimmer_id = '${swimmerId}' and member_id = '${memberId}'`);
  assert.equal(rows.length, 1);
  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'guardian_added'`);
  assert.equal(audit[0].n, 1);

  const twice = await rpc('api_add_guardian', {
    p_org: org, p_swimmer: swimmerId, p_member: memberId, p_relation: 'mother', p_key: key(),
  }, ownerToken);
  assert.equal(twice.data.error.code, 'guardian_exists');

  const stranger = await rpc('api_add_guardian', {
    p_org: org, p_swimmer: '00000000-0000-0000-0000-000000000000', p_member: memberId, p_relation: 'father', p_key: key(),
  }, ownerToken);
  assert.equal(stranger.data.error.code, 'swimmer_not_found');

  const coach = await rpc('api_add_guardian', {
    p_org: org, p_swimmer: swimmerId, p_member: memberId, p_relation: 'father', p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not link guardians');
});

test('the swimmer form saves the medical flag it shows', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_update_swimmer', {
    p_org: org, p_swimmer: swimmerId,
    p_patch: { full_name: 'Family Swimmer', medical_flag: 'allergy', medical_notes: 'penicillin' },
    p_key: key(),
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));

  const rows = await sql(`select medical_flag, medical_notes from public.swimmers where id = '${swimmerId}'`);
  assert.equal(rows[0].medical_flag, 'allergy');
  assert.equal(rows[0].medical_notes, 'penicillin');

  const bad = await rpc('api_update_swimmer', {
    p_org: org, p_swimmer: swimmerId, p_patch: { medical_flag: 'nonsense' }, p_key: key(),
  }, ownerToken);
  assert.equal(bad.data.error.code, 'bad_medical_flag');
});

test('the operation list shows the family operations', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const names = res.data.map((r) => r.operation);
  for (const op of ['update_member_phone', 'delete_invite', 'save_contact', 'add_guardian']) {
    assert.ok(names.includes(op), `missing operation ${op}`);
    assert.ok(res.data.find((r) => r.operation === op).implemented, `${op} is not implemented`);
  }
});
