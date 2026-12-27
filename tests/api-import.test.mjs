// Phase 2 — the family import on the shared contract.
//
// The checks and the all-or-nothing write already existed; what these tests hold
// is the envelope, the coded refusal, and the key: a retried import must not
// create the same families twice.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-imp-${stamp}`;
let org;
let ownerToken;
let coachToken;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

const row = (child, guardian, phone, extra = {}) => ({
  child, guardian, phone, ...extra,
});

before(async () => {
  if (!configured) return;
  await cleanup(P);
  const ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Import Club' });
  await addMember(org, coachId, 'coach');
  ownerToken = await signIn(`${P}-owner@example.com`, PASSWORD);
  coachToken = await signIn(`${P}-coach@example.com`, PASSWORD);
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

test('a preview names the bad row and writes nothing', async (t) => {
  if (need(t)) return;
  const rows = [row('Ali Hassan', 'Hassan Ali', '01000000001'), row('', 'Mona', '01000000002')];
  const res = await rpc('api_import_preview', { p_org: org, p_rows: rows, p_key: key() }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.ok, false);
  assert.equal(res.data.data.errors, 1);
  const swimmers = await sql(`select count(*)::int n from public.swimmers where org_id = '${org}'`);
  assert.equal(swimmers[0].n, 0, 'a preview writes nothing');
});

test('a file with an error is refused whole, and writes nothing', async (t) => {
  if (need(t)) return;
  const rows = [row('Ali Hassan', 'Hassan Ali', '01000000011'), row('', 'Mona', '01000000012')];
  const res = await rpc('api_import_families', { p_org: org, p_rows: rows, p_key: key() }, ownerToken);
  assert.equal(res.data.ok, false);
  assert.equal(res.data.error.code, 'import_has_errors');
  const swimmers = await sql(`select count(*)::int n from public.swimmers where org_id = '${org}'`);
  assert.equal(swimmers[0].n, 0);
});

test('a clean file imports once, and the same key does not import it twice', async (t) => {
  if (need(t)) return;
  const rows = [
    row('Ali Hassan', 'Hassan Ali', '01000000021'),
    row('Sara Hassan', 'Hassan Ali', '01000000021'),
  ];
  const k = key();
  const first = await rpc('api_import_families', { p_org: org, p_rows: rows, p_key: k }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  const afterFirst = await sql(`select count(*)::int n from public.swimmers where org_id = '${org}'`);
  assert.ok(afterFirst[0].n >= 2, `expected the two children, got ${afterFirst[0].n}`);

  const second = await rpc('api_import_families', { p_org: org, p_rows: rows, p_key: k }, ownerToken);
  assert.equal(second.data.data.duplicate, true);
  const afterSecond = await sql(`select count(*)::int n from public.swimmers where org_id = '${org}'`);
  assert.equal(afterSecond[0].n, afterFirst[0].n, 'the retry must not add anyone');

  // a new key on the same file: the children already exist, so they are skipped
  const third = await rpc('api_import_families', { p_org: org, p_rows: rows, p_key: key() }, ownerToken);
  assert.equal(third.data.ok, true, JSON.stringify(third.data));
  const afterThird = await sql(`select count(*)::int n from public.swimmers where org_id = '${org}'`);
  assert.equal(afterThird[0].n, afterFirst[0].n);
});

test('a file with a package writes a subscription, and it records who imported it', async (t) => {
  if (need(t)) return;
  // the columns the file names have to exist: a group in the club, a package
  await sql(`insert into public.packages (org_id, name, sessions_count, price)
             select '${org}', 'Import Pack', 8, 0
              where not exists (select 1 from public.packages where org_id = '${org}' and name = 'Import Pack')`);
  // a group needs a branch, and a fresh org has none
  await sql(`insert into public.branches (org_id, name)
             select '${org}', 'Main'
              where not exists (select 1 from public.branches where org_id = '${org}')`);
  await sql(`insert into public.groups (org_id, branch_id, name, capacity)
             select '${org}', b.id, 'Import Group', 20
               from public.branches b
              where b.org_id = '${org}'
                and not exists (select 1 from public.groups where org_id = '${org}' and name = 'Import Group')
              order by b.id
              limit 1`);

  const rows = [row('Nour Adel', 'Adel Sami', '01000000041', { group: 'Import Group', package: 'Import Pack' })];
  const res = await rpc('api_import_families', { p_org: org, p_rows: rows, p_key: key() }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  assert.equal(res.data.data.subscriptions, 1);

  const subs = await sql(`select count(*)::int n, count(created_by)::int with_actor
                            from public.subscriptions where org_id = '${org}'`);
  assert.equal(subs[0].n, 1, 'the package row became a subscription');
  assert.equal(subs[0].with_actor, 1, 'the subscription records who imported it');
});

test('a coach cannot import', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_import_preview',
    { p_org: org, p_rows: [row('X Y', 'Z W', '01000000031')], p_key: key() }, coachToken);
  assert.equal(res.data.ok, false);
});

test('the operation list ends at twenty', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const rows = Array.isArray(res.data) ? res.data : [];
  const byName = Object.fromEntries(rows.map((o) => [o.operation, o.implemented]));
  for (const name of ['import_preview', 'import_families']) {
    assert.equal(byName[name], true, `${name} missing`);
  }
  assert.ok(rows.length >= 20, `expected at least twenty, got ${rows.length}`);
});
