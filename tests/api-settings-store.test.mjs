// Phase 2 — settings and the store on the shared contract.
//
// Settings: one whitelist, checked on the server. Store: the existing store_sell
// wrapped in the envelope, with the key reserved before the work so a retry
// cannot sell twice.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-set-${stamp}`;
let org;
let ownerToken;
let coachToken;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  const ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Settings Club' });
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

const settings = (patch, token = ownerToken, k = key()) =>
  rpc('api_update_settings', { p_org: org, p_patch: patch, p_key: k }, token);

test('settings change through the whitelist, and nothing outside it', async (t) => {
  if (need(t)) return;
  const ok = await settings({ name: 'Settings Club', tax_rate: 14, session_minutes: 50 });
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));

  const row = await sql(`select name, tax_rate, session_minutes from public.organizations where id = '${org}'`);
  assert.equal(row[0].name, 'Settings Club');
  assert.equal(Number(row[0].tax_rate), 14);
  assert.equal(row[0].session_minutes, 50);

  const unknown = await settings({ not_a_field: 1 });
  assert.equal(unknown.data.error.code, 'invalid_field');

  const suspension = await settings({ suspended_at: new Date().toISOString() });
  assert.equal(suspension.data.error.code, 'invalid_field', 'suspension is the platform admin\'s, not the club\'s');

  const badMinutes = await settings({ session_minutes: 600 });
  assert.equal(badMinutes.data.error.code, 'invalid_session_minutes');

  const coach = await settings({ name: 'Coach Club' }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');

  const still = await sql(`select name from public.organizations where id = '${org}'`);
  assert.equal(still[0].name, 'Settings Club');
});

test('the slug follows its own rules, and only the owner may change it', async (t) => {
  if (need(t)) return;
  const bad = await settings({ slug: 'Not A Slug!' });
  assert.equal(bad.data.error.code, 'org_slug_invalid');

  const tooShort = await settings({ slug: 'ab' });
  assert.equal(tooShort.data.error.code, 'org_slug_invalid');

  const fresh = `qa-club-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
  const ok = await settings({ slug: fresh });
  assert.equal(ok.data.ok, true, JSON.stringify(ok.data));
  const row = await sql(`select slug from public.organizations where id = '${org}'`);
  assert.equal(row[0].slug, fresh);

  // a slug another club already holds is refused
  const other = await sql(`select slug from public.organizations where id <> '${org}' limit 1`);
  if (other.length) {
    const taken = await settings({ slug: other[0].slug });
    assert.equal(taken.data.error.code, 'org_slug_taken');
  }

  const coach = await settings({ slug: `qa-coach-${stamp}` }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed', 'a coach cannot reach settings at all');
});

test('the same settings key does not apply twice', async (t) => {
  if (need(t)) return;
  const k = key();
  const first = await settings({ tax_label: 'VAT' }, ownerToken, k);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  const second = await settings({ tax_label: 'VAT' }, ownerToken, k);
  assert.equal(second.data.data.duplicate, true);
});

test('a sale writes the sale, the payment and the stock move', async (t) => {
  if (need(t)) return;
  const prod = await sql(`insert into public.products (org_id, name, price, stock)
    values ('${org}', 'Goggles', 250, 10) returning id`);
  const productId = prod[0].id;

  const sale = await rpc('api_record_sale',
    { p_org: org, p_product: productId, p_qty: 2, p_method: 'cash', p_key: key() }, ownerToken);
  assert.equal(sale.data.ok, true, JSON.stringify(sale.data));

  const stock = await sql(`select stock from public.products where id = '${productId}'`);
  assert.equal(stock[0].stock, 8);
  const sales = await sql(`select count(*)::int as n, sum(total)::numeric as total
    from public.store_sales where org_id = '${org}'`);
  assert.equal(sales[0].n, 1);
  assert.equal(Number(sales[0].total), 500);
  const pay = await sql(`select count(*)::int as n from public.payments where org_id = '${org}' and reference = 'STORE'`);
  assert.equal(pay[0].n, 1);
});

test('a retried sale sells once', async (t) => {
  if (need(t)) return;
  const prod = await sql(`insert into public.products (org_id, name, price, stock)
    values ('${org}', 'Cap', 100, 5) returning id`);
  const productId = prod[0].id;
  const k = key();

  const first = await rpc('api_record_sale',
    { p_org: org, p_product: productId, p_qty: 1, p_method: 'cash', p_key: k }, ownerToken);
  const second = await rpc('api_record_sale',
    { p_org: org, p_product: productId, p_qty: 1, p_method: 'cash', p_key: k }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  assert.equal(second.data.data.duplicate, true);

  const rows = await sql(`select count(*)::int as n from public.store_sales
    where org_id = '${org}' and product_id = '${productId}'`);
  assert.equal(rows[0].n, 1);
  const stock = await sql(`select stock from public.products where id = '${productId}'`);
  assert.equal(stock[0].stock, 4);
});

test('a sale beyond the stock is refused and writes nothing', async (t) => {
  if (need(t)) return;
  const prod = await sql(`insert into public.products (org_id, name, price, stock)
    values ('${org}', 'Kickboard', 300, 1) returning id`);
  const productId = prod[0].id;

  const tooMany = await rpc('api_record_sale',
    { p_org: org, p_product: productId, p_qty: 3, p_method: 'cash', p_key: key() }, ownerToken);
  assert.equal(tooMany.data.ok, false);
  assert.equal(tooMany.data.error.code, 'store_no_stock');

  const rows = await sql(`select count(*)::int as n from public.store_sales
    where org_id = '${org}' and product_id = '${productId}'`);
  assert.equal(rows[0].n, 0);
  const stock = await sql(`select stock from public.products where id = '${productId}'`);
  assert.equal(stock[0].stock, 1);

  const coach = await rpc('api_record_sale',
    { p_org: org, p_product: productId, p_qty: 1, p_method: 'cash', p_key: key() }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');
});

test('the first branch is created once, and the same key does not create two', async (t) => {
  if (need(t)) return;
  const k = key();
  const first = await rpc('api_add_branch',
    { p_org: org, p_name: 'Heliopolis', p_phone: '0223456789', p_key: k }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  assert.equal(first.data.data.name, 'Heliopolis');
  assert.equal(first.data.data.duplicate, false);

  const again = await rpc('api_add_branch',
    { p_org: org, p_name: 'Heliopolis', p_phone: '0223456789', p_key: k }, ownerToken);
  assert.equal(again.data.data.duplicate, true);
  const rows = await sql(`select count(*)::int n from public.branches where org_id = '${org}'`);
  assert.equal(rows[0].n, 1, 'a retried tap must not add a second branch');

  // a different key naming the same branch is refused, not duplicated
  const twin = await rpc('api_add_branch',
    { p_org: org, p_name: 'heliopolis', p_phone: null, p_key: key() }, ownerToken);
  assert.equal(twin.data.ok, false);
  assert.equal(twin.data.error.code, 'branch_exists');

  const short = await rpc('api_add_branch', { p_org: org, p_name: 'H', p_phone: null, p_key: key() }, ownerToken);
  assert.equal(short.data.error.code, 'name_too_short');

  const coach = await rpc('api_add_branch',
    { p_org: org, p_name: 'Maadi', p_phone: null, p_key: key() }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');
});

test('a package is created once, and the refusals are coded', async (t) => {
  if (need(t)) return;
  const k = key();
  const first = await rpc('api_add_package',
    { p_org: org, p_name: 'Twelve Sessions', p_sessions: 12, p_price: 1500, p_validity_days: 45, p_key: k }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  assert.equal(first.data.data.sessions_count, 12);
  assert.equal(first.data.data.duplicate, false);

  const again = await rpc('api_add_package',
    { p_org: org, p_name: 'Twelve Sessions', p_sessions: 12, p_price: 1500, p_validity_days: 45, p_key: k }, ownerToken);
  assert.equal(again.data.data.duplicate, true);
  const rows = await sql(`select count(*)::int n from public.packages where org_id = '${org}'`);
  assert.equal(rows[0].n, 1, 'a retried tap must not add a second package');

  const twin = await rpc('api_add_package',
    { p_org: org, p_name: 'twelve sessions', p_sessions: 8, p_price: 900, p_validity_days: null, p_key: key() }, ownerToken);
  assert.equal(twin.data.error.code, 'package_exists');

  const zero = await rpc('api_add_package',
    { p_org: org, p_name: 'Zero', p_sessions: 0, p_price: 100, p_validity_days: null, p_key: key() }, ownerToken);
  assert.equal(zero.data.error.code, 'bad_sessions');

  const coach = await rpc('api_add_package',
    { p_org: org, p_name: 'Coach Pack', p_sessions: 4, p_price: 400, p_validity_days: null, p_key: key() }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');
});

test('a group and its time are created together, and the refusals are coded', async (t) => {
  if (need(t)) return;
  const branches = await sql(`select id from public.branches where org_id = '${org}' limit 1`);
  assert.ok(branches[0], 'the branch test above created one');
  const branch = branches[0].id;

  const k = key();
  const first = await rpc('api_add_group', {
    p_org: org, p_name: 'Dolphins', p_branch: branch, p_capacity: 12,
    p_day: 1, p_start: '16:00', p_end: '17:00', p_key: k,
  }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  assert.equal(first.data.data.name, 'Dolphins');
  assert.equal(first.data.data.duplicate, false);

  const groups = await sql(`select count(*)::int n from public.groups where org_id = '${org}'`);
  assert.equal(groups[0].n, 1);
  const slots = await sql(`select count(*)::int n from public.group_sessions where org_id = '${org}'`);
  assert.equal(slots[0].n, 1, 'the group must come with its weekly time');

  const again = await rpc('api_add_group', {
    p_org: org, p_name: 'Dolphins', p_branch: branch, p_capacity: 12,
    p_day: 1, p_start: '16:00', p_end: '17:00', p_key: k,
  }, ownerToken);
  assert.equal(again.data.data.duplicate, true);
  const after = await sql(`select count(*)::int n from public.groups where org_id = '${org}'`);
  assert.equal(after[0].n, 1, 'a retried tap must not add a second group');

  const twin = await rpc('api_add_group', {
    p_org: org, p_name: 'dolphins', p_branch: branch, p_capacity: 8,
    p_day: 2, p_start: '10:00', p_end: '11:00', p_key: key(),
  }, ownerToken);
  assert.equal(twin.data.error.code, 'group_exists');

  const backwards = await rpc('api_add_group', {
    p_org: org, p_name: 'Sharks', p_branch: branch, p_capacity: 8,
    p_day: 2, p_start: '17:00', p_end: '16:00', p_key: key(),
  }, ownerToken);
  assert.equal(backwards.data.error.code, 'bad_time');

  const coach = await rpc('api_add_group', {
    p_org: org, p_name: 'Coach Group', p_branch: branch, p_capacity: 8,
    p_day: 3, p_start: '10:00', p_end: '11:00', p_key: key(),
  }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');

  const noTime = await sql(`select count(*)::int n from public.group_sessions where org_id = '${org}'`);
  assert.equal(noTime[0].n, 1, 'the refused calls must not leave slots behind');
});

test('the groups screen creates a group with its level and coach, edits its time, and deletes it', async (t) => {
  if (need(t)) return;
  const branches = await sql(`select id from public.branches where org_id = '${org}' limit 1`);
  const branch = branches[0].id;

  const created = await rpc('api_add_group_full', {
    p_org: org, p_name: 'Sharks', p_branch: branch, p_capacity: 10, p_level: 'A',
    p_coach: null, p_day: 3, p_start: '18:00', p_end: '19:00', p_key: key(),
  }, ownerToken);
  assert.equal(created.data.ok, true, JSON.stringify(created.data));
  const groupId = created.data.data.group_id;
  const slotId = created.data.data.slot_id;
  assert.ok(groupId && slotId, 'the group and its time are created together');

  const level = await sql(`select level from public.groups where id = '${groupId}'`);
  assert.equal(level[0].level, 'A');

  // edit that time
  const edited = await rpc('api_edit_slot', {
    p_org: org, p_slot: slotId, p_day: 4, p_start: '19:00', p_end: '20:30', p_key: key(),
  }, ownerToken);
  assert.equal(edited.data.ok, true, JSON.stringify(edited.data));
  const slot = await sql(`select day_of_week, to_char(starts_at,'HH24:MI') s, to_char(ends_at,'HH24:MI') e
                            from public.group_sessions where id = '${slotId}'`);
  assert.equal(Number(slot[0].day_of_week), 4);
  assert.equal(slot[0].s, '19:00');
  assert.equal(slot[0].e, '20:30');

  // a backwards time is refused and changes nothing
  const backwards = await rpc('api_edit_slot', {
    p_org: org, p_slot: slotId, p_day: 4, p_start: '21:00', p_end: '20:00', p_key: key(),
  }, ownerToken);
  assert.equal(backwards.data.error.code, 'bad_time');

  // delete it
  const removed = await rpc('api_delete_slot', { p_org: org, p_slot: slotId, p_key: key() }, ownerToken);
  assert.equal(removed.data.ok, true, JSON.stringify(removed.data));
  const left = await sql(`select count(*)::int n from public.group_sessions where id = '${slotId}'`);
  assert.equal(left[0].n, 0);

  const gone = await rpc('api_delete_slot', { p_org: org, p_slot: slotId, p_key: key() }, ownerToken);
  assert.equal(gone.data.error.code, 'slot_not_found');

  const coach = await rpc('api_add_group_full', {
    p_org: org, p_name: 'Coach Made', p_branch: branch, p_capacity: 5, p_level: null,
    p_coach: null, p_day: null, p_start: null, p_end: null, p_key: key(),
  }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');
});

test('a swimmer is added once, edited, moved into a group, taken out, and deleted', async (t) => {
  if (need(t)) return;
  const branches = await sql(`select id from public.branches where org_id = '${org}' limit 1`);
  const branch = branches[0].id;
  const groups = await sql(`select id from public.groups where org_id = '${org}' limit 1`);
  const group = groups[0].id;

  const k = key();
  const first = await rpc('api_add_swimmer', {
    p_org: org, p_name: 'Nour Adel', p_birth: '2015-04-02', p_gender: 'female', p_level: 'B',
    p_branch: branch, p_group: group, p_key: k,
  }, ownerToken);
  assert.equal(first.data.ok, true, JSON.stringify(first.data));
  const swimmer = first.data.data.swimmer_id;
  assert.equal(first.data.data.duplicate, false);

  const again = await rpc('api_add_swimmer', {
    p_org: org, p_name: 'Nour Adel', p_birth: '2015-04-02', p_gender: 'female', p_level: 'B',
    p_branch: branch, p_group: group, p_key: k,
  }, ownerToken);
  assert.equal(again.data.data.duplicate, true);
  const rows = await sql(`select count(*)::int n from public.swimmers where org_id = '${org}' and full_name = 'Nour Adel'`);
  assert.equal(rows[0].n, 1, 'a retried tap must not add a second swimmer');

  const inGroup = await sql(`select count(*)::int n from public.group_members
                              where org_id = '${org}' and swimmer_id = '${swimmer}' and left_on is null`);
  assert.equal(inGroup[0].n, 1, 'the group it was added with is open');

  const edited = await rpc('api_update_swimmer', {
    p_org: org, p_swimmer: swimmer, p_patch: { full_name: 'Nour Adel Hassan', level: 'C' }, p_key: key(),
  }, ownerToken);
  assert.equal(edited.data.ok, true, JSON.stringify(edited.data));
  const row = await sql(`select full_name, level from public.swimmers where id = '${swimmer}'`);
  assert.equal(row[0].full_name, 'Nour Adel Hassan');
  assert.equal(row[0].level, 'C');

  const offList = await rpc('api_update_swimmer', {
    p_org: org, p_swimmer: swimmer, p_patch: { org_id: org }, p_key: key(),
  }, ownerToken);
  assert.equal(offList.data.error.code, 'field_not_allowed');

  const badGender = await rpc('api_update_swimmer', {
    p_org: org, p_swimmer: swimmer, p_patch: { gender: 'x' }, p_key: key(),
  }, ownerToken);
  assert.equal(badGender.data.error.code, 'bad_gender');

  const left = await rpc('api_set_swimmer_group', {
    p_org: org, p_swimmer: swimmer, p_group: group, p_join: false, p_key: key(),
  }, ownerToken);
  assert.equal(left.data.ok, true, JSON.stringify(left.data));
  const closed = await sql(`select count(*)::int n from public.group_members
                             where swimmer_id = '${swimmer}' and left_on is not null`);
  assert.equal(closed[0].n, 1);

  const leftAgain = await rpc('api_set_swimmer_group', {
    p_org: org, p_swimmer: swimmer, p_group: group, p_join: false, p_key: key(),
  }, ownerToken);
  assert.equal(leftAgain.data.error.code, 'not_in_group');

  const back = await rpc('api_set_swimmer_group', {
    p_org: org, p_swimmer: swimmer, p_group: group, p_join: true, p_key: key(),
  }, ownerToken);
  assert.equal(back.data.ok, true);
  const open = await sql(`select count(*)::int n from public.group_members
                           where swimmer_id = '${swimmer}' and left_on is null`);
  assert.equal(open[0].n, 1);

  const gone = await rpc('api_delete_swimmer', { p_org: org, p_swimmer: swimmer, p_key: key() }, ownerToken);
  assert.equal(gone.data.ok, true, JSON.stringify(gone.data));
  const left0 = await sql(`select count(*)::int n from public.swimmers where id = '${swimmer}'`);
  assert.equal(left0[0].n, 0);

  const coach = await rpc('api_add_swimmer', {
    p_org: org, p_name: 'Coach Made', p_birth: null, p_gender: null, p_level: null,
    p_branch: branch, p_group: null, p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not add a swimmer');
});

test('a branch is edited through the whitelist and its week is replaced in one call', async (t) => {
  if (need(t)) return;
  const branches = await sql(`select id, name from public.branches where org_id = '${org}' limit 1`);
  const branch = branches[0].id;

  const edited = await rpc('api_update_branch', {
    p_org: org, p_branch: branch,
    p_patch: { name: 'Heliopolis Branch', phone: '0223456789' }, p_key: key(),
  }, ownerToken);
  assert.equal(edited.data.ok, true, JSON.stringify(edited.data));
  const row = await sql(`select name, phone from public.branches where id = '${branch}'`);
  assert.equal(row[0].name, 'Heliopolis Branch');
  assert.equal(row[0].phone, '0223456789');

  const offList = await rpc('api_update_branch', {
    p_org: org, p_branch: branch, p_patch: { org_id: org }, p_key: key(),
  }, ownerToken);
  assert.equal(offList.data.error.code, 'field_not_allowed');

  const hours = [
    { weekday: 0, opens_at: '09:00', closes_at: '21:00' },
    { weekday: 1, opens_at: '09:00', closes_at: '21:00' },
    { weekday: 2, opens_at: '10:00', closes_at: '18:00' },
  ];
  const saved = await rpc('api_set_branch_hours', {
    p_org: org, p_branch: branch, p_rows: hours, p_key: key(),
  }, ownerToken);
  assert.equal(saved.data.ok, true, JSON.stringify(saved.data));
  assert.equal(saved.data.data.days, 3);
  const stored = await sql(`select count(*)::int n from public.branch_hours where branch_id = '${branch}'`);
  assert.equal(stored[0].n, 3);

  // a bad week is refused whole and the old week stays
  const bad = await rpc('api_set_branch_hours', {
    p_org: org, p_branch: branch,
    p_rows: [{ weekday: 3, opens_at: '20:00', closes_at: '19:00' }], p_key: key(),
  }, ownerToken);
  assert.equal(bad.data.error.code, 'bad_time');
  const stillThere = await sql(`select count(*)::int n from public.branch_hours where branch_id = '${branch}'`);
  assert.equal(stillThere[0].n, 3, 'a refused week must not wipe the one on file');

  // the same key twice is the same write
  const k = key();
  const one = await rpc('api_set_branch_hours', {
    p_org: org, p_branch: branch,
    p_rows: [{ weekday: 5, opens_at: '08:00', closes_at: '12:00' }], p_key: k,
  }, ownerToken);
  const two = await rpc('api_set_branch_hours', {
    p_org: org, p_branch: branch,
    p_rows: [{ weekday: 5, opens_at: '08:00', closes_at: '12:00' }], p_key: k,
  }, ownerToken);
  assert.equal(two.data.data.duplicate, true);
  assert.equal(one.data.data.days, 1);

  const coach = await rpc('api_update_branch', {
    p_org: org, p_branch: branch, p_patch: { name: 'Coach Branch' }, p_key: key(),
  }, coachToken);
  assert.equal(coach.data.error.code, 'not_allowed');
});

test('the operation list ends at ten', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const rows = Array.isArray(res.data) ? res.data : [];
  const byName = Object.fromEntries(rows.map((o) => [o.operation, o.implemented]));
  for (const name of ['update_settings', 'record_sale', 'add_branch', 'add_package', 'add_group', 'add_group_full', 'edit_slot', 'delete_slot', 'add_swimmer', 'update_swimmer', 'delete_swimmer', 'set_swimmer_group', 'update_branch', 'set_branch_hours']) {
    assert.equal(byName[name], true, `${name} missing from api_operations`);
  }
  assert.ok(rows.length >= 10, `expected at least ten operations, got ${rows.length}`);
});
