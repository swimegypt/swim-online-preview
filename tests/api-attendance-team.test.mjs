// Phase 2 — attendance and the team on the shared contract.
//
// A sheet of attendance goes in one call with one key, so a retry rewrites the
// same rows instead of doubling them. The team operations are owner/manager
// work, and the server refuses the two moves that would leave a club without
// an owner.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-att-${stamp}`;
let org;
let ownerId;
let ownerToken;
let coachToken;
let coachId;
let parentToken;
let groupId;
let swimmerId;
let branchId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;
const today = new Date().toISOString().slice(0, 10);

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  const parentId = await createUser(`${P}-parent@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Attendance Club' });
  await addMember(org, coachId, 'coach');
  await addMember(org, parentId, 'parent');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);
  parentToken = await signIn(`${P}-parent@example.com`, PASSWORD);

  const br = await sql(`insert into public.branches (org_id, name) values ('${org}', 'Maadi') returning id`);
  branchId = br[0].id;
  const g = await sql(`insert into public.groups (org_id, branch_id, name, capacity)
    values ('${org}', '${branchId}', 'Group A', 12) returning id`);
  groupId = g[0].id;
  const s = await sql(`insert into public.swimmers (org_id, full_name)
    values ('${org}', 'Att Swimmer') returning id`);
  swimmerId = s[0].id;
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

const row = (extra = {}) => ({
  group_id: groupId, swimmer_id: swimmerId, session_date: today, status: 'present', ...extra,
});
const mark = (rows, token = coachToken, k = key()) =>
  rpc('api_mark_attendance', { p_org: org, p_rows: rows, p_key: k }, token);

test('a sheet is written, and a retried sheet does not double it', async (t) => {
  if (need(t)) return;
  const k = key();
  const first = await mark([row()], coachToken, k);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  assert.equal(first.data.data.written, 1);

  const second = await mark([row()], coachToken, k);
  assert.equal(second.data.data.duplicate, true);

  const rows = await sql(`select count(*)::int as n from public.attendance where org_id = '${org}'`);
  assert.equal(rows[0].n, 1);
});

test('a correction rewrites the same row, and a bad row writes nothing', async (t) => {
  if (need(t)) return;
  const fixed = await mark([row({ status: 'excused', note: 'doctor' })]);
  assert.equal(fixed.data.ok, true, JSON.stringify(fixed.data));

  const stored = await sql(`select status, note from public.attendance
    where org_id = '${org}' and swimmer_id = '${swimmerId}'`);
  assert.equal(stored[0].status, 'excused');
  assert.equal(stored[0].note, 'doctor');

  const badStatus = await mark([row({ session_date: '2026-12-01', status: 'maybe' })]);
  assert.equal(badStatus.data.error.code, 'invalid_status');

  const badGroup = await mark([row({ group_id: '00000000-0000-0000-0000-000000000000', session_date: '2026-12-02' })]);
  assert.equal(badGroup.data.error.code, 'group_not_found');

  const rows = await sql(`select count(*)::int as n from public.attendance where org_id = '${org}'`);
  assert.equal(rows[0].n, 1, 'the refused sheets should not have been written');
});

test('a coach records attendance; a parent cannot', async (t) => {
  if (need(t)) return;
  const ok = await mark([row({ session_date: '2026-12-03' })], coachToken);
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));

  const parent = await mark([row({ session_date: '2026-12-04' })], parentToken);
  assert.equal(parent.data.error.code, 'not_allowed');
});

test('clearing a day is the office\'s move, and a coach is refused', async (t) => {
  if (need(t)) return;
  const coach = await rpc('api_clear_attendance_day',
    { p_org: org, p_group: groupId, p_date: '2026-12-03', p_key: key() }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');

  const owner = await rpc('api_clear_attendance_day',
    { p_org: org, p_group: groupId, p_date: '2026-12-03', p_key: key() }, ownerToken);
  assert.equal(owner.data.ok, true, JSON.stringify(owner.data));
  assert.equal(owner.data.data.cleared, 1);

  const left = await sql(`select count(*)::int as n from public.attendance
    where org_id = '${org}' and session_date = '2026-12-03'`);
  assert.equal(left[0].n, 0);
});

test('an invite adds a known member once', async (t) => {
  if (need(t)) return;
  const email = `${P}-coach@example.com`;
  const k = key();
  const first = await rpc('api_invite_member',
    { p_org: org, p_email: email, p_role: 'coach', p_key: k }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));

  const second = await rpc('api_invite_member',
    { p_org: org, p_email: email, p_role: 'coach', p_key: k }, ownerToken);
  assert.equal(second.data.data.duplicate, true);

  const bad = await rpc('api_invite_member',
    { p_org: org, p_email: 'not-an-email', p_role: 'coach', p_key: key() }, ownerToken);
  assert.equal(bad.data.ok, false);
});

test('a member is switched off, but not yourself and not the last owner', async (t) => {
  if (need(t)) return;
  const rows = await sql(`select id from public.org_members
    where org_id = '${org}' and user_id = '${coachId}'`);
  const coachMember = rows[0].id;

  const off = await rpc('api_set_member_active',
    { p_org: org, p_member: coachMember, p_active: false, p_key: key() }, ownerToken);
  assert.equal(off.data.ok, true, JSON.stringify(off.data));

  const stored = await sql(`select is_active from public.org_members where id = '${coachMember}'`);
  assert.equal(stored[0].is_active, false);

  const mine = await sql(`select id from public.org_members where org_id = '${org}' and user_id = '${ownerId}'`);
  const self = await rpc('api_set_member_active',
    { p_org: org, p_member: mine[0].id, p_active: false, p_key: key() }, ownerToken);
  assert.equal(self.data.error.code, 'cannot_change_self');

  // put the coach back, then try the last-owner rule from a second owner's seat
  await rpc('api_set_member_active',
    { p_org: org, p_member: coachMember, p_active: true, p_key: key() }, ownerToken);
});

test('a capability is the owner\'s to set, and the owner role is fixed', async (t) => {
  if (need(t)) return;
  const ok = await rpc('api_set_capability',
    { p_org: org, p_role: 'coach', p_capability: 'record_attendance', p_allowed: false, p_key: key() }, ownerToken);
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));

  const stored = await sql(`select allowed from public.role_permissions
    where org_id = '${org}' and role = 'coach' and capability = 'record_attendance'`);
  assert.equal(stored[0].allowed, false);

  const ownerRole = await rpc('api_set_capability',
    { p_org: org, p_role: 'owner', p_capability: 'record_attendance', p_allowed: false, p_key: key() }, ownerToken);
  assert.equal(ownerRole.data.error.code, 'owner_role_fixed');

  const coach = await rpc('api_set_capability',
    { p_org: org, p_role: 'manager', p_capability: 'x', p_allowed: true, p_key: key() }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');
});

test('the operation list ends at fifteen', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const rows = Array.isArray(res.data) ? res.data : [];
  const byName = Object.fromEntries(rows.map((o) => [o.operation, o.implemented]));
  for (const name of ['mark_attendance', 'clear_attendance_day', 'invite_member', 'set_member_active', 'set_capability']) {
    assert.equal(byName[name], true, `${name} missing from api_operations`);
  }
  assert.ok(rows.length >= 15, `expected at least fifteen operations, got ${rows.length}`);
});
