// The passport's assessments on the shared contract.
//
// A time and a skill rating used to be inserted straight at the tables. Each is
// now a call: the stroke, the distance, the time, the stars and the date are
// checked, the coach who entered it is stamped on the row, and the change is
// audited.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-ass-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;
let swimmerId;
let ownerUserId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;
const today = new Date().toISOString().slice(0, 10);

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Assess Club' });
  await addMember(org, coachId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);
  ownerUserId = ownerId;
  const sw = await rest('swimmers', {
    token: ownerToken, method: 'POST', prefer: 'return=representation',
    body: { org_id: org, full_name: 'Assess Swimmer' },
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

const addMark = (over, token) => rpc('api_add_mark', {
  p_org: org, p_swimmer: swimmerId, p_stroke: 'free', p_distance_m: 50, p_seconds: 42.5,
  p_recorded_on: today, p_kind: 'trial', p_meet_name: null, p_note: null,
  p_key: key(), ...over,
}, token || ownerToken);

test('a time goes through the layer, stamped and audited', async (t) => {
  if (need(t)) return;
  const res = await addMark({});
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.seconds, 42.5);

  const rows = await sql(`select stroke, distance_m, seconds::text s, kind, recorded_by, recorded_on::text d
                           from public.swim_marks where swimmer_id = '${swimmerId}'`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].stroke, 'free');
  assert.equal(rows[0].distance_m, 50);
  assert.equal(rows[0].s, '42.50');
  assert.equal(rows[0].recorded_by, ownerUserId);
  assert.equal(rows[0].d, today);

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'mark_added'`);
  assert.equal(audit[0].n, 1);

  // a coach enters times only when the club allows that role to: the layer asks
  // the same capability the screens do
  const coach = await addMark({ p_distance_m: 100, p_seconds: 95 }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach without the swimmers capability must not enter times');

  await rpc('api_set_capability', {
    p_org: org, p_role: 'coach', p_capability: 'swimmers', p_allowed: true, p_key: key(),
  }, ownerToken);
  const allowed = await addMark({ p_distance_m: 100, p_seconds: 95 }, coachToken);
  assert.equal(allowed.data.ok, true, JSON.stringify(allowed.data));
});

test('a time that could not be swum is refused and nothing lands', async (t) => {
  if (need(t)) return;
  const badStroke = await addMark({ p_stroke: 'dolphin' });
  assert.equal(badStroke.data.error.code, 'bad_stroke');

  const badDistance = await addMark({ p_distance_m: 0 });
  assert.equal(badDistance.data.error.code, 'bad_distance');

  const badTime = await addMark({ p_seconds: -1 });
  assert.equal(badTime.data.error.code, 'bad_time');

  const future = await addMark({ p_recorded_on: '2099-01-01' });
  assert.equal(future.data.error.code, 'bad_date');

  const badKind = await addMark({ p_kind: 'training' });
  assert.equal(badKind.data.error.code, 'bad_kind');

  const stranger = await addMark({ p_swimmer: '00000000-0000-0000-0000-000000000000' });
  assert.equal(stranger.data.error.code, 'swimmer_not_found');

  const rows = await sql(`select count(*)::int n from public.swim_marks where swimmer_id = '${swimmerId}'`);
  assert.equal(rows[0].n, 2, 'only the two good marks exist');
});

test('a skill rating goes through the layer with its stars checked', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_add_skill_rating', {
    p_org: org, p_swimmer: swimmerId, p_skill: 'back', p_stars: 4,
    p_assessed_on: today, p_note: 'steady', p_key: key(),
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));

  const rows = await sql(`select skill, stars, assessed_by from public.skill_ratings where swimmer_id = '${swimmerId}'`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].skill, 'back');
  assert.equal(rows[0].stars, 4);
  assert.equal(rows[0].assessed_by, ownerUserId);

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'skill_rated'`);
  assert.equal(audit[0].n, 1);

  const badStars = await rpc('api_add_skill_rating', {
    p_org: org, p_swimmer: swimmerId, p_skill: 'back', p_stars: 9, p_assessed_on: today, p_note: null, p_key: key(),
  }, ownerToken);
  assert.equal(badStars.data.error.code, 'bad_stars');

  const badSkill = await rpc('api_add_skill_rating', {
    p_org: org, p_swimmer: swimmerId, p_skill: 'diving', p_stars: 3, p_assessed_on: today, p_note: null, p_key: key(),
  }, ownerToken);
  assert.equal(badSkill.data.error.code, 'bad_skill');
});

test('the operation list shows the assessment operations', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const names = res.data.map((r) => r.operation);
  for (const op of ['add_mark', 'add_skill_rating']) {
    assert.ok(names.includes(op), `missing operation ${op}`);
    assert.ok(res.data.find((r) => r.operation === op).implemented, `${op} is not implemented`);
  }
});
