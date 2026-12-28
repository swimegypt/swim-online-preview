// Parent signup: a code from the club, a request, an admin's approval, and only then
// a swimmer's data. The rule these tests hold: before the approval no reply carries
// the swimmer — not the name, not the id, not the group.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sql, createUser, signIn, rest, configured } from './lib/harness.mjs';

const org = async () => (await sql('select id from organizations order by created_at limit 1'))[0].id;
const swimmer = async () => (await sql('select id, full_name from swimmers order by created_at limit 1'))[0];

async function rpc(token, fn, body) {
  const res = await fetch(`${process.env.SUPABASE_URL || `https://${process.env.SUPABASE_TEST_PROJECT_REF}.supabase.co`}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test('a parent registers, redeems a code, and sees nothing until an admin approves', { skip: !configured && 'staging not configured' }, async () => {
  const o = await org();
  const s = await swimmer();
  const stamp = Date.now();
  const code = 'TST' + String(stamp).slice(-5); // eight characters, the shape the club issues
  const pretty = `${code.slice(0, 4)}-${code.slice(4)}`;
  const parentEmail = `signup-${stamp}@aquanex.test`;
  const ownerEmail = `owner-${stamp}@aquanex.test`;
  // a parent who registers through the app carries the phone it asked for: it is the
  // parent's identifier and the number the admin calls back on
  const parentId = await createUser(parentEmail, 'Signup-Check-2026!', { full_name: 'Parent Check', phone: '0100 555 7788' });
  const ownerId = await createUser(ownerEmail, 'Signup-Check-2026!');

  try {
    await sql(`insert into org_members(org_id, user_id, role, full_name) values ('${o}','${ownerId}','owner','Owner Check')`);
    await sql(`insert into swimmer_link_codes(org_id, swimmer_id, code, expires_at)
               values ('${o}','${s.id}','${pretty}', now() + interval '30 days')`);

    const parent = await signIn(parentEmail, 'Signup-Check-2026!');
    const asked = await rpc(parent, 'request_guardian_link', { p_code: code.replace('-', ' ').toLowerCase() });
    assert.equal(asked.status, 200);
    assert.equal(asked.body.status, 'pending');
    // the reply carries the code and nothing about the swimmer
    const reply = JSON.stringify(asked.body);
    assert.ok(!reply.includes(s.id), 'no swimmer id in the reply');
    assert.ok(!reply.includes(s.full_name), 'no swimmer name in the reply');

    // the queue is read by an admin who has to be able to call the parent back
    const queued = await sql(`select phone from guardian_requests where user_id = '${parentId}' and status = 'pending'`);
    assert.equal(queued[0].phone, '0100 555 7788', 'the request carries the phone the parent signed up with');

    const state = await rpc(parent, 'my_link_state', {});
    assert.equal(state.body.state, 'pending');
    assert.ok(!JSON.stringify(state.body).includes(s.full_name), 'the waiting state names no swimmer');

    const wrong = await rpc(parent, 'request_guardian_link', { p_code: 'AAAA-AAAA' });
    assert.equal(wrong.status, 400);
    assert.match(String(wrong.body.message || ''), /invalid_code/);

    const owner = await signIn(ownerEmail, 'Signup-Check-2026!');
    const reqId = (await sql(`select id from guardian_requests where user_id = '${parentId}' and status = 'pending'`))[0].id;
    const ok = await rpc(owner, 'approve_guardian_link', { p_request: reqId, p_approve: true });
    assert.equal(ok.body.status, 'approved');

    const linked = await sql(`select count(*)::int as n from guardians g
      join org_members m on m.id = g.member_id
      where m.user_id = '${parentId}' and g.swimmer_id = '${s.id}'`);
    assert.equal(linked[0].n, 1, 'the approval writes the guardians row');
    const used = await sql(`select used_at is not null as used from swimmer_link_codes where code = '${pretty}'`);
    assert.equal(used[0].used, true, 'the code is spent');

    const after = await rpc(parent, 'my_link_state', {});
    assert.equal(after.body.state, 'linked');
  } finally {
    await sql(`delete from guardians where member_id in (select id from org_members where user_id in ('${parentId}','${ownerId}'))`);
    await sql(`delete from guardian_requests where user_id = '${parentId}'`);
    await sql(`delete from swimmer_link_codes where code = '${pretty}'`);
    await sql(`delete from guardian_link_attempts where user_id = '${parentId}'`);
    await sql(`delete from org_members where user_id in ('${parentId}','${ownerId}')`);
    await sql(`delete from auth.users where id in ('${parentId}','${ownerId}')`);
  }
});

test('a code that is not eight characters is refused before anything is written', { skip: !configured && 'staging not configured' }, async () => {
  const stamp = Date.now();
  const email = `short-${stamp}@aquanex.test`;
  const id = await createUser(email, 'Signup-Check-2026!');
  try {
    const token = await signIn(email, 'Signup-Check-2026!');
    const r = await rpc(token, 'request_guardian_link', { p_code: 'ABC' });
    assert.equal(r.status, 400);
    assert.match(String(r.body.message || ''), /invalid_code/);
    const n = await sql(`select count(*)::int as n from guardian_requests where user_id = '${id}'`);
    assert.equal(n[0].n, 0);
  } finally {
    await sql(`delete from guardian_link_attempts where user_id = '${id}'`);
    await sql(`delete from auth.users where id = '${id}'`);
  }
});

test('a request without a phone number is refused, not queued for the admin', { skip: !configured && 'staging not configured' }, async () => {
  const o = await org();
  const s = await swimmer();
  const stamp = Date.now();
  const code = 'NOP' + String(stamp).slice(-5);
  const pretty = `${code.slice(0, 4)}-${code.slice(4)}`;
  const email = `nophone-${stamp}@example.com`;
  const id = await createUser(email, 'Signup-Check-2026!');
  try {
    await sql(`insert into swimmer_link_codes(org_id, swimmer_id, code, expires_at)
               values ('${o}','${s.id}','${pretty}', now() + interval '30 days')`);
    const token = await signIn(email, 'Signup-Check-2026!');
    const r = await rpc(token, 'request_guardian_link', { p_code: code });
    assert.equal(r.status, 400);
    assert.match(String(r.body.message || ''), /phone_required/);
    const n = await sql(`select count(*)::int as n from guardian_requests where user_id = '${id}'`);
    assert.equal(n[0].n, 0, 'nothing reached the queue without a number');
  } finally {
    await sql(`delete from guardian_requests where user_id = '${id}'`);
    await sql(`delete from swimmer_link_codes where code = '${pretty}'`);
    await sql(`delete from guardian_link_attempts where user_id = '${id}'`);
    await sql(`delete from auth.users where id = '${id}'`);
  }
});
