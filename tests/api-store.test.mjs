// The store's products on the shared contract.
//
// Adding a product, editing it and archiving it used to be written straight at
// the table. Each is now a call: validated, audited, idempotent on its key.
//
// Run:  node --test tests/

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  configured, sql, createUser, signIn, rest, rpc, cleanup, makeOrg, addMember, PASSWORD, stamp,
} from './lib/harness.mjs';

const P = `qa-store-${stamp}`;
let ownerId;
let org;
let ownerToken;
let coachToken;
let productId;

const key = () => `qa-${stamp}-${Math.random().toString(36).slice(2, 12)}`;

before(async () => {
  if (!configured) return;
  await cleanup(P);
  ownerId = await createUser(`${P}-owner@example.com`, PASSWORD);
  const coachId = await createUser(`${P}-coach@example.com`, PASSWORD);
  org = await makeOrg({ slug: `${P}-a`, ownerId, name: 'Store Club' });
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

test('a product is added through the layer and leaves an audit row', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_add_product', {
    p_org: org, p_name: 'Goggles', p_name_en: 'Goggles', p_image_url: null,
    p_price: 250, p_stock: 10, p_low_stock_at: 3, p_key: key(),
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));
  productId = res.data.data.product_id;

  const rows = await sql(`select name, price::text p, stock, low_stock_at, is_active, created_by
                           from public.products where id = '${productId}'`);
  assert.equal(rows[0].name, 'Goggles');
  assert.equal(rows[0].p, '250.00');
  assert.equal(rows[0].stock, 10);
  assert.equal(rows[0].is_active, true);
  assert.equal(rows[0].created_by, ownerId);

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'product_added' and entity_id = '${productId}'`);
  assert.equal(audit[0].n, 1);
});

test('a product that could not be sold is refused and nothing lands', async (t) => {
  if (need(t)) return;
  const badPrice = await rpc('api_add_product', {
    p_org: org, p_name: 'Cap', p_price: -5, p_stock: 1, p_low_stock_at: 1, p_key: key(),
  }, ownerToken);
  assert.equal(badPrice.data.error.code, 'bad_price');

  const badStock = await rpc('api_add_product', {
    p_org: org, p_name: 'Cap', p_price: 100, p_stock: -1, p_low_stock_at: 1, p_key: key(),
  }, ownerToken);
  assert.equal(badStock.data.error.code, 'bad_stock');

  const shortName = await rpc('api_add_product', {
    p_org: org, p_name: 'C', p_price: 100, p_stock: 1, p_low_stock_at: 1, p_key: key(),
  }, ownerToken);
  assert.equal(shortName.data.error.code, 'name_too_short');

  const twice = await rpc('api_add_product', {
    p_org: org, p_name: 'Goggles', p_price: 250, p_stock: 1, p_low_stock_at: 3, p_key: key(),
  }, ownerToken);
  assert.equal(twice.data.error.code, 'product_exists');

  const coach = await rpc('api_add_product', {
    p_org: org, p_name: 'Cap', p_price: 100, p_stock: 1, p_low_stock_at: 1, p_key: key(),
  }, coachToken);
  assert.notEqual(coach.data && coach.data.ok, true, 'a coach must not fill the shelf');

  const rows = await sql(`select count(*)::int n from public.products where org_id = '${org}'`);
  assert.equal(rows[0].n, 1);
});

test('a product edit goes through the layer, field by field', async (t) => {
  if (need(t)) return;
  const k = key();
  const res = await rpc('api_update_product', {
    p_org: org, p_product: productId, p_patch: { price: 275, stock: 6 }, p_key: k,
  }, ownerToken);
  assert.equal(res.data.ok, true, JSON.stringify(res.data));

  const rows = await sql(`select price::text p, stock, updated_at > created_at as touched from public.products where id = '${productId}'`);
  assert.equal(rows[0].p, '275.00');
  assert.equal(rows[0].stock, 6);
  assert.equal(rows[0].touched, true);

  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'product_updated' and entity_id = '${productId}'`);
  assert.equal(audit[0].n, 1);

  const again = await rpc('api_update_product', {
    p_org: org, p_product: productId, p_patch: { price: 275, stock: 6 }, p_key: k,
  }, ownerToken);
  assert.equal(again.data.data.duplicate, true);

  const offList = await rpc('api_update_product', {
    p_org: org, p_product: productId, p_patch: { is_active: false }, p_key: key(),
  }, ownerToken);
  assert.equal(offList.data.error.code, 'field_not_allowed');

  const badPrice = await rpc('api_update_product', {
    p_org: org, p_product: productId, p_patch: { price: -1 }, p_key: key(),
  }, ownerToken);
  assert.equal(badPrice.data.error.code, 'bad_price');
});

test('a product is archived and restored through the switch', async (t) => {
  if (need(t)) return;
  const off = await rpc('api_set_active', {
    p_org: org, p_kind: 'product', p_entity: productId, p_active: false, p_key: key(),
  }, ownerToken);
  assert.equal(off.data.ok, true, JSON.stringify(off.data));

  const rows = await sql(`select is_active, archived_at is not null as archived from public.products where id = '${productId}'`);
  assert.equal(rows[0].is_active, false);
  assert.equal(rows[0].archived, true);
  const audit = await sql(`select count(*)::int n from public.audit_events
                            where org_id = '${org}' and action = 'product_deactivated' and entity_id = '${productId}'`);
  assert.equal(audit[0].n, 1);

  const on = await rpc('api_set_active', {
    p_org: org, p_kind: 'product', p_entity: productId, p_active: true, p_key: key(),
  }, ownerToken);
  assert.equal(on.data.ok, true, JSON.stringify(on.data));
  const back = await sql(`select is_active, archived_at is null as cleared from public.products where id = '${productId}'`);
  assert.equal(back[0].is_active, true);
  assert.equal(back[0].cleared, true);
});

test('the operation list shows the store operations', async (t) => {
  if (need(t)) return;
  const res = await rpc('api_operations', {}, ownerToken);
  const names = res.data.map((r) => r.operation);
  for (const op of ['add_product', 'update_product', 'set_active', 'record_sale']) {
    assert.ok(names.includes(op), `missing operation ${op}`);
    assert.ok(res.data.find((r) => r.operation === op).implemented, `${op} is not implemented`);
  }
});
